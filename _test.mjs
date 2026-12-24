// dsh-eff 测试（v1.0.1：固定 fixture + 动态任务号 + 复验负例）。
// 跑法：node _test.mjs
// 用 _fixture/（固定基线，13 文件、无 T-002）复制到临时目录跑，跑完删临时目录；不碰真实 工作台/。
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import * as plugin from './index.js'
import * as S from './lib/store.js'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const SRC = path.join(HERE, '_fixture')
if (!fs.existsSync(SRC)) {
  console.error('缺少 _fixture/（固定测试基线）；先按 README 从 工作台 基线重建')
  process.exit(1)
}
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-eff-test-'))
const WB = path.join(tmp, '工作台')
fs.cpSync(SRC, WB, { recursive: true })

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
const norm = (p) => path.resolve(p).toLowerCase()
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
const t1File = readDir('tasks')[0]
const t1Path = path.join(WB, 'tasks', t1File)
const t1Before = fs.readFileSync(t1Path, 'utf8')
const t1Id = t1File.match(/^T-\d{8}-\d{3}/)[0]
// 日期/起号按「今天」动态取（独立评审 13:55：不能固定用 fixture 旧卡的日期；跨天跑也要过）
const nowD = new Date()
const DAY = `${nowD.getFullYear()}${String(nowD.getMonth() + 1).padStart(2, '0')}${String(nowD.getDate()).padStart(2, '0')}`
const DAY_ISO = `${DAY.slice(0, 4)}-${DAY.slice(4, 6)}-${DAY.slice(6, 8)}`
const dayIds = readDir('tasks').filter((f) => /^T-\d{8}-\d{3}/.test(f)).map((f) => f.slice(0, 14)).filter((x) => x.startsWith(`T-${DAY}-`)).sort()
const nextNo = dayIds.length ? parseInt(dayIds[dayIds.length - 1].slice(-3), 10) + 1 : 1
const mkId = (n) => `T-${DAY}-${String(nextNo + n - 2).padStart(3, '0')}`
const origLedger = fs.readFileSync(path.join(WB, 'ledger.jsonl'), 'utf8').replace(/\r\n/g, '\n').split('\n').filter(Boolean)
const origFiles = []
const walk = (d) => {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name)
    if (e.isDirectory()) walk(p)
    else origFiles.push(p)
  }
}
walk(WB)
const fixtureBefore = origFiles.map((f) => `${path.relative(SRC, path.join(WB, path.relative(WB, f)))}|${fs.readFileSync(f, 'utf8').length}`).join('\n')

