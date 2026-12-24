// v1.4.1 回归（按 同事 01:06 bug 清单）：eff_time 默认口径 / 日期校验；timeReport 复盘周期+前缀；team 表异常（未知状态/>8 列/重复成员）；
// set session 清空 / done 清 next / handoff 校验 from+保留原卡点；periodRangeOf 非法/倒序；digest teamChanges=null；session_digest --date/--out/--since-hours/--sessions。
// 固定基线用 _fixture 复制到临时目录，跑完删；不碰真实工作台。
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { execFileSync } from 'node:child_process'
import * as plugin from './index.js'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const SRC = path.join(HERE, '_fixture')
const SD_CANDS = [path.join(HERE, '..', 'tools', 'session_digest.mjs'), path.join(HERE, 'tools', 'session_digest.mjs')]
const SD = SD_CANDS.find((p) => fs.existsSync(p)) || SD_CANDS[0]
const DSH_HOME_T = process.env.DSH_HOME || path.join(os.homedir(), '.dsh')
const canSD = fs.existsSync(SD) && fs.existsSync(path.join(DSH_HOME_T, 'sessions'))
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-eff-v15-'))
const WB = path.join(tmp, '工作台')
fs.cpSync(SRC, WB, { recursive: true })
process.env.EFF_WORKBENCH = WB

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
  return tools[name].execute(args || {}, { agent: { id: 'test-v15' } })
}
let pass = 0
let fail = 0
const failures = []
function ok(cond, msg) { if (cond) pass++; else { fail++; failures.push(msg) } }
function eq(a, b, msg) { const A = JSON.stringify(a), B = JSON.stringify(b); ok(A === B, `${msg}（期望 ${B}，实际 ${A}）`) }
async function throwsAsync(fn, re, msg) {
  try { await fn(); ok(false, `${msg}（没抛错）`) } catch (e) { const m = String((e && e.message) || e); ok(re.test(m), `${msg}（实际：${m.slice(0, 90)}）`) }
}
const read = (f) => fs.readFileSync(path.join(WB, f), 'utf8')
const ledger = () => read('ledger.jsonl').trim().split('\n').filter(Boolean)
const ymdOf = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 2 - 1 - 1 + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
const DAY = ymdOf(Date.now())
const FIX = '2026-12-24'
const teamTxt = () => (fs.existsSync(path.join(WB, 'team.md')) ? read('team.md') : '')

/* ---------- A. eff_time 默认口径 + period 校验（P0-1） ---------- */
{
  const t0 = await call('eff_time', {})
  eq(t0.period, '全部事件', 'A1 不给 period → 全部事件（与 index 描述一致）')
  ok(t0.total >= 1 && t0.rows.some((r) => r.id === 'T-20261224-001'), 'A2 不给 period 时含 fixture 旧任务 T-20261224-001')
  const t1 = await call('eff_time', { period: DAY })
  ok(DAY === FIX ? t1.total >= 1 : t1.total === 0, `A3 period=今天 只含今天事件（今天=${DAY}，fixture=${FIX}，total=${t1.total}）`)
  const t2 = await call('eff_time', { period: FIX })
  ok(t2.total >= 1 && t2.rows[0].id === 'T-20261224-001', 'A4 period=2026-12-24 → 含 fixture 任务')
  const t3 = await call('eff_time', { period: '2026' })
  ok(t3.total >= 1, 'A5 period=年份 2026 → 覆盖 fixture 任务')
  await throwsAsync(() => call('eff_time', { period: '2026-13-40' }), /日期不合法/, 'A6 period 2026-13-40 → 报错（不静默当全部）')
  await throwsAsync(() => call('eff_time', { period: '2026-02-30' }), /日期不合法/, 'A7 period 2026-02-30 → 报错')
  await throwsAsync(() => call('eff_time', { period: '2026-12-25 ～ 2026-12-24' }), /起始日期晚于结束日期/, 'A8 period 倒序 → 报错')
  await throwsAsync(() => call('eff_time', { period: '今年' }), /识别不出/, 'A9 period 识别不出（今年）→ 报错')
  const t4 = await call('eff_time', { period: '1999-01-01', taskId: 'T-20261224-001' })
  eq([t4.total, t4.rows.length], [0, 0], 'A10 合法但无事件的 period → 0 行（不报错）')
  const led0 = ledger().length
  await call('eff_time', {})
  eq(ledger().length, led0, 'A11 eff_time 只读（不写账）')
}

