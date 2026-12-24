// 测试 v1.3.0（最小组合）：eff_team（协作台账）+ eff_time（耗时粗算）+ overview.v13 / find.team / digest.协作
// 用 _fixture/（固定基线）复制到临时目录跑；不碰真实 工作台/。
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const SRC = path.join(HERE, '_fixture')
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-eff-v13-'))
const WB = path.join(tmp, '工作台')
fs.cpSync(SRC, WB, { recursive: true })
process.env.EFF_WORKBENCH = WB

let pass = 0
let fail = 0
const bad = []
function ok(c, m) {
  if (c) pass++
  else {
    fail++
    bad.push(m)
  }
}
function eq(a, b, m) {
  const A = JSON.stringify(a)
  const B = JSON.stringify(b)
  ok(A === B, `${m}（期望 ${B}，实际 ${A}）`)
}
async function throwsAsync(fn, re, m) {
  let err = null
  try {
    await fn()
  } catch (e) {
    err = e
  }
  ok(err && re.test(String(err.message || err)), `${m}（实际：${err ? String(err.message).slice(0, 80) : '没抛错'}）`)
}

const tools = {}
const ctx = { effect(fn) { fn() }, tools: { register(d) { tools[d.name] = d; return () => {} } } }
const plugin = await import('./index.js')
plugin.apply(ctx, { workbench: WB })
const call = (name, args = {}) => tools[name].execute(args, {})

const ledgerLines = () => fs.readFileSync(path.join(WB, 'ledger.jsonl'), 'utf8').split('\n').filter(Boolean)
const ledgerEv = () => ledgerLines().map((l) => JSON.parse(l))
const teamPath = path.join(WB, 'team.md')
const teamText = () => fs.readFileSync(teamPath, 'utf8')
const teamMtime = () => (fs.existsSync(teamPath) ? fs.statSync(teamPath).mtimeMs : 0)
const baseHash = () => {
  // 基线文件内容（不含 team.md / ledger.jsonl）
  const map = {}
  const walk = (d, rel) => {
    for (const name of fs.readdirSync(d).sort()) {
      const full = path.join(d, name)
      const r = rel ? rel + '/' + name : name
      if (name === 'team.md' || name === 'ledger.jsonl') continue
      if (fs.statSync(full).isDirectory()) walk(full, r)
      else map[r] = fs.readFileSync(full, 'utf8')
    }
  }
  walk(WB, '')
  return map
}

const led0 = ledgerLines()
const led0N = led0.length
const base0 = baseHash()

/* ---------- A. 注册 ---------- */
const names = Object.keys(tools).sort()
eq(names, ['eff', 'eff_beliefs', 'eff_believe', 'eff_brief', 'eff_case', 'eff_digest', 'eff_expect', 'eff_find', 'eff_heuristic', 'eff_log', 'eff_observe', 'eff_recall', 'eff_retro', 'eff_task', 'eff_team', 'eff_time', 'eff_verify'], 'A1 注册 17 个工具')
eq(tools.eff_team.parameters.properties.op.enum, ['list', 'set', 'handoff', 'done', 'check'], 'A2 eff_team op enum（v1.4 加 check）')
ok(tools.eff_team.parameters.required.includes('op'), 'A3 eff_team 必填 op')
ok(['period', 'taskId', 'limit'].every((k) => tools.eff_time.parameters.properties[k]), 'A4 eff_time 参数 period/taskId/limit')
ok(!tools.eff_time.parameters.required, 'A5 eff_time 无必填（全可省）')
ok(tools.eff_team.isConcurrencySafe() === false && tools.eff_time.isConcurrencySafe() === true, 'A6 写工具非并发安全、eff_time 只读可并发')
ok(String(tools.eff_team.description).includes('只写工作摘要') && String(tools.eff_team.description).includes('不替代'), 'A7 eff_team 描述写明只写工作摘要/不替代桥接看板')
ok(String(tools.eff_time.description).includes('只读') && String(tools.eff_time.description).includes('不自动计时'), 'A8 eff_time 描述写明只读/粗算')

/* ---------- B. team list 初始（只读） ---------- */
ok(!fs.existsSync(teamPath), 'B1 初始无 team.md（fixture 未含）')
const r0 = await call('eff_team', { op: 'list' })
eq([r0.total, r0.members.length], [0, 0], 'B2 list 初始 0 成员')
eq(r0.counts, { total: 0, doing: 0, waiting: 0, blocked: 0, idle: 0, done: 0, unknown: 0 }, 'B3 counts 全 0（含 unknown）')
ok(!fs.existsSync(teamPath), 'B4 list 不建 team.md（只读）')
eq(ledgerLines().length, led0N, 'B5 list 不写账本')
ok(String(r0.note).includes('只读'), 'B6 note 说明只读')
const ov0 = await call('eff')
ok(ov0.v13 && ov0.v13.team && ov0.v13.team.total === 0 && ov0.v13.time && typeof ov0.v13.time.trackedTasks === 'number', 'B7 overview.v13 存在（team 0 + time 统计）')

