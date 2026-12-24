// 测试 v1.4.0：引用对账（cited/how）· 复犯候选 · 别名召回 · team 锁 · team check · 经验健康/趋势
// 用 _fixture/（固定基线）复制到临时目录跑；不碰真实 工作台/。
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import * as S from './lib/store.js'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const SRC = path.join(HERE, '_fixture')
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-eff-v14-'))
const WB = path.join(tmp, '工作台')
fs.cpSync(SRC, WB, { recursive: true })
process.env.EFF_WORKBENCH = WB
const DAY = (() => {
  const d = new Date()
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
})()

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
  ok(err && re.test(String(err.message || err)), `${m}（实际：${err ? String(err.message).slice(0, 100) : '没抛错'}）`)
}

const tools = {}
const ctx = { effect(fn) { fn() }, tools: { register(d) { tools[d.name] = d; return () => {} } } }
const plugin = await import('./index.js')
plugin.apply(ctx, { workbench: WB })
const call = (name, args = {}) => tools[name].execute(args, {})
const ledgerLines = () => fs.readFileSync(path.join(WB, 'ledger.jsonl'), 'utf8').split('\n').filter(Boolean)
const ledgerEv = () => ledgerLines().map((l) => JSON.parse(l))
const readFile = (rel) => fs.readFileSync(path.join(WB, rel), 'utf8')
const snapshotDir = (d, rel = '') => {
  const out = {}
  for (const n of fs.readdirSync(d).sort()) {
    const f = path.join(d, n)
    const r = rel ? rel + '/' + n : n
    if (fs.statSync(f).isDirectory()) Object.assign(out, snapshotDir(f, r))
    else out[r] = fs.readFileSync(f, 'utf8')
  }
  return out
}
const baseSnap = JSON.stringify(snapshotDir(SRC))
const baseLedger = ledgerLines()
const baseN = baseLedger.length

/* ---------- A. 注册 / 参数 ---------- */
const names = Object.keys(tools).sort()
ok(names.length === 17, 'A1 仍 17 个工具')
ok(tools.eff_team.parameters.properties.op.enum.includes('check'), 'A2 eff_team op 含 check')
ok(['cited', 'how'].every((k) => tools.eff_verify.parameters.properties[k] && tools.eff_retro.parameters.properties[k]), 'A3 eff_verify/eff_retro 有可选 cited/how 参数')
const ovA = await call('eff')
ok(String(ovA.flow).includes('cited') && String(ovA.flow).includes('复犯候选'), 'A4 flow 提到 cited / 复犯候选')
ok(String(ovA.boundary).includes('cited') && String(ovA.tools.eff_verify).includes('引用对账'), 'A5 boundary / 工具表写明引用对账')
ok(tools.eff_verify.isConcurrencySafe() === false && tools.eff_retro.isConcurrencySafe() === false, 'A6 verify/retro 写工具仍非并发安全')

