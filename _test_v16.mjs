// v1.4.2 回归（按 同事 T-007 建议 + 同事压测）：
//   复犯候选分档（gap/cause 分开取 max、strong/weak、band/matched/why、别名 0.5 折、ID 不算词、已证伪不算）；
//   how 最小内容校（≥4 字+锚点；抄原文 warning，不拦截）；别名高风险收敛（判断/角色/泄漏/等待…删）；team set taskId 校验；锁陈旧/占用冒烟。
// 固定基线用 _fixture 复制到临时目录，跑完删；不碰真实工作台。
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import * as plugin from './index.js'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const SRC = path.join(HERE, '_fixture')
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-eff-v16-'))
const WB = path.join(tmp, '工作台')
fs.cpSync(SRC, WB, { recursive: true })
process.env.EFF_WORKBENCH = WB

const snapDir = (dir) => {
  const out = []
  const walk = (d, rel) => {
    for (const n of fs.readdirSync(d).sort()) {
      const p = path.join(d, n)
      const r = rel ? `${rel}/${n}` : n
      if (fs.statSync(p).isDirectory()) walk(p, r)
      else out.push([r, fs.readFileSync(p, 'utf8')])
    }
  }
  walk(dir, '')
  return JSON.stringify(out)
}
const SRC_BASELINE = snapDir(SRC)

const tools = {}
plugin.apply(
  {
    effect(fn) { fn() },
    tools: { register(def) { if (tools[def.name]) throw new Error('dup ' + def.name); tools[def.name] = def; return () => {} } },
  },
  { workbench: WB },
)
const call = async (name, args) => {
  if (!tools[name]) throw new Error('no tool ' + name)
  return tools[name].execute(args || {}, { agent: { id: 'test-v16' } })
}
let pass = 0
let fail = 0
const failures = []
function ok(cond, msg) { if (cond) pass++; else { fail++; failures.push(msg) } }
function eq(a, b, msg) { const A = JSON.stringify(a), B = JSON.stringify(b); ok(A === B, `${msg}（期望 ${B}，实际 ${A}）`) }
async function throwsAsync(fn, re, msg) {
  try { await fn(); ok(false, `${msg}（没抛错）`) } catch (e) { const m = String((e && e.message) || e); ok(re.test(m), `${msg}（实际：${m.slice(0, 100)}）`) }
}
const read = (f) => fs.readFileSync(path.join(WB, f), 'utf8')
const ledger = () => read('ledger.jsonl').trim().split('\n').filter(Boolean)

const base = { expected: 'e', actual: 'a', counterexamples: '反例一条' }
const _d = new Date()
const DAY = `${_d.getFullYear()}-${String(_d.getMonth() + 1).padStart(2, '0')}-${String(_d.getDate()).padStart(2, '0')}`

