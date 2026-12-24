// dsh-eff v1.2 完整版回归：
//   长期经验记忆（eff_recall 打分/阈值/同任务/状态加权/显式召回记账）+ 信念 B（beliefs.md / eff_believe / eff_beliefs / 旧版留账）
//   + 证据→suspects（eff_verify refuted/partial）+ 度量（overview.v12 / digest 经验与信念）+ 跨会话（子进程召回）+ 兼容（旧 fixture / 只读）。
// 跑法：node _test_v12.mjs
// 用 _fixture/ 复制到临时目录跑；不碰真实 工作台/。
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { execFileSync } from 'node:child_process'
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
const DAY_ISO = `${nowD.getFullYear()}-${String(nowD.getMonth() + 1).padStart(2, '0')}-${String(nowD.getDate()).padStart(2, '0')}`
const NEXT_ISO = (() => { const d = new Date(nowD.getTime() + 86400000); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` })()
const t1File = readDir('tasks')[0]
const t1Id = t1File.match(/^T-\d{8}-\d{3}/)[0]
const t1Text0 = readFile(`tasks/${t1File}`)
const heurText0 = readFile('heuristics.md')
const ledger0 = ledgerLines()
const goodKinds = ['heuristic', 'case', 'belief', 'observation', 'expectation']

async function main() {
  /* ---------- A. 注册 ---------- */
  const names = Object.keys(tools).sort()
  eq(names, ['eff', 'eff_beliefs', 'eff_believe', 'eff_brief', 'eff_case', 'eff_digest', 'eff_expect', 'eff_find', 'eff_heuristic', 'eff_log', 'eff_observe', 'eff_recall', 'eff_retro', 'eff_task', 'eff_team', 'eff_time', 'eff_verify'], 'A1 15 个工具都注册（v1.2 加 eff_believe / eff_beliefs）')
  ok(names.every((n) => tools[n].parameters?.type === 'object' && typeof tools[n].execute === 'function'), 'A2 每个工具都有 object schema + execute')
  const rp = tools.eff_recall.parameters
  eq(Object.keys(rp.properties).sort(), ['limit', 'query', 'taskId'], 'A3 eff_recall 参数 query/taskId/limit')
  ok(!rp.required, 'A4 eff_recall 无必填（query/taskId 二选一在 execute 里校验）')
  ok(rp.additionalProperties === false, 'A5 eff_recall 拒绝多余字段')
  ok(tools.eff_recall.isConcurrencySafe() === true && tools.eff_task.isConcurrencySafe() === false, 'A6 召回只读可并发；写工具不可并发')
  eq(tools.eff.parameters.properties, {}, 'A7 eff 仍无参')
  const bp = tools.eff_believe.parameters
  eq(Object.keys(bp.properties).sort(), ['basis', 'confidence', 'evidence', 'id', 'reason', 'scope', 'statement', 'status', 'taskId'], 'A8 eff_believe 参数集合')
  ok(!bp.required && bp.additionalProperties === false, 'A9 eff_believe 无必填（execute 里校验）+ 拒绝多余字段')
  ok(tools.eff_believe.isConcurrencySafe() === false && tools.eff_beliefs.isConcurrencySafe() === true, 'A10 believe 写工具不可并发；beliefs 读工具可并发')
  eq(Object.keys(tools.eff_beliefs.parameters.properties).sort(), ['id', 'limit', 'query', 'status'], 'A11 eff_beliefs 参数 id/query/status/limit')

  /* ---------- B. 总览 + resume + v12 ---------- */
  const ov0 = await call('eff')
  ok(lossless(ov0), 'B1 总览 JSON 无损（无 undefined）')
  eq(ov0.counts, { tasks: 1, openTasks: 0, briefs: 1, retros: 1, cases: 1, heuristics: 10, pendingHeuristics: 3, ledgerEvents: 8, digests: 1 }, 'B2 旧 counts 形状/数值不变（兼容）')
  ok(ov0.resume && typeof ov0.resume.note === 'string' && ov0.resume.note.includes('上次做到哪'), 'B3 resume 有 note（上次做到哪）')
  eq(ov0.resume.open, [], 'B4 fixture 里 T-001 已完成 → resume.open 空')
  eq(ov0.resume.lastDigest, '工作台/meta/2026-12-24-第1次-试跑周报.md', 'B5 resume.lastDigest → 最近周报')
  ok(String(ov0.tools.eff_recall).includes('经验召回'), 'B6 总览工具表有 eff_recall')
  ok(String(ov0.flow).includes('eff_recall'), 'B7 流程里提到 eff_recall')
  ok(ov0.v12 && ov0.v12.beliefs && ov0.v12.beliefs.total === 0 && ov0.v12.revisions === 0 && ov0.v12.recalls === 0, 'B8 v12 初始：0 信念/0 修订/0 召回')
  eq(ov0.v12.lastDigest, '工作台/meta/2026-12-24-第1次-试跑周报.md', 'B9 v12.lastDigest 与 resume 一致')
  ok(Array.isArray(ov0.v12.openNext) && ov0.v12.openNext.length === 0, 'B10 v12.openNext 初始空')
  ok(String(ov0.tools.eff_believe).includes('信念') && String(ov0.tools.eff_beliefs).includes('信念'), 'B11 工具表有 eff_believe / eff_beliefs')
  ok(String(ov0.flow).includes('eff_believe') && String(ov0.boundary).includes('信念'), 'B12 流程/边界提到信念')

  /* ---------- C. 召回（fixture 基线） ---------- */
  const r1 = await call('eff_recall', { query: '先扫引用' })
  ok(lossless(r1), 'C1 召回输出 JSON 无损')
  eq([r1.source, r1.query, r1.limit, r1.taskId], ['query', '先扫引用', 5, null], 'C2 召回回显 query/source/limit/taskId')
  const ids1 = r1.hits.map((h) => h.id)
  ok(ids1.includes('H-01'), 'C3 先扫引用 → 命中 H-01（规则）')
  ok(ids1.includes('C-001'), 'C4 先扫引用 → 命中 C-001（案例）')
  ok(r1.hits.every((h) => goodKinds.includes(h.kind) && typeof h.id === 'string' && typeof h.title === 'string' && h.title.length > 0 && typeof h.why === 'string' && h.why.length > 0 && typeof h.file === 'string') && r1.hits.every((h) => h.file.startsWith('工作台/')), 'C5 每条命中都有 kind/id/title/why/file，file 在工作台下')
  ok(r1.hits.every((h) => typeof h.score === 'number' && h.score > 0 && h.score <= 2), 'C6 每条命中带 score（数字、>0、可读）')
  ok(r1.hits.every((h, i) => i === 0 || r1.hits[i - 1].score >= h.score), 'C7 命中按 score 降序')
  ok(r1.hits.find((h) => h.id === 'H-01').kind === 'heuristic' && r1.hits.find((h) => h.id === 'C-001').kind === 'case', 'C8 H-01 是 heuristic、C-001 是 case')
  ok(r1.hits.find((h) => h.id === 'H-01').why.includes('引用'), 'C9 H-01 的 why 含命中词（引用）')
  eq(r1.total, r1.hits.length, 'C10 不截断时 total === hits 数')
  ok(Array.isArray(r1.kinds) && r1.kinds.includes('belief') && typeof r1.note2 === 'string', 'C10b kinds 含 belief；note2 有（说明排序/打分口径）')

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

  // 显式召回每调 1 次记 1 行 recall 账（v1.2 度量）；不写其它账、不改卡片
  const recLines = ledgerLines().filter((l) => { try { return JSON.parse(l).kind === 'recall' } catch { return false } }).map((l) => JSON.parse(l))
  eq(recLines.length, 4, 'C22 4 次显式召回（r1/r2/r4/r5）→ 4 行 recall 账（r3 单字无可用词，不记）')
  ok(!recLines.some((e) => /先扫引用|量子力学|引用/.test(e.summary)), 'C22b recall 账不记查询原话（只记命中 id/条数）')
  ok(recLines.every((e) => typeof e.summary === 'string' && e.summary.startsWith('召回：') && e.evidence === '工作台/ledger.jsonl'), 'C23 recall 账带 summary（召回：…）/evidence')
  ok(recLines.some((e) => e.summary.includes('0 命中')), 'C23b 有词但 0 命中（量子力学）记一行（0 命中），可度量')
  eq(readFile('heuristics.md'), heurText0, 'C24 召回不改 heuristics.md')
  eq(readFile(`tasks/${t1File}`), t1Text0, 'C25 召回不改任务卡')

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
  eq(ledgerLines().length, ledger0.length + 4 + 1, 'D10 eff_task 自动召回不记 recall 账，只追加 1 行 task_created')
  eq(ledgerLines().at(-1).includes('"kind":"task_created"') || JSON.parse(ledgerLines().at(-1)).kind === 'task_created', true, 'D11 末行账本是 task_created')
  ok(t2.recall.hits.every((h) => h.sameTask === false || h.sameTask === true), 'D12 sameTask 是布尔（不是 undefined）')

  const rt = await call('eff_recall', { taskId: t2.id })
  eq([rt.source, rt.taskId], ['taskId', t2.id], 'D13 taskId 召回回显 source/taskId')
  ok(rt.query.includes('整理目录引用与备份') && rt.query.includes('把引用扫一遍'), 'D14 taskId 召回的 query = 标题+目标')
  ok(rt.hits.map((h) => h.id).includes('H-01'), 'D15 taskId 召回命中 H-01')
  ok(lossless(rt), 'D16 taskId 召回输出 JSON 无损')
  eq(ledgerLines().length, ledger0.length + 4 + 1 + 1, 'D17 显式 taskId 召回记 1 行 recall 账')
  eq(JSON.parse(ledgerLines().at(-1)).kind === 'recall' && JSON.parse(ledgerLines().at(-1)).taskId === t2.id, true, 'D18 recall 账带 taskId')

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
  // ledger0 + C(4 recall) + D(task_created 1 + rt recall 1) + E(c1,c2 case_added 2 + ra/rb/rc recall 3 + o1 1 + e1 1 + rd recall 1 + re recall 1) = +15
  eq(nowLedger.length, ledger0.length + 15, 'F3 账本只追加 15 行（4+2+9，全是 recall/task_created/case_added/observation/expectation）')
  ok(nowLedger.slice(0, ledger0.length).every((l, i) => l === ledger0[i]), 'F4 旧账本行一字未动（只追加）')
  const nowRecall = nowLedger.filter((l) => { try { return JSON.parse(l).kind === 'recall' } catch { return false } })
  eq(nowRecall.length, 10, 'F5 recall 账 10 行（C 4 + rt 1 + ra/rb/rc 3 + rd 1 + re 1）；eff_task 自动召回不记')
  ok(nowRecall.every((l) => /"summary":"召回：/.test(l)), 'F5b 每行 recall 都以「召回：」开头')

  const ov1 = await call('eff')
  ok(lossless(ov1), 'F6 更新后总览 JSON 无损')
  eq(ov1.resume.open.length, 1, 'F7 resume.open 现在有 1 个进行中任务（t2）')
  eq([ov1.resume.open[0].id, ov1.resume.open[0].title], [t2.id, '整理目录引用与备份'], 'F8 resume.open[0] = t2 的 id/title')
  ok(typeof ov1.resume.open[0].next === 'string' && ov1.resume.open[0].next.length > 0, 'F9 resume 带 next')
  eq(ov1.resume.lastDigest, '工作台/meta/2026-12-24-第1次-试跑周报.md', 'F10 lastDigest 仍指向第 1 次周报（v12 测试后面才写 digest）')
  eq(ov1.v12.recalls, 10, 'F10b overview.v12.recalls = 10（与账本一致）')

  const f1 = await call('eff_find', { query: '蓝鲸验证词' })
  ok(f1.total >= 2, 'F11 eff_find 旧检索仍正常（未被改）')

  eq(JSON.stringify(snapshotDir(SRC)), SRC_BASELINE, 'F12 _fixture 源目录全程未被改（内容级快照对比）')

  /* ---------- H0. 先建 E-02..E-05（给信念/验证章节用） ---------- */
  const e2 = await call('eff_expect', { taskId: t2.id, action: 'Suspect 验证动作', expect: 'Suspect 预期会出现', check: '看 Suspect 是否出现' })
  const e3 = await call('eff_expect', { taskId: t2.id, action: 'Partial 验证动作', expect: 'Partial 预期部分出现', check: '看 Partial 是否部分出现' })
  const e4 = await call('eff_expect', { taskId: t2.id, action: 'Confirmed 验证动作', expect: 'Confirmed 预期会出现', check: '看 Confirmed 是否出现' })
  const e5 = await call('eff_expect', { taskId: t2.id, action: 'Unknown 验证动作', expect: 'Unknown 预期', check: '看 Unknown 是否出现' })
  ok([e2, e3, e4, e5].every((e, i) => e.id === `E-${DAY}-0${i + 2}`), 'H0 E-02..E-05 编号连续')
  eq(readFile('beliefs.md').includes('| id | 陈述 |'), true, 'H0b ensureWorkbench 已自动创建 beliefs.md（旧 fixture 无此文件）')

  /* ---------- H. 信念 B：新建 / 校验 / 列表 / 修订 / 警告 / 历史 ---------- */
  const bel0 = readFile('beliefs.md')
  const led0h = ledgerLines().length
  await throwsAsync(() => call('eff_believe', { scope: 'x', basis: 'H-01', confidence: '高' }), /需要 statement/, 'H1 新建缺 statement 报错')
  await throwsAsync(() => call('eff_believe', { statement: 's', basis: 'H-01', confidence: '高' }), /需要 scope/, 'H2 新建缺 scope 报错')
  await throwsAsync(() => call('eff_believe', { statement: 's', scope: 'x', confidence: '高' }), /需要 basis/, 'H3 新建缺 basis 报错')
  await throwsAsync(() => call('eff_believe', { statement: 's', scope: 'x', basis: 'H-01' }), /需要 confidence/, 'H4 新建缺 confidence 报错')
  await throwsAsync(() => call('eff_believe', { statement: 's', scope: 'x', basis: 'H-01', confidence: '超高' }), /confidence 只能是/, 'H5 confidence 非法报错')
  await throwsAsync(() => call('eff_believe', { statement: 's', scope: 'x', basis: 'H-01', confidence: '高', status: '不存在的状态' }), /status 只能是/, 'H6 status 非法报错')
  eq(readFile('beliefs.md'), bel0, 'H7 以上失败全部零变更（beliefs.md 没动）')
  eq(ledgerLines().length, led0h, 'H8 以上失败全部零变更（账本没动）')
  await throwsAsync(() => call('eff_beliefs', { id: 'B-99' }), /找不到信念 B-99/, 'H9 详情未知 id 报错')
  await throwsAsync(() => call('eff_beliefs', { status: '乱写' }), /status 只能是/, 'H10 列表非法 status 报错')

  const b1 = await call('eff_believe', { statement: '写文件类工具：任何会落盘的调用先校验再写', scope: '会落盘的工具；只读检索不适用', basis: 'H-01, C-001', confidence: '高' })
  eq([b1.id, b1.action], ['B-01', 'added'], 'H11 新建 B-01（action=added）')
  eq(b1.warnings, [], 'H12 B-01 依据引用都在（H-01 / C-001 存在）→ 无 warnings')
  ok(b1.changed.includes('statement') && b1.changed.includes('scope') && b1.changed.includes('basis'), 'H13 新建 changed 字段列表')
  ok(lossless(b1), 'H14 新建返回 JSON 无损')
  ok(readFile('beliefs.md').includes('| B-01 |') && readFile('beliefs.md').includes('先校验再写'), 'H15 B-01 已入表')
  eq(JSON.parse(ledgerLines().at(-1)).kind, 'belief_added', 'H16 记 1 行 belief_added 账')
  ok(lossless(await call('eff_beliefs', {})), 'H17 列表 JSON 无损')

  const b2 = await call('eff_believe', { statement: '无关引用也能记（测试用）', scope: 'x', basis: 'E-19990101-99, H-99', confidence: '中' })
  eq(b2.id, 'B-02', 'H18 新建 B-02')
  eq(b2.warnings.length, 2, 'H19 两个找不到的引用 → 2 条 warnings（不拦截写入）')
  ok(b2.warnings.every((w) => w.includes('找不到')), 'H20 warnings 文案说明找不到')

  const b3 = await call('eff_believe', { statement: 'Suspect 场景的判断：预期会成', scope: 'Suspect 测试场景', basis: `${e2.id}, H-01`, confidence: '中' })
  eq(b3.id, 'B-03', 'H21 新建 B-03（依据含 E-02，当前 pending → 无 warning）')
  eq(b3.warnings, [], 'H22 E-02 还是待验证 → B-03 暂无 warning')

  const b4 = await call('eff_believe', { statement: '待替代：旧判断', scope: 'x', basis: 'H-01', confidence: '低' })
  eq(b4.id, 'B-04', 'H23 新建 B-04')

  const l1 = await call('eff_beliefs', {})
  eq([l1.total, l1.counts.total, l1.counts.active], [4, 4, 4], 'H24 列表 4 条、全活跃')
  eq(l1.items.map((x) => x.id), ['B-01', 'B-02', 'B-03', 'B-04'], 'H25 列表按 id 顺序')
  eq(await call('eff_beliefs', { status: '待复核' }).then((x) => x.total), 0, 'H26 status 过滤（待复核 0）')
  eq(await call('eff_beliefs', { query: '校验' }).then((x) => x.total), 1, 'H27 query 过滤（校验 → 1）')
  eq(await call('eff_beliefs', { query: 'Suspect' }).then((x) => x.total), 1, 'H28 query 过滤（Suspect → 1）')
  const d1 = await call('eff_beliefs', { id: 'B-01' })
  ok(lossless(d1), 'H29 详情 JSON 无损')
  eq(d1.basisRefs.map((r) => [r.ref, r.exists]), [['H-01', true], ['C-001', true]], 'H30 详情 basisRefs 两项都存在')
  eq(d1.history.length, 1, 'H31 B-01 history 现 1 条（added）')
  eq(d1.history[0].kind, 'belief_added', 'H32 history[0] = added')
  eq(d1.warnings, [], 'H33 B-01 warnings 空')
  const d2 = await call('eff_beliefs', { id: 'B-02' })
  eq(d2.warnings.length, 2, 'H34 B-02 详情 warnings 2 条（引用找不到）')

  // 修订 B-01：改陈述 + 置信，必给 reason；旧版进账本
  await throwsAsync(() => call('eff_believe', { id: 'B-01', statement: '另一个说法' }), /必须给 reason/, 'H35 修订缺 reason 报错')
  await throwsAsync(() => call('eff_believe', { id: 'B-01', reason: '想改' }), /没有改动/, 'H36 修订但没改任何字段报错')
  await throwsAsync(() => call('eff_believe', { id: 'B-99', reason: 'x', statement: 'y' }), /找不到信念 B-99/, 'H37 修订未知 id 报错')
  const bel1 = readFile('beliefs.md')
  const led1 = ledgerLines().length
  const rv1 = await call('eff_believe', { id: 'B-01', statement: '写文件类工具：先校验再写（validate-before-write）', confidence: '中', reason: '把说法收紧；置信从高降为中' })
  eq([rv1.id, rv1.action], ['B-01', 'revised'], 'H38 修订 B-01')
  eq(rv1.changed.sort(), ['confidence', 'statement'], 'H39 changed = statement+confidence')
  eq(rv1.warnings, [], 'H40 修订后 warnings 仍空')
  ok(readFile('beliefs.md').includes('validate-before-write') && readFile('beliefs.md').includes('| B-01 |'), 'H41 B-01 新陈述已入表')
  eq(JSON.parse(ledgerLines().at(-1)).kind, 'belief_revised', 'H42 记 1 行 belief_revised 账')
  const rvled = JSON.parse(ledgerLines().at(-1))
  ok(rvled.summary.includes('B-01') && rvled.summary.includes('旧`') === false && rvled.summary.includes('原因：'), 'H43 修订账 summary 含 id + 原因')
  ok(rvled.summary.includes('写文件类工具：任何会落盘的调用先校验再写') || rvled.summary.includes('「'), 'H44 修订账记录旧陈述（旧版可回放）')
  const d1b = await call('eff_beliefs', { id: 'B-01' })
  eq(d1b.history.length, 2, 'H45 B-01 history 2 条（added + revised）')
  eq(d1b.history.map((h) => h.kind), ['belief_added', 'belief_revised'], 'H46 history 顺序 added→revised')
  ok(d1b.history[1].summary.includes('原因：'), 'H47 history 带修订原因')

  // 修订 B-02（只改状态 → 待复核）与 B-04（→ 已替代）
  const rv2 = await call('eff_believe', { id: 'B-02', status: '待复核', reason: '依据不足，待复核' })
  eq(rv2.changed, ['status'], 'H48 只改状态：changed=[status]')
  const rv4 = await call('eff_believe', { id: 'B-04', status: '已替代', reason: '被 B-01 替代' })
  eq(rv4.changed, ['status'], 'H49 B-04 → 已替代')
  const l2 = await call('eff_beliefs', {})
  eq(l2.counts, { total: 4, active: 2, review: 1, superseded: 1, falsified: 0 }, 'H50 计数：活跃2/待复核1/已替代1/已证伪0')
  eq(await call('eff_beliefs', { status: '待复核' }).then((x) => x.items.map((i) => i.id)), ['B-02'], 'H51 status=待复核 → B-02')
  eq(await call('eff_beliefs', { status: '已替代' }).then((x) => x.items.map((i) => i.id)), ['B-04'], 'H52 status=已替代 → B-04')
  eq(await call('eff_beliefs', { status: '活跃' }).then((x) => x.total), 2, 'H53 status=活跃 → 2 条')

  // 信念进入召回（kind=belief）
  const rb1 = await call('eff_recall', { query: '先校验再写' })
  ok(rb1.hits.some((h) => h.kind === 'belief' && h.id === 'B-01'), 'H54 召回命中信念 B-01（kind=belief）')
  ok(rb1.kinds.includes('belief'), 'H55 kinds 含 belief')
  const rb2 = await call('eff_recall', { query: '待替代 旧判断' })
  ok(rb2.hits.some((h) => h.id === 'B-04'), 'H56 召回能命中 B-04')

  /* ---------- I. 预期→suspects（eff_verify refuted/partial） ---------- */
  const led0i = ledgerLines().length
  const v2 = await call('eff_verify', { id: e2.id, actual: '没出现', verdict: 'refuted', evidence: 'x' })
  eq([v2.id, v2.verdict, v2.matched, v2.status], [e2.id, 'refuted', false, '已核验'], 'I1 refuted 核验返回')
  ok(v2.suspects && Array.isArray(v2.suspects.beliefs) && v2.suspects.beliefs.includes('B-03'), 'I2 refuted → suspects.beliefs 含 B-03（依据引用了 E-02）')
  ok(Array.isArray(v2.suspects.cases) && v2.suspects.cases.includes(c1.id), 'I3 suspects.cases 含同任务案例 c1')
  ok(Array.isArray(v2.suspects.heuristics), 'I4 suspects.heuristics 是数组')
  ok(String(v2.note).includes('suspects') && String(v2.note).includes('eff_believe'), 'I5 note 提示看 suspects / 修订')
  ok(lossless(v2), 'I6 返回 JSON 无损（suspects 是普通对象）')
  eq(ledgerLines().length, led0i + 1, 'I7 记 1 行 verification 账')

  const d3 = await call('eff_beliefs', { id: 'B-03' })
  ok(d3.warnings.some((w) => w.includes('已被证伪')), 'I8 E-02 被 refuted 后：B-03 详情 warnings 出现「已被证伪」')
  ok(d3.basisRefs.find((r) => r.ref === e2.id).verdict === 'refuted', 'I9 B-03 basisRefs 显示 E-02 verdict=refuted')

  // 新建引用已证伪 E 的信念 → warnings 立刻提示
  const b5 = await call('eff_believe', { statement: '引用已被证伪的预期的判断', scope: 'x', basis: `${e2.id}, H-01`, confidence: '低' })
  eq(b5.id, 'B-05', 'I10 新建 B-05')
  ok(b5.warnings.some((w) => w.includes('已被证伪')), 'I11 新建引用 refuted E → warnings 含「已被证伪」（不拦截）')

  const v3 = await call('eff_verify', { id: e3.id, actual: '只出现一部分', verdict: 'partial' })
  ok(v3.suspects && Array.isArray(v3.suspects.beliefs) && Array.isArray(v3.suspects.cases), 'I12 partial 也返回 suspects')
  ok(String(v3.note).includes('suspects'), 'I13 partial note 提示 suspects')
  const v4 = await call('eff_verify', { id: e4.id, actual: '出现了', verdict: 'confirmed' })
  eq([v4.verdict, v4.matched, v4.suspects === undefined], ['confirmed', true, true], 'I14 confirmed：matched=true 且无 suspects 字段')
  const v5 = await call('eff_verify', { id: e5.id, actual: '没看清', verdict: 'unknown' })
  eq([v5.verdict, v5.matched, v5.suspects === undefined], ['unknown', false, true], 'I15 unknown：不硬圆、无 suspects')

  await throwsAsync(() => call('eff_verify', { id: e2.id, actual: 'x', verdict: 'refuted' }), /不重复核验/, 'I16 已核验过的 E 不能重复核验')
  await throwsAsync(() => call('eff_verify', { id: e4.id, actual: 'x', verdict: 'refuted' }), /不重复核验/, 'I17 confirmed 之后也不能重复核验')
  await throwsAsync(() => call('eff_verify', { id: e2.id, actual: 'x', verdict: 'maybe' }), /verdict 只能是/, 'I18 非法 verdict 报错')
  await throwsAsync(() => call('eff_verify', { id: e2.id, actual: '', verdict: 'refuted' }), /需要 actual/, 'I19 缺 actual 报错')
  await throwsAsync(() => call('eff_verify', { id: 'E-19990101-01', actual: 'x', verdict: 'refuted' }), /找不到预期/, 'I20 未知 E 报错')
  await throwsAsync(() => call('eff_verify', { id: 'bad', actual: 'x', verdict: 'refuted' }), /形如 E-YYYYMMDD-NN/, 'I21 非法 id 报错')

  /* ---------- K. digest：经验与信念 + counts.beliefs + beliefChanges ---------- */
  const metaBefore = readDir('meta').length
  // v1.2.3：本周期新增按 ledger 动态算（跨日期不写死）
  const ledK = ledgerLines().map((l) => { try { return JSON.parse(l) } catch { return null } }).filter(Boolean)
  const inK = (e) => String(e.ts || '').slice(0, 10) === DAY_ISO
  const expNewC = ledK.filter((e) => e.kind === 'case_added' && inK(e)).length
  const expNewH = (() => {
    const first = new Map()
    for (const e of ledK) {
      if (e.kind !== 'heuristic_promoted' && e.kind !== 'heuristic_falsified') continue
      for (const id of String(e.summary || '').match(/H-\d+/g) || []) if (!first.has(id) || String(e.ts) < first.get(id)) first.set(id, String(e.ts))
    }
    return [...first.values()].filter((ts) => String(ts).slice(0, 10) === DAY_ISO).length
  })()
  const expTasks = new Set(ledK.filter((e) => e.kind === 'task_created' && inK(e)).map((e) => e.taskId)).size
  const dg = await call('eff_digest', { period: DAY_ISO, observation: 'v12 自测', next: '发版' })
  eq(dg.n, metaBefore + 1, 'K1 周报序号 = 原 meta 文件数 + 1（动态，不写死）')
  ok(fs.existsSync(path.join(WB, 'meta', `${DAY_ISO}-第${dg.n}次-试跑周报.md`)), 'K2 周报已写盘')
  const dgTxt = readFile(`meta/${DAY_ISO}-第${dg.n}次-试跑周报.md`)
  ok(dgTxt.includes('经验与信念（v1.2）'), 'K3 周报含「经验与信念（v1.2）」段')
  ok(dgTxt.includes('信念 5（活跃 3'), 'K4 周报列出信念总数与状态计数（5；活跃 3）')
  ok(dgTxt.includes('本周期新增 B 5') && dgTxt.includes('修订 3'), 'K5 本周期：新增 B 5（B-01..B-05）、修订 3')
  ok(dgTxt.includes(`新 H ${expNewH}（按新增 ID）`) && dgTxt.includes(`新 C ${expNewC}`), `K6 本周期：新 H ${expNewH}（按新增 ID，动态算）、新 C ${expNewC}（动态算）`)
  eq(dg.counts.beliefs, 5, 'K7 counts.beliefs = 5')
  eq(dg.beliefChanges, { added: 5, revised: 3, review: 1, newHeuristics: expNewH, newCases: expNewC }, 'K8 beliefChanges 结构化返回（新 H 按新增 ID）')
  eq(dg.newInPeriod.tasks, expTasks, `K9 本周期新增任务 = 当日 task_created 去重数（${expTasks}）`)
  ok(lossless(dg), 'K10 digest 返回 JSON 无损')

  const dg2 = await call('eff_digest', { period: '不知道' })
  eq(dg2.beliefChanges, null, 'K11 period 无法识别 → beliefChanges=null（不瞎算）')
  ok(readFile(`meta/${DAY_ISO}-第${dg2.n}次-试跑周报.md`).includes('经验与信念（v1.2）'), 'K12 无法识别周期时周报仍含信念段')
  const dg3 = await call('eff_digest', { period: '1999' })
  eq([dg3.beliefChanges.added, dg3.beliefChanges.revised, dg3.beliefChanges.newCases, dg3.beliefChanges.newHeuristics], [0, 0, 0, 0], 'K13 1999 周期：本周期新增 0（不把今天算进去）')

  /* ---------- J. 打分：状态加权（有效 > 待验）+ 阈值 ---------- */
  const hAdd = await call('eff_heuristic', { op: 'add', rule: '状态加权专词：先看状态再排序', source: 'v12 测试', status: '待验' })
  const rJ1 = await call('eff_recall', { query: '状态加权专词' })
  const h1 = rJ1.hits.find((h) => h.id === hAdd.id)
  ok(!!h1 && h1.score > 0, 'J1 新规则（待验）能被召回')
  await call('eff_heuristic', { op: 'update', id: hAdd.id, status: '有效', validation: '1 成 / 0 败' })
  const rJ2 = await call('eff_recall', { query: '状态加权专词' })
  const h2 = rJ2.hits.find((h) => h.id === hAdd.id)
  ok(!!h2 && h2.score > h1.score, 'J2 同一词：有效规则分数 > 待验规则（状态加权生效）')
  ok(rJ2.hits[0] && rJ2.hits[0].id === hAdd.id, 'J3 有效规则排第一')
  eq(h2.sameTask, false, 'J4 无 taskId 时 sameTask=false')

  /* ---------- L. 跨进程召回（新 node 进程只凭文件 → 证明跨会话/无进程内状态） ---------- */
  {
    const storeUrl = pathToFileURL(path.join(HERE, 'lib', 'store.js')).href
    const script =
      "const {recallExperience}=await import(process.env.T12_STORE);const r=recallExperience(process.env.T12_WB,{query:process.env.T12_Q},{log:false});process.stdout.write(JSON.stringify({n:r.hits.map(h=>h.id),k:r.hits.map(h=>h.kind)}))"
    const run = (q) =>
      JSON.parse(
        execFileSync(process.execPath, ['--input-type=module', '-e', script], {
          env: { ...process.env, T12_STORE: storeUrl, T12_WB: WB, T12_Q: q },
          encoding: 'utf8',
        }),
      )
    const x1 = run('先扫引用')
    ok(x1.n.includes('H-01') && x1.n.includes('C-001'), 'L1 新进程凭文件召回：先扫引用 → H-01 / C-001')
    const x2 = run('先校验再写')
    ok(x2.k.includes('belief') && x2.n.includes('B-01'), 'L2 新进程能召回信念 B-01（跨会话可读）')
    const x3 = run('蓝鲸验证词')
    ok(x3.n.includes(c1.id) && x3.n.includes(c2.id), 'L3 新进程能召回本轮新建案例（文件是唯一事实源）')
  }

  /* ---------- M. eff_find / overview.v12 ---------- */
  const f2 = await call('eff_find', { query: 'validate-before-write' })
  ok(f2.matches.some((m) => m.file === '工作台/beliefs.md'), 'M1 eff_find 能搜到 beliefs.md 里的信念')
  const f3 = await call('eff_find', { query: 'Suspect 场景的判断', scope: 'beliefs' })
  ok(f3.matches.length >= 1 && f3.matches.every((m) => m.file === '工作台/beliefs.md'), 'M2 scope=beliefs 只在 beliefs.md 搜')
  const f4 = await call('eff_find', { scope: 'beliefs' })
  ok(Array.isArray(f4.beliefs) && f4.beliefs.length === 5, 'M3 eff_find 索引含 beliefs（5 条）')
  await throwsAsync(() => call('eff_find', { scope: 'nope', query: 'x' }), /scope 只能是/, 'M4 非法 scope 报错')
  const ov2 = await call('eff')
  ok(lossless(ov2), 'M5 总览 JSON 无损')
  eq(ov2.v12.beliefs, { total: 5, active: 3, review: 1, superseded: 1, falsified: 0 }, 'M6 v12.beliefs 计数')
  eq(ov2.v12.revisions, 3, 'M7 v12.revisions = 3')
  const recCount = ledgerLines().filter((l) => { try { return JSON.parse(l).kind === 'recall' } catch { return false } }).length
  eq(ov2.v12.recalls, recCount, 'M8 v12.recalls = 账本 recall 行数')
  eq(ov2.resume.lastDigest, `工作台/meta/${DAY_ISO}-第${dg3.n}次-试跑周报.md`, 'M9 lastDigest = 最新一份周报（数字排序：第 4 次 > 第 3 次）')
  ok(ov2.v12.lastDigest === ov2.resume.lastDigest, 'M10 v12.lastDigest 与 resume 一致')
  ok(ov2.v12.openNext.some((x) => x.id === t2.id && x.next.length > 0), 'M11 v12.openNext 含 t2 的 next')

  /* ---------- G. v1.2.1 纠错回归（只读 / 周报数字排序 / 新在前按数字 / 形状一致 / 自动召回边界） ---------- */
  // G1 召回只读：干净副本（无 observations/expectations）；eff_recall 后不建目录（v1.2 只追加 1 行 recall 账）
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
    eq(fs.readFileSync(path.join(WB2, 'ledger.jsonl'), 'utf8').split(/\r?\n/).filter(Boolean).length, 9, 'G1d 干净副本：只追加 1 行 recall 账（8→9）')
  }
  // G2 周报排序按「第N次」的数字：第10次 不能排到第2次前（否则 lastDigest 取错）
  {
    for (let i = 2; i <= 10; i++) fs.writeFileSync(path.join(WB, 'meta', `${DAY_ISO}-第${i}次-试跑周报.md`), `# 第${i}次\n`)
    const o2 = await call('eff')
    eq(o2.resume.lastDigest, `工作台/meta/${DAY_ISO}-第10次-试跑周报.md`, 'G2a lastDigest=第10次（数字排序，不被第2次..第9次截胡）')
    fs.writeFileSync(path.join(WB, 'meta', `${NEXT_ISO}-第1次-试跑周报.md`), '# 次日晚\n')
    const o3 = await call('eff')
    eq(o3.resume.lastDigest, `工作台/meta/${NEXT_ISO}-第1次-试跑周报.md`, 'G2b 跨天：日期优先 → lastDigest 取次日第1次')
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

  /* ---------- N. 兼容 / 只读 / 最终不变量 ---------- */
  {
    const WB3 = path.join(tmp, '工作台3')
    fs.cpSync(SRC, WB3, { recursive: true })
    const tools3 = {}
    plugin.apply({ effect(fn) { fn() }, tools: { register(d) { tools3[d.name] = d; return () => {} } } }, { workbench: WB3 })
    const call3 = (name, args) => tools3[name].execute(args ?? {}, { agent: { id: 'v12-3' } })
    eq(await call3('eff_beliefs', {}).then((x) => x.total), 0, 'N1 旧工作台（无 beliefs.md）列表 → 0 条（不报错）')
    ok(!fs.existsSync(path.join(WB3, 'beliefs.md')), 'N2 只读：eff_beliefs 不创建 beliefs.md')
    await throwsAsync(() => call3('eff_beliefs', { id: 'B-01' }), /找不到信念/, 'N3 旧工作台详情未知 id 报错')
  }
  ok(!fs.existsSync(path.join(SRC, 'beliefs.md')), 'N4 _fixture 原无 beliefs.md（旧基线兼容由 ensureWorkbench 自动补）')
  ok(fs.existsSync(path.join(WB, 'beliefs.md')), 'N5 主测试工作台已有 beliefs.md')
  eq(readFile(`tasks/${t1File}`), t1Text0, 'N6 旧任务卡全程未被改')
  eq(readFile('heuristics.md').includes('状态加权专词') && heurText0 !== readFile('heuristics.md'), true, 'N7 只有 J 节加了 1 条规则（H-11 状态加权专词）')
  eq(JSON.stringify(snapshotDir(SRC)), SRC_BASELINE, 'N8 最终：_fixture 源目录仍未改（内容级快照）')
  const finalLedger = ledgerLines()
  ok(finalLedger.every((l) => { try { JSON.parse(l); return true } catch { return false } }), 'N9 账本每行都是合法 JSON')
  ok(finalLedger.slice(0, ledger0.length).every((l, i) => l === ledger0[i]), 'N10 账本旧行最终仍一字未动（只追加）')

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