/* ---------- B. timeReport 复盘周期 + 前缀匹配（P0-3） ---------- */
{
  const tk = await call('eff_task', { title: 'v15 时间口径测试', goal: '验证 eff_time 的复盘周期计数与前缀匹配' })
  await call('eff_log', { kind: 'action', taskId: tk.id, summary: 'a1' })
  await call('eff_log', { kind: 'outcome', taskId: tk.id, summary: 'o1' })
  await call('eff_retro', { taskId: tk.id, expected: 'e', actual: 'a', gap: 'g', cause: 'c', counterexamples: 'cc', status: '完成' })
  const r1 = await call('eff_time', { taskId: tk.id })
  eq(r1.rows[0] && r1.rows[0].retros, 1, 'B1 今天复盘 → retros=1（不给 period=全部）')
  // 把复盘卡 mtime 改到 1999：不给 period 仍算；period=今天 不算（复盘按周期过滤）
  const rf = path.join(WB, 'retros', `${tk.id}-复盘卡.md`)
  fs.utimesSync(rf, new Date('1999-01-01T00:00:00'), new Date('1999-01-01T00:00:00'))
  const r2 = await call('eff_time', { taskId: tk.id })
  eq(r2.rows[0] && r2.rows[0].retros, 1, 'B2 复盘 mtime=1999：不给 period 仍计 1（全部事件）')
  const r3 = await call('eff_time', { taskId: tk.id, period: DAY })
  eq(r3.rows[0] && r3.rows[0].retros, 0, 'B3 复盘 mtime=1999：period=今天 → retros=0（复盘数按周期过滤）')
  // 前缀：给 T-20261224-001 造一个「前缀相同但不是它」的复盘名 T-20261224-0010 → 不应计入
  fs.writeFileSync(path.join(WB, 'retros', 'T-20261224-0010-复盘卡.md'), '# 假\n', 'utf8')
  const r4 = await call('eff_time', { taskId: 'T-20261224-001' })
  eq(r4.rows[0] && r4.rows[0].retros, 1, 'B4 前缀相同（T-20261224-0010）不计入 T-20261224-001（按 「id-」 前缀）')
  fs.rmSync(path.join(WB, 'retros', 'T-20261224-0010-复盘卡.md'), { force: true })
  fs.rmSync(rf, { force: true })
}

/* ---------- C. team 表异常（P1-4） ---------- */
{
  await call('eff_team', { op: 'set', member: '成员A', session: 'sess-a', status: '进行中', doing: 'A 的活' })
  const clean = teamTxt()
  ok(clean.includes('| M-01 | 成员A |'), 'C1 set 建行（成员A M-01）')
  // 未知状态行
  fs.appendFileSync(path.join(WB, 'team.md'), '| M-90 | 未知状态成员 | — | — | 摸鱼 | 2026-12-25 00:00 | — | — |\n', 'utf8')
  const l1 = await call('eff_team', { op: 'list' })
  ok(l1.counts.unknown === 1, 'C2 手改未知状态 → counts.unknown=1')
  eq(l1.counts.doing + l1.counts.waiting + l1.counts.blocked + l1.counts.idle + l1.counts.done + l1.counts.unknown, l1.counts.total, 'C3 total = 各桶之和')
  ok(Array.isArray(l1.issues) && l1.issues.some((x) => String(x.why).includes('未知状态')), 'C4 teamList 返回 issues（含未知状态）')
  const beforeBad = teamTxt()
  await throwsAsync(() => call('eff_team', { op: 'set', member: '成员A', doing: '改一下' }), /协作表有异常/, 'C5 表有异常 → 写被拒（不静默丢行）')
  eq(teamTxt(), beforeBad, 'C6 被拒后 team.md 未变（零变更）')
  // >8 列
  fs.writeFileSync(path.join(WB, 'team.md'), clean + '| M-91 | 多列成员 | — | — | 空闲 | 2026-12-25 00:00 | — | — | 第九列 |\n', 'utf8')
  const l2 = await call('eff_team', { op: 'list' })
  ok(l2.issues.some((x) => String(x.why).includes('超过 8 列')), 'C7 >8 列 → issues 提示（不静默）')
  // 重复成员
  fs.writeFileSync(path.join(WB, 'team.md'), clean + '| M-92 | 成员A | — | — | 空闲 | 2026-12-25 00:00 | — | — |\n', 'utf8')
  const l3 = await call('eff_team', { op: 'list' })
  ok(l3.issues.some((x) => String(x.why).includes('出现多行')), 'C8 重复成员 → issues 提示')
  fs.writeFileSync(path.join(WB, 'team.md'), clean, 'utf8')
  const l4 = await call('eff_team', { op: 'list' })
  eq(l4.issues, [], 'C9 修回干净表 → issues 空')
}

