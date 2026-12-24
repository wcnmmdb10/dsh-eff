// dsh-eff v1.2（最小）回归：eff_recall 经验召回 + eff_task 自动附 top3 相关经验 + eff 总览 resume（上次做到哪）。
// 跑法：node _test_v12.mjs
// 用 _fixture/（固定基线）复制到临时目录跑；不碰真实 工作台/。
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import * as plugin from './index.js'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const SRC = path.join(HERE, '_fixture')
if (!fs.existsSync(SRC)) {
  console.error('缺少 _fixture/（固定测试基线）')
  process.exit(1)
}
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-eff-v12-'))
const WB = path.join(tmp, '工作台')
fs.cpSync(SRC, WB, { recursive: true })

// 目录内容级快照（子目录 + 文件内容）：用来证明 `_fixture` 源目录全程未被改
function snapshotDir(root) {
  const out = []
  const walk = (d) => {
    for (const name of fs.readdirSync(d).sort()) {
      const p = path.join(d, name)
      if (fs.statSync(p).isDirectory()) walk(p)
      else out.push(`${p.slice(root.length)}|${fs.readFileSync(p, 'utf8')}`)
    }
  }
  walk(root)
  return out
}
const SRC_BASELINE = JSON.stringify(snapshotDir(SRC))

let pass = 0
let fail = 0
const fails = []
function ok(cond, msg) {
  if (cond) pass++
  else {
    fail++
    fails.push(msg)
  }
}
function eq(a, b, msg) {
  ok(JSON.stringify(a) === JSON.stringify(b), `${msg} (got ${JSON.stringify(a)}, want ${JSON.stringify(b)})`)
}
async function throwsAsync(fn, re, msg) {
  try {
    await fn()
    fail++
    fails.push(`${msg} — did not throw`)
  } catch (e) {
    const m = String(e?.message ?? e)
    ok(re.test(m), `${msg} — got: ${m.slice(0, 90)}`)
  }
}
// 不允许 undefined 字段（DSH 的 tool output 校验要求 JSON 无损）
const lossless = (o) => JSON.stringify(o) === JSON.stringify(JSON.parse(JSON.stringify(o))) && !Object.values(o).some((v) => v === undefined)

const tools = {}
const ctx = {
  effect(fn) {
    fn()
  },
  tools: {
    register(def) {
      tools[def.name] = def
      return () => {}
    },
  },
}
delete process.env.EFF_WORKBENCH
plugin.apply(ctx, { workbench: WB })
const call = (n, args = {}) => tools[n].execute(args, { agent: { id: 'test-session' } })

const readDir = (sub) => fs.readdirSync(path.join(WB, sub)).sort()
const readFile = (rel) => fs.readFileSync(path.join(WB, rel), 'utf8')
const ledgerLines = () => readFile('ledger.jsonl').replace(/\r\n/g, '\n').split('\n').filter(Boolean)
const nowD = new Date()
const DAY = `${nowD.getFullYear()}${String(nowD.getMonth() + 1).padStart(2, '0')}${String(nowD.getDate()).padStart(2, '0')}`
const t1File = readDir('tasks')[0]
const t1Id = t1File.match(/^T-\d{8}-\d{3}/)[0]
const t1Text0 = readFile(`tasks/${t1File}`)
const heurText0 = readFile('heuristics.md')
const ledger0 = ledgerLines()
const goodKinds = ['heuristic', 'case', 'observation', 'expectation']