/* ---------- B. verify 的 cited/how（validate-before-write） ---------- */
const t1 = await call('eff_task', { title: 'v14 引用对账测试任务', goal: '验证 cited/how 在 verify/retro 的校验与落账' })
const e1 = await call('eff_expect', { taskId: t1.id, action: '做验证', expect: '能通过', check: '看工具返回' })
const ledB = ledgerLines().length
const e1Txt0 = readFile(`expectations/${e1.id}.md`)
await throwsAsync(() => call('eff_verify', { id: e1.id, actual: 'ok', verdict: 'confirmed', cited: ['H-99'], how: 'x' }), /找不到/, 'B1 cited 里不存在的 H-99 → 报错')
await throwsAsync(() => call('eff_verify', { id: e1.id, actual: 'ok', verdict: 'confirmed', cited: ['X-1'], how: 'x' }), /cited 的 id 只能是/, 'B2 cited 格式非法 → 报错')
await throwsAsync(() => call('eff_verify', { id: e1.id, actual: 'ok', verdict: 'confirmed', cited: ['H-01'] }), /就要写 how/, 'B3 给了 cited 没给 how → 报错')
eq([ledgerLines().length, readFile(`expectations/${e1.id}.md`)], [ledB, e1Txt0], 'B4 三次失败零变更（账 / 预期卡没动）')
const v1 = await call('eff_verify', { id: e1.id, actual: 'ok', verdict: 'confirmed', cited: ['H-01'], how: '按 H-01 先扫引用再归类' })
eq([v1.cited, v1.how], [['H-01'], '按 H-01 先扫引用再归类'], 'B5 verify 带 cited/how 成功并回显')
const vEv = ledgerEv().at(-1)
eq([vEv.kind, vEv.cited, vEv.how], ['verification', ['H-01'], '按 H-01 先扫引用再归类'], 'B6 账本 verification 事件带 cited/how')
await throwsAsync(() => call('eff_verify', { id: e1.id, actual: 'again', verdict: 'confirmed', cited: ['H-01'], how: 'x' }), /不是「待验证」|已经核验过/, 'B7 重复核验被拒（带 cited 也一样）')
const e2 = await call('eff_expect', { taskId: t1.id, action: '做第二件', expect: '能通过', check: '看结果' })
const v2 = await call('eff_verify', { id: e2.id, actual: '只成一半', verdict: 'partial', cited: ['C-001'], how: '按 C-001 先扫引用再归类' })
eq([v2.cited, v2.how], [['C-001'], '按 C-001 先扫引用再归类'], 'B8 partial 也回显 cited/how')
ok(v2.suspects && Array.isArray(v2.suspects.beliefs), 'B9 partial 仍有 suspects（v1.2 行为不变）')
const e3 = await call('eff_expect', { taskId: t1.id, action: '做第三件', expect: '能通过', check: '看结果' })
const v3 = await call('eff_verify', { id: e3.id, actual: '组合引用', verdict: 'confirmed', cited: 'H-01, C-001', how: '两个都用上了' })
eq(v3.cited, ['H-01', 'C-001'], 'B10 cited 可传字符串「H-01, C-001」→ 规范成数组')
const e4 = await call('eff_expect', { taskId: t1.id, action: '做第四件', expect: '能通过', check: '看结果' })
const v4 = await call('eff_verify', { id: e4.id, actual: '没引用', verdict: 'confirmed' })
eq([v4.cited, v4.how, 'cited' in ledgerEv().at(-1)], [[], null, false], 'B11 不带 cited → cited=[]、how=null、账本无 cited 字段（兼容旧）')

/* ---------- C. retro 的 cited/how + 复犯候选 ---------- */
const t2 = await call('eff_task', { title: 'v14 复盘引用对账', goal: '验证 retro cited/how + 复犯候选' })
const retros0 = fs.readdirSync(path.join(WB, 'retros')).length
const ledC = ledgerLines().length
const retroBase = { taskId: t2.id, expected: 'a', actual: 'b', gap: '先扫引用再归类没做全', cause: '又忘了先扫引用再归类', counterexamples: '没有' }
await throwsAsync(() => call('eff_retro', { ...retroBase, cited: ['H-99'], how: 'x' }), /找不到/, 'C1 retro cited 不存在 → 报错')
await throwsAsync(() => call('eff_retro', { ...retroBase, cited: ['H-01'] }), /就要写 how/, 'C2 retro cited 无 how → 报错')
eq([fs.readdirSync(path.join(WB, 'retros')).length, ledgerLines().length], [retros0, ledC], 'C3 两次失败零变更（无复盘卡、无账）')
eq((await S.findTask(WB, t2.id)).status, '进行中', 'C4 失败时任务状态仍为进行中（status 未提前写）')
const r1 = await call('eff_retro', { ...retroBase, status: '完成', cited: ['H-01'], how: '按 H-01 先扫引用再归类补齐' })
eq([r1.cited, r1.how], [['H-01'], '按 H-01 先扫引用再归类补齐'], 'C5 retro 带 cited/how 成功')
ok(r1.repeatCandidates && typeof r1.repeatCandidates.total === 'number' && Array.isArray(r1.repeatCandidates.hits), 'C6 retro 返回 repeatCandidates（total/hits）')
ok(r1.repeatCandidates.hits.some((h) => h.id === 'H-01') && r1.repeatCandidates.hits.some((h) => h.id === 'C-001'), 'C7 gap/cause 像「先扫引用再归类」→ 命中 H-01 与 C-001（复犯候选）')
ok(String(r1.repeatCandidates.note).includes('复犯候选') && r1.repeatCandidates.hits.every((h) => typeof h.score === 'number' && h.score >= 0.34), 'C8 复犯候选 note / 分数（≥0.34）')
const cEv = ledgerEv().find((e) => e.kind === 'retro_done' && e.taskId === t2.id)
eq([cEv.cited, cEv.how], [['H-01'], '按 H-01 先扫引用再归类补齐'], 'C9 账本 retro_done 带 cited/how')
ok(String(r1.note).includes('复犯候选'), 'C10 有复犯候选时 note 提醒')
const t3 = await call('eff_task', { title: 'v14 无复犯候选', goal: '验证不相关 gap/cause 无候选' })
const r2 = await call('eff_retro', { taskId: t3.id, expected: 'a', actual: 'b', gap: '今天天气不错', cause: '心情特别好', counterexamples: '没有' })
eq([r2.repeatCandidates.total, r2.repeatCandidates.hits.length, String(r2.repeatCandidates.note).includes('没发现复犯候选')], [0, 0, true], 'C11 不相关 gap/cause → 无复犯候选')
ok(r1.repeatCandidates.hits.every((h) => ['heuristic', 'case', 'belief'].includes(h.kind) && typeof h.why === 'string'), 'C12 复犯候选字段（kind/why）')