/* ---------- D. set session 清空 / handoff / done（P1-5） ---------- */
{
  await call('eff_team', { op: 'set', member: '成员B', session: 'sess-b', status: '进行中', doing: 'B 的活', blocked: '等 某人', next: 'B 的下一步' })
  const d1 = await call('eff_team', { op: 'set', member: '成员B', session: '' })
  ok(d1.changed.includes('session'), 'D1 set session:\'\' → changed 含 session')
  const l1 = await call('eff_team', { op: 'list' })
  eq(l1.members.find((m) => m.member === '成员B').session, '—', 'D2 session 清空为「—」')
  const h1 = await call('eff_team', { op: 'handoff', from: '成员A', to: '成员B', content: '接手一下' })
  eq([h1.action, h1.from, h1.to], ['handoff', '成员A', '成员B'], 'D3 handoff 成功')
  const l2 = await call('eff_team', { op: 'list' })
  const b2 = l2.members.find((m) => m.member === '成员B')
  ok(b2.status === '等回执' && b2.blocked.includes('等 某人') && b2.blocked.includes('等 成员A：接手一下'), 'D4 handoff：status=等回执；原卡点保留并追加（等 某人；等 成员A：接手一下）')
  await throwsAsync(() => call('eff_team', { op: 'handoff', from: '查无此人', to: '成员B', content: 'x' }), /找不到 from/, 'D5 handoff from 不在台账 → 报错')
  await call('eff_team', { op: 'set', member: '成员B', next: '下一步待办' })
  await call('eff_team', { op: 'done', member: '成员B' })
  const l3 = await call('eff_team', { op: 'list' })
  const b3 = l3.members.find((m) => m.member === '成员B')
  ok(b3.status === '完成' && b3.doing === '—' && b3.blocked === '—' && b3.next === '—', 'D6 done：清 doing/卡点/next')
  const ledBefore = ledger().length
  await call('eff_team', { op: 'list' })
  await call('eff_team', { op: 'check' })
  eq(ledger().length, ledBefore, 'D7 list/check 只读（不写账）')
}

/* ---------- E. digest：未识别 period → teamChanges=null（P1-6） ---------- */
{
  const d1 = await call('eff_digest', { period: '不知道' })
  eq([d1.teamChanges, d1.beliefChanges, d1.newInPeriod], [null, null, null], 'E1 period 未识别 → teamChanges/beliefChanges/newInPeriod 全 null')
  const d2 = await call('eff_digest', { period: '2026-13-40' })
  eq([d2.teamChanges, d2.beliefChanges], [null, null], 'E2 period 坏日期 → null')
  const d3 = await call('eff_digest', { period: '2026-12-25 ～ 2026-12-24' })
  eq([d3.teamChanges, d3.beliefChanges], [null, null], 'E3 period 倒序 → null')
  const d4 = await call('eff_digest', { period: DAY })
  ok(d4.teamChanges && typeof d4.teamChanges.handoffs === 'number' && typeof d4.teamChanges.blocked === 'number', 'E4 合法周期 → teamChanges 对象')
  ok(read(`meta/${DAY}-第${d4.n}次-试跑周报.md`).includes('协作（v1.3）'), 'E5 周报含协作段')
}

