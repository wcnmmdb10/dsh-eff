// v1.1.1 回归：独立评审 18:51 复验 5 项
//  A 两位以上编号（99→100→101，不覆盖/不撞号/可核验）
//  B 标题「部署｜状态：异常」/「部署 | 状态：异常」不误读；｜/|/独立行 状态可读写
//  C eff_log checkpoint 合法
//  D 预期：正文示例判定不算数；$& 字面不展开；重复结果节/已核验拒改；CRLF；｜/| 分隔；写后校验；非法 scope 报错
//  E 基线 _fixture未被测试改动（本文件只动 tmp 副本）
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import * as P from './index.js'
import * as S from './lib/store.js'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const REAL_WB = path.join(HERE, '_fixture')

let pass = 0
let fail = 0
const fails = []
function ok(cond, name) {
  if (cond) pass++
  else {
    fail++
    fails.push(name)
  }
}
function eq(a, b, name) {
  ok(a === b, `${name}（期望 ${JSON.stringify(b)}，实际 ${JSON.stringify(a)}）`)
}
async function throws(fn, re, name) {
  try {
    await fn()
    ok(false, `${name}（应抛错，没抛）`)
  } catch (e) {
    ok(!re || re.test(String(e?.message || e)), `${name}（错信息：${String(e?.message || e).slice(0, 80)}）`)
  }
}

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-eff-v111-'))
function makeWb(name) {
  delete process.env.EFF_WORKBENCH
  const wb = path.join(tmpRoot, name)
  fs.cpSync(REAL_WB, wb, { recursive: true })
  ok(S.resolveWorkbench({ workbench: wb }) === path.resolve(wb), 'resolve 指向 tmp 副本（清掉 env 覆盖）')
  return wb
}
function makeCleanWb(name) {
  const wb = path.join(tmpRoot, name)
  fs.mkdirSync(wb, { recursive: true })
  delete process.env.EFF_WORKBENCH
  ok(S.resolveWorkbench({ workbench: wb }) === path.resolve(wb), 'clean wb 解析到 tmp（清掉 env 覆盖）')
  P.apply({ effect: (fn) => fn(), tools: { register: () => () => {} } }, { workbench: wb })
  try { fs.readdirSync(path.join(wb, 'tasks')).forEach((f) => fs.rmSync(path.join(wb, 'tasks', f))) } catch {}
  return wb
}
function mkTools(wb) {
  const tools = {}
  P.apply({ effect: (fn) => fn(), tools: { register: (d) => ((tools[d.name] = d), () => {}) } }, { workbench: wb })
  return async (name, args) => tools[name].execute(args ?? {}, {})
}
const rd = (wb, rel) => fs.readFileSync(path.join(wb, rel), 'utf8')
const wr = (wb, rel, t) => fs.writeFileSync(path.join(wb, rel), t, 'utf8')
const taskPath = (wb, r) => path.join(wb, String(r.file).replace(/^工作台\//, ''))
const expPath = (wb, id) => path.join(wb, 'expectations', `${id}.md`)
const hashOf = (p) => {
  const t = fs.readFileSync(p, 'utf8')
  let h = 0
  for (let i = 0; i < t.length; i++) h = (h * 31 + t.charCodeAt(i)) >>> 0
  return h
}
const RETRO = { expected: '预期', actual: '实际', gap: '差距', cause: '原因', counterexamples: '没有' }

async function main() {
  const realSnap = (d) => {
    try {
      return fs.readdirSync(path.join(REAL_WB, d)).filter((f) => f.endsWith('.md')).sort().join(',')
    } catch {
      return ''
    }
  }
  const realObsBefore = realSnap('observations')
  const realExpBefore = realSnap('expectations')
  const realLedgerBefore = fs.readFileSync(path.join(REAL_WB, 'ledger.jsonl'), 'utf8')

  /* ================= A：两位以上编号 ================= */
  {
    const wb = makeCleanWb('A')
    const call = mkTools(wb)
    const ids = []
    for (let i = 0; i < 101; i++) ids.push((await call('eff_observe', { kind: 'fact', what: `观察 #${i + 1}` })).id)
    const day = ids[0].split('-')[1]
    eq(ids.length, 101, 'A1 建了 101 条观察')
    eq(new Set(ids).size, 101, 'A2 101 个编号全不重复')
    eq(ids[0], `O-${day}-01`, 'A3 第 1 条 O-…-01')
    eq(ids[98], `O-${day}-99`, 'A4 第 99 条 O-…-99')
    eq(ids[99], `O-${day}-100`, 'A5 第 100 条 O-…-100')
    eq(ids[100], `O-${day}-101`, 'A6 第 101 条 O-…-101（不覆盖 100）')
    eq(fs.readdirSync(path.join(wb, 'observations')).filter((f) => f.endsWith('.md')).length, 101, 'A7 observations 目录 101 个文件')
    ok(rd(wb, `observations/O-${day}-100.md`).includes(`# 观察记录 O-${day}-100`), 'A8 第 100 条正文是 100')
    ok(rd(wb, `observations/O-${day}-101.md`).includes(`# 观察记录 O-${day}-101`), 'A9 第 101 条正文是 101')
    ok(rd(wb, `observations/O-${day}-99.md`).includes('观察 #99'), 'A10 第 99 条内容没被覆盖')
    // 账本里 101 条 observation 摘要对应各自编号
    const led = S.readLedger(wb).filter((e) => e.kind === 'observation')
    eq(led.length, 101, 'A11 ledger 有 101 条 observation')
    eq(new Set(led.map((e) => e.evidence)).size, 101, 'A12 ledger evidence 指向 101 个不同文件')
    ok(led[99].summary.startsWith(`O-${day}-100 `), 'A13 ledger 第 100 条摘要编号是 100')
    ok(led[100].summary.startsWith(`O-${day}-101 `), 'A14 ledger 第 101 条摘要编号是 101')

    const t = await call('eff_task', { title: '编号测试', goal: '两位以上编号' })
    const eids = []
    for (let i = 0; i < 101; i++) eids.push((await call('eff_expect', { taskId: t.id, action: `a${i + 1}`, expect: `e${i + 1}`, check: 'c' })).id)
    eq(eids[98], `E-${day}-99`, 'A15 第 99 条预期 E-…-99')
    eq(eids[99], `E-${day}-100`, 'A16 第 100 条预期 E-…-100')
    eq(eids[100], `E-${day}-101`, 'A17 第 101 条预期 E-…-101')
    eq(new Set(eids).size, 101, 'A18 101 个预期编号全不重复')
    const v100 = await call('eff_verify', { id: eids[99], verdict: 'confirmed', actual: '100 号可核验' })
    ok(v100 && v100.verdict === 'confirmed', 'A19 E-…-100 可核验')
    const v101 = await call('eff_verify', { id: eids[100], verdict: 'partial', actual: '101 号可核验' })
    ok(v101 && v101.verdict === 'partial', 'A20 E-…-101 可核验')
    ok(rd(wb, `expectations/E-${day}-100.md`).includes('已核验（confirmed）'), 'A21 E-…-100 文件状态=已核验')
    ok(rd(wb, `expectations/E-${day}-101.md`).includes('已核验（partial）'), 'A22 E-…-101 文件状态=已核验')
    eq(fs.readdirSync(path.join(wb, 'expectations')).filter((f) => f.endsWith('.md')).length, 101, 'A23 expectations 目录 101 个文件')
    const ov = await call('eff')
    eq(ov.v11.expectations, 101, 'A24 总览 expectations=101')
    eq(ov.v11.pendingExpectations, 99, 'A25 总览 pending=99')
    eq(ov.v11.verified.confirmed, 1, 'A26 总览 confirmed=1')
    eq(ov.v11.verified.partial, 1, 'A27 总览 partial=1')
  }

  /* ================= B：标题不误读；｜/|/独立行 状态读写 ================= */
  {
    const wb = makeWb('B')
    const call = mkTools(wb)
    const r = await call('eff_task', { title: '部署', goal: '标题误读测试' })
    const fp = taskPath(wb, r)
    let text = fs.readFileSync(fp, 'utf8')
    text = text.replace(/^# .*$/m, '# 部署｜状态：异常\n# 部署 | 状态：异常')
    fs.writeFileSync(fp, text, 'utf8')
    eq(S.listTasks(wb).find((t) => t.id === r.id).status, '进行中', 'B1 标题「部署｜状态：异常」不被当状态（读到 进行中）')
    eq(S.findTask(wb, r.id).status, '进行中', 'B2 findTask 同（进行中）')
    const rt = await call('eff_retro', { taskId: r.id, ...RETRO, status: '完成' })
    ok(rt && rt.file && /任务状态→完成/.test(rt.note || ''), 'B3 带 status=完成 的 retro 成功')
    text = fs.readFileSync(fp, 'utf8')
    ok(text.includes('# 部署｜状态：异常') && text.includes('# 部署 | 状态：异常'), 'B4 两个标题原样保留')
    ok(text.includes('**状态**：完成') || text.includes('状态：完成'), 'B5 元数据行状态→完成')
    eq(S.listTasks(wb).find((t) => t.id === r.id).status, '完成', 'B6 读回 完成')
    // ｜ 分隔（无粗体）
    text = text.replace(/- \*\*日期\*\*：[^\n]*/, '- **日期**：2026-12-24 18:00 ｜ 状态：进行中')
    fs.writeFileSync(fp, text, 'utf8')
    eq(S.listTasks(wb).find((t) => t.id === r.id).status, '进行中', 'B7 ｜ 分隔 + 无粗体：读到 进行中')
    S.updateTaskStatus(wb, r.id, '完成')
    text = fs.readFileSync(fp, 'utf8')
    ok(text.includes('状态：完成'), 'B8 ｜ 分隔下更新为 完成')
    ok(text.includes('# 部署｜状态：异常'), 'B9 标题仍原样')
    // | 分隔
    text = text.replace(/- \*\*日期\*\*：[^\n]*/, '- **日期**：2026-12-24 18:00 | 状态：进行中')
    fs.writeFileSync(fp, text, 'utf8')
    eq(S.listTasks(wb).find((t) => t.id === r.id).status, '进行中', 'B10 | 分隔：读到 进行中')
    S.updateTaskStatus(wb, r.id, '完成')
    ok(rd(wb, r.file.replace(/^工作台\//, '')).includes('状态：完成'), 'B11 | 分隔下更新为 完成')
    // 独立行「状态：进行中」
    text = fs.readFileSync(fp, 'utf8').replace(/- \*\*日期\*\*：[^\n]*/, '状态：进行中')
    fs.writeFileSync(fp, text, 'utf8')
    eq(S.listTasks(wb).find((t) => t.id === r.id).status, '进行中', 'B12 独立行 状态：进行中 → 读到 进行中')
    S.updateTaskStatus(wb, r.id, '完成')
    eq(S.listTasks(wb).find((t) => t.id === r.id).status, '完成', 'B13 独立行更新为 完成')
    // 正文里的「…｜状态：异常」不算（放在普通段落）
    text = fs.readFileSync(fp, 'utf8').replace('状态：完成', '状态：完成\n\n备注：上线当天 服务｜状态：异常 只是描述')
    fs.writeFileSync(fp, text, 'utf8')
    eq(S.listTasks(wb).find((t) => t.id === r.id).status, '完成', 'B14 正文里的「…｜状态：异常」不被当状态')
  }

  /* ================= C：eff_log checkpoint ================= */
  {
    const wb = makeWb('C')
    const call = mkTools(wb)
    const r = await call('eff_task', { title: 'C', goal: 'checkpoint' })
    const l = await call('eff_log', { taskId: r.id, kind: 'checkpoint', summary: '做了一半：已改 store，待写测试' })
    ok(l && l.event && l.event.kind === 'checkpoint', 'C1 eff_log kind=checkpoint 成功')
    const led = S.readLedger(wb)
    eq(led[led.length - 1].kind, 'checkpoint', 'C2 ledger 末行 kind=checkpoint')
    const ov = await call('eff')
    await throws(() => call('eff_log', { taskId: r.id, kind: 'bogus', summary: 'x' }), /kind 只能是/, 'C3 非法 kind 报错')
    ok(ov && ov.counts, 'C4 总览仍可读')
  }

  /* ================= D：预期解析/替换健壮性 ================= */
  {
    const wb = makeWb('D')
    const call = mkTools(wb)
    // 基线取基线 _fixture「此刻」的统计（工作台会随真实任务增长；不写死数字）
    const ovBase = await call('eff')
    const baseConfirmed = ovBase.v11.verified.confirmed
    const basePending = ovBase.v11.pendingExpectations
    const baseExp = ovBase.v11.expectations
    const basePartial = ovBase.v11.verified.partial
    const baseRefuted = ovBase.v11.verified.refuted
    const baseUnknown = ovBase.v11.verified.unknown
    const baseInvalid = ovBase.v11.invalidExpectations
    const t = await call('eff_task', { title: 'D', goal: '预期健壮性' })
    const ov0 = await call('eff')
    eq(ov0.v11.verified.confirmed, baseConfirmed, `D0 副本继承基线 _fixture既有 confirmed=${baseConfirmed}`)

    // D1 正文里的示例判定不算数
    const e1 = await call('eff_expect', { taskId: t.id, action: 'a1', expect: 'x1', check: 'y1' })
    let tx = rd(wb, `expectations/${e1.id}.md`)
    tx += '\n## 备注示例\n\n示例: - **判定**：confirmed（只是举例，不是结果）\n'
    wr(wb, `expectations/${e1.id}.md`, tx)
    let ov = await call('eff')
    eq(ov.v11.verified.confirmed, baseConfirmed, 'D1 正文示例「- **判定**：confirmed」不计入 confirmed')
    eq(ov.v11.pendingExpectations, basePending + 1, `D2 该预期仍算待验证（pending=${basePending + 1}）`)
    // D3 actual 含 $& / $' / $` 字面（replace 展开坑）
    const weird = "结果里含 $& 与 $' 与 $` 字面，不能被展开"
    const v1 = await call('eff_verify', { id: e1.id, verdict: 'confirmed', actual: weird, evidence: 'ev1' })
    ok(v1 && v1.verdict === 'confirmed', 'D3 verify 成功')
    tx = rd(wb, `expectations/${e1.id}.md`)
    ok(tx.includes(weird), 'D4 actual 的 $& / $\' / $` 原样保留（没被 String.replace 展开）')
    ok(tx.includes('已核验（confirmed）'), 'D5 状态行=已核验（confirmed）')
    eq((tx.match(/^## 结果验证/gm) || []).length, 1, 'D6 结果节只有 1 个')
    ok(!tx.includes('（还没验；干完用 eff_verify 补）'), 'D7 占位说明被替换掉')
    ov = await call('eff')
    eq(ov.v11.verified.confirmed, baseConfirmed + 1, `D8 confirmed=${baseConfirmed + 1}（原 ${baseConfirmed} + 本次 1）`)
    eq(ov.v11.pendingExpectations, basePending, `D9 pending=${basePending}`)
    // D10 重复核验被拒 + 文件不动
    const h1 = hashOf(expPath(wb, e1.id))
    await throws(() => call('eff_verify', { id: e1.id, verdict: 'refuted', actual: '再改' }), /不重复核验|不是「待验证」/, 'D10 重复核验被拒')
    eq(hashOf(expPath(wb, e1.id)), h1, 'D11 重复核验被拒后文件未动')
    // D12 重复结果节 → 拒 + 文件不动
    const e2 = await call('eff_expect', { taskId: t.id, action: 'a2', expect: 'x2', check: 'y2' })
    wr(wb, `expectations/${e2.id}.md`, rd(wb, `expectations/${e2.id}.md`) + '\n## 结果验证\n\n- **判定**：refuted\n')
    const h2 = hashOf(expPath(wb, e2.id))
    await throws(() => call('eff_verify', { id: e2.id, verdict: 'confirmed', actual: 'x' }), /2 个「## 结果验证」节/, 'D12 重复结果节被拒')
    eq(hashOf(expPath(wb, e2.id)), h2, 'D13 重复结果节被拒后文件未动')
    // D14 CRLF 卡
    const e3 = await call('eff_expect', { taskId: t.id, action: 'a3', expect: 'x3', check: 'y3' })
    wr(wb, `expectations/${e3.id}.md`, rd(wb, `expectations/${e3.id}.md`).replace(/\n/g, '\r\n'))
    const v3 = await call('eff_verify', { id: e3.id, verdict: 'confirmed', actual: 'crlf 卡也能核验' })
    ok(v3 && v3.verdict === 'confirmed', 'D14 CRLF 卡 verify 成功')
    tx = rd(wb, `expectations/${e3.id}.md`)
    ok(!tx.includes('\r'), 'D15 写回为 LF（无 \\r）')
    eq((tx.match(/^## 结果验证/gm) || []).length, 1, 'D16 CRLF 卡结果节只有 1 个')
    ok(!tx.includes('（还没验；干完用 eff_verify 补）'), 'D17 CRLF 卡占位被替换')
    ok(tx.includes('已核验（confirmed）'), 'D18 CRLF 卡状态=已核验（confirmed）')
    // D19 ｜ 分隔卡
    const e4 = await call('eff_expect', { taskId: t.id, action: 'a4', expect: 'x4', check: 'y4' })
    let t4 = rd(wb, `expectations/${e4.id}.md`).replace(' │ **状态**：待验证', ' ｜ 状态：待验证')
    wr(wb, `expectations/${e4.id}.md`, t4)
    const v4 = await call('eff_verify', { id: e4.id, verdict: 'partial', actual: '｜ 分隔' })
    ok(v4 && v4.verdict === 'partial', 'D19 ｜ 分隔卡 verify 成功')
    t4 = rd(wb, `expectations/${e4.id}.md`)
    ok(t4.includes('状态：已核验（partial）') && !t4.includes('待验证'), 'D20 ｜ 分隔卡状态写成 已核验（partial）')
    eq((t4.match(/^## 结果验证/gm) || []).length, 1, 'D21 ｜ 分隔卡结果节 1 个')
    // D22 | 分隔卡
    const e5 = await call('eff_expect', { taskId: t.id, action: 'a5', expect: 'x5', check: 'y5' })
    wr(wb, `expectations/${e5.id}.md`, rd(wb, `expectations/${e5.id}.md`).replace(' │ **状态**：待验证', ' | **状态**：待验证'))
    const v5 = await call('eff_verify', { id: e5.id, verdict: 'refuted', actual: '| 分隔' })
    ok(v5 && v5.verdict === 'refuted', 'D22 | 分隔卡 verify 成功')
    ok(rd(wb, `expectations/${e5.id}.md`).includes('已核验（refuted）'), 'D23 | 分隔卡状态写成 已核验（refuted）')
    // D24 独立行状态
    const e6 = await call('eff_expect', { taskId: t.id, action: 'a6', expect: 'x6', check: 'y6' })
    wr(wb, `expectations/${e6.id}.md`, rd(wb, `expectations/${e6.id}.md`).replace(/- \*\*时间\*\*：[^\n]*/, '状态：待验证'))
    const v6 = await call('eff_verify', { id: e6.id, verdict: 'unknown', actual: '独立行' })
    ok(v6 && v6.verdict === 'unknown', 'D24 独立行状态卡 verify 成功')
    ok(rd(wb, `expectations/${e6.id}.md`).includes('状态：已核验（unknown）'), 'D25 独立行状态写成 已核验（unknown）')
    // D26 汇总
    ov = await call('eff')
    eq(ov.v11.verified.confirmed, baseConfirmed + 2, `D26 confirmed=${baseConfirmed + 2}（原 ${baseConfirmed} + e1 + e3）`)
    eq(ov.v11.verified.partial, basePartial + 1, `D27 partial=${basePartial + 1}（原 ${basePartial} + e4）`)
    eq(ov.v11.verified.refuted, baseRefuted + 1, `D28 refuted=${baseRefuted + 1}（原 ${baseRefuted} + e5；e2 重复结果节=坏卡，不再计入 refuted）`)
    eq(ov.v11.verified.unknown, baseUnknown + 1, `D29 unknown=${baseUnknown + 1}（原 ${baseUnknown} + e6）`)
    eq(ov.v11.pendingExpectations, basePending, `D30 pending=${basePending}（e2 重复结果节算坏卡，不算待验）`)
    eq(ov.v11.invalidExpectations, baseInvalid + 1, `D30b invalidExpectations=${baseInvalid + 1}（原 ${baseInvalid} + e2）`)
    ok(baseInvalid >= 5 || ov.v11.invalidExamples.includes(`${e2.id}.md`), 'D30c invalidExamples 列出 e2 文件名（前 5 条满时改由计数兜底）')
    eq(ov.v11.expectations, baseExp + 6, `D31 expectations=${baseExp + 6}（原 ${baseExp} + e1..e6）`)
    // D32 非法 scope 报错（v1.1 修过；这里压一遍）
    await throws(() => call('eff_find', { scope: 'bogus' }), /scope 只能是/, 'D32 非法 scope 报错')
    // D33 verify 未知 id / bad verdict / 空 actual
    await throws(() => call('eff_verify', { id: 'E-20990101-01', verdict: 'confirmed', actual: 'x' }), /找不到预期/, 'D33 未知 id 报错')
    await throws(() => call('eff_verify', { id: e2.id, verdict: 'ok', actual: 'x' }), /verdict 只能是/, 'D34 非法 verdict 报错')
    await throws(() => call('eff_verify', { id: e2.id, verdict: 'confirmed', actual: '  ' }), /actual/, 'D35 空 actual 报错')
    await throws(() => call('eff_expect', { taskId: t.id, action: 'a', expect: 'x' }), /check/, 'D36 expect 缺 check 报错')
    await throws(() => call('eff_observe', { kind: 'assumption', what: '没有 howKnow' }), /howKnow/, 'D37 假设缺 howKnow 报错')
    await throws(() => call('eff_observe', { kind: 'fact', what: 'x', taskId: 'T-20990101-001' }), /找不到任务/, 'D38 observe 的 taskId 不存在报错')
  }

  /* ================= E：基线 _fixture未被碰 ================= */
  eq(realSnap('observations'), realObsBefore, 'E1 基线 _fixture observations 前后快照一致')
  eq(realSnap('expectations'), realExpBefore, 'E2 基线 _fixture expectations 前后快照一致')
  eq(fs.readFileSync(path.join(REAL_WB, 'ledger.jsonl'), 'utf8'), realLedgerBefore, 'E3 基线 _fixture ledger 未动')
}

main()
  .catch((e) => {
    fail++
    fails.push('UNCAUGHT: ' + (e?.stack || e))
  })
  .finally(() => {
    try {
      fs.rmSync(tmpRoot, { recursive: true, force: true })
    } catch {}
    console.log(`\n== ${pass} passed, ${fail} failed ==`)
    for (const f of fails) console.log(' -', f)
    process.exitCode = fail ? 1 : 0
  })