/* ---------- D. 别名召回 ---------- */
const hA = await call('eff_heuristic', { op: 'add', rule: '先校验再写：任何落盘前先校验，失败零变更', source: 'v14 测试', status: '待验' })
const rA = await call('eff_recall', { query: '先验证再写' })
ok(rA.hits.some((h) => h.id === hA.id), 'D1 别名：「先验证再写」能召回「先校验再写」规则')
const hitA = rA.hits.find((h) => h.id === hA.id)
ok(!!hitA && hitA.why.includes('验证'), 'D2 why 显示查询词（验证）')
ok(String(rA.note2).includes('别名') || String(rA.note2).includes('同义'), 'D3 note2 说明别名/同义匹配')
const rB = await call('eff_recall', { query: '先校验再写' })
ok(rB.hits.some((h) => h.id === hA.id), 'D4 原词仍能召回（别名不破坏原匹配）')
const rC = await call('eff_recall', { query: '量子力学' })
eq([rC.total, rC.hits.length], [0, 0], 'D5 无关 query 仍 0 命中（别名不乱扩）')

/* ---------- E. 统计 / overview.v14 ---------- */
const ov1 = await call('eff')
ok(ov1.v14 && ov1.v14.cited && ov1.v14.cited.events >= 4, 'E1 overview.v14.cited.events ≥ 4（B5/B8/B10/C5 的 cited 事件）')
eq([ov1.v14.cited.unique, ov1.v14.cited.total >= 5], [2, true], 'E2 cited 去重=2（H-01、C-001）；total ≥ 5')
ok(ov1.v14.injected === 0, 'E3 v14.injected = 0（占位；触发层未做）')
ok(typeof ov1.v14.zeroCitedHeuristics === 'number' && ov1.v14.zeroCitedHeuristics >= 8, 'E4 v14.zeroCitedHeuristics 计数（≥8）')
ok(typeof ov1.v14.beliefReview === 'number', 'E5 v14.beliefReview 是数字')
ok((await import('node:util')).inspect(ov1).length > 0 && JSON.stringify(ov1).length > 0, 'E6 总览 JSON 可序列化')

/* ---------- F. 信念 + digest 的健康/趋势 ---------- */
const b1 = await call('eff_believe', { statement: '先校验再写能避免失败零变更', scope: '写文件类工具', basis: 'H-01', confidence: '中' })
const b1r = await call('eff_believe', { id: b1.id, status: '待复核', reason: '等实测' })
eq([b1.action, b1r.action, b1r.changed], ['added', 'revised', ['status']], 'F1 建 B-01 + 修订为待复核')
const metaBefore = fs.readdirSync(path.join(WB, 'meta')).length
const dg = await call('eff_digest', { period: DAY, observation: 'v14 自测', next: '发版' })
eq(dg.n, metaBefore + 1, 'F2 周报序号 = 原 meta 数 + 1')
ok(dg.health && dg.health.zeroCited && Array.isArray(dg.health.zeroCited.ids), 'F3 digest.health 结构（zeroCited.ids）')
ok(dg.health.zeroCited.ids.includes('H-02') && !dg.health.zeroCited.ids.includes('H-01'), 'F4 zeroCited 含 H-02、不含被引用的 H-01')
ok(dg.health.zeroCited.ids.every((id) => /^H-\d+$/.test(id)) && dg.health.zeroCited.total === dg.health.zeroCited.ids.length, 'F5 zeroCited 是 H id 列表且 total 一致')
ok(dg.health.zeroCited.totalHeuristics === ov1.counts.heuristics + 0 || dg.health.zeroCited.totalHeuristics >= 10, 'F6 zeroCited.totalHeuristics ≥10')
ok(dg.health.pendingReview.includes(b1.id), 'F7 pendingReview 含待复核 B-01')
ok(dg.health.repeatCandidates && dg.health.repeatCandidates.total >= 1, 'F8 本周期复犯候选 ≥1（t2 的 gap 像 H-01/C-001）')
ok(dg.health.cited.events >= 4 && dg.health.cited.total >= 5 && dg.health.cited.unique === 2, 'F9 health.cited 统计（events≥4 / total≥5 / unique=2）')
ok(dg.health.recalls.events >= 1 && typeof dg.health.recalls.hits === 'number', 'F10 health.recalls 统计')
ok(dg.health.injected === 0, 'F11 injected=0')
const dgTxt = readFile(`meta/${DAY}-第${dg.n}次-试跑周报.md`)
ok(dgTxt.includes('## 7. 经验健康与趋势（v1.4）') && dgTxt.includes('引用对账（v1.4）') && dgTxt.includes('零引用 H'), 'F12 周报 md 含 §7 经验健康与趋势')
ok(dgTxt.includes('<!-- counts:') && dgTxt.includes('"tasks":'), 'F13 周报 md 含 counts 机器注释（趋势用）')
eq(dg.trend, null, 'F14 上一期周报无 counts 注释 → trend=null（不瞎算）')
const dg2 = await call('eff_digest', { period: DAY, observation: 'v14 自测 2', next: '发版' })
ok(dg2.trend && dg2.trend.prevFile === `工作台/meta/${DAY}-第${dg.n}次-试跑周报.md`, 'F15 第二份周报 trend.prevFile → 第一份')
eq([dg2.trend.delta.tasks, dg2.trend.delta.retros, dg2.trend.delta.cited], [0, 0, 0], 'F16 两份之间无变化 → delta 全 0（tasks/retros/cited）')
ok(dg2.trend.prev && typeof dg2.trend.prev.tasks === 'number', 'F17 trend 带 prev 计数')
const dg3 = await call('eff_digest', { period: '1999' })
eq([dg3.health.cited.events, dg3.health.repeatCandidates.total, dg3.health.zeroCited.ids.includes('H-02')], [0, 0, true], 'F18 1999 周期：cited/复犯 0；zeroCited 仍为全局现状')
ok(JSON.parse(JSON.stringify(dg.health)).cited.unique === 2, 'F19 health 子对象 JSON 无损')