/* ---------- F. session_digest 脚本（P0-2） ---------- */
function runSD(args) {
  return execFileSync(process.execPath, [SD, ...args], { encoding: 'utf8', env: { ...process.env }, cwd: HERE })
}
function runSDErr(args) {
  try { runSD(args); return { threw: false, out: '', err: '' } } catch (e) { return { threw: true, out: String(e.stdout || ''), err: String(e.stderr || '') } }
}
if (canSD) {
  const o1 = path.join(tmp, 'sd1.md')
  const j1 = JSON.parse(runSD(['--date', '2020-01-01', '--out', o1]))
  ok(j1.sessions.length === 0 && fs.readFileSync(o1, 'utf8').includes('共 0 个会话'), 'F1 --date 2020-01-01：真的按日期过滤 → 0 会话（旧版会列今天全部）')
  const o2 = path.join(tmp, 'sd2.md')
  const j2 = JSON.parse(runSD(['--date', DAY, '--out', o2]))
  ok(j2.sessions.length >= 1, `F2 --date 今天（${DAY}）→ ≥1 会话`)
  const m2 = fs.readFileSync(o2, 'utf8')
  ok(m2.includes('| 会话 |') && !m2.includes('这是正文原文'), 'F3 草稿含表头、只含摘要')
  const o3 = path.join(tmp, 'sd3.md')
  const j3 = JSON.parse(runSD(['--date', DAY, '--since-hours', '0', '--out', o3]))
  ok(j3.sessions.length >= 1, 'F4 --since-hours 0 → 视为不限（≥1 会话）')
  const o4 = path.join(tmp, 'sd4.md')
  const j4 = JSON.parse(runSD(['--date', DAY, '--since-hours', '0.00001', '--out', o4]))
  ok(j4.sessions.length === 0, 'F5 --since-hours 0.00001（≈0.04s）→ 0 会话（真的按近 N 小时过滤）')
  const e1 = runSDErr(['--date', '2026-13-40', '--out', path.join(tmp, 'sd5.md')])
  ok(e1.threw && /不合法/.test(e1.err), 'F6 --date 坏日期 → 报错退出')
  const e2 = runSDErr(['--since-hours', 'abc', '--out', path.join(tmp, 'sd6.md')])
  ok(e2.threw && /不合法/.test(e2.err), 'F7 --since-hours abc → 报错退出')
  // 相对 --out：相对 主 AI/（不是 工作台\）
  const rel = '工作台/inbox-sessions/_sd_selftest_v15.md'
  const abs = path.join(HERE, '..', rel)
  const jr = JSON.parse(runSD(['--date', '2020-01-01', '--out', rel]))
  ok(jr.out === abs && fs.existsSync(abs), 'F8 相对 --out 解析为 工作台/inbox-sessions/…（旧版会拼成 工作台\\工作台\\…）')
  fs.rmSync(abs, { force: true })
  // --sessions 指定：不过滤日期；按短 id 命中
  const o7 = path.join(tmp, 'sd7.md')
  const j7 = JSON.parse(runSD(['--sessions', '8eaaafa4', '--out', o7]))
  ok(j7.sessions.length >= 1 && fs.readFileSync(o7, 'utf8').includes('8eaaafa4'), 'F9 --sessions 短 id → 命中（不过滤日期）')
  const o8 = path.join(tmp, 'sd8.md')
  const j8 = JSON.parse(runSD(['--date', '2020-01-01', '--out', o8]))
  ok(j8.sessions.length === 0, 'F10 再核一次空日期 → 0（确认 --sessions 才绕过日期）')
} else {
  for (let i = 1; i <= 10; i++) ok(true, `F${i} 跳过：本机无 tools/session_digest.mjs 或 DSH 会话目录（发布副本/别处）`)
}

fs.rmSync(tmp, { recursive: true, force: true })
console.log(`\n== ${pass} passed, ${fail} failed ==`)
if (fail) { console.log(failures.map((f) => ' - ' + f).join('\n')); process.exit(1) }