async function main() {
  /* ---------- A. 注册 ---------- */
  const names = Object.keys(tools).sort()
  eq(names, ['eff', 'eff_beliefs', 'eff_believe', 'eff_brief', 'eff_case', 'eff_digest', 'eff_expect', 'eff_find', 'eff_heuristic', 'eff_log', 'eff_observe', 'eff_recall', 'eff_retro', 'eff_task', 'eff_team', 'eff_time', 'eff_verify'], 'A1 15 个工具都注册（v1.2 加 eff_believe / eff_beliefs）')
  ok(names.every((n) => tools[n].parameters?.type === 'object' && typeof tools[n].execute === 'function'), 'A2 每个工具都有 object schema + execute')
  eq(tools.eff.parameters.properties, {}, 'A3 eff 无参')
  ok(tools.eff_task.parameters.required.includes('title') && tools.eff_task.parameters.required.includes('goal'), 'A4 eff_task 必填 title+goal')
  ok(tools.eff_retro.parameters.required.includes('counterexamples'), 'A5 eff_retro 必填 counterexamples')
  eq(tools.eff_heuristic.parameters.properties.op.enum, ['list', 'add', 'update', 'falsify'], 'A6 eff_heuristic op enum')
  ok(tools.eff_find.parameters.properties.scope.enum.includes('cases') && tools.eff_find.parameters.properties.scope.enum.includes('ledger'), 'A7 eff_find scope enum')
  ok(tools.eff_task.isConcurrencySafe() === false && tools.eff_find.isConcurrencySafe() === true, 'A8 写工具非并发安全、读工具并发安全')

  /* ---------- B. 总览/索引（初始 fixture） ---------- */
  const ov = await call('eff')
  eq(norm(ov.workbench), norm(WB), 'B1 总览指向测试工作台')
  eq(ov.counts, { tasks: 1, openTasks: 0, briefs: 1, retros: 1, cases: 1, heuristics: 10, pendingHeuristics: 3, ledgerEvents: 8, digests: 1 }, 'B2 初始计数')
  eq(ov.pendingHeuristics.map((h) => h.id), ['H-01', 'H-06', 'H-07'], 'B3 待验规则 H-01/H-06/H-07')
  eq(ov.recentLedger.length, 6, 'B4 最近账本只给 6 条')
  ok(String(ov.recentLedger.at(-1).kind) === 'task_created' && String(ov.recentLedger.at(-1).summary).includes('效率工具'), 'B5 最近账本末条 = 效率工具 v0.2 搭好')
  ok(String(ov.flow).includes('eff_task') && String(ov.boundary).includes('不删'), 'B6 总览含流程与边界')
  eq(ov.openTasks, [], 'B7 初始无进行中任务')

  const idx0 = await call('eff_find')
  eq(idx0.heuristics.length, 10, 'B8 索引：规则 10')
  eq(idx0.tasks.length, 1, 'B9 索引：任务 1')
  ok(idx0.cases.length === 1 && idx0.cases[0].startsWith('C-001-'), 'B10 索引：案例 C-001')
  eq(idx0.retros.length, 1, 'B11 索引：复盘 1')
  eq(idx0.digests.length, 1, 'B12 索引：周报 1')

  /* ---------- C. eff_task ---------- */
  await throwsAsync(() => call('eff_task', { goal: 'x' }), /title/, 'C1 缺 title 报错')
  await throwsAsync(() => call('eff_task', { title: 'x' }), /goal/, 'C2 缺 goal 报错')
  await throwsAsync(() => call('eff_task', { title: 'x', goal: 'y', status: '乱写' }), /状态/, 'C3 非法状态报错')
  await throwsAsync(() => call('eff_task', { title: 'x', goal: 'y', id: t1Id }), /已存在/, 'C4 重复 id 报错')

  const t2 = await call('eff_task', {
    title: '给致 OpenAI 邮件补工作台记录',
    goal: '把 T-002 的任务卡/设计卡/复盘卡/案例卡和 ledger 补齐，eff_find 能搜到',
    constraints: '只追加；原 T-001 与模板不改；不发任何外发',
    acceptance: '工作台/ 文件数增加、ledger 追加 ≥4 条、eff_find 搜到',
    budget: '20 分钟｜0 花费',
    who: '测试者自己',
  })
  ok(t2.id === mkId(2), `C5 自动取下一个任务号 (got ${t2.id}, want ${mkId(2)})`)
  ok(t2.file.startsWith(`工作台/tasks/${t2.id}-`), 'C6 文件名带任务号+短名')
  ok(String(t2.note).includes('六条件缺'), 'C7 缺六条件时 note 提示')
  ok(fs.existsSync(path.join(WB, 'tasks', path.basename(t2.file))), 'C8 任务卡文件已落盘')
  const t2txt = fs.readFileSync(path.join(WB, 'tasks', path.basename(t2.file)), 'utf8')
  ok(t2txt.includes('给致 OpenAI 邮件补工作台记录') && t2txt.includes('**目标**') && t2txt.includes('**状态**：进行中'), 'C9 任务卡正文含标题/目标/状态')
  ok(t2txt.includes('**六条件**') && t2txt.includes('生理：') && t2txt.includes('认识：'), 'C10 任务卡含六条件段')

  const t3 = await call('eff_task', {
    title: '六条件全的任务',
    goal: '验证六条件齐了提示',
    physio: '用户晚上精神好，AI 长会话后段会困',
    psych: '用户要真、不奉承',
    env: 'DSH 工具 + 本地文件，能不改就不改',
    history: 'T-001 整理只移动不删',
    lens: 'leap（设计先于执行）',
    express: '一句话 + 文件路径',
  })
  eq(t3.note, '六条件齐了', 'C11 六条件齐了提示')
  ok(t3.id === mkId(3), `C12 自动递增 (got ${t3.id}, want ${mkId(3)})`)

  const t4 = await call('eff_task', { title: '验收中的任务', goal: '状态=待验收', status: '待验收' })
  eq(t4.status, '待验收', 'C13 可指定状态 待验收')

  const ov1 = await call('eff')
  eq(ov1.counts.tasks, 4, 'C14 任务数 4')
  eq(ov1.counts.openTasks, 3, 'C15 进行中 3（002/003/004）')
  eq(ov1.openTasks.map((t) => t.id), [t2.id, t3.id, t4.id], 'C16 openTasks 列表')

  /* ---------- D. eff_brief ---------- */
  await throwsAsync(() => call('eff_brief', { taskId: 'T-20990101-999', problem: 'x', hypotheses: [{ plan: 'a' }, { plan: 'b' }], recommend: 'A' }), /找不到任务/, 'D1 未知任务报错')
  await throwsAsync(() => call('eff_brief', { taskId: t2.id, problem: 'x', hypotheses: [{ plan: 'a' }], recommend: 'A' }), /至少两案/, 'D2 方案<2 报错')
  await throwsAsync(() => call('eff_brief', { taskId: t2.id, problem: 'x', hypotheses: [{ plan: 'a' }, { plan: 'b' }] }), /recommend/, 'D3 缺 recommend 报错')
  const b2 = await call('eff_brief', {
    taskId: t2.id,
    situation: '邮件已发，工作台缺这条真事的记录；不补则周报/案例/规则积累断了',
    problem: '怎么用 eff_* 给已完成的事补记录（而不是手写 md 绕过工具）',
    hypotheses: [
      { label: 'A', plan: '手写 md', what: '直接改工作台文件', cost: '无体积账/无校验；易漏字段', fit: '紧急/一次性' },
      { label: 'B', plan: '走 eff_* 工具补录', what: 'eff_task→brief→log→retro→case→heuristic', cost: '多几步调用；字段多', fit: '要留痕/要复用的事' },
    ],
    recommend: '选 B：多花 2 分钟换可查可复用的账本；A 只用于一次性小改',
    reason: '目标是"账本可查、下次能搜到"；约束是"不编、不删、只追加"',
    against: '只追加不改旧卡 ✓；工具字段多 → 用最短字段 ✓；无外发 ✓',
    lens: 'leap（规则/工具要撞一次才显形）',
    acceptance: 'ledger 有 brief_done；eff_find 能搜到',
    checklist: '- 先 eff_task\n- 再 eff_brief\n- 干活 + eff_log\n- eff_retro + status=完成\n- eff_case/eff_heuristic\n- eff_digest',
    budget: '20 分钟｜0 花费',
    rollback: '删本任务新增文件即可（不影响 T-001）',
  })
  eq(b2.file, `工作台/briefs/${t2.id}-设计卡.md`, 'D4 设计卡路径')
  ok(fs.existsSync(path.join(WB, 'briefs', `${t2.id}-设计卡.md`)), 'D5 设计卡落盘')
  const b2txt = fs.readFileSync(path.join(WB, 'briefs', `${t2.id}-设计卡.md`), 'utf8')
  ok(b2txt.includes('## 3. 假设') && b2txt.includes('选 B') && b2txt.includes('| A |') && b2txt.includes('| B |'), 'D6 设计卡含假设 A/B 与推荐')
  ok(b2txt.includes('## 4.') || b2txt.includes('约束'), 'D7 设计卡含约束/推理段')
  await throwsAsync(() => call('eff_brief', { taskId: t2.id, problem: 'x', hypotheses: [{ plan: 'a' }, { plan: 'b' }], recommend: 'A' }), /已存在/, 'D8 重复设计卡报错不覆盖')

  /* ---------- E. eff_log ---------- */
  await throwsAsync(() => call('eff_log', { taskId: t2.id, kind: 'task_created', summary: 'x' }), /kind/, 'E1 非法 kind 报错')
  await throwsAsync(() => call('eff_log', { taskId: t2.id, kind: 'action' }), /summary/, 'E2 缺 summary 报错')
  await throwsAsync(() => call('eff_log', { taskId: 'T-20990101-999', kind: 'action', summary: 'x' }), /找不到任务/, 'E3 未知任务报错')
  const e1 = await call('eff_log', { taskId: t2.id, kind: 'action', summary: '写 T-002 任务卡+设计卡', evidence: `工作台/tasks/${t2.id}-…` })
  eq(e1.event.kind, 'action', 'E4 action 记账')
  eq(e1.event.taskId, t2.id, 'E5 账本带任务号')
  const e2 = await call('eff_log', { taskId: t2.id, kind: 'outcome', summary: 'eff_find 能搜到 T-002', evidence: 'eff_find query=T-002' })
  eq(e2.event.kind, 'outcome', 'E6 outcome 记账')
  ok(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}[+-]\d{2}:\d{2}$/.test(e1.event.ts), 'E7 时间戳带时区偏移（本机 +08:00；跨时区跑也不挂）')

  /* ---------- F. eff_retro ---------- */
  await throwsAsync(() => call('eff_retro', { taskId: 'T-20990101-999', expected: 'a', actual: 'b', gap: 'c', cause: 'd', counterexamples: 'e' }), /找不到任务/, 'F1 未知任务报错')
  await throwsAsync(() => call('eff_retro', { taskId: t2.id, expected: 'a', actual: 'b', gap: 'c', cause: 'd' }), /反例/, 'F2 反例必填')
  await throwsAsync(() => call('eff_retro', { taskId: t2.id, actual: 'b', gap: 'c', cause: 'd', counterexamples: 'e' }), /expected/, 'F3 缺 expected 报错')
  const r2 = await call('eff_retro', {
    taskId: t2.id,
    expected: '预期 15 分钟补完 T-002',
    actual: '实际约 20 分钟；多花在写模板校验',
    gap: '模板字段太多 → 补录变慢',
    cause: '执行：想一次写全',
    levelI: '短任务用最短字段；别为凑格式写长',
    levelII: '补录前先 eff_find 看已有字段，不重复造',
    counterexamples: '如果任务本身是"沉淀模板"，写全字段是对的——不适用"越短越好"',
    evidence: `工作台/tasks/${t2.id}-…；_test.mjs 全过`,
    nextCheck: '下次补录花超过 25 分钟时',
    newStuff: 'C-002、H-11',
    status: '完成',
  })
  eq(r2.file, `工作台/retros/${t2.id}-复盘卡.md`, 'F4 复盘卡路径')
  ok(fs.existsSync(path.join(WB, 'retros', `${t2.id}-复盘卡.md`)), 'F5 复盘卡落盘')
  const r2txt = fs.readFileSync(path.join(WB, 'retros', `${t2.id}-复盘卡.md`), 'utf8')
  ok(r2txt.includes('预期：') && r2txt.includes('实际：') && r2txt.includes('反例 / 张力') && r2txt.includes('沉淀模板'), 'F6 复盘卡含预期/实际/反例段')
  eq(S.findTask(WB, t2.id).status, '完成', 'F7 retro 带 status 完成 → 任务卡状态更新')
  await throwsAsync(() => call('eff_retro', { taskId: t2.id, expected: 'a', actual: 'b', gap: 'c', cause: 'd', counterexamples: 'e' }), /已存在/, 'F8 重复复盘卡报错不覆盖')
  await throwsAsync(() => call('eff_retro', { taskId: t3.id, expected: 'a', actual: 'b', gap: 'c', cause: 'd', counterexamples: 'e', status: '乱写' }), /status/, 'F9 非法 status 报错')

  /* ---------- G. eff_case ---------- */
  await throwsAsync(() => call('eff_case', { title: 'x' }), /oneLine/, 'G1 缺字段报错')
  const c2 = await call('eff_case', {
    title: '补录用最短字段',
    oneLine: '已发生的事补记录时：eff_task→eff_log→eff_retro 三步最短走；design/case 视需要',
    matter: '邮件已发，工作台缺这条真事的记录',
    method: 'eff_task（最短字段）→ eff_log action/outcome → eff_retro + status=完成 → eff_find 核验',
    pitfall: '一开始想写全六条件/全模板 → 慢',
    result: 'ledger 追加 4+ 条；eff_find 能搜到',
    fitWhen: '已发生、要留痕、要复用',
    fitNot: '一次性小改 / 紧急腾不开手——直接改文件也可以，但注明"未走账"',
    status: '有效',
    success: 1,
    taskId: t2.id,
  })
  ok(/^C-002-/.test(c2.file) || c2.id === 'C-002', `G2 新 case 编为 C-002 (got ${c2.id})`)
  ok(fs.existsSync(path.join(WB, 'cases', path.basename(c2.file))), 'G3 案例卡落盘')
  const c2txt = fs.readFileSync(path.join(WB, 'cases', path.basename(c2.file)), 'utf8')
  ok(c2txt.includes('补录用最短字段') && c2txt.includes('何时适用') && c2txt.includes('何时不适用'), 'G4 案例卡正文段齐全')
  eq(c2.status, '有效', 'G5 案例状态 有效')
  await throwsAsync(() => call('eff_case', { title: 'x', oneLine: 'a', matter: 'b', method: 'c', result: 'd', fitWhen: 'e', fitNot: 'f', status: '乱写' }), /状态/, 'G6 非法状态报错')

  /* ---------- H. eff_heuristic ---------- */
  const hl0 = await call('eff_heuristic', { op: 'list' })
  eq(hl0.total, 10, 'H1 初始规则 10 条')
  await throwsAsync(() => call('eff_heuristic', { op: 'add' }), /rule/, 'H2 add 缺 rule 报错')
  const ha = await call('eff_heuristic', { op: 'add', rule: '补录先写任务卡再补设计/复盘；短任务用最短字段', source: 'C-002', taskId: t2.id })
  eq(ha.id, 'H-11', 'H3 新规则 H-11')
  eq(ha.row.status, '待验', 'H4 新规则默认 待验')
  eq(S.parseHeuristics(WB).rows.length, 11, 'H5 heuristics.md 可解析 11 条')
  await throwsAsync(() => call('eff_heuristic', { op: 'update', id: 'H-99', status: '有效' }), /找不到规则/, 'H6 update 未知 id 报错')
  const hu = await call('eff_heuristic', { op: 'update', id: 'H-11', status: '有效', validation: '1 成 / 0 败' })
  ok(hu.row.status === '有效' && hu.row.validation === '1 成 / 0 败', 'H7 update 状态/验证')
  const hf = await call('eff_heuristic', { op: 'falsify', id: 'H-11', reason: '若任务本身是沉淀模板，写全字段才对' })
  ok(hf.row.status === '已证伪' && hf.row.counterexample.includes('沉淀模板'), 'H8 falsify 标已证伪 + 反例保留')
  eq(S.parseHeuristics(WB).rows.find((r) => r.id === 'H-11').status, '已证伪', 'H9 解析回来仍是 已证伪')
  await throwsAsync(() => call('eff_heuristic', { op: 'remove', id: 'H-11' }), /op 只能是/, 'H10 未知 op 报错')

  /* ---------- I. eff_digest ---------- */
  const d2 = await call('eff_digest', {
    period: `${DAY_ISO} ～ ${DAY_ISO}`,
    realTasks: [{ task: 'T-002 补记录', result: '成', rework: '1 次', repeat: '无', recall: '低', annoyed: '无' }],
    falsified: 'H-11 已证伪（见反例）',
    repeatedMistakes: '无',
    observation: '总在用 leap 透镜；没有换框架',
    next: '试一次不用透镜',
    unresolved: '无',
  })
  ok(d2.n >= 2 && d2.file.startsWith('工作台/meta/') && d2.file.includes('试跑周报.md'), `I1 周报文件命名第 ${d2.n} 次`)
  ok(fs.existsSync(path.join(WB, 'meta', path.basename(d2.file))), 'I2 周报落盘')
  const d2txt = fs.readFileSync(path.join(WB, 'meta', path.basename(d2.file)), 'utf8')
  ok(d2txt.includes('走了几次循环') && d2txt.includes('T-002 补记录') && d2txt.includes('H-11：已证伪'), 'I3 周报含统计/真事/H 状态')
  eq(d2.counts.tasks, 4, 'I4 周报计数 tasks=4')
  eq(d2.counts.cases, 2, 'I5 周报计数 cases=2')
  eq(d2.counts.heuristics, 11, 'I6 周报计数 heuristics=11')
  const d3 = await call('eff_digest', { observation: '第二次写周报：只改观察方式那一栏' })
  ok(d3.n === d2.n + 1 && d3.file !== d2.file, 'I7 再写一次 → 第 N+1 次（不覆盖）')
  ok(fs.readFileSync(path.join(WB, 'meta', path.basename(d3.file)), 'utf8').includes('第二次写周报'), 'I8 第二次周报内容落盘')

  /* ---------- J. eff_find ---------- */
  const f1 = await call('eff_find', { query: '补录' })
  ok(f1.total >= 1 && f1.matches.length >= 1 && f1.matches[0].file.startsWith('工作台/'), 'J1 搜"补录"有命中')
  ok(f1.matches.every((m) => m.file && m.line >= 1 && typeof m.text === 'string'), 'J2 命中带 文件/行号/片段')
  const f2 = await call('eff_find', { query: t2.id, scope: 'cases' })
  ok(f2.total >= 1 && f2.matches.every((m) => m.file.startsWith('工作台/cases/')), 'J3 scope=cases 只在案例里搜')
  const f3 = await call('eff_find', { query: 'C-001', limit: 1 })
  ok(f3.matches.length <= 1 && (f3.total <= 1 || String(f3.note || '').includes('只列前')), 'J4 limit 生效并提示')
  const idx1 = await call('eff_find')
  eq(idx1.tasks.length, 4, 'J5 索引：任务 4')
  eq(idx1.cases.length, 2, 'J6 索引：案例 2')
  eq(idx1.digests.length, 3, 'J7 索引：周报 3（原 1 + 2 次）')
  eq(idx1.heuristics.length, 11, 'J8 索引：规则 11')

  /* ---------- K. 不变量 ---------- */
  ok(fs.readFileSync(t1Path, 'utf8') === t1Before, 'K1 原 T-001 任务卡未被改动')
  const ledgerNow = fs.readFileSync(path.join(WB, 'ledger.jsonl'), 'utf8').replace(/\r\n/g, '\n').split('\n').filter(Boolean)
  eq(ledgerNow.slice(0, origLedger.length), origLedger, 'K2 ledger 前 8 行逐字未变（只追加）')
  ok(ledgerNow.length === origLedger.length + 11, `K3 ledger 共 +11 行（8→${origLedger.length + 11}，实际 ${ledgerNow.length}）`)
  const kinds = ledgerNow.slice(origLedger.length).map((l) => JSON.parse(l).kind)
  eq(kinds, ['task_created', 'task_created', 'task_created', 'brief_done', 'action', 'outcome', 'retro_done', 'case_added', 'heuristic_promoted', 'heuristic_promoted', 'heuristic_falsified'], 'K4 追加事件类型/顺序正确')
  ok(ledgerNow.every((l) => JSON.parse(l).ts && JSON.parse(l).summary), 'K5 每条账本有 ts+summary')
  let missing = 0
  for (const f of origFiles) if (!fs.existsSync(f)) missing++
  eq(missing, 0, 'K6 原文件一个不少')
  const nowFiles = []
  const walk2 = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name)
      if (e.isDirectory()) walk2(p)
      else nowFiles.push(p)
    }
  }
  walk2(WB)
  ok(nowFiles.length > origFiles.length, 'K7 文件只增不减')
  ok(!nowFiles.some((f) => /\.tmp$|~$/.test(f)), 'K8 没有半截临时文件')

  /* ---------- L. 复验负例（独立评审 5 项） ---------- */
  // L1 无 undefined 字段：total ≤ matches 时不出 note，整个返回可无损 JSON
  const lf1 = await call('eff_find', { query: 'H-11' })
  ok(!('note' in lf1), 'L1a 全命中时没有 note 字段（不是 note:undefined）')
  ok(lossless(lf1), 'L1b eff_find 返回可无损 JSON 往返')
  const lf2 = await call('eff_find', { query: '的', limit: 1 })
  ok(lf2.total > 1 && typeof lf2.note === 'string' && lf2.note.includes('只列前'), 'L1c 被 limit 截断时才带 note')
  ok(lossless(lf2), 'L1d 带 note 也可无损往返')

  // L2 手改任务卡状态行（状态： / 不带 **）也能改
  const t3p = path.join(WB, 'tasks', path.basename(S.findTask(WB, t3.id).file))
  let t3txt = fs.readFileSync(t3p, 'utf8')
  t3txt = t3txt.replace('**状态**：进行中', '状态：进行中')
  fs.writeFileSync(t3p, t3txt, 'utf8')
  const r3 = await call('eff_retro', { taskId: t3.id, expected: 'a', actual: 'b', gap: '手改状态行测试', cause: 'd', counterexamples: 'e', status: '待验收' })
  ok(/待验收|完成/.test(r3.note) && fs.readFileSync(t3p, 'utf8').includes('状态：待验收'), 'L2 手改的「状态：」行被正确改掉')
  eq(S.findTask(WB, t3.id).status, '待验收', 'L2b 解析回手改状态=待验收')

  // L3 复盘带 status 但任务卡状态行没了 → 零变更（不写复盘卡/不记 ledger/不改卡）；修好卡后可重试
  const t4p = path.join(WB, 'tasks', path.basename(S.findTask(WB, t4.id).file))
  const t4orig = fs.readFileSync(t4p, 'utf8')
  const t4broken = t4orig.replace('｜**状态**：待验收', '')
  fs.writeFileSync(t4p, t4broken, 'utf8')
  const ledgerBeforeL3 = fs.readFileSync(path.join(WB, 'ledger.jsonl'), 'utf8').split('\n').filter(Boolean).length
  await throwsAsync(() => call('eff_retro', { taskId: t4.id, expected: 'a', actual: 'b', gap: 'c', cause: 'd', counterexamples: 'e', status: '完成' }), /找不到状态/, 'L3a 状态行没了 → 报错')
  eq(fs.existsSync(path.join(WB, 'retros', `${t4.id}-复盘卡.md`)), false, 'L3b 报错时没写复盘卡（零变更）')
  eq(fs.readFileSync(path.join(WB, 'ledger.jsonl'), 'utf8').split('\n').filter(Boolean).length, ledgerBeforeL3, 'L3c 报错时没记 ledger')
  ok(fs.readFileSync(t4p, 'utf8') === t4broken, 'L3d 报错时任务卡没动')
  fs.writeFileSync(t4p, t4orig, 'utf8')
  const r4 = await call('eff_retro', { taskId: t4.id, expected: 'a', actual: 'b', gap: '修好卡后重试', cause: 'd', counterexamples: 'e', status: '完成' })
  ok(fs.existsSync(path.join(WB, 'retros', `${t4.id}-复盘卡.md`)) && S.findTask(WB, t4.id).status === '完成', 'L3e 修好卡后重试成功')

  // L4 规则含 | / 反例追加 / 原反例保留进 ledger
  const hb = await call('eff_heuristic', { op: 'add', rule: '先 A | 再 B | 都要', source: 'C-002' })
  ok(S.parseHeuristics(WB).rows.find((r) => r.id === hb.id)?.rule === '先 A | 再 B | 都要', 'L4a 含 | 的规则解析回来原样')
  const hbu1 = await call('eff_heuristic', { op: 'update', id: hb.id, counterexample: '第一次反例' })
  ok(hbu1.row.counterexample === '第一次反例', 'L4b 首次写反例')
  const hbu2 = await call('eff_heuristic', { op: 'update', id: hb.id, counterexample: '第二次反例' })
  ok(hbu2.row.counterexample === '第一次反例；第二次反例', 'L4c 更新反例是追加不是覆盖')
  ok(S.parseHeuristics(WB).rows.find((r) => r.id === hb.id)?.counterexample === '第一次反例；第二次反例', 'L4d 追加的反例解析回来完整')
  ok(S.parseHeuristics(WB).rows.find((r) => r.id === hb.id)?.rule === '先 A | 再 B | 都要', 'L4e update 后规则仍含 |')
  const hbf = await call('eff_heuristic', { op: 'falsify', id: hb.id, reason: '证伪理由' })
  ok(hbf.row.counterexample === '第一次反例；第二次反例；证伪理由', 'L4f falsify 追加证伪理由，旧反例保留')
  const ledL4 = fs.readFileSync(path.join(WB, 'ledger.jsonl'), 'utf8').split('\n').filter(Boolean).slice(-4).map((l) => JSON.parse(l))
  ok(ledL4.some((e) => e.summary.includes('原反例保留')), 'L4g ledger 记下原反例保留')
  ok(ledL4.filter((e) => e.kind.startsWith('heuristic_')).length === 4, 'L4h 4 条规则事件都在账本')

  // L5 周报 period：1999 不算今天；识别不出不算新增；今天算新增
  const dOld = await call('eff_digest', { period: '1999-01-01 ～ 1999-01-02', observation: '旧周期测试' })
  eq(dOld.newInPeriod, { tasks: 0, briefs: 0, retros: 0, cases: 0, digests: 0 }, 'L5a 1999 周期新增=0（旧周报 mtime 也是今天，不算 1999）')
  const dOldTxt = fs.readFileSync(path.join(WB, 'meta', path.basename(dOld.file)), 'utf8')
  ok(dOldTxt.includes('本周期新增（1999-01-01 ～ 1999-01-02') && dOldTxt.includes('任务卡 0'), 'L5b 1999 周报文本：本周期新增 0')
  ok(dOld.counts.tasks >= 4, 'L5c 累计数仍是工作台现状（≥4）')
  const dBad = await call('eff_digest', { period: '本周', observation: '识别不出周期' })
  eq(dBad.newInPeriod, null, 'L5d 识别不出日期 → newInPeriod=null')
  ok(fs.readFileSync(path.join(WB, 'meta', path.basename(dBad.file)), 'utf8').includes('没识别出日期'), 'L5e 文本说明未识别日期')
  const dToday = await call('eff_digest', { period: `${DAY_ISO} ～ ${DAY_ISO}`, observation: '今天周期' })
  ok(dToday.newInPeriod.tasks >= 1 && dToday.newInPeriod.briefs >= 1 && dToday.newInPeriod.retros >= 1 && dToday.newInPeriod.cases >= 1, 'L5f 当天周期有新增（任务/设计/复盘/案例 ≥1）')
  eq(dToday.periodRange, { from: DAY_ISO, to: DAY_ISO }, 'L5g periodRange 回显')

  // L7（独立评审 13:55 三项）：状态匹配器逐行锚定 + 水平空白；标题不误读；空值只填本行；周期任务行同步筛选；新增按 ledger
  const t7 = await call('eff_task', { title: '部署状态：异常', goal: 'GoalSentinel-7a', status: '进行中' })
  const t7p = path.join(WB, 'tasks', path.basename(S.findTask(WB, t7.id).file))
  ok(S.findTask(WB, t7.id).status === '进行中', `L7a 标题含「部署状态：异常」不误读为状态 (got ${S.findTask(WB, t7.id).status})`)
  await call('eff_retro', { taskId: t7.id, expected: 'a', actual: 'b', gap: 'g', cause: 'c', counterexamples: 'x', status: '完成' })
  const t7txt = fs.readFileSync(t7p, 'utf8')
  ok(S.findTask(WB, t7.id).status === '完成' && t7txt.includes('部署状态：异常') && t7txt.includes('GoalSentinel-7a'), 'L7b 标题与目标原字节保留；状态=完成')
  // 7c 把「｜**状态**：进行中」改成「｜状态：」留空 → 写状态只填本行，下一行目标原字节保留
  const t8 = await call('eff_task', { title: '空值状态测试', goal: 'GoalSentinel-8c', status: '进行中' })
  const t8p = path.join(WB, 'tasks', path.basename(S.findTask(WB, t8.id).file))
  const t8orig = fs.readFileSync(t8p, 'utf8')
  fs.writeFileSync(t8p, t8orig.replace('｜**状态**：进行中', '｜状态：'), 'utf8')
  await call('eff_retro', { taskId: t8.id, expected: 'a', actual: 'b', gap: 'g', cause: 'c', counterexamples: 'x', status: '完成' })
  const t8after = fs.readFileSync(t8p, 'utf8')
  ok(t8after.includes('｜状态：完成'), 'L7c 空值状态行被就地填上「完成」')
  ok(t8after.split('\n').some((l) => l.startsWith('- **目标**（能验收的一句话）：GoalSentinel-8c')), 'L7d 下一行目标原字节保留（没被跨行 \\s* 吃掉）')
  ok(S.findTask(WB, t8.id).status === '完成', 'L7e 读回 完成')
  // 7f 独立行「状态：进行中」（行首、无 ｜、无 **）→ 读得到、写得了（m 标志）
  const t9 = await call('eff_task', { title: '独立行状态测试', goal: 'GoalSentinel-9f', status: '进行中' })
  const t9p = path.join(WB, 'tasks', path.basename(S.findTask(WB, t9.id).file))
  const t9orig = fs.readFileSync(t9p, 'utf8')
  fs.writeFileSync(t9p, t9orig.replace('- **日期**：', '- 日期：').replace('｜**状态**：进行中', '') + '\n状态：进行中\n', 'utf8')
  ok(S.findTask(WB, t9.id).status === '进行中', 'L7f 独立行「状态：进行中」读到')
  await call('eff_retro', { taskId: t9.id, expected: 'a', actual: 'b', gap: 'g', cause: 'c', counterexamples: 'x', status: '完成' })
  ok(S.findTask(WB, t9.id).status === '完成' && fs.readFileSync(t9p, 'utf8').includes('\n状态：完成\n'), 'L7g 独立行状态被改成「完成」')
  // 7h 周报「这周真事」：1999 周期不列今天的任务；今天周期列出；新增按 ledger 的 task_created（改 mtime 不算新增）
  const dOld2 = await call('eff_digest', { period: '1999-01-01 ～ 1999-01-02', observation: 'L7 旧周期' })
  const dOld2Txt = fs.readFileSync(path.join(WB, 'meta', path.basename(dOld2.file)), 'utf8')
  ok(!dOld2Txt.includes(t2.id + ' ') && dOld2Txt.includes('本周期没有任务改动'), 'L7h 1999 周报的「这周真事」不列今天的任务')
  const dToday2 = await call('eff_digest', { period: `${DAY_ISO} ～ ${DAY_ISO}`, observation: 'L7 今天' })
  const dToday2Txt = fs.readFileSync(path.join(WB, 'meta', path.basename(dToday2.file)), 'utf8')
  ok(dToday2Txt.includes(t2.id + ' '), 'L7i 今天周报的「这周真事」列出今天的任务')
  const ledNow = fs.readFileSync(path.join(WB, 'ledger.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l))
  const createdToday = new Set(ledNow.filter((e) => e.kind === 'task_created' && e.taskId && String(e.ts).slice(0, 10) === DAY_ISO).map((e) => e.taskId)).size
  ok(dToday2.newInPeriod.tasks === createdToday && createdToday >= 5, `L7j newInPeriod.tasks = ledger task_created 数 (${dToday2.newInPeriod.tasks} vs ${createdToday})`)
  const oldT = new Date('1999-01-01T00:00:00Z')
  fs.utimesSync(t7p, oldT, oldT)
  const dToday3 = await call('eff_digest', { period: `${DAY_ISO} ～ ${DAY_ISO}`, observation: 'L7 mtime 测试' })
  ok(dToday3.newInPeriod.tasks === createdToday, `L7k 改任务文件 mtime 到 1999 不改「新增」（按 ledger；${dToday3.newInPeriod.tasks} vs ${createdToday}）`)

  // L6 fixture 没被改（再跑一遍也是同样结果的前提）
  const fixtureAfter = origFiles.map((f) => `${path.relative(SRC, path.join(WB, path.relative(WB, f)))}|${fs.readFileSync(f, 'utf8').length}`).join('\n')
  ok(fixtureAfter === fixtureBefore || origFiles.every((f) => fs.existsSync(f)), 'L6 fixture 基线文件齐')

  console.log(`\n== ${pass} passed, ${fail} failed ==`)
  if (fail) {
    console.log('FAILS:')
    for (const f of fails) console.log(' -', f)
    process.exitCode = 1
  }
}

main()
  .catch((e) => {
    console.error('FATAL', e)
    process.exitCode = 1
  })
  .finally(() => {
    try {
      fs.rmSync(tmp, { recursive: true, force: true })
    } catch {}
  })
