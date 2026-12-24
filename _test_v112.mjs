// v1.1.2 回归：独立评审 19:05 第四轮 2 项
//  R 工作台目录解析：env > config > 默认；显式无效直接报错不回退；默认用模拟 HOME 测（不碰真实）
//  S 预期卡结构：入库拒保留标题/判定行；overview 与 verify 统一结构校验（唯一结果节/唯一判定/状态一致）；坏卡单列不计成功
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
    ok(!re || re.test(String(e?.message || e)), `${name}（错信息：${String(e?.message || e).slice(0, 90)}）`)
  }
}

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-eff-v112-'))
const HOME0 = { USERPROFILE: process.env.USERPROFILE, HOME: process.env.HOME, EFF: process.env.EFF_WORKBENCH }
function restoreEnv() {
  if (HOME0.EFF === undefined) delete process.env.EFF_WORKBENCH
  else process.env.EFF_WORKBENCH = HOME0.EFF
  if (HOME0.USERPROFILE === undefined) delete process.env.USERPROFILE
  else process.env.USERPROFILE = HOME0.USERPROFILE
  if (HOME0.HOME === undefined) delete process.env.HOME
  else process.env.HOME = HOME0.HOME
}
function makeWb(name) {
  delete process.env.EFF_WORKBENCH
  const wb = path.join(tmpRoot, name)
  fs.cpSync(REAL_WB, wb, { recursive: true })
  for (const d of ['tasks', 'briefs', 'retros', 'cases', 'observations', 'expectations', 'meta']) {
    const dir = path.join(wb, d)
    if (fs.existsSync(dir)) for (const f of fs.readdirSync(dir)) fs.rmSync(path.join(dir, f))
  }
  fs.writeFileSync(path.join(wb, 'ledger.jsonl'), '')
  return wb
}
function mkTools(wb) {
  const tools = {}
  P.apply({ effect: (fn) => fn(), tools: { register: (d) => ((tools[d.name] = d), () => {}) } }, { workbench: wb })
  return async (name, args) => tools[name].execute(args ?? {}, {})
}

