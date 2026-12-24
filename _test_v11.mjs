// dsh-eff v1.1 测试：环境观察 / 事实与假设 / 行动预期 / 结果验证 / 总览与检索。
// 跑法：node _test_v11.mjs （_fixture 复制到临时目录跑，不碰 _fixture 基线）
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import * as plugin from './index.js'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const SRC = path.join(HERE, '_fixture')
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-eff-v11-'))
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
const read = (p) => fs.readFileSync(path.join(WB, p), 'utf8')
const ledgerLines = () => fs.readFileSync(path.join(WB, 'ledger.jsonl'), 'utf8').replace(/\r\n/g, '\n').split('\n').filter(Boolean)
const nowD = new Date()
const DAY = `${nowD.getFullYear()}${String(nowD.getMonth() + 1).padStart(2, '0')}${String(nowD.getDate()).padStart(2, '0')}`
const t1Id = fs.readdirSync(path.join(WB, 'tasks'))[0].match(/^T-\d{8}-\d{3}/)[0]
const realWb = path.join(HERE, '_fixture')
const realLedgerBefore = fs.readFileSync(path.join(realWb, 'ledger.jsonl'), 'utf8').replace(/\r\n/g, '\n').split('\n').filter(Boolean).length
// J4（独立评审 18:51 指出的）：不再假设基线 _fixture没有 observations/expectations —— 记前后快照对比
const realSnap = (d) => {
  try {
    return fs.readdirSync(path.join(realWb, d)).filter((f) => f.endsWith('.md')).sort().join(',')
  } catch {
    return ''
  }
}
const realObsBefore = realSnap('observations')
const realExpBefore = realSnap('expectations')