/* ---------- C. set ---------- */
await throwsAsync(() => call('eff_team', { op: 'set' }), /member（或 who/, 'C1 set 无 member 报错')
await throwsAsync(() => call('eff_team', { op: 'set', member: '成员A', status: '乱写' }), /状态只能是/, 'C2 set 非法状态报错')
eq([ledgerLines().length, fs.existsSync(teamPath)], [led0N, false], 'C3 上两条报错零变更（无账、无文件）')
const s1 = await call('eff_team', { op: 'set', member: '成员A', session: 'session-aaa', taskId: 'T-20261224-001', status: '进行中', next: '等成员B交笔记' })
eq([s1.action, s1.id, s1.row.member], ['added', 'M-01', '成员A'], 'C4 set 新建 → M-01')
ok(s1.row.session === 'session-aaa' && s1.row.doing === 'T-20261224-001' && s1.row.status === '进行中' && s1.row.next === '等成员B交笔记', 'C5 新行字段齐（session/doing/status/next）')
ok(teamText().includes('| M-01 | 成员A | session-aaa | T-20261224-001 | 进行中 |'), 'C6 team.md 落盘 M-01')
eq([ledgerLines().length, ledgerEv().at(-1).kind], [led0N + 1, 'team_set'], 'C7 记 1 行 team_set 账')
const s2 = await call('eff_team', { op: 'set', member: '成员B', session: 'session-bbb', doing: 'T-017 读吉布森', status: '进行中' })
eq([s2.action, s2.id], ['added', 'M-02'], 'C8 set 第二个成员 → M-02')
const s3 = await call('eff_team', { op: 'set', member: '成员A', status: '等回执', blocked: '等 X' })
ok(s3.action === 'updated' && s3.id === 'M-01' && s3.changed.includes('status') && s3.changed.includes('blocked'), 'C9 set 更新已有成员（action=updated，不改 id）')
eq(parseRows().length, 2, 'C10 更新不新增行')
function parseRows() {
  return teamText().split('\n').filter((l) => /^\|\s*\*{0,2}M-\d+/.test(l))
}
await throwsAsync(() => call('eff_team', { op: 'done', member: '不存在' }), /找不到/, 'C11 done 未知成员报错')
await throwsAsync(() => call('eff_team', { op: 'x' }), /op 只能是/, 'C12 op 乱写报错')
const s4 = await call('eff_team', { op: 'set', member: '成员D', doing: 'a|b', next: 'x\ny' })
ok(s4.row.doing === 'a|b' && s4.row.next === 'x y', 'C13 字段含 | 与换行：转义往返后读回一致')

/* ---------- D. handoff ---------- */
const h1 = await call('eff_team', { op: 'handoff', from: '成员A', to: '成员B', content: 'T-017 交给你；先看笔记 28', taskId: 'T-20261224-017' })
eq(h1.action, 'handoff', 'D1 handoff 返回 action')
const hrows = parseRows()
ok(teamText().includes('| 等回执 |') && teamText().includes('等 成员A：T-017 交给你；先看笔记 28'), 'D2 接收方行 → 等回执 + 卡点=等 from：…')
eq([ledgerLines().length, ledgerEv().at(-1).kind, ledgerEv().at(-1).taskId], [led0N + 5, 'handoff', 'T-20261224-017'], 'D3 记 1 行 handoff 账（带 taskId）')
await throwsAsync(() => call('eff_team', { op: 'handoff', from: 'A', to: '无名', content: 'x' }), /找不到成员/, 'D4 handoff 未知接收者报错')
await throwsAsync(() => call('eff_team', { op: 'handoff', from: 'A', to: '成员D', content: '' }), /需要 content/, 'D5 handoff 缺 content 报错')
await throwsAsync(() => call('eff_team', { op: 'handoff', to: '成员D', content: 'x' }), /需要 from/, 'D6 handoff 缺 from 报错')
const h2 = await call('eff_team', { op: 'handoff', from: '成员B', to: '成员A', content: '搞定', next: '验收' })
ok(h2.action === 'handoff' && teamText().includes('| 验收 |'), 'D7 handoff 可带 next（写进对方行「下一步/交接」）')