/* ---------- G. team 锁 ---------- */
const teamP = path.join(WB, 'team.md')
const lockP = path.join(WB, '.team.lock')
fs.writeFileSync(lockP, '99999-other')
const beforeG = { team: fs.existsSync(teamP) ? readFile('team.md') : null, led: ledgerLines().length }
const t0 = Date.now()
await throwsAsync(() => call('eff_team', { op: 'set', member: '成员A' }), /协作台账正忙|锁/, 'G1 已有活锁 → 报错（不写入）')
ok(Date.now() - t0 >= 300, 'G2 等锁过再报错（≥300ms，不是立刻失败）')
eq([fs.existsSync(teamP) ? readFile('team.md') : null, ledgerLines().length], [beforeG.team, beforeG.led], 'G3 抢锁失败零变更（无 team.md、无账）')
eq(fs.existsSync(lockP), true, 'G4 别人的锁不被误删')
fs.rmSync(lockP)
const sA = await call('eff_team', { op: 'set', member: '成员A', session: 'session-aaa', status: '进行中', next: '等 B' })
eq([sA.action, sA.id], ['added', 'M-01'], 'G5 释放后 set 成功 → M-01')
eq(fs.existsSync(lockP), false, 'G6 成功后锁已释放')
fs.writeFileSync(lockP, 'stale')
const past = new Date(Date.now() - 20000)
fs.utimesSync(lockP, past, past)
const sB = await call('eff_team', { op: 'set', member: '成员B', session: 'session-bbb', status: '进行中', taskId: t1.id })
eq([sB.action, sB.id], ['added', 'M-02'], 'G7 陈旧锁（>10s）可抢 → 正常写入 M-02')
eq(fs.existsSync(lockP), false, 'G8 抢锁成功后锁已释放')
const [c1, c2] = await Promise.all([
  call('eff_team', { op: 'set', member: '成员C', session: 'session-ccc', status: '空闲' }),
  call('eff_team', { op: 'set', member: '成员D', session: 'session-ddd', status: '等回执' }),
])
ok(c1 && c2 && c1.id && c2.id && c1.id !== c2.id, 'G9 并发两次 set 都成功且 id 不同')
const tl = readFile('team.md')
ok(['成员A', '成员B', '成员C', '成员D'].every((m) => tl.includes(m)), 'G10 并发后 4 行都在（无丢更新）')
ok(ledgerEv().filter((e) => e.kind === 'team_set').length >= 4, 'G11 team_set 账 ≥4 行')
await throwsAsync(() => call('eff_team', { op: 'set', member: '成员A', status: '乱写' }), /状态只能是/, 'G12 锁内校验失败 → 报错')
eq(fs.existsSync(lockP), false, 'G13 报错后锁已释放')
const sD = await call('eff_team', { op: 'set', member: '成员A', status: '卡住', blocked: '等 独立评审 额度' })
eq([sD.action, sD.row.status], ['updated', '卡住'], 'G14 之后仍可正常更新（M-01 → 卡住）')