/* ---------- A. 复犯候选分档（v1.4.2 重做） ---------- */
{
  const rules0 = (await call('eff_heuristic', { op: 'list' })).heuristics
  const h01 = rules0.find((h) => h.id === 'H-01')
  ok(!!h01, 'A0 fixture 有 H-01')

  // A1：gap 用 H-01 的词面 → 命中 + strong + why/matched/band
  {
    const tk = await call('eff_task', { title: 'v16 复犯-直接命中', goal: '测试 repeatCandidates 分档' })
    const r = await call('eff_retro', { taskId: tk.id, ...base, gap: '整理文件时又没先扫引用，直接归类导致被引用的断了；只移动不删这条也忘了', cause: '急' })
    const rc = r.repeatCandidates
    const hit = rc.hits.find((h) => h.id === 'H-01')
    ok(!!hit, 'A1a gap 像 H-01 → 命中 H-01（旧版 gap+cause 稀释后 0 命中）')
    ok(!!hit && ['strong', 'weak'].includes(hit.band), 'A1b 命中带 band（strong/weak）')
    ok(!!hit && hit.band === 'strong' && hit.score >= 0.3, 'A1c 词面近 → strong 且 score≥0.30')
    ok(!!hit && typeof hit.base === 'number' && hit.matched >= 2, 'A1d 带 base 与 matched≥2')
    ok(!!hit && typeof hit.why === 'string' && hit.why.length > 0, 'A1e why 非空（命中词）')
    ok(/strong \d+ 条 \/ weak \d+ 条/.test(String(rc.note)), 'A1f note 说明分档（strong …/weak …）')
  }

  // A2：内容词太少 → 不算候选
  {
    const tk = await call('eff_task', { title: 'v16 复犯-词少', goal: '内容词少于 2 个' })
    const r = await call('eff_retro', { taskId: tk.id, ...base, gap: 'a', cause: 'b' })
    eq([r.repeatCandidates.total, r.repeatCandidates.hits.length], [0, 0], 'A2 内容词太少 → 0 候选')
    ok(r.repeatCandidates.note.includes('内容词太少'), 'A2b note 说明内容词太少')
  }

  // A3：gap/cause 分开取 max（长 cause 稀释不了 gap）
  {
    const tk = await call('eff_task', { title: 'v16 复犯-稀释', goal: 'cause 很长也不该把 gap 稀释掉' })
    const longCause = '今天天气不错，路上堵车，中午吃了面条，下午开会，晚上加班，电脑很卡，网络很慢，心情一般，写了些代码，改了改配置，跑了跑测试，看了会书，听了会歌，认识了几个人，聊了些有的没的，一切都还行吧'
    const r = await call('eff_retro', { taskId: tk.id, ...base, gap: '先扫引用再归类', cause: longCause })
    const hit = r.repeatCandidates.hits.find((h) => h.id === 'H-01')
    ok(!!hit, 'A3 长 cause 不稀释 gap（gap/cause 分开取 max）→ 仍命中 H-01')
    ok(!!hit && (hit.why.includes('先扫') || hit.why.includes('引用')), 'A3b why 来自 gap 的命中词')
  }

  // A4：只有 cause 匹配也能命中
  {
    const tk = await call('eff_task', { title: 'v16 复犯-cause 命中', goal: 'gap 无关、cause 像 H-02' })
    const r = await call('eff_retro', { taskId: tk.id, ...base, gap: '就是慢了点', cause: '往公开仓库推之前没在副本里先跑测试，也没扫私密词，直接推了' })
    ok(r.repeatCandidates.hits.some((h) => h.id === 'H-02'), 'A4 仅 cause 匹配 H-02 → 也命中（cause 单独算）')
  }

  // A5：别名 0.5 折 + why 标「原词~别名」；新 H（验证）用 '校验' 词面命中
  {
    const hd = await call('eff_heuristic', { op: 'add', rule: '补查前先验证字段白名单，再写盘', source: 'v16 测试', status: '待验' })
    const tk = await call('eff_task', { title: 'v16 复犯-别名', goal: '验证→校验 别名命中' })
    const r = await call('eff_retro', { taskId: tk.id, ...base, gap: '这次忘了校验字段白名单', cause: '赶' })
    const hit = r.repeatCandidates.hits.find((h) => h.id === hd.id)
    ok(!!hit, 'A5 别名（校验~验证）命中新 H')
    ok(!!hit && hit.why.includes('校验~验证'), 'A5b why 标「原词~别名」（校验~验证）')
    ok(!!hit && hit.matched >= 5, 'A5c matched = 原词 4 + 别名 1 = 5')
    ok(!!hit && hit.band === 'strong', 'A5d 别名也进 strong（score≥0.30）')
  }

  // A6：已证伪 H 不算候选
  {
    const hf = await call('eff_heuristic', { op: 'add', rule: '歪门邪道专词法：先乱写再硬凑证据链', source: 'v16 测试', status: '待验' })
    await call('eff_heuristic', { op: 'falsify', id: hf.id, reason: '证伪测试：不能先写结论再凑依据' })
    const tk = await call('eff_task', { title: 'v16 复犯-证伪', goal: '已证伪 H 不进候选' })
    const r = await call('eff_retro', { taskId: tk.id, ...base, gap: '又用了歪门邪道专词法先乱写再硬凑证据链', cause: '懒' })
    ok(!r.repeatCandidates.hits.some((h) => h.id === hf.id), 'A6 已证伪 H 不进复犯候选')
  }

  // A7：digest health.repeatCandidates 也带 band/matched/base（周期路径）
  {
    const dg = await call('eff_digest', { period: DAY })
    const rc = dg.health.repeatCandidates
    ok(rc.total >= 1 && rc.hits.length >= 1, 'A7 digest §7 的复犯候选非空')
    const h = rc.hits[0]
    ok(['strong', 'weak'].includes(h.band) && typeof h.matched === 'number' && typeof h.base === 'number' && h.taskId, 'A7b 周期路径的 hit 也带 band/matched/base/taskId')
  }
}