/* ---------- E. done + 表后备注 + 异常表拒写 ---------- */
const d1 = await call('eff_team', { op: 'done', member: '成员A' })
ok(d1.action === 'done' && d1.member === '成员A', 'E1 done 返回')
const drow = parseRows().find((l) => l.includes('成员A'))
ok(drow.includes('| 完成 |') && drow.includes('| — |'), 'E2 done 后行：状态=完成、doing/卡点清空')
eq(ledgerEv().at(-1).kind, 'team_done', 'E3 记 1 行 team_done 账')
fs.appendFileSync(teamPath, '\n备注：表后手写·别丢\n')
const e4 = await call('eff_team', { op: 'set', member: '成员D', status: '卡住', blocked: '等网络' })
ok(e4.row.status === '卡住' && e4.row.blocked === '等网络', 'E4 set 成员D→卡住')
ok(teamText().includes('备注：表后手写·别丢') && parseRows().length === 3, 'E5 表后手写备注保留、行数 3')
const r1 = await call('eff_team', { op: 'list' })
eq([r1.total, r1.counts.doing, r1.counts.waiting, r1.counts.blocked, r1.counts.done], [3, 0, 1, 1, 1], 'E6 list 计数：3 成员（等回执 1 / 卡住 1 / 完成 1）')
ok(Array.isArray(r1.blocked) && r1.blocked.length === 2, 'E7 blocked 列表：状态=卡住 或 卡点非「—」（2 条）')
// 异常表（坏行）→ 拒写、原表与账本不变
{
  const WB2 = path.join(tmp, '工作台2')
  fs.cpSync(SRC, WB2, { recursive: true })
  fs.writeFileSync(path.join(WB2, 'team.md'), teamText() + '| 坏行 | x |\n', 'utf8')
  process.env.EFF_WORKBENCH = WB2
  const t2before = fs.readFileSync(path.join(WB2, 'team.md'), 'utf8')
  const l2before = fs.readFileSync(path.join(WB2, 'ledger.jsonl'), 'utf8')
  await throwsAsync(() => call('eff_team', { op: 'set', member: '新成员', status: '进行中' }), /协作表有异常/, 'E8 表有坏行 → 拒写报错')
  eq([fs.readFileSync(path.join(WB2, 'team.md'), 'utf8') === t2before, fs.readFileSync(path.join(WB2, 'ledger.jsonl'), 'utf8') === l2before], [true, true], 'E9 拒写零变更（原表/账本不变）')
  process.env.EFF_WORKBENCH = WB
}