async function main() {
  /* ---------- A. 注册 ---------- */
  const names = Object.keys(tools).sort()
  eq(names, ['eff', 'eff_brief', 'eff_case', 'eff_digest', 'eff_expect', 'eff_find', 'eff_heuristic', 'eff_log', 'eff_observe', 'eff_recall', 'eff_retro', 'eff_task', 'eff_verify'], 'A1 13 个工具都注册（v1.2 加 eff_recall）')
  ok(names.every((n) => tools[n].parameters?.type === 'object' && typeof tools[n].execute === 'function'), 'A2 每个工具都有 object schema + execute')
  const rp = tools.eff_recall.parameters
  eq(Object.keys(rp.properties).sort(), ['limit', 'query', 'taskId'], 'A3 eff_recall 参数 query/taskId/limit')
  ok(!rp.required, 'A4 eff_recall 无必填（query/taskId 二选一在 execute 里校验）')
  ok(rp.additionalProperties === false, 'A5 eff_recall 拒绝多余字段')
  ok(tools.eff_recall.isConcurrencySafe() === true && tools.eff_task.isConcurrencySafe() === false, 'A6 召回只读可并发；写工具不可并发')
  eq(tools.eff.parameters.properties, {}, 'A7 eff 仍无参')

  /* ---------- B. 总览 + resume ---------- */
  const ov0 = await call('eff')
  ok(lossless(ov0), 'B1 总览 JSON 无损（无 undefined）')
  eq(ov0.counts, { tasks: 1, openTasks: 0, briefs: 1, retros: 1, cases: 1, heuristics: 10, pendingHeuristics: 3, ledgerEvents: 8, digests: 1 }, 'B2 旧 counts 形状/数值不变（兼容）')
  ok(ov0.resume && typeof ov0.resume.note === 'string' && ov0.resume.note.includes('上次做到哪'), 'B3 resume 有 note（上次做到哪）')
  eq(ov0.resume.open, [], 'B4 fixture 里 T-001 已完成 → resume.open 空')
  eq(ov0.resume.lastDigest, '工作台/meta/2026-12-24-第1次-试跑周报.md', 'B5 resume.lastDigest → 最近周报')
  ok(String(ov0.tools.eff_recall).includes('经验召回'), 'B6 总览工具表有 eff_recall')
  ok(String(ov0.flow).includes('eff_recall'), 'B7 流程里提到 eff_recall')

  /* ---------- C. 召回（fixture 基线） ---------- */
  const r1 = await call('eff_recall', { query: '先扫引用' })
  ok(lossless(r1), 'C1 召回输出 JSON 无损')
  eq([r1.source, r1.query, r1.limit, r1.taskId], ['query', '先扫引用', 5, null], 'C2 召回回显 query/source/limit/taskId')
  const ids1 = r1.hits.map((h) => h.id)
  ok(ids1.includes('H-01'), 'C3 先扫引用 → 命中 H-01（规则）')
  ok(ids1.includes('C-001'), 'C4 先扫引用 → 命中 C-001（案例）')
  ok(r1.hits.every((h) => goodKinds.includes(h.kind) && typeof h.id === 'string' && typeof h.title === 'string' && h.title.length > 0 && typeof h.why === 'string' && h.why.length > 0 && typeof h.file === 'string') && r1.hits.every((h) => h.file.startsWith('工作台/')), 'C5 每条命中都有 kind/id/title/why/file，file 在工作台下')
  ok(r1.hits.every((h) => Number.isInteger(h.score) && h.score >= 1), 'C6 每条命中带 score（命中词数）')
  ok(r1.hits.every((h, i) => i === 0 || r1.hits[i - 1].score >= h.score), 'C7 命中按 score 降序')
  ok(r1.hits.find((h) => h.id === 'H-01').kind === 'heuristic' && r1.hits.find((h) => h.id === 'C-001').kind === 'case', 'C8 H-01 是 heuristic、C-001 是 case')
  ok(r1.hits.find((h) => h.id === 'H-01').why.includes('引用'), 'C9 H-01 的 why 含命中词（引用）')
  eq(r1.total, r1.hits.length, 'C10 不截断时 total === hits 数')

  const r2 = await call('eff_recall', { query: '量子力学' })
  eq([r2.total, r2.hits.length], [0, 0], 'C11 无关 query → 0 命中')
  ok(String(r2.note).includes('没找到相关经验'), 'C12 空命中给说明（没找到相关经验）')

  const r3 = await call('eff_recall', { query: '的' })
  eq([r3.total, r3.hits.length], [0, 0], 'C13 单字 query → 0 命中（无可用词）')
  ok(String(r3.note).includes('没有能匹配的词'), 'C14 单字 query 给说明（没有能匹配的词）')

  await throwsAsync(() => call('eff_recall', {}), /query 或 taskId/, 'C15 空参数报错（要 query 或 taskId）')
  await throwsAsync(() => call('eff_recall', { query: '   ' }), /query 或 taskId/, 'C16 空白 query 也报错')
  await throwsAsync(() => call('eff_recall', { taskId: 'T-19990101-001' }), /找不到任务/, 'C17 未知 taskId 报错')
  await throwsAsync(() => call('eff_recall', { taskId: 'not-an-id' }), /找不到任务/, 'C18 非法 taskId 报错')

  const r4 = await call('eff_recall', { query: '引用', limit: 1 })
  ok(r4.hits.length === 1 && r4.total >= 2, 'C19 limit=1 时只给 1 条且 total 仍报总数')
  ok(String(r4.note).includes('只列前 1 条'), 'C20 被截断时 note 说明只列前 N 条')
  const r5 = await call('eff_recall', { query: '引用', limit: 99 })
  eq(r5.limit, 10, 'C21 limit 上限夹到 10')

  eq(ledgerLines().length, ledger0.length, 'C22 召回是只读：不写账本（行数不变）')
  eq(readFile('heuristics.md'), heurText0, 'C23 召回不改 heuristics.md')
  eq(readFile(`tasks/${t1File}`), t1Text0, 'C24 召回不改任务卡')

  /* ---------- D. eff_task 自动附 top3 + taskId 召回 ---------- */
  const t2 = await call('eff_task', { title: '整理目录引用与备份', goal: '把引用扫一遍、先备份、整理目录' })
  ok(/^T-\d{8}-\d{3}$/.test(t2.id), 'D1 新任务号合法')
  ok(typeof t2.file === 'string' && fs.existsSync(path.join(WB, 'tasks', path.basename(t2.file))), 'D2 任务卡已写盘')
  ok(t2.recall && Array.isArray(t2.recall.hits), 'D3 eff_task 返回带 recall（自动附相关经验）')
  ok(lossless(t2), 'D4 eff_task 输出 JSON 无损')
  ok(t2.recall.hits.length >= 1 && t2.recall.hits.length <= 3, 'D5 自动附 top3（1–3 条）')
  ok(t2.recall.hits.every((h) => goodKinds.includes(h.kind)), 'D6 自动附的命中 kind 合法')
  const autoIds = t2.recall.hits.map((h) => h.id)
  ok(autoIds.includes('H-01') && autoIds.includes('C-001'), 'D7 自动附里命中 H-01 与 C-001（整理/引用/目录）')
  ok(String(t2.recall.note).includes('相关经验'), 'D8 自动附带提示 note（只提示不强制读）')
  ok(String(t2.note).includes('六条件缺'), 'D9 旧行为不变：六条件缺仍提示')
  eq(ledgerLines().length, ledger0.length + 1, 'D10 eff_task 只追加 1 行账本（task_created）')
  eq(ledgerLines().at(-1).includes('"kind":"task_created"') || JSON.parse(ledgerLines().at(-1)).kind === 'task_created', true, 'D11 末行账本是 task_created')
  ok(t2.recall.hits.every((h) => h.sameTask === false || h.sameTask === true), 'D12 sameTask 是布尔（不是 undefined）')

  const rt = await call('eff_recall', { taskId: t2.id })
  eq([rt.source, rt.taskId], ['taskId', t2.id], 'D13 taskId 召回回显 source/taskId')
  ok(rt.query.includes('整理目录引用与备份') && rt.query.includes('把引用扫一遍'), 'D14 taskId 召回的 query = 标题+目标')
  ok(rt.hits.map((h) => h.id).includes('H-01'), 'D15 taskId 召回命中 H-01')
  ok(lossless(rt), 'D16 taskId 召回输出 JSON 无损')

  /* ---------- E. 同任务优先 / 新旧 / 四类来源 ---------- */
  const c1 = await call('eff_case', { taskId: t2.id, title: '同任务验证案例', oneLine: '用蓝鲸验证词命中同任务', matter: 'm', method: 'm', result: 'r', fitWhen: 'a', fitNot: 'b' })
  const c2 = await call('eff_case', { taskId: t1Id, title: '旧任务对照案例', oneLine: '用蓝鲸验证词命中旧任务', matter: 'm', method: 'm', result: 'r', fitWhen: 'a', fitNot: 'b' })
  ok(/^C-\d{3}$/.test(c1.id) && /^C-\d{3}$/.test(c2.id) && c1.id !== c2.id, 'E1 两个新案例号合法且不同')

  const ra = await call('eff_recall', { query: '蓝鲸验证词', taskId: t2.id })
  ok(ra.hits[0] && ra.hits[0].id === c1.id && ra.hits[0].sameTask === true, 'E2 同任务优先：带 taskId 时本任务的案例排第一')
  ok(ra.hits[1] && ra.hits[1].id === c2.id && ra.hits[1].sameTask === false, 'E3 第二是同词异任务案例（sameTask=false）')

  const rb = await call('eff_recall', { query: '蓝鲸验证词' })
  ok(rb.hits[0] && rb.hits[0].id === c2.id, 'E4 不带 taskId 时同分按「新的在前」(id 大的在前)')
  ok(rb.hits[1] && rb.hits[1].id === c1.id, 'E5 其次才是较旧的 c1')
  ok(rb.hits.every((h) => h.sameTask === false), 'E6 不带 taskId 时 sameTask 全 false')

  const rc = await call('eff_recall', { query: '蓝鲸验证词', limit: 1 })
  ok(rc.hits.length === 1 && rc.total >= 2, 'E7 limit=1 截断且 total 保真')

  const o1 = await call('eff_observe', { taskId: t2.id, kind: 'fact', what: '北极验证：读到了引用清单', source: 'read', evidence: 'x' })
  const e1 = await call('eff_expect', { taskId: t2.id, action: '北极验证动作', expect: '北极验证预期会出现', check: '看北极验证是否出现' })
  ok(/^O-\d{8}-\d{2}$/.test(o1.id) && /^E-\d{8}-\d{2}$/.test(e1.id), 'E8 观察/预期号合法')
  const rd = await call('eff_recall', { query: '北极验证' })
  const kindsRd = Object.fromEntries(rd.hits.map((h) => [h.id, h.kind]))
  ok(kindsRd[o1.id] === 'observation', 'E9 召回命中观察（kind=observation）')
  ok(kindsRd[e1.id] === 'expectation', 'E10 召回命中预期（kind=expectation）')
  ok(rd.hits.every((h) => goodKinds.includes(h.kind)), 'E11 四类来源的 kind 都在合法集合内')
  ok(rd.hits.every((h) => h.title.length <= 60), 'E12 命中 title 截断到 ≤60 字')

  const re = await call('eff_recall', { taskId: t2.id, limit: 10 })
  ok(re.hits.some((h) => h.kind === 'heuristic'), 'E13 taskId 召回能同时给规则')
  ok(re.hits.some((h) => h.kind === 'case') || re.total === 0, 'E14 taskId 召回能同时给案例')

  /* ---------- F. 不变量 / 兼容 / resume 更新 ---------- */
  eq(readFile('heuristics.md'), heurText0, 'F1 heuristics.md 全程未被改')
  eq(readFile(`tasks/${t1File}`), t1Text0, 'F2 旧任务卡未被改')
  const nowLedger = ledgerLines()
  eq(nowLedger.length, ledger0.length + 5, 'F3 账本只追加 5 行（task_created×1 + case_added×2 + observation×1 + expectation×1）')
  ok(nowLedger.slice(0, ledger0.length).every((l, i) => l === ledger0[i]), 'F4 旧账本行一字未动（只追加）')
  ok(nowLedger.every((l) => { try { return JSON.parse(l).kind !== 'recall' } catch { return false } }), 'F5 召回从不写 recall 账本（最小版不做度量）')

  const ov1 = await call('eff')
  ok(lossless(ov1), 'F6 更新后总览 JSON 无损')
  eq(ov1.resume.open.length, 1, 'F7 resume.open 现在有 1 个进行中任务（t2）')
  eq([ov1.resume.open[0].id, ov1.resume.open[0].title], [t2.id, '整理目录引用与备份'], 'F8 resume.open[0] = t2 的 id/title')
  ok(typeof ov1.resume.open[0].next === 'string' && ov1.resume.open[0].next.length > 0, 'F9 resume 带 next')
  eq(ov1.resume.lastDigest, '工作台/meta/2026-12-24-第1次-试跑周报.md', 'F10 lastDigest 仍指向第 1 次周报（v1.2 不改 digest）')

  const f1 = await call('eff_find', { query: '蓝鲸验证词' })
  ok(f1.total >= 2, 'F11 eff_find 旧检索仍正常（未被改）')

  eq(JSON.stringify(snapshotDir(SRC)), SRC_BASELINE, 'F12 _fixture 源目录全程未被改（内容级快照对比）')

  /* ---------- G. v1.2.1 纠错回归（只读 / 周报数字排序 / 新在前按数字 / 形状一致 / 自动召回边界） ---------- */
  // G1 召回只读：拿一份干净 fixture 副本（本来没有 observations/expectations 目录）；eff_recall 后不许新增目录/文件
  {
    const WB2 = path.join(tmp, '工作台2')
    fs.cpSync(SRC, WB2, { recursive: true })
    const tools2 = {}
    plugin.apply({ effect(fn) { fn() }, tools: { register(d) { tools2[d.name] = d; return () => {} } } }, { workbench: WB2 })
    const call2 = (name, args) => tools2[name].execute(args ?? {}, { agent: { id: 'v12' } })
    const dirsBefore = fs.readdirSync(WB2).sort()
    ok(!dirsBefore.includes('observations') && !dirsBefore.includes('expectations'), 'G1a 干净副本本来没有 observations/expectations 目录')
    const rG1 = await call2('eff_recall', { query: '引用' })
    ok(rG1.hits.length > 0, 'G1b 干净副本召回有命中')
    eq(fs.readdirSync(WB2).sort(), dirsBefore, 'G1c 召回只读：顶层目录不多不少（不建 observations/expectations）')
    eq(fs.readFileSync(path.join(WB2, 'ledger.jsonl'), 'utf8').split(/\r?\n/).filter(Boolean).length, 8, 'G1d 召回只读：账本仍 8 行')
  }
  // G2 周报排序按「第N次」的数字：第10次 不能排到第2次前（否则 lastDigest 取错）
  {
    for (let i = 2; i <= 10; i++) fs.writeFileSync(path.join(WB, 'meta', `2026-12-24-第${i}次-试跑周报.md`), `# 第${i}次\n`)
    const o2 = await call('eff')
    eq(o2.resume.lastDigest, '工作台/meta/2026-12-24-第10次-试跑周报.md', 'G2a lastDigest=第10次（数字排序，不被第2次..第9次截胡）')
    fs.writeFileSync(path.join(WB, 'meta', '2026-12-25-第1次-试跑周报.md'), '# 次日晚\n')
    const o3 = await call('eff')
    eq(o3.resume.lastDigest, '工作台/meta/2026-12-25-第1次-试跑周报.md', 'G2b 跨天：日期优先 → lastDigest 取次日第1次')
  }
  // G3 「较新的在前」按数字比较（非补零 id：C-9 比 C-11 旧，不能字符串比成 C-9 新）
  {
    fs.writeFileSync(path.join(WB, 'cases', 'C-9-同词测试九.md'), '# 案例卡 C-9 · 同词测试九\n\n- **状态**：待验\n\n- **一句话**：同词测试\n')
    fs.writeFileSync(path.join(WB, 'cases', 'C-10-同词测试十.md'), '# 案例卡 C-10 · 同词测试十\n\n- **状态**：待验\n\n- **一句话**：同词测试\n')
    fs.writeFileSync(path.join(WB, 'cases', 'C-11-同词测试十一.md'), '# 案例卡 C-11 · 同词测试十一\n\n- **状态**：待验\n\n- **一句话**：同词测试\n')
    const r3 = await call('eff_recall', { query: '同词测试', limit: 10 })
    eq(r3.hits.slice(0, 3).map((h) => h.id), ['C-11', 'C-10', 'C-9'], 'G3 同分并列按数字 id 新在前：C-11 > C-10 > C-9')
  }
  // G4 空词路径形状与正常路径一致（kinds/note2 不缺席）
  {
    const r4 = await call('eff_recall', { query: '的' })
    ok(r4.total === 0 && r4.hits.length === 0 && /没有能匹配的词/.test(r4.note), 'G4a 空词 query → 0 命中且提示换词')
    ok(Array.isArray(r4.kinds) && typeof r4.note2 === 'string' && r4.kinds.includes('observation'), 'G4b 空词路径也有 kinds/note2（形状一致）')
    const rN = await call('eff_recall', { query: '引用' })
    ok(Array.isArray(rN.kinds) && typeof rN.note2 === 'string', 'G4c 正常路径有 kinds/note2')
  }
  // G5 eff_task 自动召回边界：任务标题/目标全是无关词 → total=0 + note 说明（不硬凑），任务照样建好
  {
    const r5 = await call('eff_task', { title: 'ZQX 甲癸', goal: 'QXZ 乙壬', next: '待定' })
    ok(/^T-\d{8}-\d{3}$/.test(r5.id), 'G5a 无关词任务仍建好')
    ok(r5.recall && Array.isArray(r5.recall.hits), 'G5b eff_task 返回带 recall')
    ok(r5.recall.total === 0 && r5.recall.hits.length === 0 && /没找到相关经验/.test(r5.recall.note), 'G5c 无相关经验：total=0 + note 说明（不硬凑）')
    const o4 = await call('eff')
    eq(o4.resume.open[0].id, r5.id, 'G5d resume.open 新任务在前（id 大→新）')
  }

  console.log(`\n== ${pass} passed, ${fail} failed ==`)
  if (fail) {
    for (const f of fails) console.log(' -', f)
    process.exitCode = 1
  }
  fs.rmSync(tmp, { recursive: true, force: true })
}
main().catch((e) => {
  console.error('TEST CRASH:', e)
  process.exitCode = 1
  fs.rmSync(tmp, { recursive: true, force: true })
})