/* ---------- B. how 最小内容校（checkHow） ---------- */
{
  const tl = await call('eff_task', { title: 'v16 how 校', goal: 'how 太短/无锚点被拒；抄原文 warning 不拦截' })
  const e1 = await call('eff_expect', { taskId: tl.id, action: '测 how 短', expect: '被拒', check: '看报错' })
  await throwsAsync(() => call('eff_verify', { id: e1.id, actual: '试了', verdict: 'confirmed', cited: ['H-01'], how: 'x' }), /how 太短\/缺锚点/, 'B1 verify：how 太短（x）→ 报错')
  await throwsAsync(() => call('eff_verify', { id: e1.id, actual: '试了', verdict: 'confirmed', cited: ['H-01'], how: '哈哈哈' }), /how 太短\/缺锚点/, 'B2 verify：无锚点（哈哈哈）→ 报错')
  const h01Rule = (await call('eff_heuristic', { op: 'list' })).heuristics.find((h) => h.id === 'H-01').rule
  const vCopy = await call('eff_verify', { id: e1.id, actual: '照 H-01 做了', verdict: 'confirmed', cited: ['H-01'], how: h01Rule })
  ok(typeof vCopy.howWarning === 'string' && /抄原文|原文/.test(vCopy.howWarning), 'B3 照抄 H-01 原文当 how → 返回 howWarning（不拦截，核验成功）')
  eq(vCopy.verdict, 'confirmed', 'B3b 抄原文仍允许核验（只警告）')
  const e2 = await call('eff_expect', { taskId: tl.id, action: '测 how 好', expect: '通过', check: '看返回' })
  const vGood = await call('eff_verify', { id: e2.id, actual: '按经验先查再改', verdict: 'confirmed', cited: ['H-01'], how: '按 H-01 先扫了 tools 引用再动手，省了一轮返工' })
  ok(vGood.howWarning === undefined, 'B4 正常 how（带编号+动作）→ 无 howWarning')
  eq([vGood.how, vGood.cited.length], ['按 H-01 先扫了 tools 引用再动手，省了一轮返工', 1], 'B4b how/cited 回显')

  const tr = await call('eff_task', { title: 'v16 retro how 校', goal: 'retro 的 how 同样校' })
  await throwsAsync(() => call('eff_retro', { taskId: tr.id, ...base, gap: 'gap 一条', cause: 'cause 一条', cited: ['H-02'], how: 'x' }), /how 太短\/缺锚点/, 'B5 retro：how 太短 → 报错')
  ok(!fs.existsSync(path.join(WB, 'retros', `${tr.id}-复盘卡.md`)), 'B5b retro 被拒后没留复盘卡（失败零变更）')
  const h02Rule = (await call('eff_heuristic', { op: 'list' })).heuristics.find((h) => h.id === 'H-02').rule
  const rCopy = await call('eff_retro', { taskId: tr.id, ...base, gap: 'gap 一条', cause: 'cause 一条', cited: ['H-02'], how: h02Rule })
  ok(typeof rCopy.howWarning === 'string' && /抄原文|原文/.test(rCopy.howWarning), 'B6 retro 照抄 H-02 原文 → howWarning')
  eq(rCopy.verdict, undefined, 'B6b retro 返回无 verdict 字段（不混淆）')
}