/* ---------- F. overview.v13 / find.team / digest.协作 ---------- */
const ov = await call('eff')
ok(ov.v13.team.total === 3 && ov.v13.team.counts.done === 1 && ov.v13.team.counts.blocked === 1 && ov.v13.team.blocked.length === 2, 'F1 overview.v13.team 汇总正确')
ok(ov.v13.time && typeof ov.v13.time.trackedTasks === 'number' && typeof ov.v13.time.spanMin === 'number' && typeof ov.v13.time.rework === 'number', 'F2 overview.v13.time 字段齐')
ok(String(ov.tools.eff_team).includes('协作台账') && String(ov.tools.eff_time).includes('耗时粗算'), 'F3 总览工具表有 eff_team / eff_time')
ok(String(ov.flow).includes('eff_team') && String(ov.flow).includes('eff_time'), 'F4 流程提到 eff_team / eff_time')
ok(String(ov.boundary).includes('eff_team 只写工作摘要') && String(ov.boundary).includes('eff_time 只读粗算'), 'F5 边界写明 team/time 约束')
const fi = await call('eff_find', {})
ok(Array.isArray(fi.team) && fi.team.length === 3, 'F6 find 索引含 team 3 行')
ok(String(fi.note).includes('team'), 'F7 find 索引 note 提到 team scope')
const fq = await call('eff_find', { query: '等 成员A', scope: 'team' })
ok(fq.total >= 1 && fq.matches[0].file === '工作台/team.md', 'F8 find scope=team 可检索 team.md')
const fq2 = await call('eff_find', { query: '等 成员A' })
ok(fq2.total >= 1 && fq2.matches.some((m) => m.file === '工作台/team.md'), 'F9 find scope=all 也含 team.md')
const ledBeforeDigest = ledgerLines().length
const dg = await call('eff_digest', {})
eq([dg.counts.team, dg.teamChanges.handoffs, dg.teamChanges.blocked], [3, 2, 2], 'F10 digest counts.team/teamChanges 正确')
const dgText = fs.readFileSync(path.join(WB, dg.file.replace(/^工作台\//, '')), 'utf8')
ok(dgText.includes('协作（v1.3）：成员 3') && dgText.includes('本周期 handoff 2') && dgText.includes('卡点 2 条'), 'F11 周报正文含协作段')
eq(ledgerLines().length, ledBeforeDigest, 'F12 digest 不写账本')

/* ---------- G. eff_time ---------- */
const t1 = await call('eff_time', {})
ok(t1.total >= 1 && t1.rows.every((r) => typeof r.waitMin === 'number' && typeof r.spanMin === 'number' && r.waitMin >= 0 && r.spanMin >= 0), 'G1 eff_time 行字段齐（waitMin/spanMin 数字 ≥0）')
ok(t1.totals.tasks === t1.total && t1.totals.spanMin >= 0, 'G2 totals 与 total 一致')
ok(String(t1.md).includes('| 任务 | 状态 | 等待分钟 | 首末分钟 |') && String(t1.note).includes('粗算'), 'G3 含 md 表与粗算说明')
ok(Array.isArray(t1.rows) && t1.rows.every((r) => typeof r.rework === 'boolean' && typeof r.spanDays === 'number' && r.spanDays >= 1), 'G4 rework/spanDays 字段')
const ledBeforeTime = ledgerLines().length
await call('eff_time', {})
eq(ledgerLines().length, ledBeforeTime, 'G5 eff_time 只读（不写账）')
const tk = await call('eff_task', { title: '耗时粗算测试', goal: '验证 eff_time 的等待/首末/返工代理' })
await call('eff_log', { kind: 'action', taskId: tk.id, summary: 'a1' })
await call('eff_log', { kind: 'outcome', taskId: tk.id, summary: 'o1' })
await call('eff_log', { kind: 'outcome', taskId: tk.id, summary: 'o2' })
await call('eff_log', { kind: 'action', taskId: tk.id, summary: 'a2' })
const t3 = await call('eff_time', { taskId: tk.id })
eq([t3.total, t3.rows.length, t3.rows[0] && t3.rows[0].id], [1, 1, tk.id], 'G6 taskId 过滤 → 只 1 行')
ok(t3.rows[0].actions === 2 && t3.rows[0].outcomes === 2 && t3.rows[0].rework === true, 'G7 action/outcome 计数 + 返工代理（outcome>1）')
ok(typeof t3.rows[0].waitMin === 'number' && t3.rows[0].spanMin >= 0, 'G8 等待/首末为数字')
const t4 = await call('eff_time', { period: '1999-01-01' })
eq([t4.total, t4.rows.length, t4.totals.tasks], [0, 0, 0], 'G9 period 不匹配 → 0 行')
ok(String(t4.md).includes('| 任务 |'), 'G10 空结果也有表头')
await throwsAsync(() => call('eff_time', { period: '今年' }), /识别不出/, 'G11 period 识别不出 → 报错（不静默当全部）')
const t6 = await call('eff_time', { limit: 1 })
ok(t6.rows.length === 1 && t6.total >= 2, 'G12 limit=1 截断，total 仍报总数')
eq(t1.rows.some((r) => r.id === 'T-20261224-001' || r.id.startsWith('T-')), true, 'G13 fixture 里至少 1 个记账任务进了 rows')

/* ---------- H. 不变量：只读 / 追加 / 旧文件未动 ---------- */
{
  const now = baseHash()
  const changed = Object.keys(base0).filter((k) => now[k] !== base0[k])
  ok(changed.length === 0, 'H1 基线条目（不含 team.md/ledger；新增文件不算）未被改动' + (changed.length ? '：' + changed.join(',') : ''))
}
const ledNow = ledgerLines()
ok(ledNow.slice(0, led0N).join('\n') === led0.join('\n'), 'H2 账本只追加：前 8 行原样')
const ledN1 = ledgerLines().length
const m1 = teamMtime()
const t7 = await call('eff_time', { limit: 1 })
ok(t7.total >= 1, 'H3 eff_time 正常')
await call('eff_team', { op: 'list' })
eq([ledgerLines().length, teamMtime()], [ledN1, m1], 'H4 list / eff_time 都不写账、不碰 team.md（mtime 不变）')
ok(parseRows().length === 3, 'H5 team.md 仍 3 行（没多/没少）')
const listed = await call('eff_team', {})
ok(listed.total === 3, 'H6 eff_team 默认 op=list（不带参数也能看）')

fs.rmSync(tmp, { recursive: true, force: true })
console.log(`\n== ${pass} passed, ${fail} failed ==`)
if (fail) {
  for (const b of bad) console.log(' -', b)
  process.exitCode = 1
}