async function main() {
  /* ---------- A. 注册 ---------- */
  const names = Object.keys(tools).sort()
  eq(names, ['eff', 'eff_beliefs', 'eff_believe', 'eff_brief', 'eff_case', 'eff_digest', 'eff_expect', 'eff_find', 'eff_heuristic', 'eff_log', 'eff_observe', 'eff_recall', 'eff_retro', 'eff_task', 'eff_team', 'eff_time', 'eff_verify'], 'A1 15 个工具都注册（v1.2 加 eff_believe / eff_beliefs）')
  ok(tools.eff_observe.parameters.required.includes('kind') && tools.eff_observe.parameters.required.includes('what'), 'A2 eff_observe 必填 kind+what')
  ok(['taskId', 'action', 'expect', 'check'].every((k) => tools.eff_expect.parameters.required.includes(k)), 'A3 eff_expect 必填 taskId+action+expect+check')
  ok(['id', 'actual', 'verdict'].every((k) => tools.eff_verify.parameters.required.includes(k)), 'A4 eff_verify 必填 id+actual+verdict')
  eq(tools.eff_observe.parameters.properties.kind.enum, ['fact', 'assumption', 'inference'], 'A5 observe kind enum')
  eq(tools.eff_verify.parameters.properties.verdict.enum, ['confirmed', 'partial', 'refuted', 'unknown'], 'A6 verify verdict enum')
  ok(tools.eff_observe.isConcurrencySafe() === false && tools.eff_expect.isConcurrencySafe() === false && tools.eff_verify.isConcurrencySafe() === false, 'A7 三个新写工具非并发安全')

  /* ---------- B. 初始 v11 统计 ---------- */
  const ov0 = await call('eff')
  eq(ov0.v11, { observations: 0, assumptions: 0, expectations: 0, pendingExpectations: 0, verified: { confirmed: 0, partial: 0, refuted: 0, unknown: 0 }, invalidExpectations: 0, invalidExamples: [] }, 'B1 初始 v11 计数全 0')
  ok(!!ov0.tools.eff_observe && !!ov0.tools.eff_expect && !!ov0.tools.eff_verify && String(ov0.tools.eff_observe).includes('observations/'), 'B2 总览 tools 含新工具')
  ok(String(ov0.flow).includes('eff_observe') && String(ov0.flow).includes('eff_verify'), 'B3 总览流程含 observe/expect/verify')
  ok(String(ov0.boundary).includes('事实/假设'), 'B4 边界含事实/假设分开')
  const idx0 = await call('eff_find')
  eq(idx0.observations, [], 'B5 索引：observations 初始空')
  eq(idx0.expectations, [], 'B6 索引：expectations 初始空')

  /* ---------- C. observe 负例（零变更） ---------- */
  const ledger0 = ledgerLines().length
  await throwsAsync(() => call('eff_observe', { what: 'x' }), /kind 只能是/, 'C1 缺 kind 报错')
  await throwsAsync(() => call('eff_observe', { kind: 'guess', what: 'x' }), /kind 只能是/, 'C2 kind 乱写报错')
  await throwsAsync(() => call('eff_observe', { kind: 'fact' }), /需要 what/, 'C3 缺 what 报错')
  await throwsAsync(() => call('eff_observe', { kind: 'assumption', what: 'x' }), /howKnow/, 'C4 假设缺 howKnow 报错')
  await throwsAsync(() => call('eff_observe', { kind: 'inference', what: 'x' }), /howKnow/, 'C5 推断缺 howKnow 报错')
  await throwsAsync(() => call('eff_observe', { kind: 'fact', what: 'x', confidence: '很高' }), /confidence 只能是/, 'C6 confidence 乱写报错')
  await throwsAsync(() => call('eff_observe', { kind: 'fact', what: 'x', taskId: 'T-19990101-001' }), /找不到任务/, 'C7 taskId 不存在报错')
  ok(!fs.existsSync(path.join(WB, 'observations')) || fs.readdirSync(path.join(WB, 'observations')).length === 0, 'C8 负例后 observations 仍空')
  eq(ledgerLines().length, ledger0, 'C9 负例零变更：ledger 行数不变')

  /* ---------- D. observe 正例 ---------- */
  const o1 = await call('eff_observe', { kind: 'fact', what: '工作台有 13 个文件（fixture 基线）', evidence: 'ls _fixture', confidence: '高' })
  eq(o1.id, `O-${DAY}-01`, 'D1 第一个观察编号 O-YYYYMMDD-01')
  eq(o1.file, `工作台/observations/O-${DAY}-01.md`, 'D2 观察文件路径')
  const o1txt = read(`observations/O-${DAY}-01.md`)
  ok(o1txt.includes('**类型**：fact（事实') && o1txt.includes('工作台有 13 个文件') && o1txt.includes('## 看到了什么'), 'D3 观察卡含类型/正文')
  ok(ledgerLines().at(-1).includes('"kind":"observation"') && ledgerLines().at(-1).includes(o1.id), 'D4 ledger 末条 = observation')
  const o2 = await call('eff_observe', { kind: 'assumption', what: '用户可能想把 v1.1 当默认流程', howKnow: '下次用 eff 总览看 flow 是否含 eff_verify；或问用户', source: '独立评审 15:4x 回复' })
  eq(o2.id, `O-${DAY}-02`, 'D5 第二个观察编号 02')
  ok(o2.confidence === '中' && o2.kindLabel.includes('假设'), 'D6 假设默认置信度 中')
  const o2txt = read(`observations/O-${DAY}-02.md`)
  ok(o2txt.includes('assumption（假设') && o2txt.includes('下次用 eff 总览看 flow'), 'D7 假设卡含 howKnow')
  const o3 = await call('eff_observe', { kind: 'inference', what: '工作台现状没被测试动过', howKnow: '对比 _fixture 与基线 _fixture audit；动过就是推断错', confidence: '低', taskId: t1Id })
  eq(o3.id, `O-${DAY}-03`, 'D8 第三个观察编号 03')
  eq(o3.taskId, t1Id, 'D9 带 taskId 的观察回显 taskId')
  ok(lossless(o1) && lossless(o2) && lossless(o3), 'D10 观察返回值 JSON 无损（无 undefined）')
  ok(o2txt.length > 0 && fs.existsSync(path.join(WB, 'observations', `O-${DAY}-03.md`)), 'D11 观察文件落盘')

  /* ---------- E. expect 负例（零变更） ---------- */
  const ledgerE0 = ledgerLines().length
  await throwsAsync(() => call('eff_expect', { action: 'a', expect: 'e', check: 'c' }), /需要 taskId/, 'E1 缺 taskId 报错')
  await throwsAsync(() => call('eff_expect', { taskId: 'T-19990101-001', action: 'a', expect: 'e', check: 'c' }), /找不到任务/, 'E2 taskId 不存在报错')
  await throwsAsync(() => call('eff_expect', { taskId: t1Id, expect: 'e', check: 'c' }), /需要 action/, 'E3 缺 action 报错')
  await throwsAsync(() => call('eff_expect', { taskId: t1Id, action: 'a', check: 'c' }), /需要 expect/, 'E4 缺 expect 报错')
  await throwsAsync(() => call('eff_expect', { taskId: t1Id, action: 'a', expect: 'e' }), /需要 check/, 'E5 缺 check 报错')
  ok(!fs.existsSync(path.join(WB, 'expectations')) || fs.readdirSync(path.join(WB, 'expectations')).length === 0, 'E6 负例后 expectations 仍空')
  eq(ledgerLines().length, ledgerE0, 'E7 负例零变更：ledger 行数不变')

  /* ---------- F. expect 正例 ---------- */
  const e1 = await call('eff_expect', { taskId: t1Id, action: '给 dsh-eff 加 v1.1 观察/预期/验证三工具', expect: '3 个新工具可用；_test_v11 全过；旧 _test.mjs 仍过', check: '跑 _test_v11.mjs 与 _test.mjs；基线 _fixture eff 总览出现 v11 字段', baseline: '无 v1.1：无 observations/expectations 目录' })
  eq(e1.id, `E-${DAY}-01`, 'F1 第一个预期编号 E-YYYYMMDD-01')
  eq(e1.status, '待验证', 'F2 新预期状态=待验证')
  const e1txt = read(`expectations/E-${DAY}-01.md`)
  ok(e1txt.includes('│ **状态**：待验证') && e1txt.includes('## 预期') && e1txt.includes('## 怎么知道（检验标准）') && e1txt.includes('## 结果验证') && e1txt.includes('（还没验；干完用 eff_verify 补）'), 'F3 预期卡结构完整')
  ok(e1txt.includes('给 dsh-eff 加 v1.1') && e1txt.includes('3 个新工具可用') && e1txt.includes('无 v1.1'), 'F4 预期卡含 action/expect/baseline')
  ok(ledgerLines().at(-1).includes('"kind":"expectation"') && ledgerLines().at(-1).includes(e1.id), 'F5 ledger 末条 = expectation')
  const e2 = await call('eff_expect', { taskId: t1Id, action: '跑一次基线 _fixture试跑', expect: '失败', check: '看看会不会失败', baseline: '无' })
  eq(e2.id, `E-${DAY}-02`, 'F6 第二个预期编号 02')
  ok(lossless(e1) && lossless(e2), 'F7 预期返回值 JSON 无损')

  /* ---------- G. verify 负例（零变更） ---------- */
  const e1Before = read(`expectations/E-${DAY}-01.md`)
  const e2Before = read(`expectations/E-${DAY}-02.md`)
  const ledgerV0 = ledgerLines().length
  await throwsAsync(() => call('eff_verify', { actual: 'a', verdict: 'confirmed' }), /需要 id/, 'G1 缺 id 报错')
  await throwsAsync(() => call('eff_verify', { id: 'E-bad', actual: 'a', verdict: 'confirmed' }), /形如/, 'G2 id 格式错报错')
  await throwsAsync(() => call('eff_verify', { id: `E-${DAY}-99`, actual: 'a', verdict: 'confirmed' }), /找不到预期/, 'G3 id 不存在报错')
  await throwsAsync(() => call('eff_verify', { id: e1.id, actual: 'a' }), /verdict 只能是/, 'G4 缺 verdict 报错')
  await throwsAsync(() => call('eff_verify', { id: e1.id, actual: 'a', verdict: 'ok' }), /verdict 只能是/, 'G5 verdict 乱写报错')
  await throwsAsync(() => call('eff_verify', { id: e1.id, verdict: 'confirmed' }), /需要 actual/, 'G6 缺 actual 报错')
  eq(read(`expectations/E-${DAY}-01.md`), e1Before, 'G7 负例零变更：E1 文件不变')
  eq(ledgerLines().length, ledgerV0, 'G8 负例零变更：ledger 行数不变')

  /* ---------- H. verify 正例 ---------- */
  const v1 = await call('eff_verify', { id: e1.id, actual: '三工具上线，_test_v11 全过，_test.mjs 仍过', verdict: 'confirmed', evidence: '_test_v11.mjs + _test.mjs 输出' })
  ok(v1.verdict === 'confirmed' && v1.matched === true && v1.label === '一致' && v1.status === '已核验', 'H1 confirmed 返回形状')
  ok(lossless(v1), 'H2 verify 返回值 JSON 无损')
  const v2 = await call('eff_verify', { id: e2.id, actual: '试跑没失败，反而全过', verdict: 'refuted', evidence: '试跑输出', note: '预期写错了' })
  ok(v2.verdict === 'refuted' && v2.matched === false && v2.label === '不一致', 'H3 refuted 返回形状')
  ok(String(v2.note).includes('回头看假设'), 'H4 不一致提示回头看假设（不硬圆）')
  const e1txt2 = read(`expectations/E-${DAY}-01.md`)
  ok(e1txt2.includes('│ **状态**：已核验（confirmed）'), 'H5 状态行已改为已核验')
  ok(!e1txt2.includes('待验证') && !e1txt2.includes('（还没验；干完用 eff_verify 补）'), 'H6 占位与待验证字样已清除')
  ok(e1txt2.includes('## 结果验证（') && e1txt2.includes('- **判定**：confirmed（一致）') && e1txt2.includes('三工具上线') && e1txt2.includes('_test_v11.mjs + _test.mjs 输出'), 'H7 结果验证节写入 actual/判定/证据')
  const e2txt2 = read(`expectations/E-${DAY}-02.md`)
  ok(e2txt2.includes('│ **状态**：已核验（refuted）') && e2txt2.includes('- **判定**：refuted（不一致）') && e2txt2.includes('- **备注**：预期写错了'), 'H8 E2 文件写入 refuted/备注')
  ok(ledgerLines().at(-2).includes('"kind":"verification"') && ledgerLines().at(-1).includes('"kind":"verification"'), 'H9 ledger 两条 verification')
  const ledgerAfterV = ledgerLines().length
  await throwsAsync(() => call('eff_verify', { id: e1.id, actual: 'again', verdict: 'confirmed' }), /不重复核验|不是「待验证」/, 'H10 重复核验报错')
  eq(read(`expectations/E-${DAY}-01.md`), e1txt2, 'H11 重复核验后文件不变')
  eq(ledgerLines().length, ledgerAfterV, 'H12 重复核验后 ledger 不变')

  /* ---------- I. 总览 / 检索 ---------- */
  const e3 = await call('eff_expect', { taskId: t1Id, action: '留一个待验证的预期', expect: '一直待验证', check: '看 overview.v11.pendingExpectations', baseline: '无' })
  const ov1 = await call('eff')
  eq(ov1.v11, { observations: 3, assumptions: 1, expectations: 3, pendingExpectations: 1, verified: { confirmed: 1, partial: 0, refuted: 1, unknown: 0 }, invalidExpectations: 0, invalidExamples: [] }, 'I1 v11 统计正确（3 观察/1 假设/3 预期/1 待验证/1 一致 1 不一致）')
  ok(lossless(ov1) && lossless(ov1.v11), 'I2 总览 JSON 无损')
  const f1 = await call('eff_find', { query: '工作台有 13 个文件', scope: 'all' })
  ok(f1.matches.length >= 1 && f1.matches[0].file.includes('observations/'), 'I3 全库检索「工作台有 13 个文件」命中观察卡')
  const f2 = await call('eff_find', { query: '三工具上线', scope: 'expectations' })
  ok(f2.matches.length >= 1 && f2.matches.every((m) => m.file.includes('expectations/')), 'I4 scope=expectations 只搜预期')
  const f3 = await call('eff_find', { query: '工作台有 13 个文件', scope: 'observations' })
  ok(f3.matches.length >= 1 && f3.matches.every((m) => m.file.includes('observations/')), 'I5 scope=observations 只搜观察')
  const idx1 = await call('eff_find')
  ok(idx1.observations.length === 3 && idx1.expectations.length === 3, 'I6 索引列出 3 观察 3 预期')
  ok(idx1.observations.every((n) => /^O-\d{8}-\d{2}\.md$/.test(n)) && idx1.expectations.every((n) => /^E-\d{8}-\d{2}\.md$/.test(n)), 'I7 索引文件名格式')
  await throwsAsync(() => call('eff_find', { scope: 'nope', query: 'x' }), /scope/, 'I8 scope 非法报错')

  /* ---------- J. 兼容与基线 _fixture ---------- */
  const dg = await call('eff_digest', { period: '2026-12-24' })
  ok(dg && String(dg.file).startsWith('工作台/meta/'), 'J1 digest 仍可跑（兼容）')
  ok(dg.counts && typeof dg.counts.tasks === 'number', 'J2 digest counts 形状不变')
  // 真实 工作台 未被本测试碰
  const realLedgerAfter = fs.readFileSync(path.join(realWb, 'ledger.jsonl'), 'utf8').replace(/\r\n/g, '\n').split('\n').filter(Boolean).length
  eq(realLedgerAfter, realLedgerBefore, 'J3 基线 _fixture ledger 未被碰')
  eq(realSnap('observations'), realObsBefore, 'J4a 基线 _fixture observations 未被测试改动（前后快照一致）')
  eq(realSnap('expectations'), realExpBefore, 'J4b 基线 _fixture expectations 未被测试改动（前后快照一致）')
}

main()
  .catch((e) => {
    fail++
    fails.push('UNCAUGHT: ' + (e?.stack || e))
  })
  .finally(() => {
    try {
      fs.rmSync(tmp, { recursive: true, force: true })
    } catch {}
    console.log(`\n== ${pass} passed, ${fail} failed ==`)
    for (const f of fails) console.log(' -', f)
    process.exitCode = fail ? 1 : 0
  })