/* ---------- C. 别名高风险收敛（删通用词/0.5 折） ---------- */
{
  await call('eff_believe', { statement: '人格会随经历慢慢改变', scope: '长会话/多轮互动', basis: 'H-01', confidence: '中', status: '活跃' })
  const c1 = await call('eff_recall', { query: '判断' })
  ok(!c1.hits.some((h) => h.kind === 'belief'), 'C1 删「判断」别名：query=判断 不再扩到信念')
  const c2 = await call('eff_recall', { query: '角色' })
  ok(!c2.hits.some((h) => h.kind === 'belief'), 'C2 删「角色」别名：query=角色 不再扩到人格信念')
  const hd = await call('eff_heuristic', { op: 'add', rule: '先验证再写盘：写文件前先跑 _validate', source: 'v16 测试', status: '待验' })
  const rAlias = await call('eff_recall', { query: '检查' })
  const hAlias = rAlias.hits.find((h) => h.id === hd.id)
  ok(!!hAlias && hAlias.why.includes('检查~验证'), 'C3 别名命中：query=检查 → 命中 H（检查~验证），why 标注')
  const rExact = await call('eff_recall', { query: '验证' })
  const hExact = rExact.hits.find((h) => h.id === hd.id)
  ok(!!hAlias && !!hExact && hAlias.score < hExact.score, 'C4 别名命中按 0.5 折 → 分数低于原词命中')
  ok(!!hAlias && hAlias.score <= 0.6, 'C4b 别名单命中的分 ≈ 0.5（+状态加权）')
}

/* ---------- D. team set taskId 校验 ---------- */
{
  const led0 = ledger().length
  await throwsAsync(() => call('eff_team', { op: 'set', member: '成员甲', doing: '写文档', taskId: 'T-19990101-001' }), /找不到任务 T-19990101-001/, 'D1 set 未知 taskId → 报错')
  eq(ledger().length, led0, 'D1b 失败零变更（账本没动）')
  ok(!(read('team.md') || '').includes('成员甲'), 'D1c 失败零变更（没建行）')
  const s2 = await call('eff_team', { op: 'set', member: '成员乙', doing: '想设计' })
  eq(s2.row.doing, '想设计', 'D2 不给 taskId → 仍可 set（doing 文字）')
  const tk = await call('eff_task', { title: 'v16 team 校验用任务', goal: '给 team set taskId 用' })
  const s3 = await call('eff_team', { op: 'set', member: '成员丙', taskId: tk.id, doing: '做这个任务' })
  eq(s3.row.doing, '做这个任务', 'D3 给已有 taskId + doing 文字 → doing=文字')
  eq(JSON.parse(ledger().at(-1)).taskId, tk.id, 'D3b ledger 的 team_set 记 taskId')
  const s4 = await call('eff_team', { op: 'set', member: '成员己', taskId: tk.id })
  eq(s4.row.doing, tk.id, 'D3c 只给 taskId → doing=taskId')
}

/* ---------- E. 锁冒烟（陈旧锁可抢 / 活锁等待后报错且零变更） ---------- */
{
  const lock = path.join(WB, '.team.lock')
  const tk = await call('eff_task', { title: 'v16 锁冒烟', goal: '陈旧锁能抢' })
  fs.writeFileSync(lock, '99999 2026-01-01 00:00:00')
  const old = new Date(Date.now() - 60000)
  fs.utimesSync(lock, old, old)
  const s1 = await call('eff_team', { op: 'set', member: '成员丁', doing: '用陈旧锁' })
  ok(!fs.existsSync(lock), 'E1 陈旧锁被抢并清理（无残留锁文件）')
  eq(s1.row.doing, '用陈旧锁', 'E1b 抢到陈旧锁后 set 成功')
  fs.writeFileSync(lock, '99999 2026-01-01 00:00:00')
  const before = read('team.md')
  await throwsAsync(() => call('eff_team', { op: 'set', member: '成员戊', doing: '抢不到' }), /协作台账正忙|被占/, 'E2 活锁（未过期）→ 等一会儿后报占用错误')
  eq(read('team.md'), before, 'E2b 活锁失败 → team.md 未变')
  fs.unlinkSync(lock)
  void tk
}

/* ---------- F. 不变量 ---------- */
eq(snapDir(SRC), SRC_BASELINE, 'F1 _fixture 源目录全程未被改')
ok(!fs.existsSync(path.join(WB, '.team.lock')), 'F2 结束无残留锁文件')

console.log(`\n== ${pass} passed, ${fail} failed ==`)
if (fail) {
  console.log(failures.map((f, i) => ` - ${i + 1}. ${f}`).join('\n'))
  process.exit(1)
}
try { fs.rmSync(tmp, { recursive: true, force: true }) } catch { /* ignore */ }
