// 元数据/接线静态校验（不跑工具；工具行为见 _test.mjs）
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const WORKBENCH = path.resolve(HERE, '_fixture')
let pass = 0
let fail = 0
const bad = []
function ok(cond, msg) {
  if (cond) pass++
  else {
    fail++
    bad.push(msg)
  }
}

const pkg = JSON.parse(fs.readFileSync(path.join(HERE, 'package.json'), 'utf8'))
ok(pkg.name === '@local/dsh-eff', 'package.name')
ok(pkg.version === '1.3.0', 'package.version')
ok(pkg.type === 'module', 'package.type=module')
ok(pkg.dsh?.bundle?.patch === './cordis.patch.yml', 'dsh.bundle.patch')
ok(fs.existsSync(path.join(HERE, 'index.js')), 'index.js 存在')
ok(fs.existsSync(path.join(HERE, 'lib', 'store.js')), 'lib/store.js 存在')
ok(fs.existsSync(path.join(HERE, 'cordis.patch.yml')), 'cordis.patch.yml 存在')
ok(fs.existsSync(path.join(HERE, '_fixture')), '_fixture 存在（测试固定基线）')
ok(fs.existsSync(path.join(HERE, 'icon.svg')), 'icon.svg 存在')
for (const f of ['zh.json', 'en.json']) {
  const j = JSON.parse(fs.readFileSync(path.join(HERE, 'locale', f), 'utf8'))
  ok(j?.meta?.title && j?.meta?.description, `locale/${f} meta`)
}

const yml = fs.readFileSync(path.join(HERE, 'cordis.patch.yml'), 'utf8')
ok(/^- insert:/m.test(yml), 'cordis.patch.yml 有 - insert:')
ok(/id: eff\b/.test(yml), 'cordis.patch.yml id: eff')
ok(/name: '@local\/dsh-eff'/.test(yml), 'cordis.patch.yml name @local/dsh-eff')
ok(yml.includes('工作台'), 'cordis.patch.yml workbench 指向 工作台')
ok(!/^[\s\S]*^(\s+)(maxTokens|password|token):/m.test(yml), 'cordis.patch.yml 无凭据类字段')

// 会话侧注册（用 mock ctx 导入 index.js）
const tools = {}
const ctx = { effect(fn) { fn() }, tools: { register(d) { tools[d.name] = d; return () => {} } } }
const plugin = await import('./index.js')
plugin.apply(ctx, { workbench: WORKBENCH })
const names = Object.keys(tools).sort()
ok(names.length === 17, `注册 17 个工具（实际 ${names.length}）`)
for (const n of ['eff', 'eff_task', 'eff_brief', 'eff_team', 'eff_time', 'eff_observe', 'eff_expect', 'eff_verify', 'eff_believe', 'eff_beliefs', 'eff_log', 'eff_retro', 'eff_case', 'eff_heuristic', 'eff_digest', 'eff_recall', 'eff_find']) ok(names.includes(n), `工具 ${n}`)
ok(plugin.name === 'eff' && Array.isArray(plugin.inject) && plugin.inject.includes('tools'), 'plugin name/inject')

// 工作台存在性
ok(fs.existsSync(WORKBENCH), '_fixture 基线存在')
for (const sub of ['tasks', 'briefs', 'retros', 'cases', 'meta', 'templates']) ok(fs.existsSync(path.join(WORKBENCH, sub)), `工作台/${sub}/ 存在`)
ok(fs.existsSync(path.join(WORKBENCH, 'heuristics.md')), '工作台/heuristics.md')
ok(fs.existsSync(path.join(WORKBENCH, 'ledger.jsonl')), '工作台/ledger.jsonl')
ok(fs.existsSync(path.join(WORKBENCH, 'README.md')), '工作台/README.md')

console.log(`\n== ${pass} passed, ${fail} failed ==`)
if (fail) {
  for (const b of bad) console.log(' -', b)
  process.exitCode = 1
}