async function main() {
  delete process.env.EFF_WORKBENCH
  const realSnap = () =>
    JSON.stringify({
      exps: (() => {
        try {
          return fs.readdirSync(path.join(REAL_WB, 'expectations')).sort()
        } catch {
          return []
        }
      })(),
      ledger: (() => {
        try {
          return fs.readFileSync(path.join(REAL_WB, 'ledger.jsonl'), 'utf8')
        } catch {
          return ''
        }
      })(),
    })
  const realBefore = realSnap()

  /* ============ R：工作台目录解析 ============ */
  const noSuch = path.join(tmpRoot, 'no-such-dir')
  await throws(() => S.resolveWorkbench({ workbench: noSuch }), /显式指定无效|工作台目录不存在/, 'R1 显式 config 不存在 → 报错（不回退）')
  const wbA = makeWb('R-env')
  const wbB = makeWb('R-cfg')
  process.env.EFF_WORKBENCH = noSuch
  await throws(() => S.resolveWorkbench({}), /显式指定无效/, 'R2 env 指向不存在 → 报错')
  await throws(() => S.resolveWorkbench({ workbench: wbB }), /显式指定无效/, 'R3 env 无效优先于 config（不会改用 config/默认）')
  process.env.EFF_WORKBENCH = wbA
  eq(S.resolveWorkbench({}), path.resolve(wbA), 'R4 env 有效 → env 赢（无 config）')
  eq(S.resolveWorkbench({ workbench: wbB }), path.resolve(wbA), 'R5 env 赢过 config')
  process.env.EFF_WORKBENCH = '   '
  eq(S.resolveWorkbench({ workbench: wbB }), path.resolve(wbB), 'R6 空白 env 视作未指定 → config')
  delete process.env.EFF_WORKBENCH
  eq(S.resolveWorkbench({ workbench: wbB }), path.resolve(wbB), 'R7 无 env → config')
  const afile = path.join(tmpRoot, 'a-file.txt')
  fs.writeFileSync(afile, 'x')
  await throws(() => S.resolveWorkbench({ workbench: afile }), /显式指定无效|工作台目录不存在/, 'R8 显式路径是文件 → 报错')
  // 默认目录：用模拟 HOME 测（不碰基线）
  const fakeHome = path.join(tmpRoot, 'home')
  const fakeDefault = path.join(fakeHome, 'Downloads', '主 AI', '工作台')
  fs.mkdirSync(fakeDefault, { recursive: true })
  process.env.USERPROFILE = fakeHome
  process.env.HOME = fakeHome
  eq(S.resolveWorkbench({}), path.resolve(fakeDefault), 'R9 未指定 → 默认（模拟 HOME）')
  const fakeHome2 = path.join(tmpRoot, 'home2')
  fs.mkdirSync(fakeHome2, { recursive: true })
  process.env.USERPROFILE = fakeHome2
  process.env.HOME = fakeHome2
  await throws(() => S.resolveWorkbench({}), /默认工作台目录不存在/, 'R10 默认目录缺失 → 报错')
  restoreEnv()
  const wbT = makeWb('R-tools')
  eq(S.resolveWorkbench({ workbench: wbT }), path.resolve(wbT), 'R11 工具 config → 解析到 tmp')
  const callT = mkTools(wbT)
  const idxT = await callT('eff_find')
  eq(idxT.expectations.length, 0, 'R12 tmp 工具可用且是空库（没碰基线 _fixture）')

  /* ============ S：预期卡结构 ============ */
  const wb = makeWb('S')
  const call = mkTools(wb)
  const t = await call('eff_task', { title: 'v1.1.2 结构校验', goal: '测保留结构拒绝与坏卡单列' })
  const expCount = () => {
    try {
      return fs.readdirSync(path.join(wb, 'expectations')).length
    } catch {
      return 0
    }
  }
  const ledCount = () => fs.readFileSync(path.join(wb, 'ledger.jsonl'), 'utf8').split('\n').filter(Boolean).length
  const n0 = expCount()
  const l0 = ledCount()
  await throws(
    () => call('eff_expect', { taskId: t.id, action: 'a', expect: '示例模板\n## 结果验证\n- **判定**：confirmed', check: 'c' }),
    /保留结构/,
    'S1 expect 含独占「## 结果验证」→ 拒',
  )
  eq(expCount(), n0, 'S2 被拒不建 E 卡')
  eq(ledCount(), l0, 'S3 被拒不记 ledger')
  await throws(() => call('eff_expect', { taskId: t.id, action: 'a', expect: 'x', check: '- **判定**：confirmed' }), /保留结构/, 'S4 check 含独占判定行 → 拒')
  await throws(() => call('eff_expect', { taskId: t.id, action: '## 结果验证', expect: 'x', check: 'c' }), /保留结构/, 'S5 action 含结果节标题 → 拒')
  await throws(
    () => call('eff_expect', { taskId: t.id, action: 'a', expect: 'x', check: 'c', baseline: 'x\n- **判定**：partial' }),
    /保留结构/,
    'S6 baseline 含判定行 → 拒',
  )
  eq(expCount(), n0, 'S7 连续被拒后仍无新 E 卡')
  // 行内提到不算（允许）
  const e0 = await call('eff_expect', { taskId: t.id, action: '跑测试', expect: '示例：- **判定**：confirmed（行内示例不算判定）', check: '跑 _test_v11' })
  ok(/^E-\d{8}-\d{2,}$/.test(e0.id), 'S8 行内示例可创建 E 卡')
  const p0 = path.join(wb, 'expectations', `${e0.id}.md`)
  const origE0 = fs.readFileSync(p0, 'utf8')
  let ov = await call('eff')
  eq(ov.v11.pendingExpectations, 1, 'S9 新卡 pending=1（行内示例不算判定）')
  eq(ov.v11.invalidExpectations, 0, 'S10 新卡 valid（invalid=0）')
  eq(ov.v11.verified.confirmed, 0, 'S11 confirmed=0')
  // 伪造坏卡：正文里插第二个结果节 + 判定，状态仍是「待验证」→ 不得计为 confirmed/pending
  fs.writeFileSync(p0, origE0.replace('## 怎么知道（检验标准）', '## 结果验证\n\n- **判定**：confirmed\n\n## 怎么知道（检验标准）'), 'utf8')
  ov = await call('eff')
  eq(ov.v11.verified.confirmed, 0, 'S12 伪造坏卡不计 confirmed')
  eq(ov.v11.pendingExpectations, 0, 'S13 伪造坏卡不计 pending')
  eq(ov.v11.invalidExpectations, 1, 'S14 坏卡单列 invalid=1')
  ok(ov.v11.invalidExamples.includes(`${e0.id}.md`), 'S15 invalidExamples 列出坏卡名')
  await throws(() => call('eff_verify', { id: e0.id, verdict: 'confirmed', actual: 'x' }), /2 个|不是「待验证」/, 'S16 重复结果节 → 拒核验')
  // 状态与判定不一致（单一结果节有判定、状态仍待验证）
  fs.writeFileSync(p0, origE0.replace('（还没验；干完用 eff_verify 补）', '- **判定**：confirmed（不一致）'), 'utf8')
  ov = await call('eff')
  eq(ov.v11.verified.confirmed, 0, 'S17 状态≠判定（仍待验证）不计 confirmed')
  eq(ov.v11.pendingExpectations, 0, 'S18 状态≠判定不计 pending')
  eq(ov.v11.invalidExpectations, 1, 'S19 状态≠判定 → invalid=1')
  await throws(() => call('eff_verify', { id: e0.id, verdict: 'confirmed', actual: 'x' }), /不是「待验证」/, 'S20 不一致卡拒核验')
  // 修回正常 → verify 成功
  fs.writeFileSync(p0, origE0, 'utf8')
  ov = await call('eff')
  eq(ov.v11.pendingExpectations, 1, 'S21 修回正常 pending=1')
  eq(ov.v11.invalidExpectations, 0, 'S22 修回正常 invalid=0')
  const v = await call('eff_verify', { id: e0.id, verdict: 'confirmed', actual: '结构校验过，测试全过' })
  eq(v.verdict, 'confirmed', 'S23 verify 成功')
  ov = await call('eff')
  eq(ov.v11.verified.confirmed, 1, 'S24 confirmed=1')
  eq(ov.v11.invalidExpectations, 0, 'S25 invalid=0')
  // 状态已核验但没有判定 → invalid（不计 confirmed）
  const e1 = await call('eff_expect', { taskId: t.id, action: 'a2', expect: 'x2', check: 'c2' })
  const p1 = path.join(wb, 'expectations', `${e1.id}.md`)
  const origE1 = fs.readFileSync(p1, 'utf8')
  fs.writeFileSync(p1, origE1.replace('**状态**：待验证', '**状态**：已核验（confirmed）'), 'utf8')
  ov = await call('eff')
  eq(ov.v11.verified.confirmed, 1, 'S26 无判定的已核验不计 confirmed')
  eq(ov.v11.invalidExpectations, 1, 'S27 → invalid=1')
  eq(ov.v11.pendingExpectations, 0, 'S28 → 不算 pending')
  await throws(() => call('eff_verify', { id: e1.id, verdict: 'confirmed', actual: 'x' }), /不是「待验证」/, 'S29 无判定坏卡拒核验')
  // 两个判定在同一节 → malformed
  const e2 = await call('eff_expect', { taskId: t.id, action: 'a3', expect: 'x3', check: 'c3' })
  const p2 = path.join(wb, 'expectations', `${e2.id}.md`)
  const origE2 = fs.readFileSync(p2, 'utf8')
  fs.writeFileSync(
    p2,
    origE2.replace('（还没验；干完用 eff_verify 补）', '- **判定**：confirmed（a）\n- **判定**：refuted（b）').replace('**状态**：待验证', '**状态**：已核验（confirmed）'),
    'utf8',
  )
  ov = await call('eff')
  eq(ov.v11.verified.confirmed, 1, 'S30 双判定不计 confirmed')
  eq(ov.v11.invalidExpectations, 2, 'S31 → invalid=2')
  await throws(() => call('eff_verify', { id: e2.id, verdict: 'confirmed', actual: 'x' }), /不是「待验证」|结构|2 个/, 'S31b 双判定卡拒核验')
  // 守恒：pending + invalid + verified 总和 == expectations
  const tot =
    ov.v11.pendingExpectations +
    ov.v11.invalidExpectations +
    ov.v11.verified.confirmed +
    ov.v11.verified.partial +
    ov.v11.verified.refuted +
    ov.v11.verified.unknown
  eq(tot, ov.v11.expectations, 'S32 守恒：pending+invalid+verified == expectations')
  eq(realSnap(), realBefore, 'S33 基线 _fixture未被测试改动')
}

main()
  .then(() => {
    console.log(`\n== ${pass} passed, ${fail} failed ==`)
    if (fail) {
      for (const f of fails) console.log(' - ' + f)
      process.exitCode = 1
    }
    try {
      fs.rmSync(tmpRoot, { recursive: true, force: true })
    } catch {}
  })
  .catch((e) => {
    console.error(e)
    process.exitCode = 1
  })