/* ---------- H. team check（只读对账） ---------- */
const bd = path.join(tmp, 'board-test.json')
const br = path.join(tmp, 'bridge-test.json')
const mkBoard = (m) => fs.writeFileSync(bd, JSON.stringify({ entries: m }))
const mkBridge = (arr) => fs.writeFileSync(br, JSON.stringify({ config: { allowedSessions: arr } }))
mkBoard({
  'session-aaa': { sessionId: 'session-aaa', status: 'blocked' },
  'session-bbb': { sessionId: 'session-bbb', status: 'doing' },
  'session-ccc': { sessionId: 'session-ccc', status: 'done' },
  'session-ddd': { sessionId: 'session-ddd', status: 'doing' },
})
mkBridge(['session-aaa', 'session-bbb', 'session-ccc', 'session-ddd', 'session-zzz'])
const ck0 = S.teamCheck(WB, { boardPath: bd, bridgePath: br })
eq([ck0.ok, ck0.issues.length, ck0.checked.teamRows, ck0.checked.boardEntries, ck0.checked.allowed], [true, 0, 4, 4, 5], 'H1 全对齐 → ok、0 issues（白名单多出的 zzz 只进 info）')
ok(ck0.info.some((x) => x.includes('session-zzz')), 'H2 info 提示白名单多出的会话（不算错）')
mkBoard({
  'session-aaa': { sessionId: 'session-aaa', status: 'blocked' },
  'session-bbb': { sessionId: 'session-bbb', status: 'done' },
  'session-ccc': { sessionId: 'session-ccc', status: 'done' },
})
mkBridge(['session-aaa', 'session-bbb', 'session-ccc', 'session-zzz'])
const ck1 = S.teamCheck(WB, { boardPath: bd, bridgePath: br })
ok(ck1.ok === false && ck1.issues.length >= 3, 'H3 错位：台账/看板/白名单对不上 → issues ≥3')
ok(ck1.issues.some((x) => x.includes('成员B') && x.includes('看板=done')), 'H4 报 成员B 台账=进行中 vs 看板=done')
ok(ck1.issues.some((x) => x.includes('成员D') && x.includes('不在桥接白名单')), 'H5 报 成员D 会话不在白名单')
ok(ck1.issues.some((x) => x.includes('成员D') && x.includes('看板里没有')), 'H6 报 成员D 看板里没有该会话条目')
mkBridge(['session-aaa', 'session-bbb', 'session-ccc', 'session-ddd'])
const ck2 = S.teamCheck(WB, { boardPath: path.join(tmp, 'nope.json'), bridgePath: br })
ok(ck2.ok === true && ck2.info.some((x) => x.includes('看板读不到')), 'H7 看板读不到 → 只 info 不算错')
const ledH = ledgerLines().length
const teamH = readFile('team.md')
const ckTool = await call('eff_team', { op: 'check', boardPath: bd, bridgePath: br })
ok(ckTool && ckTool.checked && Array.isArray(ckTool.issues) && typeof ckTool.note === 'string', 'H8 eff_team check 返回结构（checked/issues/note）')
eq([ledgerLines().length, readFile('team.md'), fs.existsSync(lockP)], [ledH, teamH, false], 'H9 check 只读：不写账、不改 team、不加锁')
const ckDefTool = await call('eff_team', { op: 'check' })
ok(ckDefTool && ckDefTool.checked && Array.isArray(ckDefTool.issues), 'H10 eff_team check 默认路径可用（不传 boardPath/bridgePath）')
eq([ledgerLines().length, readFile('team.md')], [ledH, teamH], 'H11 默认 check 也零变更')

/* ---------- I. 不变量 ---------- */
eq(JSON.stringify(snapshotDir(SRC)), baseSnap, 'I1 _fixture 源目录全程未被改（内容级快照）')
ok(ledgerLines().slice(0, baseN).every((l, i) => l === baseLedger[i]), 'I2 旧账本行一字未动（只追加）')
const hitCount = ledgerEv().filter((e) => e.kind === 'recall').length
ok(hitCount >= 3, 'I3 recall 账照常记（D 段 3 次显式召回）')

console.log(`\n== ${pass} passed, ${fail} failed ==`)
if (fail) {
  for (const b of bad) console.log(' - ' + b)
  process.exit(1)
}
