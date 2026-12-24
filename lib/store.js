/**
 * dsh-eff · 工作台存储层（全部 md / jsonl，本地）
 *
 * 目录约定（与 工作台/ 一致，见 CHANGELOG.md（设计/取舍记录） §5）：
 *   工作台/
 *     README.md  templates/  tasks/  briefs/  retros/  cases/  heuristics.md  meta/  ledger.jsonl
 *
 * 设计原则：
 *  - 卡片是给人看（也给人改）的 md；ledger 是 append-only 的 jsonl 事件流（追加，不改旧行）。
 *  - 只动工作台目录；不删东西；不自动升级；不编经历（"没验证"照实写）。
 *  - 解析尽量宽容（读人改过的卡片），写入按模板（新卡格式一致）。
 */
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'

export const KINDS = [
  'task_created',
  'brief_done',
  'action',
  'outcome',
  'retro_done',
  'case_added',
  'heuristic_promoted',
  'heuristic_falsified',
  // v1.1：环境观察 / 预期 / 结果验证 / 检查点
  'observation',
  'expectation',
  'verification',
  'checkpoint',
  // v1.2：经验召回 / 信念（判断）新增与修订
  'recall',
  'belief_added',
  'belief_revised',
  // v1.3：协作台账（team_set / handoff / team_done）；eff_time/eff_team list 只读不记账
  'team_set',
  'handoff',
  'team_done',
]
export const TASK_STATUS = ['进行中', '待验收', '完成', '中止']
export const CASE_STATUS = ['有效', '待验', '已证伪']
export const HEUR_STATUS = ['有效', '待验', '已证伪']
// v1.2：信念（判断/看法）——置信度 / 状态
export const BELIEF_CONF = ['高', '中', '低']
export const BELIEF_STATUS = ['活跃', '待复核', '已替代', '已证伪']
export const BELIEF_MAX = 40
// v1.1：事实与假设区分（观察记录类型）/ 置信度 / 结果验证判定
export const OBS_KINDS = ['fact', 'assumption', 'inference']
export const OBS_KIND_LABEL = { fact: '事实（看到/验过）', assumption: '假设（猜的，还没验）', inference: '推断（从别的推的）' }
export const OBS_CONF = ['高', '中', '低']
export const VERDICTS = ['confirmed', 'partial', 'refuted', 'unknown']
export const VERDICT_LABEL = { confirmed: '一致', partial: '部分一致', refuted: '不一致', unknown: '未知／没验出来' }
export const SCOPES = ['all', 'tasks', 'briefs', 'retros', 'cases', 'meta', 'heuristics', 'ledger', 'observations', 'expectations', 'beliefs', 'team']

const SUBDIRS = ['tasks', 'briefs', 'retros', 'cases', 'meta', 'observations', 'expectations']
const PAD2 = (n) => String(n).padStart(2, '0')
const PAD3 = (n) => String(n).padStart(3, '0')

/* ---------------- time ---------------- */
export function nowParts() {
  const d = new Date()
  const y = d.getFullYear()
  const mo = PAD2(d.getMonth() + 1)
  const da = PAD2(d.getDate())
  const hh = PAD2(d.getHours())
  const mi = PAD2(d.getMinutes())
  const ss = PAD2(d.getSeconds())
  const off = -d.getTimezoneOffset()
  const sign = off >= 0 ? '+' : '-'
  const oh = PAD2(Math.floor(Math.abs(off) / 60))
  const om = PAD2(Math.abs(off) % 60)
  return {
    date: `${y}-${mo}-${da}`,
    hm: `${hh}:${mi}`,
    time: `${hh}:${mi}:${ss}`,
    compact: `${y}${mo}${da}`,
    ts: `${y}-${mo}-${da}T${hh}:${mi}:${ss}${sign}${oh}:${om}`,
  }
}

/* ---------------- workbench root ---------------- */
export function resolveWorkbench(config = {}) {
  // 唯一来源优先级：env EFF_WORKBENCH > config.workbench > 默认路径（~/Downloads/工作台）
  // 显式指定（env 或 config）但目录不存在/不是目录 → 直接报错，绝不回退到默认（防误写真实工作台）
  const envRaw = process.env.EFF_WORKBENCH
  const cfgRaw = config && typeof config.workbench === 'string' ? config.workbench.trim() : ''
  let chosen = ''
  let source = ''
  let explicit = true
  if (envRaw !== undefined && String(envRaw).trim() !== '') {
    chosen = String(envRaw).trim()
    source = '环境变量 EFF_WORKBENCH'
  } else if (cfgRaw) {
    chosen = cfgRaw
    source = '插件 config.workbench'
  } else {
    chosen = path.join(os.homedir(), 'Downloads', '主 AI', '工作台')
    source = '默认路径（未指定）'
    explicit = false
  }
  let ok = false
  try {
    ok = fs.existsSync(chosen) && fs.statSync(chosen).isDirectory()
  } catch {
    ok = false
  }
  if (!ok) {
    throw new Error(
      explicit
        ? `工作台目录不存在或不是目录（来自 ${source}）：${chosen}；显式指定无效时直接报错，不回退默认（防误写真实工作台）`
        : `默认工作台目录不存在：${chosen}；请设 EFF_WORKBENCH 或插件 config.workbench`,
    )
  }
  return path.resolve(chosen)
}

export function ensureWorkbench(wb) {
  if (!fs.existsSync(wb)) throw new Error(`工作台目录不存在：${wb}`)
  for (const s of SUBDIRS) {
    const d = path.join(wb, s)
    if (!fs.existsSync(d)) fs.mkdirSync(d, { recursive: true })
  }
  // v1.2：旧工作台第一次写时补一个空 beliefs.md（不破坏旧数据；只读工具不调用本函数）
  if (!fs.existsSync(path.join(wb, BELIEF_FILE))) fs.writeFileSync(path.join(wb, BELIEF_FILE), BELIEF_TEMPLATE, 'utf8')
  // v1.3：旧工作台第一次写时补一个空 team.md（协作台账；只读工具不建文件）
  if (!fs.existsSync(path.join(wb, TEAM_FILE))) fs.writeFileSync(path.join(wb, TEAM_FILE), TEAM_TEMPLATE, 'utf8')
  return wb
}

/* ---------------- ledger ---------------- */
export function readLedger(wb) {
  const f = path.join(wb, 'ledger.jsonl')
  if (!fs.existsSync(f)) return []
  const out = []
  for (const line of fs.readFileSync(f, 'utf8').split(/\r?\n/)) {
    const t = line.trim()
    if (!t) continue
    try {
      out.push(JSON.parse(t))
    } catch {
      out.push({ _bad: t })
    }
  }
  return out
}

export function appendLedger(wb, evt) {
  if (!evt || !KINDS.includes(evt.kind)) throw new Error(`非法 ledger kind：${evt && evt.kind}（允许：${KINDS.join(' / ')}）`)
  if (!evt.summary || !String(evt.summary).trim()) throw new Error('ledger 事件需要 summary（一句话）')
  const e = { ts: evt.ts || nowParts().ts, kind: evt.kind, taskId: evt.taskId || null, summary: String(evt.summary).trim() }
  if (evt.evidence) e.evidence = String(evt.evidence)
  if (evt.level) e.level = String(evt.level)
  // v1.4：保留额外结构化字段（cited/how/hits/recalled/before/after/reason 等）——JSON 可序列化且 ≤4000 字符，防塞爆
  for (const k of Object.keys(evt)) {
    if (['ts', 'kind', 'taskId', 'summary', 'evidence', 'level'].includes(k)) continue
    const v = evt[k]
    if (v === undefined || typeof v === 'function') continue
    let j
    try { j = JSON.stringify(v) } catch { continue }
    if (typeof j !== 'string' || j.length > 4000) continue
    e[k] = v
  }
  const f = path.join(wb, 'ledger.jsonl')
  fs.appendFileSync(f, JSON.stringify(e) + '\n', 'utf8')
  return e
}

/* ---------------- text helpers ---------------- */
const cell = (x) =>
  (String(x ?? '')
    .replace(/\|/g, '\\|')
    .replace(/\r?\n/g, ' ')
    .trim() || '—')

function stripBold(s) {
  return String(s ?? '')
    .replace(/\*\*/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

export function slug(title) {
  return String(title ?? '')
    .replace(/[\\/:*?"<>|]/g, ' ')
    .replace(/[\s\u3000]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 28)
}

function cleanTitle(title) {
  return String(title ?? '')
    .replace(/\r?\n/g, ' ')
    .trim()
}

/* ---------------- tasks ---------------- */
// 状态字段（读侧/写侧共用）：只认「元数据行」——以 -/* 开头的列表项，或行首就是「状态：…」的独立行；
// 不认标题行（# 开头）与正文里的「…｜状态：…」；值只取本行、不含 ｜/|、去掉 \r。
// （独立评审 13:55 + 18:51：标题「部署｜状态：异常」不再误读；手改 │/｜/| 与独立行都认）
const STATUS_VALUE_RE = /(?:^|[-*][ \t]+|[|｜│])([ \t]*(?:\*\*)?状态(?:\*\*)?[ \t]*[：:][ \t]*)([^\r\n｜|│]*)/
function isStatusMetaLine(raw) {
  return /^\s*[-*]\s+/.test(raw) || /^\s*(?:\*\*)?状态(?:\*\*)?\s*[：:]/.test(raw)
}
function findStatusField(text) {
  const lines = String(text).split(/\r?\n/)
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i]
    if (!isStatusMetaLine(raw)) continue
    const m = raw.match(STATUS_VALUE_RE)
    if (m) return { line: i, value: m[2].trim() }
  }
  return null
}
// 只改元数据行里那一个状态值（保留该行其余内容与行尾 \r）；找不到返回 found:false（不写任何东西）
function setStatusInText(text, status) {
  const lines = String(text).split('\n')
  for (let i = 0; i < lines.length; i++) {
    const hasCR = lines[i].endsWith('\r')
    const raw = hasCR ? lines[i].slice(0, -1) : lines[i]
    if (!isStatusMetaLine(raw)) continue
    const m = raw.match(STATUS_VALUE_RE)
    if (!m) continue
    const pre = m[0].slice(0, m[0].length - m[2].length)
    lines[i] = raw.slice(0, m.index) + pre + status + raw.slice(m.index + m[0].length) + (hasCR ? '\r' : '')
    return { text: lines.join('\n'), found: true }
  }
  return { text, found: false }
}
export function listTasks(wb) {
  const dir = path.join(wb, 'tasks')
  if (!fs.existsSync(dir)) return []
  const out = []
  for (const f of fs
    .readdirSync(dir)
    .filter((x) => x.endsWith('.md') && /^T-\d{8}-\d{3}/.test(x))
    .sort()) {
    const text = fs.readFileSync(path.join(dir, f), 'utf8')
    const id = (f.match(/^(T-\d{8}-\d{3})/) || [])[1]
    const titleM = text.match(/^#\s*任务卡\s*·\s*[^·\n]+·\s*(.+)$/m)
    const statusF = findStatusField(text)
    const goalM = text.match(/\*\*目标\*\*[^：\n]*：\s*(.+)/)
    const nextM = text.match(/\*\*下一步\*\*：\s*(.+)/)
    out.push({
      id,
      file: `tasks/${f}`,
      title: titleM ? titleM[1].trim() : f,
      status: statusF && statusF.value ? statusF.value : '（未标）',
      goal: goalM ? goalM[1].trim() : '',
      next: nextM ? nextM[1].trim() : '',
    })
  }
  return out
}

export function findTask(wb, taskId) {
  return listTasks(wb).find((t) => t.id === taskId) || null
}

export function nextTaskId(wb, p = nowParts()) {
  let max = 0
  const dir = path.join(wb, 'tasks')
  if (fs.existsSync(dir)) {
    for (const f of fs.readdirSync(dir)) {
      const m = f.match(/^T-(\d{8})-(\d{3})/)
      if (m && m[1] === p.compact) max = Math.max(max, Number(m[2]))
    }
  }
  return `T-${p.compact}-${PAD3(max + 1)}`
}

// v1.1：观察 O-YYYYMMDD-NN / 预期 E-YYYYMMDD-NN 的起号
// v1.1.1：NN 可为 2 位以上（99 → 100 → 101，不再撞号/覆盖）；独占新建（wx）+ 撞号递增重试，防多会话同时写
function nextRecordId(wb, prefix, p) {
  let max = 0
  const dir = path.join(wb, prefix === 'O' ? 'observations' : 'expectations')
  if (fs.existsSync(dir)) {
    for (const f of fs.readdirSync(dir)) {
      const m = f.match(new RegExp(`^${prefix}-${p.compact}-(\\d+)\\.md$`))
      if (m) max = Math.max(max, Number(m[1]))
    }
  }
  return `${prefix}-${p.compact}-${PAD2(max + 1)}`
}
function allocateRecord(wb, prefix, p, sub, buildMd) {
  for (let attempt = 0; attempt < 50; attempt++) {
    const id = nextRecordId(wb, prefix, p)
    const file = `${sub}/${id}.md`
    try {
      fs.writeFileSync(path.join(wb, file), buildMd(id), { encoding: 'utf8', flag: 'wx' })
      return { id, file }
    } catch (e) {
      if (e && e.code === 'EEXIST') continue
      throw e
    }
  }
  throw new Error('编号分配失败：同一秒内多会话同时新建太频繁，请稍后重试（未写任何文件）')
}

export function updateTaskStatus(wb, taskId, status) {
  const st = setTaskStatusText(wb, taskId, status)
  fs.writeFileSync(st.filePath, st.text, 'utf8')
  return st.task
}

// 只算改好的任务卡文本（不写盘）：只改元数据行里那一个状态值；找不到/写后读回不一致 → 抛错零变更
function setTaskStatusText(wb, taskId, status) {
  if (!TASK_STATUS.includes(status)) throw new Error(`任务状态只能是：${TASK_STATUS.join(' / ')}（收到：${status}）`)
  const task = findTask(wb, taskId)
  if (!task) throw new Error(`找不到任务 ${taskId}`)
  const filePath = path.join(wb, task.file)
  const text = fs.readFileSync(filePath, 'utf8')
  const st = setStatusInText(text, status)
  if (!st.found) throw new Error(`任务卡 ${taskId} 里找不到状态字段（元数据行里的「状态：…」），没改成`)
  const back = findStatusField(st.text)
  if (!back || back.value !== status) throw new Error(`任务卡 ${taskId} 状态没改成功（写后读回不一致），没写盘`)
  return { task, filePath, text: st.text }
}

/* ---------------- files in a subdir ---------------- */
function listDir(wb, sub) {
  const dir = path.join(wb, sub)
  if (!fs.existsSync(dir)) return []
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.md'))
    .sort()
    .map((f) => ({ name: f, file: `${sub}/${f}`, mtime: fs.statSync(path.join(dir, f)).mtimeMs }))
}

/* ---------------- heuristics ---------------- */
// 表格行解析：按「未转义」的 | 切（cell() 会把规则里的 | 写成 \|）；首尾空单元格去掉
function splitPipeRow(line) {
  const cells = []
  let cur = ''
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (ch === '\\' && line[i + 1] === '|') {
      cur += '|'
      i++
      continue
    }
    if (ch === '|') {
      cells.push(cur)
      cur = ''
      continue
    }
    cur += ch
  }
  cells.push(cur)
  if (cells.length && cells[0].trim() === '') cells.shift()
  if (cells.length && cells[cells.length - 1].trim() === '') cells.pop()
  return cells.map((x) => stripBold(x.trim()))
}

export function parseHeuristics(wb) {
  const file = path.join(wb, 'heuristics.md')
  const exists = fs.existsSync(file)
  const text = exists
    ? fs.readFileSync(file, 'utf8')
    : '# 可复用规则 / 清单 · heuristics（H-NN）\n\n> 每条 H：内容 / 来源（case|retro）/ 状态（有效 / 待验 / 已证伪）/ 验证次数 / 反例。\n> **失效、反例、证伪都留着**；不强行合并成"万能一招"。\n\n| 编号 | 规则 | 来源 | 状态 | 验证 | 反例/备注 |\n|---|---|---|---|---|---|\n'
  const lines = text.replace(/\r\n/g, '\n').split('\n')
  const hdr = lines.findIndex((l) => /^\|\s*编号\s*\|/.test(l))
  let last = -1
  const rows = []
  if (hdr >= 0) {
    for (let i = hdr + 2; i < lines.length; i++) {
      if (/^\|\s*\*{0,2}H-\d+/.test(lines[i])) {
        last = i
        const c = splitPipeRow(lines[i])
        rows.push({
          id: c[0] || '',
          rule: c[1] || '',
          source: c[2] || '—',
          status: c[3] || '待验',
          validation: c[4] || '—',
          counterexample: c[5] || '—',
        })
      } else if (last >= 0) break
    }
  }
  return { file, exists, lines, hdr, last, rows }
}

export function nextHeuristicId(wb) {
  let max = 0
  for (const r of parseHeuristics(wb).rows) {
    const m = String(r.id).match(/^H-(\d+)$/)
    if (m) max = Math.max(max, Number(m[1]))
  }
  return `H-${PAD2(max + 1)}`
}

function heurRowLine(r) {
  const st = r.status === '待验' || r.status === '已证伪' ? `**${r.status}**` : r.status
  return `| ${r.id} | ${cell(r.rule)} | ${cell(r.source)} | ${st} | ${cell(r.validation)} | ${cell(r.counterexample)} |`
}

export function writeHeuristics(wb, rows) {
  const st = parseHeuristics(wb)
  if (st.hdr < 0 || st.last < 0) {
    // 空表：整份重写（罕见）
    const head = st.lines.slice(0, Math.max(0, st.hdr + 2) || 4).join('\n')
    const body = rows.map(heurRowLine).join('\n')
    fs.writeFileSync(st.file, `${head}\n${body}\n`, 'utf8')
    return
  }
  const before = st.lines.slice(0, st.hdr + 2)
  const after = st.lines.slice(st.last + 1)
  const out = [...before, ...rows.map(heurRowLine), ...after].join('\n')
  fs.writeFileSync(st.file, out, 'utf8')
}

/* ---------------- team（v1.3：多 AI 协作台账 —— 每成员一行：在做什么/状态/卡点/交接；只写工作摘要） ---------------- */
const TEAM_FILE = 'team.md'
export const TEAM_STATUS = ['进行中', '等回执', '卡住', '空闲', '完成']
const TEAM_MAX = 20
const TEAM_HEAD = [
  '# 协作台账 · team（M-NN）',
  '',
  '> 每成员一行：成员 / 会话 / 现在做（taskId 或一句话）/ 状态（进行中·等回执·卡住·空闲·完成）/ 最近活动 / 卡点·等谁 / 下一步·交接。',
  '> 只写工作摘要：不写私聊、凭据、私人内容；成员=谁（主 AI/同事/同事/同事/独立评审/用户…），会话=DSH 会话 id（可省）。',
  '> 这是「工作台内视图」；跨会话正式消息仍走跨会话桥接、全局看板仍看 .dsh-team/board.json。改台账走 eff_team（set/handoff/done）；别删旧行。',
  '',
  '| id | 成员 | 会话 | 现在做 | 状态 | 最近活动 | 卡点/等谁 | 下一步/交接 |',
  '|---|---|---|---|---|---|---|---|',
  '',
].join('\n')
const TEAM_TEMPLATE = `${TEAM_HEAD}\n`
const TEAM_COLS = 8

// 全表扫描（空行/备注不打断）；表头容错 id|编号；坏行/缺列记 issues → 写操作拒写（旧行不能静默丢）
export function parseTeam(wb) {
  const file = path.join(wb, TEAM_FILE)
  const exists = fs.existsSync(file)
  const text = exists ? fs.readFileSync(file, 'utf8') : TEAM_TEMPLATE
  const lines = text.replace(/\r\n/g, '\n').split('\n')
  const hdr = lines.findIndex((l) => /^\|\s*(?:id|编号)\s*\|/.test(l))
  const rows = []
  const issues = []
  let last = hdr >= 0 ? hdr + 1 : -1
  const rowLines = []
  const isTableLine = (i) => i === hdr || /^\|[\s:|-]+\|$/.test((lines[i] || '').trim()) || /^\|\s*(?:id|编号)\s*\|/.test(lines[i] || '')
  if (exists && hdr < 0) issues.push({ line: 1, why: '找不到协作表表头（| id | 成员 | 会话 | 现在做 | 状态 | 最近活动 | 卡点/等谁 | 下一步/交接 |）' })
  for (let i = hdr >= 0 ? hdr + 2 : 0; i < lines.length; i++) {
    const line = lines[i]
    const trimmed = (line || '').trim()
    if (!trimmed) continue
    if (/^\|\s*\*{0,2}M-\d+/.test(line)) {
      const c = splitPipeRow(line)
      if (c.length < TEAM_COLS) {
        issues.push({ line: i + 1, why: `列数不足 ${TEAM_COLS} 列（像被截断的 M 行）` })
        continue
      }
      if (c.length > TEAM_COLS) issues.push({ line: i + 1, why: `列数 ${c.length} 超过 ${TEAM_COLS} 列（第 ${TEAM_COLS + 1} 列起会被忽略；请删多余列，或把内容里的 | 改写成 ／）` })
      last = i
      const stIn = c[4] || '空闲'
      if (!TEAM_STATUS.includes(stIn)) issues.push({ line: i + 1, why: `状态「${stIn}」不在 ${TEAM_STATUS.join('/')}（未知状态；算不进桶，请手改成合法状态）` })
      rowLines.push(i + 1)
      rows.push({ id: c[0] || '', member: c[1] || '', session: c[2] || '—', doing: c[3] || '—', status: stIn, activity: c[5] || '—', blocked: c[6] || '—', next: c[7] || '—' })
    } else if (trimmed.startsWith('|') && !isTableLine(i)) {
      issues.push({ line: i + 1, why: '表里有一行不是 M 行（坏行/被手改坏了？）' })
    }
  }
  // v1.4.1：重复成员行（set 只会改第一行；先报 issue 让人合并）
  const seenMembers = new Map()
  rows.forEach((r, idx) => {
    const k = r.member
    if (!k) return
    if (seenMembers.has(k)) issues.push({ line: rowLines[idx], why: `成员「${k}」出现多行（重复；eff_team set 只会改第一行，请先合并/删掉多余行）` })
    else seenMembers.set(k, idx)
  })
  return { file, exists, lines, hdr, last, rows, issues }
}

function normTeamField(v) {
  if (v === undefined || v === null) return undefined
  const s0 = String(v).replace(/\r?\n/g, ' ').trim()
  if (!s0) return ''
  return splitPipeRow('| ' + cell(v) + ' |')[0]
}

function teamRowLine(r) {
  return `| ${cell(r.id)} | ${cell(r.member)} | ${cell(r.session)} | ${cell(r.doing)} | ${cell(r.status)} | ${cell(r.activity)} | ${cell(r.blocked)} | ${cell(r.next)} |`
}

function nextTeamId(rows) {
  let max = 0
  for (const r of rows) {
    const m = String(r.id).match(/^M-(\d+)$/)
    if (m) max = Math.max(max, Number(m[1]))
  }
  return `M-${String(max + 1).padStart(2, '0')}`
}

function writeTeam(wb, rows) {
  const st = parseTeam(wb)
  if (st.exists && (st.hdr < 0 || st.issues.length)) {
    throw new Error(`协作表有异常（${st.hdr < 0 ? '缺表头' : ''}${st.hdr < 0 && st.issues.length ? '；' : ''}${st.issues.map((x) => `第 ${x.line} 行：${x.why}`).join('；')}）——未写入；请先修好 工作台/team.md（旧行不能静默丢）`)
  }
  const base = st.exists && st.hdr >= 0 ? st.lines : TEAM_HEAD.split('\n')
  const head = base.slice(0, st.hdr >= 0 ? st.hdr + 2 : 7)
  const tail = st.hdr >= 0 && st.last >= 0
    ? st.lines.slice(st.last + 1).filter((l) => {
        const t = l.trim()
        return t !== '' && !/^\|\s*\*{0,2}M-\d+/.test(l)
      })
    : []
  const out = [...head, ...rows.map(teamRowLine), ...(tail.length ? ['', ...tail] : [''])].join('\n')
  fs.writeFileSync(st.file, out.endsWith('\n') ? out : `${out}\n`, 'utf8')
}

// 列表（只读：不建文件、不写账本）
export function teamList(wb) {
  const parsed = parseTeam(wb)
  const rows = parsed.rows
  // v1.4.1：未知状态进 unknown 桶（total = 各桶之和）；表异常 issues 一并返回（不再静默）
  const counts = { total: rows.length, doing: 0, waiting: 0, blocked: 0, idle: 0, done: 0, unknown: 0 }
  for (const r of rows) {
    if (r.status === '进行中') counts.doing++
    else if (r.status === '等回执') counts.waiting++
    else if (r.status === '卡住') counts.blocked++
    else if (r.status === '空闲') counts.idle++
    else if (r.status === '完成') counts.done++
    else counts.unknown++
  }
  const blocked = rows.filter((r) => r.status === '卡住' || (r.blocked && r.blocked !== '—')).map((r) => ({ id: r.id, member: r.member, status: r.status, blocked: r.blocked }))
  return { total: rows.length, counts, members: rows, blocked, issues: parsed.issues, note: '协作台账（工作台内视图；只读：不写账本、不建文件）；正式跨会话消息仍走桥接；全局看板仍看 .dsh-team/board.json' }
}

// set / handoff / done（v1.3：validate-before-write + 写后全表读回 + 失败回滚；账本只记工作摘要）
function teamOpInner(wb, a = {}) {
  // 不先调 ensureWorkbench：报错时零变更（不建 team.md/子目录）；成功提交时由 writeTeam 建文件
  const op = String(a.op ?? 'set').trim()
  if (!['set', 'handoff', 'done'].includes(op)) throw new Error(`eff_team 的 op 只能是：list / set / handoff / done（收到：${op}）`)
  const p = nowParts()
  const st = parseTeam(wb)
  const rows = st.rows.map((r) => ({ ...r }))
  const beforeText = st.exists ? fs.readFileSync(st.file, 'utf8') : null
  const commit = (rows2, label) => {
    writeTeam(wb, rows2)
    const back = parseTeam(wb)
    const same = back.rows.length === rows2.length && rows2.every((r, i) => {
      const b = back.rows[i]
      return b && ['id', 'member', 'session', 'doing', 'status', 'activity', 'blocked', 'next'].every((k) => b[k] === r[k])
    })
    if (!same) {
      try {
        if (beforeText === null) fs.rmSync(st.file, { force: true })
        else fs.writeFileSync(st.file, beforeText, 'utf8')
      } catch {}
      throw new Error(`写后读回校验失败：${label} 没按预期落盘（已回滚原文件、未记账本；请检查 team.md 是否被别处改/表里有异常）`)
    }
  }
  const keyIn = String(a.member ?? a.who ?? '').trim()
  const sessIn = String(a.session ?? '').trim()
  const findIdx = () => rows.findIndex((r) => (keyIn && r.member === keyIn) || (sessIn && r.session === sessIn))
  const nowTxt = `${p.date} ${p.hm}`
  if (op === 'set') {
    if (!keyIn && !sessIn) throw new Error('eff_team set 需要 member（或 who / session）：谁')
    // v1.4.2：taskId 给了（且形如 T-YYYYMMDD-NNN）就得是工作台里已有的任务
    if (a.taskId !== undefined && a.taskId !== null && String(a.taskId).trim() !== '') {
      const tid = String(a.taskId).trim()
      if (/^T-\d{8}-\d{3}$/.test(tid) && !findTask(wb, tid)) throw new Error(`找不到任务 ${tid}（eff_team set 的 taskId 得是工作台里已有的任务；先 eff_task list 看，或把 doing 写成文字）`)
    }
    const idx = findIdx()
    const existing = idx >= 0
    if (!existing && rows.length >= TEAM_MAX) throw new Error(`协作台账最多 ${TEAM_MAX} 个成员；先 eff_team done 或手动整理旧行`)
    const row = existing
      ? { ...rows[idx] }
      : { id: nextTeamId(rows), member: keyIn || sessIn, session: '—', doing: '—', status: '空闲', activity: '—', blocked: '—', next: '—' }
    const changed = []
    if (!existing && sessIn) { row.session = sessIn; changed.push('session') }
    if (existing && a.session !== undefined) {
      // v1.4.1：传 '' 可清空（→「—」）；传值就覆盖
      const v = normTeamField(a.session)
      const nv = v === undefined || v === '' ? '—' : v
      if (nv !== row.session) { row.session = nv; changed.push('session') }
    }
    if (a.doing !== undefined || a.taskId !== undefined) {
      const v = normTeamField(a.doing !== undefined ? a.doing : a.taskId) || '—'
      if (v !== row.doing) { row.doing = v; changed.push('doing') }
    }
    if (a.status !== undefined) {
      const v = String(a.status).trim()
      if (!TEAM_STATUS.includes(v)) throw new Error(`team 状态只能是：${TEAM_STATUS.join(' / ')}（收到：${v || '空'}）`)
      if (v !== row.status) { row.status = v; changed.push('status') }
    }
    if (a.blocked !== undefined) {
      const v = normTeamField(a.blocked) || '—'
      if (v !== row.blocked) { row.blocked = v; changed.push('blocked') }
    }
    if (a.next !== undefined) {
      const v = normTeamField(a.next) || '—'
      if (v !== row.next) { row.next = v; changed.push('next') }
    }
    row.activity = nowTxt
    const rows2 = existing ? rows.map((r, i) => (i === idx ? row : r)) : [...rows, row]
    commit(rows2, row.id)
    appendLedger(wb, { ts: p.ts, kind: 'team_set', taskId: a.taskId ? String(a.taskId) : null, summary: `${row.id} ${row.member} → ${row.status}：${row.doing === '—' ? (row.next === '—' ? '（无变化）' : row.next) : row.doing}`.slice(0, 110), evidence: '工作台/team.md' })
    return { id: row.id, action: existing ? 'updated' : 'added', changed, row, note: existing ? '已更新成员行（旧行未删；activity=现在）' : '已建成员行；开工/收尾都来 set 一下（状态：进行中/等回执/卡住/空闲/完成）' }
  }
  if (op === 'handoff') {
    const from = String(a.from ?? keyIn ?? '').trim()
    const to = String(a.to ?? '').trim()
    const content = normTeamField(a.content)
    if (!from) throw new Error('handoff 需要 from：从谁')
    if (!to) throw new Error('handoff 需要 to：交给谁（要已在台账里；没有先 eff_team set）')
    if (!content) throw new Error('handoff 需要 content：交接什么（一句话）')
    const toIdx = rows.findIndex((r) => r.member === to || r.session === to)
    if (toIdx < 0) throw new Error(`找不到成员 ${to}（先用 eff_team set 建行，再 handoff）`)
    if (!rows.some((r) => r.member === from || r.session === from)) throw new Error(`找不到 from「${from}」（先 eff_team list 看现有成员；或 eff_team set 建行）`)
    const row = { ...rows[toIdx] }
    // v1.4.1：保留接收方原来的卡点（追加，不覆盖）
    const oldB = row.blocked && row.blocked !== '—' ? `${row.blocked}；` : ''
    row.blocked = `${oldB}等 ${from}：${content}`.slice(0, 200)
    row.status = '等回执'
    row.activity = nowTxt
    const nx = normTeamField(a.next)
    if (nx) row.next = nx
    const rows2 = rows.map((r, i) => (i === toIdx ? row : r))
    commit(rows2, row.id)
    appendLedger(wb, { ts: p.ts, kind: 'handoff', taskId: a.taskId ? String(a.taskId) : null, summary: `${from} → ${to}：${content}`.slice(0, 110), evidence: '工作台/team.md' })
    return { id: row.id, action: 'handoff', from, to, taskId: a.taskId ? String(a.taskId) : null, note: '已记 handoff（对账本 1 行）；接收方行 → 等回执 + 卡点=等 from：…；收尾时记得 eff_team done 或 set 状态' }
  }
  // done
  if (!keyIn && !sessIn) throw new Error('eff_team done 需要 member（或 who / session）')
  const idx = findIdx()
  if (idx < 0) throw new Error(`台账里找不到 ${keyIn || sessIn}（先 eff_team list 看现有成员）`)
  const row = { ...rows[idx] }
  row.status = '完成'
  row.doing = '—'
  row.blocked = '—'
  row.next = '—'
  row.activity = nowTxt
  const rows2 = rows.map((r, i) => (i === idx ? row : r))
  commit(rows2, row.id)
  appendLedger(wb, { ts: p.ts, kind: 'team_done', taskId: a.taskId ? String(a.taskId) : null, summary: `${row.id} ${row.member} 完成`, evidence: '工作台/team.md' })
  return { id: row.id, action: 'done', member: row.member, note: '已标完成（doing/卡点清空）；下一轮开工再 set 成进行中' }
}

/* ---------------- v1.4：team 文件锁（防多 AI 并发读-改-写丢行；本机文件锁，非分布式） ---------------- */
const TEAM_LOCK_FILE = '.team.lock'
const TEAM_LOCK_STALE_MS = 10000
const TEAM_LOCK_WAIT_MS = 1500
function sleepSync(ms) {
  try { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms) } catch { /* 忽略 */ }
}
// 锁：O_EXCL 建 .team.lock；锁太旧（>10s）视为残留可抢；等 ≤1.5s 仍被占 → 报错（不写入）；拿到才执行
export function withTeamLock(wb, fn) {
  if (!fs.existsSync(wb)) return fn()
  const lockFile = path.join(wb, TEAM_LOCK_FILE)
  const t0 = Date.now()
  let fd = null
  for (;;) {
    try { fd = fs.openSync(lockFile, 'wx'); break } catch (e) { if (!['EEXIST', 'EPERM', 'EBUSY', 'EACCES'].includes(e.code)) throw e }
    try { const stt = fs.statSync(lockFile); if (Date.now() - stt.mtimeMs > TEAM_LOCK_STALE_MS) { fs.rmSync(lockFile, { force: true }); continue } } catch { continue }
    if (Date.now() - t0 > TEAM_LOCK_WAIT_MS) throw new Error(`协作台账正忙（team 锁被占 ${Date.now() - t0}ms，可能有别的 AI 正在写）；没写入，稍后重试`)
    sleepSync(30)
  }
  try {
    try { fs.writeSync(fd, `${process.pid} ${new Date().toISOString()}\n`) } catch { /* 忽略 */ }
    return fn()
  } finally {
    try { fs.closeSync(fd) } catch { /* 忽略 */ }
    try { fs.rmSync(lockFile, { force: true }) } catch { /* 忽略 */ }
  }
}
export function teamOp(wb, a = {}) {
  return withTeamLock(wb, () => teamOpInner(wb, a))
}

/* ---------------- v1.3：耗时粗算（只读：从 ledger 时间戳算等待/首末/返工/跨天；不自动计时、不读系统空闲） ---------------- */
export function timeReport(wb, a = {}) {
  const p = nowParts()
  const led = readLedger(wb)
  const tasks = listTasks(wb)
  const retroFiles = listDir(wb, 'retros').filter((f) => f.name.startsWith('T-'))
  const tidIn = String(a.taskId ?? '').trim()
  // v1.4.1：不给 period = 全部事件（与 index.js 描述一致）；给了就必须合法，否则报错（不静默当全部）
  const hasPeriod = String(a.period ?? '').trim() !== ''
  const range = periodRangeOf(a.period, p.date)
  if (hasPeriod && !range.parsed) {
    throw new Error(
      range.reversed
        ? `period 起始日期晚于结束日期（收到：${String(a.period).trim()}）；按「早 ～ 晚」给，或省略=全部事件`
        : range.invalid
          ? `period 里日期不合法（收到：${String(a.period).trim()}）；用 YYYY-MM-DD 或年份，或省略=全部事件`
          : `period 识别不出日期（收到：${String(a.period).trim()}）；用 YYYY-MM-DD 或年份，或省略=全部事件`,
    )
  }
  const inRange = (ts) => {
    if (!hasPeriod) return true
    const d = String(ts || '').slice(0, 10)
    return /^\d{4}-\d{2}-\d{2}$/.test(d) && d >= range.from && d <= range.to
  }
  // v1.4.1：复盘数只计「周期内」的复盘卡（按文件 mtime 日期）；不给 period = 全部
  const retroInRange = (name) => {
    if (!hasPeriod) return true
    try { return inRange(ymd(fs.statSync(path.join(wb, 'retros', name)).mtimeMs)) } catch { return false }
  }
  const parseMs = (ts) => {
    const t = Date.parse(String(ts || ''))
    return Number.isFinite(t) ? t : null
  }
  const byTask = new Map()
  for (const e of led) {
    if (!e.taskId) continue
    if (tidIn && e.taskId !== tidIn) continue
    if (!inRange(e.ts)) continue
    const ms = parseMs(e.ts)
    if (ms === null) continue
    if (!byTask.has(e.taskId)) byTask.set(e.taskId, [])
    byTask.get(e.taskId).push({ e, ms })
  }
  const rows = []
  for (const [id, evs] of byTask) {
    evs.sort((x, y) => x.ms - y.ms)
    const kinds = (k) => evs.filter((x) => x.e.kind === k).length
    const createdEv = evs.find((x) => x.e.kind === 'task_created')
    const startMs = createdEv ? createdEv.ms : evs[0].ms
    const firstAct = evs.find((x) => ['action', 'outcome', 'checkpoint'].includes(x.e.kind))
    const waitMs = Math.max(0, (firstAct ? firstAct.ms : evs[0].ms) - startMs)
    const spanMs = Math.max(0, evs[evs.length - 1].ms - startMs)
    const retros = retroFiles.filter((f) => f.name.startsWith(`${id}-`) && retroInRange(f.name)).length
    const actions = kinds('action')
    const outcomes = kinds('outcome')
    const rework = outcomes > 1 || retros > 1 || actions >= 4
    const spanDays = new Set(evs.map((x) => String(x.e.ts || '').slice(0, 10))).size
    const t = tasks.find((x) => x.id === id)
    rows.push({
      id,
      title: t ? t.title : '',
      status: t ? t.status : '（找不到任务卡）',
      waitMin: Math.round(waitMs / 60000),
      spanMin: Math.round(spanMs / 60000),
      actions,
      outcomes,
      retros,
      events: evs.length,
      spanDays,
      rework,
    })
  }
  rows.sort((x, y) => (x.id < y.id ? -1 : x.id > y.id ? 1 : 0))
  const limit = Math.min(Math.max(Number(a.limit) || 20, 1), 30)
  const totals = {
    tasks: rows.length,
    waitMin: rows.reduce((n, r) => n + r.waitMin, 0),
    spanMin: rows.reduce((n, r) => n + r.spanMin, 0),
    actions: rows.reduce((n, r) => n + r.actions, 0),
    outcomes: rows.reduce((n, r) => n + r.outcomes, 0),
    retros: rows.reduce((n, r) => n + r.retros, 0),
    rework: rows.filter((r) => r.rework).length,
  }
  const md = [
    '| 任务 | 状态 | 等待分钟 | 首末分钟 | 跨天 | action | outcome | 复盘 | 返工 |',
    '|---|---|---|---|---|---|---|---|---|',
    ...rows.slice(0, limit).map((r) => `| ${r.id} | ${r.status} | ${r.waitMin} | ${r.spanMin} | ${r.spanDays} | ${r.actions} | ${r.outcomes} | ${r.retros} | ${r.rework ? '可能' : '—'} |`),
  ].join('\n')
  return {
    period: hasPeriod ? (range.from === range.to ? range.from : `${range.from} ～ ${range.to}`) : '全部事件',
    taskId: tidIn || null,
    total: rows.length,
    rows: rows.slice(0, limit),
    totals,
    md,
    note: '粗算：等待=任务建立→首个 action/outcome/checkpoint；首末=建立→最后事件（含等待/挂机/并行/跨天）；返工=outcome>1 或复盘>1 或 action≥4（代理，不是判定）；只覆盖记账了的事件；只读不写账；不自动计时、不读系统空闲',
  }
}

/* ---------------- beliefs（v1.2：信念/判断 —— 带依据、可修订、旧版留账；v1.2.3 表完整性/可回放/精确引用） ---------------- */
const BELIEF_FILE = 'beliefs.md'
const BELIEF_HEAD = [
  '# 信念 / 判断 · beliefs（B-NN）',
  '',
  '> 每条 B：陈述（一句可检验的话）/ 范围（何时适用·不适用）/ 依据（O/E/C/H 引用，逗号分隔）/ 置信（高·中·低）/ 状态（活跃·待复核·已替代·已证伪）/ 建立 / 更新。',
  '> 修订历史不写表里 → 账本 ledger（belief_revised 存 before/after 完整字段 + 原因 + taskId）；`eff_beliefs{id}` 从账本回放。旧版留着、不删；信念宜少而稳（≤ 40 条）。',
  '> 字段里的 `**`（加粗）、`|`、换行会被规范化（`|` 转义、换行变空格、`**` 去掉）；表格有坏行或表头被改坏时写操作会拒写并报出第几行（旧判断不静默丢）。',
  '',
  '| id | 陈述 | 范围 | 依据 | 置信 | 状态 | 建立 | 更新 |',
  '|---|---|---|---|---|---|---|---|',
  '',
].join('\n')
const BELIEF_TEMPLATE = `${BELIEF_HEAD}\n`
const BELIEF_COLS = 8

// v1.2.3：表头容错（id / 编号）；全表扫描（空行/表后手写节不再让旧判断消失）；异常行记 issues → 写操作拒写
export function parseBeliefs(wb) {
  const file = path.join(wb, BELIEF_FILE)
  const exists = fs.existsSync(file)
  const text = exists ? fs.readFileSync(file, 'utf8') : BELIEF_TEMPLATE
  const lines = text.replace(/\r\n/g, '\n').split('\n')
  const hdr = lines.findIndex((l) => /^\|\s*(?:id|编号)\s*\|/.test(l))
  const rows = []
  const issues = []
  let last = hdr >= 0 ? hdr + 1 : -1
  if (exists && hdr < 0) issues.push({ line: 1, why: '找不到信念表表头（| id | 陈述 | 范围 | 依据 | 置信 | 状态 | 建立 | 更新 |）' })
  for (let i = hdr >= 0 ? hdr + 2 : 0; i < lines.length; i++) {
    const line = lines[i] || ''
    const trimmed = line.trim()
    if (!trimmed) continue
    if (/^\|\s*\*{0,2}B-\d+/.test(line)) {
      const c = splitPipeRow(line)
      if (c.length < BELIEF_COLS) {
        issues.push({ line: i + 1, why: `列数不足 ${BELIEF_COLS} 列（像被截断的 B 行）` })
        continue
      }
      last = i
      rows.push({
        id: c[0] || '',
        statement: c[1] || '',
        scope: c[2] || '—',
        basis: c[3] || '—',
        confidence: c[4] || '中',
        status: c[5] || '活跃',
        created: c[6] || '—',
        updated: c[7] || '—',
      })
    } else if (trimmed.startsWith('|') && !(hdr >= 0 && i <= hdr + 1) && !/^\|[\s:|-]+\|$/.test(trimmed) && !/^\|\s*(?:id|编号)\s*\|/.test(trimmed)) {
      issues.push({ line: i + 1, why: '表里有一行不是 B 行（坏行/被手改坏了？）' })
    }
  }
  return { file, exists, lines, hdr, last, rows, issues }
}

export function nextBeliefId(wb) {
  let max = 0
  for (const r of parseBeliefs(wb).rows) {
    const m = String(r.id).match(/^B-(\d+)$/)
    if (m) max = Math.max(max, Number(m[1]))
  }
  return `B-${PAD2(max + 1)}`
}

function beliefRowLine(r) {
  const st = r.status === '待复核' || r.status === '已替代' || r.status === '已证伪' ? `**${r.status}**` : r.status
  return `| ${r.id} | ${cell(r.statement)} | ${cell(r.scope)} | ${cell(r.basis)} | ${r.confidence} | ${st} | ${cell(r.created)} | ${cell(r.updated)} |`
}

// 把任意文本变成「写入 → splitPipeRow 读回」后能对上的形式（与解析同一条路：cell → splitPipeRow）
// 这样 `**test**  x` 这类带格式/多空格的输入不会「写进去是 A、读回来是 B」（不会写了却读回失败）
function normBeliefField(v) {
  if (v === undefined || v === null) return undefined
  const s0 = String(v).replace(/\r?\n/g, ' ').trim()
  if (!s0) return ''
  return splitPipeRow(`| ${cell(s0)} |`)[0]
}

function writeBeliefs(wb, rows) {
  const st = parseBeliefs(wb)
  if (st.exists && (st.hdr < 0 || st.issues.length)) {
    const why = [st.hdr < 0 ? '缺表头' : '', st.issues.map((x) => `第 ${x.line} 行：${x.why}`).join('；')].filter(Boolean).join('；')
    throw new Error(`信念表有异常（${why}）——未写入；请先修好 工作台/beliefs.md 的表头/坏行（旧判断不能静默丢）`)
  }
  const base = st.exists && st.hdr >= 0 ? st.lines : BELIEF_HEAD.split('\n')
  const head = base.slice(0, st.hdr >= 0 ? st.hdr + 2 : 7)
  // 表后非表内容（手写的节/备注）原样保留；表区 = 表头 .. 最后一行 B
  const tail = st.hdr >= 0 && st.last >= 0
    ? st.lines.slice(st.last + 1).filter((l) => {
        const t = (l || '').trim()
        return t !== '' && !/^\|\s*\*{0,2}B-\d+/.test(l || '')
      })
    : []
  const out = [...head, ...rows.map(beliefRowLine), ...(tail.length ? ['', ...tail] : [''])].join('\n')
  fs.writeFileSync(st.file, out.endsWith('\n') ? out : `${out}\n`, 'utf8')
}

function restoreBeliefs(st, beforeText) {
  try {
    if (beforeText === null) fs.rmSync(st.file, { force: true })
    else fs.writeFileSync(st.file, beforeText, 'utf8')
  } catch {
    /* 尽力回滚 */
  }
}

const mmdd = (date) => String(date || '').slice(5)

// 依据引用 → 存在性 + 状态（O/E/C/H/T）；v1.2.3：精确 token（E-…-10 不匹配 E-…-100）；E/O 支持两位以上编号
const REF_RE = /(?<![A-Za-z0-9-])(?:[OE]-\d{8}-\d{2,}|[BCH]-\d{2,}|T-\d{8}-\d{3})(?![A-Za-z0-9-])/g
function idTokRe(id) {
  return new RegExp(`(?<![A-Za-z0-9-])${String(id).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![A-Za-z0-9-])`)
}
function textHasId(text, id) {
  return idTokRe(id).test(String(text ?? ''))
}

export function beliefRefs(wb, basis) {
  const refs = [...new Set(String(basis ?? '').match(REF_RE) || [])]
  return refs.map((ref) => {
    if (/^E-\d{8}-\d{2,}$/.test(ref)) {
      const f = path.join(wb, 'expectations', `${ref}.md`)
      if (!fs.existsSync(f)) return { ref, kind: 'expectation', exists: false }
      const pe = parseExpectation(fs.readFileSync(f, 'utf8'))
      return { ref, kind: 'expectation', exists: true, state: pe.state, verdict: pe.verdict || null }
    }
    if (/^O-\d{8}-\d{2,}$/.test(ref)) return { ref, kind: 'observation', exists: fs.existsSync(path.join(wb, 'observations', `${ref}.md`)) }
    if (/^T-\d{8}-\d{3}$/.test(ref)) return { ref, kind: 'task', exists: fs.existsSync(path.join(wb, 'tasks')) && listTasks(wb).some((t) => t.id === ref) }
    if (/^C-\d{2,}$/.test(ref)) {
      const cids = listDir(wb, 'cases').map((f) => (f.name.match(/^(C-\d+)/) || [f.name])[0])
      return { ref, kind: 'case', exists: cids.includes(ref) }
    }
    if (/^H-\d{2,}$/.test(ref)) return { ref, kind: 'heuristic', exists: parseHeuristics(wb).rows.some((h) => h.id === ref) }
    if (/^B-\d{2,}$/.test(ref)) return { ref, kind: 'belief', exists: parseBeliefs(wb).rows.some((b) => b.id === ref) }
    return { ref, kind: 'other', exists: false }
  })
}

// 依据引用检查：E 已被证伪（refuted）→ 提示复核；找不到的引用 → 提醒核对（warnings 不拦截写入）
function beliefWarnings(wb, basis, selfId) {
  const warnings = []
  for (const r of beliefRefs(wb, basis)) {
    if (r.kind === 'belief' && r.ref === selfId) continue
    if (!r.exists) warnings.push(`依据 ${r.ref} 在工作台找不到（写错/已删？请核对）`)
    else if (r.kind === 'expectation' && r.verdict === 'refuted') warnings.push(`依据 ${r.ref} 已被证伪（refuted）：这条判断可能需要复核`)
  }
  return warnings
}

export function beliefStats(wb) {
  const rows = parseBeliefs(wb).rows
  const st = { total: rows.length, active: 0, review: 0, superseded: 0, falsified: 0 }
  for (const r of rows) {
    if (r.status === '活跃') st.active++
    else if (r.status === '待复核') st.review++
    else if (r.status === '已替代') st.superseded++
    else if (r.status === '已证伪') st.falsified++
  }
  return st
}

// 修订历史：v1.2.3 起账本存 before/after 完整字段 + reason + taskId；旧记录只有摘要 → 标 restorable:false（不可完整还原）
function beliefHistory(wb, id) {
  const re = new RegExp(`^${id}(?:\\s|$)`)
  return readLedger(wb)
    .filter((e) => (e.kind === 'belief_added' || e.kind === 'belief_revised') && re.test(String(e.summary || '')))
    .map((e) => {
      const h = { ts: e.ts, kind: e.kind, summary: e.summary, evidence: e.evidence, taskId: e.taskId ?? null }
      if (e.before || e.after) {
        h.before = e.before ?? null
        h.after = e.after ?? null
        h.reason = e.reason ?? null
        h.restorable = true
      } else {
        h.before = null
        h.after = null
        h.restorable = false
        h.note = '旧记录（v1.2.3 前）：账本只存了摘要，旧值不可完整还原'
      }
      return h
    })
}

// 新建 / 修订信念（v1.2.3：validate-before-write + 写后全表读回 + 失败回滚原文件；账本存 before/after 完整字段 + 原因 + taskId）
export function believe(wb, a = {}) {
  ensureWorkbench(wb)
  const p = nowParts()
  const today = mmdd(p.date)
  const id0 = String(a.id ?? '').trim()
  const st = parseBeliefs(wb)
  const rows = st.rows
  const fieldIn = (v) => (v === undefined || v === null ? undefined : normBeliefField(v))
  const stIn = a.status === undefined || a.status === null ? undefined : String(a.status).trim()
  const confIn = a.confidence === undefined || a.confidence === null ? undefined : String(a.confidence).trim()
  const statementIn = fieldIn(a.statement)
  const scopeIn = fieldIn(a.scope)
  const basisIn = fieldIn(a.basis)
  const reasonIn = String(a.reason ?? '').trim()
  const evidenceIn = String(a.evidence ?? '').trim()
  let taskId = null
  if (a.taskId !== undefined && a.taskId !== null && String(a.taskId).trim() !== '') {
    taskId = String(a.taskId).trim()
    if (!findTask(wb, taskId)) throw new Error(`找不到任务 ${taskId}（belief 的 taskId 可省；给了就得存在）`)
  }
  if (stIn !== undefined && stIn !== '' && !BELIEF_STATUS.includes(stIn)) throw new Error(`status 只能是：${BELIEF_STATUS.join(' / ')}（收到：${stIn}）`)
  if (confIn !== undefined && confIn !== '' && !BELIEF_CONF.includes(confIn)) throw new Error(`confidence 只能是：${BELIEF_CONF.join(' / ')}（收到：${confIn}）`)
  const beforeText = st.exists ? fs.readFileSync(st.file, 'utf8') : null

  // 写 + 全表读回（所有行、所有字段）；不一致就回滚原文件并抛错（账本不追加）
  const commit = (rows2, label) => {
    writeBeliefs(wb, rows2)
    const back = parseBeliefs(wb)
    const fields = ['id', 'statement', 'scope', 'basis', 'confidence', 'status', 'created', 'updated']
    const same = back.rows.length === rows2.length && rows2.every((r, i) => back.rows[i] && fields.every((k) => back.rows[i][k] === r[k]))
    if (!same) {
      restoreBeliefs(st, beforeText)
      throw new Error(`写后读回校验失败：${label} 没按预期落盘（已回滚原文件、未记账本；请检查 beliefs.md 是否被别处改/表里有异常）`)
    }
  }

  if (!id0) {
    // ---------- 新建 ----------
    if (!statementIn) throw new Error('新建信念需要 statement：一句可检验的话（别写「我觉得」式空话）')
    if (!scopeIn) throw new Error('新建信念需要 scope：何时适用 / 何时不适用（防止一时经验滥用）')
    if (!basisIn) throw new Error('新建信念需要 basis：依据（引用 O/E/C/H，可附一句说明）')
    if (!confIn) throw new Error('新建信念需要 confidence：高 / 中 / 低')
    if (rows.length >= BELIEF_MAX) throw new Error(`信念宜少而稳：已有 ${rows.length} 条（上限 ${BELIEF_MAX}）；先 eff_believe 修订/标已替代，不新增`)
    const id = nextBeliefId(wb)
    const row = { id, statement: statementIn, scope: scopeIn, basis: basisIn, confidence: confIn, status: stIn || '活跃', created: today, updated: today }
    const warnings = beliefWarnings(wb, row.basis, id)
    commit([...rows, row], id)
    const ev = appendLedger(wb, { ts: p.ts, kind: 'belief_added', taskId, summary: `${id} 新建（置信 ${row.confidence}）：${row.statement}`, evidence: evidenceIn || '工作台/beliefs.md', after: { ...row } })
    return { id, action: 'added', changed: ['statement', 'scope', 'basis', 'confidence', 'status'], warnings, ledger: { kind: ev.kind, taskId }, note: `已记 ${id}（${row.status}）；改判断走 eff_believe{id, …, reason}，旧版进账本（before/after 完整存）` }
  }

  // ---------- 修订 / 改状态 ----------
  const idx = rows.findIndex((r) => r.id === id0)
  if (idx < 0) throw new Error(`找不到信念 ${id0}（用 eff_beliefs 看现有列表）`)
  if (!reasonIn) throw new Error('修订信念必须给 reason：为什么改（旧版会进账本，原因要留）')
  const old = { ...rows[idx] }
  const next = { ...old }
  const changed = []
  const cmp = (k, v) => {
    if (v === undefined || v === '' || v === old[k]) return
    next[k] = v
    changed.push(k)
  }
  cmp('statement', statementIn)
  cmp('scope', scopeIn)
  cmp('basis', basisIn)
  cmp('confidence', confIn)
  cmp('status', stIn)
  if (!changed.length) throw new Error(`没有改动：eff_believe 修订要至少改一个字段（statement/scope/basis/confidence/status），且必须和原值不同；另要给 reason`)
  next.updated = today
  const warnings = beliefWarnings(wb, next.basis, id0)
  const rows2 = rows.map((r, i) => (i === idx ? next : r))
  commit(rows2, id0)
  const beforeFields = {}
  const afterFields = {}
  for (const k of changed) {
    beforeFields[k] = old[k]
    afterFields[k] = next[k]
  }
  const ev = appendLedger(wb, { ts: p.ts, kind: 'belief_revised', taskId, summary: `${id0} 修订（${changed.join('/')}）：「${old.statement.slice(0, 40)}」→「${next.statement.slice(0, 40)}」；原因：${reasonIn}`, evidence: evidenceIn || '工作台/beliefs.md', before: beforeFields, after: afterFields, reason: reasonIn })
  return { id: id0, action: 'revised', changed, warnings, ledger: { kind: ev.kind, taskId }, note: `已修订 ${id0}（旧值完整字段存账本 belief_revised，可回放）；原因：${reasonIn}` }
}

// 列表 / 详情（含依据引用存在性与修订历史）
export function listBeliefs(wb, a = {}) {
  const rows = parseBeliefs(wb).rows
  const id = String(a.id ?? '').trim()
  if (id) {
    const row = rows.find((r) => r.id === id)
    if (!row) throw new Error(`找不到信念 ${id}（用 eff_beliefs 看现有列表）`)
    return {
      ...row,
      basisRefs: beliefRefs(wb, row.basis),
      warnings: beliefWarnings(wb, row.basis, row.id),
      history: beliefHistory(wb, row.id),
      note: '依据引用都查过；history=账本里的新建/修订记录（旧版留着：restorable=true 时 before/after 为完整字段）；要改走 eff_believe{id, …, reason}',
    }
  }
  const q = String(a.query ?? '').trim().toLowerCase()
  const statusIn = String(a.status ?? '').trim()
  if (statusIn && !BELIEF_STATUS.includes(statusIn)) throw new Error(`status 只能是：${BELIEF_STATUS.join(' / ')}（收到：${statusIn}）`)
  const limit = Math.min(Math.max(Number(a.limit) || 20, 1), 50)
  let list = rows
  if (statusIn) list = list.filter((r) => r.status === statusIn)
  if (q) list = list.filter((r) => [r.id, r.statement, r.scope, r.basis].join(' ').toLowerCase().includes(q))
  const stats = beliefStats(wb)
  const out = {
    total: list.length,
    counts: stats,
    basis: 'B-01…：陈述/范围/依据/置信/状态；修订历史在 ledger（eff_beliefs{id} 回放，before/after 完整字段）',
    items: list.slice(0, limit).map((r) => ({ id: r.id, statement: r.statement, scope: r.scope, confidence: r.confidence, status: r.status, updated: r.updated, basis: r.basis })),
  }
  if (list.length > out.items.length) out.note = `只列前 ${out.items.length} 条（共 ${list.length} 条）；加 query/status 或 limit 缩小`
  return out
}

/* ---------------- card renderers ---------------- */
const s = (v, d = '（待补）') => (v === undefined || v === null || String(v).trim() === '' ? d : String(v).trim())

export function renderTask(f) {
  return [
    `# 任务卡 · ${f.id} · ${f.title}`,
    '',
    `- **日期**：${f.date}（起）｜**状态**：${s(f.status, '进行中')}`,
    `- **目标**（能验收的一句话）：${s(f.goal)}`,
    `- **现实约束**：${s(f.constraints, '（待补）')}`,
    `- **可用资源**：${s(f.resources, '（待补）')}`,
    `- **预算**：${s(f.budget, '（待补）')}`,
    `- **验收**：${s(f.acceptance, '（待补）')}`,
    `- **谁干**：${s(f.who, '主 AI（我）｜用户验收')}`,
    '- **六条件**：',
    `  - 生理：${s(f.physio)}`,
    `  - 心理：${s(f.psych)}`,
    `  - 环境：${s(f.env)}`,
    `  - 个人历史：${s(f.history)}`,
    `  - 认识：${s(f.lens)}`,
    `  - 表达：${s(f.express)}`,
    `- **下一步**：${s(f.next, '（待补）')}`,
    '',
  ].join('\n')
}

export function renderBrief(f) {
  const h = f.hypotheses || []
  const rows = h.map((x, i) => `| ${s(x.label, String.fromCharCode(65 + i))} | ${cell(x.plan)} | ${cell(x.what)} | ${cell(x.cost)} | ${cell(x.fit)} |`)
  return [
    `# 设计卡 · ${f.id} · ${f.title}`,
    '',
    '> 杜威五步 + 西蒙"目标/限制/资源"：**没写清目标与约束，不动手**。只在多方案/超半天/返工风险大时写。',
    '',
    '## 1. 情境（现在是什么局面）',
    `- 发生了什么：${s(f.situation)}`,
    `- 谁受影响/谁在等：${s(f.affected)}`,
    `- 不做会怎样：${s(f.ifNot)}`,
    '',
    '## 2. 问题（到底要解决什么）',
    `- 一句话问题：${s(f.problem)}`,
    `- 不是什么（划界，防跑偏）：${s(f.notWhat)}`,
    '',
    '## 3. 假设 / 方案（至少两案）',
    '| | 方案 | 做什么 | 代价/风险 | 适合条件 |',
    '|---|---|---|---|---|',
    ...rows,
    `- **推荐**：${s(f.recommend)} ｜ 理由（目标/约束/资源）：${s(f.reason)}`,
    `- 环境 affords：${s(f.affords)}`,
    '',
    '## 4. 推理（为什么选它）',
    `- 对照现实约束逐条：${s(f.against)}`,
    `- 个人历史/上次教训：${s(f.history)}`,
    `- 透镜看处境（1–2 个）：${s(f.lens)}`,
    '',
    '## 5. 检验（怎么知道成了）',
    `- 验收标准（数字/可见物）：${s(f.acceptance)}`,
    `- 清单（step by step）：${s(f.checklist)}`,
    `- 预算：${s(f.budget)}`,
    `- 失败预案/回滚：${s(f.rollback)}`,
    '',
  ].join('\n')
}

export function renderRetro(f) {
  return [
    `# 复盘卡 · ${f.id} · ${f.title}`,
    '',
    `- **日期**：${f.date} ｜ **对应**：\`tasks/${f.taskFile}\` \`briefs/${f.id}-设计卡.md\``,
    '',
    '## 1. 预期 vs 实际',
    `- 预期：${s(f.expected)}`,
    `- 实际：${s(f.actual)}`,
    '',
    '## 2. 差异与归因',
    `- 差在哪：${s(f.gap)}`,
    `- 为什么（归因；区分：判断错/信息缺/执行错/环境变了/运气）：${s(f.cause)}`,
    '',
    '## 3. 下次改什么（分级，照 Bateson 学习层次）',
    `- **I 改答案**（下次注意的小事）：${s(f.levelI, '无')}`,
    `- **II 改策略**（换方法/换流程/换顺序/换人）：${s(f.levelII, '无')}`,
    `- **III 改学习方法**（我怎么学/怎么判断本身；慢、要人审、**只记录不自动**）：${s(f.levelIII, '无')}`,
    '',
    '## 4. 反例 / 张力（必填，不许写空——"没有"要写"没有"并说明）',
    ...f.counterexamples
      .split(/\r?\n/)
      .map((l) => (l.trim() ? `- ${l.trim()}` : '')),
    '',
    '## 5. 证据',
    `- ${s(f.evidence, '（待补：路径/文件/数字/测试结果）')}`,
    '',
    '## 6. 下次检查点',
    `- 下次什么情况下该想起这条：${s(f.nextCheck)}`,
    `- 新 case/heuristic：${s(f.newStuff, '无')}`,
    '',
  ].join('\n')
}

export function renderCase(f) {
  return [
    `# 案例卡 · ${f.id} · ${f.title}`,
    '',
    `- **来源任务**：${s(f.taskId, '—')} ｜**状态**：${s(f.status, '待验')} ｜**验证次数**：${f.validations}（成功 ${f.success} / 失败 ${f.fail}）`,
    `- **一句话**：${s(f.oneLine)}`,
    `- **事**（当时什么局面/要解决什么）：${s(f.matter)}`,
    `- **法**（具体怎么做，步骤）：${s(f.method)}`,
    `- **坑**（踩了什么/差点踩什么）：${s(f.pitfall, '无')}`,
    `- **结果**（数字/可见物/证据路径）：${s(f.result)}`,
    `- **何时适用**：${s(f.fitWhen)}`,
    `- **何时不适用**（边界/反例）：${s(f.fitNot)}`,
    `- **关联**：${s(f.related, '无')}`,
    '',
  ].join('\n')
}

/* ---------------- operations ---------------- */
export function createTask(wb, a = {}) {
  ensureWorkbench(wb)
  const p = nowParts()
  const title = cleanTitle(a.title)
  if (!title) throw new Error('eff_task 需要 title（一句话任务名）')
  if (!a.goal || !String(a.goal).trim()) throw new Error('eff_task 需要 goal（能验收的一句话目标）；没写清目标不动手')
  const id = a.id && /^T-\d{8}-\d{3}$/.test(a.id) ? a.id : nextTaskId(wb, p)
  if (fs.existsSync(path.join(wb, 'tasks')) && listTasks(wb).some((t) => t.id === id)) throw new Error(`任务 ${id} 已存在；换 id 或改已有文件`)
  const status = a.status || '进行中'
  if (!TASK_STATUS.includes(status)) throw new Error(`任务状态只能是：${TASK_STATUS.join(' / ')}`)
  const fname = `${id}-${slug(title) || 'task'}.md`
  const md = renderTask({
    id,
    title,
    date: `${p.date} ${p.hm}`,
    status,
    goal: a.goal,
    constraints: a.constraints,
    resources: a.resources,
    budget: a.budget,
    acceptance: a.acceptance,
    who: a.who,
    physio: a.physio,
    psych: a.psych,
    env: a.env,
    history: a.history,
    lens: a.lens,
    express: a.express,
    next: a.next,
  })
  fs.writeFileSync(path.join(wb, 'tasks', fname), md, 'utf8')
  appendLedger(wb, { ts: p.ts, kind: 'task_created', taskId: id, summary: title, evidence: `工作台/tasks/${fname}` })
  const missing = ['physio', 'psych', 'env', 'history', 'lens', 'express'].filter((k) => !a[k] || !String(a[k]).trim())
  return {
    id,
    file: `工作台/tasks/${fname}`,
    title,
    status,
    note: missing.length ? `六条件缺：${missing.join('/')}（H-06 要求至少各写一句；写不出就写"没印象/没查"）` : '六条件齐了',
  }
}

export function createBrief(wb, a = {}) {
  ensureWorkbench(wb)
  const p = nowParts()
  const taskId = String(a.taskId || '').trim()
  const task = findTask(wb, taskId)
  if (!task) throw new Error(`找不到任务 ${taskId || '（空）'}；先 eff_task 建任务卡`)
  if (!a.problem || !String(a.problem).trim()) throw new Error('eff_brief 需要 problem（一句话问题）')
  const hyps = Array.isArray(a.hypotheses) ? a.hypotheses.filter((x) => x && (x.plan || x.what)) : []
  if (hyps.length < 2) throw new Error('eff_brief 需要至少两案 hypotheses（[{plan, what, cost, fit}, …]）')
  if (!a.recommend || !String(a.recommend).trim()) throw new Error('eff_brief 需要 recommend（推荐哪案 + 理由）')
  const fname = `${taskId}-设计卡.md`
  const f = path.join(wb, 'briefs', fname)
  if (fs.existsSync(f)) throw new Error(`设计卡已存在：工作台/briefs/${fname}；不覆盖，要改请直接编辑该文件`)
  const md = renderBrief({ ...a, id: taskId, title: task.title })
  fs.writeFileSync(f, md, 'utf8')
  appendLedger(wb, {
    ts: p.ts,
    kind: 'brief_done',
    taskId,
    summary: String(a.recommend).trim().slice(0, 120),
    evidence: `工作台/briefs/${fname}`,
  })
  return { taskId, file: `工作台/briefs/${fname}`, note: '设计卡已写；记 brief_done' }
}

export function logEvent(wb, a = {}) {
  ensureWorkbench(wb)
  const taskId = String(a.taskId || '').trim()
  const task = findTask(wb, taskId)
  if (!task) throw new Error(`找不到任务 ${taskId || '（空）'}；先 eff_task 建任务卡`)
  if (!['action', 'outcome', 'checkpoint'].includes(a.kind)) throw new Error('eff_log 的 kind 只能是 action（干了啥）、outcome（结果/回执）或 checkpoint（中途状态）')
  if (!a.summary || !String(a.summary).trim()) throw new Error('eff_log 需要 summary（一句话）')
  const e = appendLedger(wb, { kind: a.kind, taskId, summary: a.summary, evidence: a.evidence })
  return { event: e, note: `已记 ${a.kind}` }
}

export function createRetro(wb, a = {}) {
  ensureWorkbench(wb)
  const p = nowParts()
  const taskId = String(a.taskId || '').trim()
  const task = findTask(wb, taskId)
  if (!task) throw new Error(`找不到任务 ${taskId || '（空）'}；先 eff_task 建任务卡`)
  for (const k of ['expected', 'actual', 'gap', 'cause']) {
    if (!a[k] || !String(a[k]).trim()) throw new Error(`eff_retro 需要 ${k}`)
  }
  if (!a.counterexamples || !String(a.counterexamples).trim()) {
    throw new Error('反例/张力必填（不许写空）：没有就写"没有"并说明为什么没有（H-07）')
  }
  if (a.status && !TASK_STATUS.includes(a.status)) throw new Error(`status 只能是：${TASK_STATUS.join(' / ')}`)
  // v1.4：引用对账（可选）+ 复犯候选（gap/cause vs 已有 H/B/C）
  const cited = normCited(a.cited)
  const how = String(a.how ?? '').trim()
  let howWarning = null
  if (cited.length) {
    checkCited(wb, cited)
    if (!how) throw new Error('retro 给了 cited（实际用到的经验）就要写 how：怎么用的（一句话）')
    howWarning = checkHow(wb, cited, how)
  }
  const repeat = repeatCandidates(wb, a.gap, a.cause)

  const fname = `${taskId}-复盘卡.md`
  const f = path.join(wb, 'retros', fname)
  if (fs.existsSync(f)) throw new Error(`复盘卡已存在：工作台/retros/${fname}；不覆盖，要改请直接编辑`)
  // 失败零变更：带 status 时先把任务卡状态新文本算好（状态非法/找不到状态行 → 直接抛，不写复盘卡、不记 ledger）
  const statusText = a.status ? setTaskStatusText(wb, taskId, a.status) : null
  const taskFile = task.file.replace(/^tasks\//, '')
  const md = renderRetro({
    id: taskId,
    title: task.title,
    taskFile,
    date: `${p.date} ${p.hm}`,
    expected: a.expected,
    actual: a.actual,
    gap: a.gap,
    cause: a.cause,
    levelI: a.levelI,
    levelII: a.levelII,
    levelIII: a.levelIII,
    counterexamples: a.counterexamples,
    evidence: a.evidence,
    nextCheck: a.nextCheck,
    newStuff: a.newStuff,
  })
  if (statusText) fs.writeFileSync(statusText.filePath, statusText.text, 'utf8')
  fs.writeFileSync(f, md, 'utf8')
  const level = a.level || 'I/II'
  appendLedger(wb, { ts: p.ts, kind: 'retro_done', taskId, summary: String(a.gap).trim().slice(0, 100), evidence: `工作台/retros/${fname}`, level, ...(cited.length ? { cited, how } : {}) })

  const statusNote = statusText ? `；任务状态→${a.status}` : ''
  const out = { taskId, file: `工作台/retros/${fname}`, level, note: `复盘卡已写；记 retro_done${statusNote}`, cited, how: how || null, ...(howWarning ? { howWarning } : {}), repeatCandidates: repeat }
  if (repeat.total) out.note += '；有复犯候选：看 repeatCandidates（可能同一个坑——eff_heuristic update / eff_case 引用它）'
  return out

}

export function createCase(wb, a = {}) {
  ensureWorkbench(wb)
  const p = nowParts()
  const title = cleanTitle(a.title)
  if (!title) throw new Error('eff_case 需要 title（一句话名）')
  for (const k of ['oneLine', 'matter', 'method', 'result', 'fitWhen', 'fitNot']) {
    if (!a[k] || !String(a[k]).trim()) throw new Error(`eff_case 需要 ${k}`)
  }
  const existing = listDir(wb, 'cases')
  let max = 0
  for (const f of existing) {
    const m = f.name.match(/^C-(\d{3})/)
    if (m) max = Math.max(max, Number(m[1]))
  }
  const id = a.id && /^C-\d{3}$/.test(a.id) ? a.id : `C-${PAD3(max + 1)}`
  const status = a.status || '待验'
  if (!CASE_STATUS.includes(status)) throw new Error(`case 状态只能是：${CASE_STATUS.join(' / ')}`)
  const success = Number.isFinite(Number(a.success)) ? Number(a.success) : 0
  const fail = Number.isFinite(Number(a.fail)) ? Number(a.fail) : 0
  const fname = `${id}-${slug(title) || 'case'}.md`
  const md = renderCase({
    id,
    title,
    taskId: a.taskId,
    status,
    validations: success + fail,
    success,
    fail,
    oneLine: a.oneLine,
    matter: a.matter,
    method: a.method,
    pitfall: a.pitfall,
    result: a.result,
    fitWhen: a.fitWhen,
    fitNot: a.fitNot,
    related: a.related,
  })
  fs.writeFileSync(path.join(wb, 'cases', fname), md, 'utf8')
  appendLedger(wb, { ts: p.ts, kind: 'case_added', taskId: a.taskId || null, summary: `${id} ${title}（${status}）`, evidence: `工作台/cases/${fname}` })
  return { id, file: `工作台/cases/${fname}`, status, note: '案例卡已写；记 case_added' }
}

export function heuristicOp(wb, a = {}) {
  ensureWorkbench(wb)
  const p = nowParts()
  const op = a.op || 'list'
  const st = parseHeuristics(wb)
  if (op === 'list') {
    return { total: st.rows.length, heuristics: st.rows, file: '工作台/heuristics.md' }
  }
  if (op === 'add') {
    if (!a.rule || !String(a.rule).trim()) throw new Error('eff_heuristic add 需要 rule')
    const id = a.id && /^H-\d{2}$/.test(a.id) ? a.id : nextHeuristicId(wb)
    if (st.rows.some((r) => r.id === id)) throw new Error(`规则 ${id} 已存在；用 update 改它`)
    const status = a.status || '待验'
    if (!HEUR_STATUS.includes(status)) throw new Error(`heuristic 状态只能是：${HEUR_STATUS.join(' / ')}`)
    const row = {
      id,
      rule: String(a.rule).trim(),
      source: String(a.source || '—').trim(),
      status,
      validation: String(a.validation || '0 成 / 0 败').trim(),
      counterexample: String(a.counterexample || '—').trim(),
    }
    writeHeuristics(wb, [...st.rows, row])
    appendLedger(wb, {
      ts: p.ts,
      kind: status === '已证伪' ? 'heuristic_falsified' : 'heuristic_promoted',
      taskId: a.taskId || null,
      summary: `${id} ${row.rule.slice(0, 60)}（${status}）`,
      evidence: a.evidence || '工作台/heuristics.md',
    })
    return { id, row, note: `已加 ${id}；记 heuristic_promoted` }
  }
  if (op === 'update' || op === 'falsify') {
    const id = String(a.id || '').trim()
    if (!id) throw new Error(`eff_heuristic ${op} 需要 id（如 H-11）`)
    const idx = st.rows.findIndex((r) => r.id === id)
    if (idx < 0) throw new Error(`找不到规则 ${id}（现有：${st.rows.map((r) => r.id).join(' ')}）`)
    const row = { ...st.rows[idx] }
    const prevCounter = row.counterexample && row.counterexample !== '—' ? row.counterexample : ''
    if (op === 'falsify') {
      row.counterexample = [prevCounter, String(a.reason || a.counterexample || '（未写原因）').trim()]
        .filter(Boolean)
        .join('；')
      row.status = '已证伪'
    } else {
      if (a.rule !== undefined) row.rule = String(a.rule).trim()
      if (a.source !== undefined) row.source = String(a.source).trim()
      if (a.validation !== undefined) row.validation = String(a.validation).trim()
      if (a.counterexample !== undefined) {
        // 反例/备注是追加，不覆盖：旧反例保留，新反例接在后面（相同不重复）
        const next = String(a.counterexample).trim()
        if (next) row.counterexample = prevCounter && prevCounter !== next ? `${prevCounter}；${next}` : next
        else row.counterexample = prevCounter || '—'
      }
      if (a.status !== undefined) {
        if (!HEUR_STATUS.includes(a.status)) throw new Error(`heuristic 状态只能是：${HEUR_STATUS.join(' / ')}`)
        row.status = a.status
      }
    }
    const rows = [...st.rows]
    rows[idx] = row
    writeHeuristics(wb, rows)
    const kind = row.status === '已证伪' ? 'heuristic_falsified' : 'heuristic_promoted'
    const keptOld = prevCounter && prevCounter !== row.counterexample ? `（原反例保留：${prevCounter.slice(0, 80)}）` : ''
    appendLedger(wb, {
      ts: p.ts,
      kind,
      taskId: a.taskId || null,
      summary: `${id} → ${row.status}：${row.rule.slice(0, 50)}${keptOld}`,
      evidence: a.evidence || '工作台/heuristics.md',
    })
    return { id, row, note: `已更新 ${id}（${row.status}）；记 ${kind}` }
  }
  throw new Error(`eff_heuristic 的 op 只能是 list / add / update / falsify（收到：${op}）`)
}

/* ---------------- digest period helpers ---------------- */
function ymd(ms) {
  const d = new Date(ms)
  return `${d.getFullYear()}-${PAD2(d.getMonth() + 1)}-${PAD2(d.getDate())}`
}
function validYmd(d) {
  const m = String(d).match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (!m) return false
  const y = Number(m[1]), mo = Number(m[2]), da = Number(m[3])
  if (mo < 1 || mo > 12 || da < 1 || da > 31) return false
  const dt = new Date(Date.UTC(y, mo - 1, da))
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === da
}
function periodRangeOf(period, today) {
  const s0 = String(period ?? '').trim()
  if (!s0) return { from: today, to: today, parsed: true, empty: true }
  const ds = s0.match(/\d{4}-\d{2}-\d{2}/g) || []
  if (ds.length) {
    // v1.4.1：坏日期 / 倒序 不静默当全部 → 标 invalid / reversed（timeReport 报错；digest 仍按"不算新增"）
    if (!ds.every(validYmd)) return { from: null, to: null, parsed: false, invalid: true }
    if (ds.length >= 2 && ds[0] > ds[ds.length - 1]) return { from: null, to: null, parsed: false, reversed: true }
    return { from: ds[0], to: ds[ds.length - 1], parsed: true }
  }
  const ys = (s0.match(/(?:19|20)\d{2}/g) || []).map(Number)
  if (ys.length) return { from: `${Math.min(...ys)}-01-01`, to: `${Math.max(...ys)}-12-31`, parsed: true }
  return { from: null, to: null, parsed: false }
}

export function createDigest(wb, a = {}) {
  ensureWorkbench(wb)
  const p = nowParts()
  const tasks = listTasks(wb)
  const briefFiles = listDir(wb, 'briefs').filter((f) => f.name.startsWith('T-'))
  const retroFiles = listDir(wb, 'retros').filter((f) => f.name.startsWith('T-'))
  const caseFiles = listDir(wb, 'cases').filter((f) => f.name.startsWith('C-'))
  const heurs = parseHeuristics(wb).rows
  const metaDir = path.join(wb, 'meta')
  const n = listDir(wb, 'meta').filter((f) => /第\d+次/.test(f.name)).length + 1
  // 周期：给了 period 就按其中的日期（YYYY-MM-DD / 年份）算「本周期新增」；没给=今天；识别不出=不算新增
  const range = periodRangeOf(a.period, p.date)
  const inRange = (sub, name) => {
    if (!range.parsed) return false
    try {
      const y = ymd(fs.statSync(path.join(wb, sub, name)).mtimeMs)
      return y >= range.from && y <= range.to
    } catch {
      return false
    }
  }
  const newInPeriod = {
    // 任务「新增」以 ledger 的 task_created 为准（改 mtime 不算新增）；没有 task_created 事件时退回按文件日期
    tasks: (() => {
      const led = readLedger(wb)
      const created = led.filter((e) => e.kind === 'task_created' && e.taskId)
      if (!created.length) return tasks.filter((t) => inRange('tasks', path.basename(t.file))).length
      const inTs = (ts) => {
        if (!range.parsed) return false
        const d = String(ts || '').slice(0, 10)
        return /^\d{4}-\d{2}-\d{2}$/.test(d) && d >= range.from && d <= range.to
      }
      return [...new Set(created.filter((e) => inTs(e.ts)).map((e) => e.taskId))].length
    })(),
    briefs: briefFiles.filter((f) => inRange('briefs', f.name)).length,
    retros: retroFiles.filter((f) => inRange('retros', f.name)).length,
    cases: caseFiles.filter((f) => inRange('cases', f.name)).length,
    digests: listDir(wb, 'meta').filter((f) => /第\d+次/.test(f.name) && inRange('meta', f.name)).length,
  }
  // v1.2：经验与信念（B 总数/状态；本周期新增与修订）
  const bStats = beliefStats(wb)
  const inTs = (ts) => {
    if (!range.parsed) return false
    const d = String(ts || '').slice(0, 10)
    return /^\d{4}-\d{2}-\d{2}$/.test(d) && d >= range.from && d <= range.to
  }
  const ledAll = readLedger(wb)
  const beliefRevised = ledAll.filter((e) => e.kind === 'belief_revised' && inTs(e.ts)).length
  const beliefAdded = range.parsed
    ? (() => {
        const fromLedger = ledAll.filter((e) => e.kind === 'belief_added' && inTs(e.ts)).length
        if (fromLedger) return fromLedger
        // 兜底（老数据/手改无 ledger）：只在周期包含今天时，按 B 卡「建立」的 MM-DD 计；别把今天的算到 1999
        if (!(range.from <= p.date && p.date <= range.to)) return 0
        return parseBeliefs(wb).rows.filter((b) => {
          const md = String(b.created || '')
          return /^\d{2}-\d{2}$/.test(md) && md >= range.from.slice(5) && md <= range.to.slice(5)
        }).length
      })()
    : 0
  // v1.2.3：新 H 按「新增 ID」计——同一 ID 的新增/更新/证伪只算 1 条（取该 ID 最早一条 heuristic 事件落在周期内）
  const newH = (() => {
    const first = new Map()
    for (const e of ledAll) {
      if (e.kind !== 'heuristic_promoted' && e.kind !== 'heuristic_falsified') continue
      const ts = String(e.ts || '')
      // 一条事件可能带多个 H（旧账「H-01 …；H-02 …」）→ 每个 H 都按各自最早事件算
      for (const id of String(e.summary || '').match(/H-\d+/g) || []) if (!first.has(id) || ts < first.get(id)) first.set(id, ts)
    }
    return [...first.values()].filter((ts) => inTs(ts)).length
  })()
  const newC = ledAll.filter((e) => e.kind === 'case_added' && inTs(e.ts)).length
  const beliefLine = `- 经验与信念（v1.2）：信念 ${bStats.total}（活跃 ${bStats.active}｜待复核 ${bStats.review}｜已替代 ${bStats.superseded}｜已证伪 ${bStats.falsified}）；本周期新增 B ${range.parsed ? beliefAdded : '—'}、修订 ${range.parsed ? beliefRevised : '—'}；新 H ${range.parsed ? newH : '—'}（按新增 ID）、新 C ${range.parsed ? newC : '—'}`
  // v1.3：协作台账
  const team = teamList(wb)
  const teamChanges = { handoffs: ledAll.filter((e) => e.kind === 'handoff' && inTs(e.ts)).length, blocked: team.blocked.length }
  const teamLine = `- 协作（v1.3）：成员 ${team.total}（进行中 ${team.counts.doing}｜等回执 ${team.counts.waiting}｜卡住 ${team.counts.blocked}｜空闲 ${team.counts.idle}｜完成 ${team.counts.done}${team.counts.unknown ? `｜未知 ${team.counts.unknown}` : ''}）｜本周期 handoff ${range.parsed ? teamChanges.handoffs : '—'}｜卡点 ${team.blocked.length} 条（明细 eff_team list）`
  // v1.4：经验健康与趋势（只读；不写账本）
  const citedP = collectCited(ledAll.filter((e) => inTs(e.ts)))
  const recallEvP = ledAll.filter((e) => e.kind === 'recall' && inTs(e.ts))
  const recallHitsP = recallEvP.reduce((n0, e) => n0 + (Array.isArray(e.hits) ? e.hits.length : 0), 0)
  const injectedP = ledAll.filter((e) => e.kind === 'injected' && inTs(e.ts)).length
  const zeroH = zeroCitedHeuristics(wb, ledAll)
  const reviewB = parseBeliefs(wb).rows.filter((b) => b.status === '待复核').map((b) => b.id)
  const repeatP = periodRepeatCandidates(wb, retroFiles, inRange)
  const healthCounts = { tasks: tasks.length, retros: retroFiles.length, cases: caseFiles.length, heuristics: heurs.length, beliefs: bStats.total, team: team.total, cited: citedP.total, recalls: recallEvP.length }
  const curKey = digestSortKey(`${p.date}-第${n}次`)
  const prevMeta = listDir(wb, 'meta')
    .filter((f) => /第\d+次/.test(f.name))
    .sort((x, y) => digestSortKey(x.name) - digestSortKey(y.name))
    .filter((f) => digestSortKey(f.name) < curKey)
    .pop()
  let trend = null
  if (prevMeta) {
    try {
      const t = fs.readFileSync(path.join(wb, prevMeta.file), 'utf8')
      const m = t.match(/<!-- counts:(\{[\s\S]*?\}) -->/)
      if (m) {
        const prev = JSON.parse(m[1])
        const delta = {}
        for (const k of Object.keys(healthCounts)) delta[k] = (healthCounts[k] ?? 0) - (Number(prev[k]) || 0)
        trend = { prevFile: `工作台/${prevMeta.file}`, prev, delta }
      }
    } catch { /* 坏旧周报忽略 */ }
  }
  const healthLines = [
    `- 引用对账（v1.4）：本周期 cited 事件 ${range.parsed ? citedP.events : '—'}｜引用 ${range.parsed ? citedP.total : '—'} 次（去重 ${range.parsed ? citedP.unique : '—'}）｜召回 ${range.parsed ? recallEvP.length : '—'} 次（命中 ${range.parsed ? recallHitsP : '—'}）｜注入 ${range.parsed ? injectedP : '—'}`,
    `- 经验健康：零引用 H ${zeroH.total}/${zeroH.totalHeuristics}${zeroH.ids.length ? `（${zeroH.ids.slice(0, 8).join('、')}）` : ''}｜待复核 B ${reviewB.length ? reviewB.join('、') : '0'}｜复犯候选 ${repeatP.total} 条${repeatP.hits.length ? `（${repeatP.hits.map((h) => `${h.id}@${h.taskId} ${h.score}`).join('；')}）` : ''}`,
    trend ? `- 较上期（${trend.prevFile}）：${Object.entries(trend.delta).map(([k, v]) => `${k} ${v >= 0 ? '+' : ''}${v}`).join('｜')}` : '- 较上期：无（上期周报没有计数注释或还没有上期）',
  ]

  const rangeLabel = range.parsed ? (range.from === range.to ? range.from : `${range.from} ～ ${range.to}`) : '—'
  const newLine = range.parsed
    ? `- 本周期新增（${rangeLabel}；任务按 ledger 的 task_created 计，其余按文件日期）：任务卡 ${newInPeriod.tasks}｜设计卡 ${newInPeriod.briefs}｜复盘卡 ${newInPeriod.retros}｜案例 ${newInPeriod.cases}｜周报 ${newInPeriod.digests}`
    : `- 本周期新增：—（period 里没识别出日期：请给 YYYY-MM-DD 或年份；上面数是工作台累计）`
  // 这周真事：默认只列「本周期有改动」的任务（按文件日期）；周期识别不出就不列（别把今天的算到 1999）
  const rowsTasks = range.parsed ? tasks.filter((t) => inRange('tasks', path.basename(t.file))) : []
  const realRows = Array.isArray(a.realTasks) && a.realTasks.length
    ? a.realTasks.map((r) => `| ${cell(r.task)} | ${cell(r.result ?? r.ok)} | ${cell(r.rework)} | ${cell(r.repeat)} | ${cell(r.recall)} | ${cell(r.annoyed)} |`)
    : rowsTasks.length
      ? rowsTasks.map((t) => `| ${cell(t.id + ' ' + t.title)} | ${cell(t.status)} | — | — | — | — |`)
      : ['| （本周期没有任务改动；周期未识别或没有匹配，完整任务见 eff_find/tasks） | — | — | — | — | — |']
  const hLines = heurs.length
    ? heurs.map((r) => `- ${r.id}：${r.status}｜验证 ${r.validation}｜${r.rule.slice(0, 80)}${r.counterexample && r.counterexample !== '—' ? `｜反例：${r.counterexample.slice(0, 60)}` : ''}`)
    : ['- （还没有规则）']
  const md = [
    `# 周报（二阶观察）· ${p.date} 第 ${n} 次试跑`,
    '',
    '> 不是工作汇报——是**反复看我自己怎么干活的**（福斯特：观察方式也要进观察）。',
    '',
    `- 周期：${s(a.period, `${p.date} ～ ${p.date}`)}`,
    `- 走了几次循环（累计，工作台现状）：任务卡 ${tasks.length}｜设计卡 ${briefFiles.length}｜复盘卡 ${retroFiles.length}｜案例 ${caseFiles.length}｜规则 H ${heurs.length}`,
    newLine,
    beliefLine,
    teamLine,
    '',
    '## 1. 这周真事',
    '| 任务 | 成没成 | 返工 | 重复做/重复问 | 找回上下文耗时 | 用户"烦" |',
    '|---|---|---|---|---|---|',
    ...realRows,
    '',
    '## 2. 哪条规则被用/被证伪',
    ...hLines,
    `- 失效/反例：${s(a.falsified, '（见上表反例栏；无则写无）')}`,
    '',
    '## 3. 重复犯的错（同一类 ≥2 次）',
    ...String(s(a.repeatedMistakes, '（待补）')).split(/\r?\n/).map((l) => `- ${l.trim()}`),
    '',
    '## 4. 观察方式本身',
    ...String(s(a.observation, '（待补：我总在用哪个框架/透镜？有没有换个框架结论就不一样的时刻？有没有在只记不评时偷下判断？）')).split(/\r?\n/).map((l) => `- ${l.trim()}`),
    '',
    '## 5. 下周（接下来 2–3 天）',
    ...String(s(a.next, '（待补）')).split(/\r?\n/).map((l) => `- ${l.trim()}`),
    '',
    '## 6. 悬着没解决的',
    ...String(s(a.unresolved, '（待补）')).split(/\r?\n/).map((l) => `- ${l.trim()}`),
    '',
    '## 7. 经验健康与趋势（v1.4）',
    ...healthLines,
    '',
    `<!-- counts:${JSON.stringify(healthCounts)} -->`,
    '',
  ].join('\n')

  const fname = `${p.date}-第${n}次-试跑周报.md`
  fs.writeFileSync(path.join(metaDir, fname), md, 'utf8')
  return {
    file: `工作台/meta/${fname}`,
    n,
    counts: { tasks: tasks.length, briefs: briefFiles.length, retros: retroFiles.length, cases: caseFiles.length, heuristics: heurs.length, beliefs: bStats.total, team: team.total },
    newInPeriod: range.parsed ? newInPeriod : null,
    periodRange: range.parsed ? { from: range.from, to: range.to } : null,
    beliefChanges: range.parsed ? { added: beliefAdded, revised: beliefRevised, review: bStats.review, newHeuristics: newH, newCases: newC } : null,
    teamChanges: range.parsed ? { handoffs: teamChanges.handoffs, blocked: teamChanges.blocked } : null,
    health: { zeroCited: { ids: zeroH.ids, total: zeroH.total, totalHeuristics: zeroH.totalHeuristics }, pendingReview: reviewB, repeatCandidates: repeatP, cited: { events: citedP.events, total: citedP.total, unique: citedP.unique }, recalls: { events: recallEvP.length, hits: recallHitsP }, injected: injectedP },
    trend,

  }
}

/* ---------------- v1.1：环境观察 / 事实与假设 / 预期 / 结果验证 ---------------- */
export function createObservation(wb, a = {}) {
  ensureWorkbench(wb)
  const p = nowParts()
  const kind = String(a.kind ?? '').trim()
  if (!OBS_KINDS.includes(kind)) throw new Error(`observe 的 kind 只能是：${OBS_KINDS.join(' / ')}（收到：${kind || '空'}）`)
  const what = String(a.what ?? '').trim()
  if (!what) throw new Error('observe 需要 what：你观察到了什么（一句话）')
  const howKnow = String(a.howKnow ?? '').trim()
  if (kind !== 'fact' && !howKnow) throw new Error('假设/推断要写 howKnow：怎么验证它，或者什么情况会推翻它（事实与假设要分开）')
  const confidence = String(a.confidence ?? (kind === 'fact' ? '高' : '中')).trim()
  if (!OBS_CONF.includes(confidence)) throw new Error(`confidence 只能是：${OBS_CONF.join(' / ')}（收到：${confidence || '空'}）`)
  let taskId = null
  if (a.taskId) {
    if (!findTask(wb, a.taskId)) throw new Error(`找不到任务 ${a.taskId}（observe 的 taskId 可省；给了就得存在）`)
    taskId = a.taskId
  }
  const mdOf = (id) =>
    [
      `# 观察记录 ${id}`,
      '',
      `- **时间**：${p.date} ${p.hm} │ **类型**：${kind}（${OBS_KIND_LABEL[kind]}）`,
      `- **关联任务**：${taskId || '（无）'}`,
      `- **置信度**：${confidence}`,
      '',
      '## 看到了什么',
      '',
      what,
      '',
      '## 来源与证据',
      '',
      `- **来源**：${s(a.source)}`,
      `- **证据**：${s(a.evidence)}`,
      '',
      '## 怎么验证 / 什么会推翻它',
      '',
      s(howKnow, kind === 'fact' ? '（事实：看到/验过；可留空）' : '（假设/推断必填）'),
      '',
    ].join('\n')
  const { id, file } = allocateRecord(wb, 'O', p, 'observations', mdOf)
  appendLedger(wb, { ts: p.ts, kind: 'observation', taskId, summary: `${id} ${kind}：${what.slice(0, 46)}`, evidence: `工作台/${file}` })
  return { id, file: `工作台/${file}`, kind, kindLabel: OBS_KIND_LABEL[kind], confidence, taskId, note: '记下了；事实/假设/推断分开写；下一步 eff_expect 写清楚「预期什么、怎么算成」再动手' }
}

export function createExpectation(wb, a = {}) {
  ensureWorkbench(wb)
  const p = nowParts()
  if (!a.taskId) throw new Error('expect 需要 taskId（预期要挂在哪个任务上）')
  if (!findTask(wb, a.taskId)) throw new Error(`找不到任务 ${a.taskId}`)
  const action = String(a.action ?? '').trim()
  if (!action) throw new Error('expect 需要 action：你准备做什么动作')
  const expect = String(a.expect ?? '').trim()
  if (!expect) throw new Error('expect 需要 expect：你预期会发生什么（可检验的一句话）')
  const check = String(a.check ?? '').trim()
  if (!check) throw new Error('expect 需要 check：怎么知道成没成 / 看什么信号')
  // 保留结构校验（入库前拒绝）：正文里不能有独占一行的结果节标题 / 判定行，否则会把核验节搞出多份
  const fieldTexts = { action, expect, check, baseline: String(a.baseline ?? '') }
  for (const [k, v] of Object.entries(fieldTexts)) {
    if (/^##\s+结果验证/m.test(v)) throw new Error(`${k} 里不能有独占一行的「## 结果验证」——这是保留结构（结果验证节）；请改写或把示例缩进/加前缀`)
    if (/^\s*[-*]\s*\*\*判定\*\*\s*[：:]/m.test(v)) throw new Error(`${k} 里不能有独占一行的「- **判定**：…」——这是保留结构（结果验证节里的判定行）；请改写或把示例缩进/加前缀`)
  }
  const mdOf = (id) =>
    [
      `# 行动预期 ${id}`,
      '',
      `- **时间**：${p.date} ${p.hm} │ **状态**：待验证`,
      `- **关联任务**：${a.taskId}`,
      `- **动作**：${action}`,
      '',
      '## 预期',
      '',
      expect,
      '',
      '## 怎么知道（检验标准）',
      '',
      check,
      '',
      '## 做之前的基线',
      '',
      s(a.baseline),
      '',
      '## 结果验证',
      '',
      '（还没验；干完用 eff_verify 补）',
      '',
    ].join('\n')
  const { id, file } = allocateRecord(wb, 'E', p, 'expectations', mdOf)
  appendLedger(wb, { ts: p.ts, kind: 'expectation', taskId: a.taskId, summary: `${id} 预期：${expect.slice(0, 44)}`, evidence: `工作台/${file}` })
  return { id, file: `工作台/${file}`, taskId: a.taskId, status: '待验证', note: '先写预期再动手；干完用 eff_verify 填 actual + verdict' }
}

// 预期卡解析（只认结构字段，不在正文/示例里扫）：
// - 状态：只看元数据行里的「状态：」值（同任务卡口径；│/｜/| 都认）
// - 判定：只在「## 结果验证…」节内、行首结构行 `- **判定**：…` 才认（正文里引用示例不算）
// - resultSections：结果节个数（>1 视为坏文件，核验前要修）
function parseExpectation(text) {
  const lines = String(text).replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n')
  let statusVal = null
  for (let i = 0; i < lines.length; i++) {
    // 只认元数据行：列表项（- / * 开头）或行首「状态：…」独立行（同 isStatusMetaLine 口径）
    if (!/^\s*[-*]\s+/.test(lines[i]) && !/^\s*(?:\*\*)?状态(?:\*\*)?\s*[：:]/.test(lines[i])) continue
    const f = findStatusField(lines[i])
    if (f && f.value) {
      statusVal = f.value
      break
    }
  }
  const verdicts = []
  let resultSections = 0
  let inResult = false
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    if (/^##\s+结果验证/.test(line)) {
      resultSections++
      inResult = true
      continue
    }
    if (/^##\s+/.test(line)) {
      inResult = false
      continue
    }
    if (!inResult) continue
    const m = line.match(/^-\s+\*\*判定\*\*[：:]\s*(confirmed|partial|refuted|unknown)\b/)
    if (m) verdicts.push(m[1])
  }
  const verdict = verdicts.length === 1 ? verdicts[0] : null
  // state：verified=唯一结果节唯一判定且状态行与判定一致；pending=未核验（待验证、无判定）；其余=坏卡/不一致（绝不计成功）
  let state
  if (resultSections > 1 || verdicts.length > 1) state = 'malformed'
  else if (verdicts.length === 1) state = statusVal === `已核验（${verdict}）` ? 'verified' : 'inconsistent'
  else state = statusVal === '待验证' ? 'pending' : 'inconsistent'
  return { statusVal, verdict, verdicts, resultSections, state }
}

export function verifyExpectation(wb, a = {}) {
  ensureWorkbench(wb)
  const p = nowParts()
  const id = String(a.id ?? '').trim()
  if (!/^E-\d{8}-\d{2,}$/.test(id)) throw new Error('verify 需要 id：形如 E-YYYYMMDD-NN（eff_expect 返回的 id）')
  const f = path.join(wb, 'expectations', `${id}.md`)
  if (!fs.existsSync(f)) throw new Error(`找不到预期 ${id}（工作台/expectations/${id}.md）`)
  const verdict = String(a.verdict ?? '').trim()
  if (!VERDICTS.includes(verdict)) throw new Error(`verdict 只能是：${VERDICTS.join(' / ')}（收到：${verdict || '空'}）`)
  const actual = String(a.actual ?? '').trim()
  // v1.4：引用对账（可选）——cited=本次实际用到的经验 id（H/C/B），how=怎么用的；给了 cited 必给 how；校验通过才写盘
  const cited = normCited(a.cited)
  const how = String(a.how ?? '').trim()
  let howWarning = null
  if (cited.length) {
    checkCited(wb, cited)
    if (!how) throw new Error('verify 给了 cited（实际用到的经验）就要写 how：怎么用的（一句话）')
  }

  if (!actual) throw new Error('verify 需要 actual：实际发生了什么（别只写「成了」）')
  // 统一按 LF 处理：手改 CRLF 的卡也能正确替换结果节（写回为 LF）
  const text = fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n').replace(/\r/g, '\n')
  const parsed = parseExpectation(text)
  if (parsed.resultSections > 1) throw new Error(`预期 ${id} 里有 ${parsed.resultSections} 个「## 结果验证」节（应只有 1 个）；先修文件再核验，没改成`)
  if (parsed.state !== 'pending') {
    throw new Error(`预期 ${id} 现在不是「待验证」（状态：${parsed.statusVal || '无'}，判定：${parsed.verdict || '无'}，结构：${parsed.state}）；不重复核验/不改坏卡，要改直接编辑文件`)
  }
  // v1.4.2：how 最小内容校放在「重复/坏卡」之后（先报更根本的错；避免重复核验时先报 how 太短）
  if (cited.length) howWarning = checkHow(wb, cited, how)
  const taskId = (text.match(/- \*\*关联任务\*\*：\s*(T-\d{8}-\d{3})/) || [])[1] || null
  const label = VERDICT_LABEL[verdict]
  const block = [
    `## 结果验证（${p.date} ${p.hm}）`,
    '',
    `- **判定**：${verdict}（${label}）`,
    `- **实际**：${actual}`,
    `- **与预期**：${verdict === 'confirmed' ? '一致' : verdict === 'partial' ? '部分一致' : verdict === 'refuted' ? '不一致' : '未知／没验出来'}`,
    `- **证据**：${s(a.evidence)}`,
    `- **备注**：${s(a.note)}`,
    '',
  ].join('\n')
  // 1) 状态行：只改元数据行里那一个状态值（│/｜/| 与独立行都认）
  const st = setStatusInText(text, `已核验（${verdict}）`)
  if (!st.found) throw new Error(`预期 ${id} 里找不到状态字段（元数据行里的「状态：…」），没改成`)
  // 2) 结果节：把唯一的「## 结果验证…」整节（到下一个 ## 或文末）替换成新块（直接拼，不用 String.replace，避免 $& 展开）
  const lines = st.text.split('\n')
  let start = -1
  let end = lines.length
  for (let i = 0; i < lines.length; i++) {
    if (/^##\s+结果验证/.test(lines[i])) {
      start = i
      break
    }
  }
  if (start < 0) throw new Error(`预期 ${id} 文件里找不到「## 结果验证」节，没改成`)
  for (let j = start + 1; j < lines.length; j++) {
    if (/^##\s+/.test(lines[j])) {
      end = j
      break
    }
  }
  const before = lines.slice(0, start).join('\n').replace(/\n+$/, '')
  const tail = lines.slice(end).join('\n').replace(/^\n+/, '')
  const after = [before, block.trimEnd(), tail].filter(Boolean).join('\n\n') + '\n'
  // 3) 写前校验（写后读回等价）：状态=已核验、判定=本次 verdict、结果节唯一；不过就不写盘
  const chk = parseExpectation(after)
  if (chk.state !== 'verified' || chk.verdict !== verdict || chk.resultSections !== 1) {
    throw new Error(`预期 ${id} 改写后校验没过（结构：${chk.state} / 结果节 ${chk.resultSections} 个 / 状态「${chk.statusVal || '无'}」/ 判定「${chk.verdict || '无'}」）；没写盘`)
  }
  fs.writeFileSync(f, after, 'utf8')
  appendLedger(wb, { ts: p.ts, kind: 'verification', taskId, summary: `${id} ${verdict}：${actual.slice(0, 40)}`, evidence: `工作台/expectations/${id}.md`, ...(cited.length ? { cited, how } : {}) })

  // v1.2：refuted / partial 时列出可能受影响的判断/案例/规则（只列，不改；由调用方显式修订）
  const res = {
    id,
    verdict,
    label,
    matched: verdict === 'confirmed',
    status: '已核验',
    file: `工作台/expectations/${id}.md`,
    cited,
    how: how || null,
    ...(howWarning ? { howWarning } : {}),

    note: verdict === 'confirmed' ? '和预期一致；接着干或收尾复盘' : verdict === 'unknown' ? '没验出来：别当成了，补证据或写清楚为什么不知道' : '和预期不一致/部分一致：回头看假设（eff_observe 记事实/新假设，改设计或规则，别硬圆）',
  }
  if (verdict === 'refuted' || verdict === 'partial') {
    res.suspects = suspectSets(wb, id, taskId)
    res.note += '；看看 suspects 里的判断/案例/规则要不要 eff_believe 修订 / eff_heuristic update / eff_case'
  }
  return res
}

// v1.2.3：预期被推翻/部分一致时的 suspects——依据精确引用该 E-id 的 B、同任务关联（账本 taskId/依据）的 B、
// 和与 E-id/taskId 精确相关的 C/H（只列，不改）；E-…-10 不会误中 E-…-100，B/C/H 用整 ID
function suspectSets(wb, eid, taskId) {
  const led = readLedger(wb)
  // 同任务的全部 E（含 E-…-100 这类多位编号）+ 本 eid
  const related = new Set([eid])
  if (taskId) {
    for (const f of listDir(wb, 'expectations')) {
      const xid = f.name.replace(/\.md$/, '')
      try {
        const t = fs.readFileSync(path.join(wb, f.file), 'utf8')
        if ((t.match(/- \*\*关联任务\*\*[：:]\s*(T-\d{8}-\d{3})/) || [])[1] === taskId) related.add(xid)
      } catch {
        /* 坏卡跳过 */
      }
    }
  }
  const beliefEvents = led.filter((e) => e.kind === 'belief_added' || e.kind === 'belief_revised')
  const beliefs = parseBeliefs(wb)
    .rows.filter((b) => {
      const refs = beliefRefs(wb, b.basis).map((r) => r.ref)
      if (refs.some((r) => related.has(r))) return true
      if (taskId) {
        if (refs.includes(taskId)) return true
        // 同任务建的/改的判断（账本 taskId 关联；v1.2.3 起才记）
        if (beliefEvents.some((e) => e.taskId === taskId && (String(e.summary || '').startsWith(`${b.id} `) || (e.after && e.after.id === b.id)))) return true
      }
      return false
    })
    .map((b) => b.id)
  const cases = listDir(wb, 'cases')
    .filter((f) => {
      try {
        const t = fs.readFileSync(path.join(wb, f.file), 'utf8')
        return [...related].some((x) => textHasId(t, x)) || (taskId ? textHasId(t, taskId) : false)
      } catch {
        return false
      }
    })
    .map((f) => (f.name.match(/^(C-\d+)/) || [f.name])[0])
  const hEv = led
    .filter((e) => e.kind === 'heuristic_promoted' || e.kind === 'heuristic_falsified')
    .map((e) => String(e.summary || ''))
    .join(' ')
  const heuristics = parseHeuristics(wb)
    .rows.filter((h) => {
      const t = [h.rule, h.source, h.validation, h.counterexample].join(' ') + ' ' + hEv
      return [...related].some((x) => textHasId(t, x)) || (taskId ? textHasId(t, taskId) : false)
    })
    .map((h) => h.id)
  return { beliefs: [...new Set(beliefs)], cases: [...new Set(cases)], heuristics: [...new Set(heuristics)] }
}

/* ---------------- overview / find ---------------- */
export function overview(wb) {
  const tasks = listTasks(wb)
  const heurs = parseHeuristics(wb).rows
  const open = tasks.filter((t) => !['完成', '中止'].includes(t.status))
  const pending = heurs.filter((h) => h.status === '待验')
  const ledger = readLedger(wb)
  // v1.1：环境观察 / 预期 / 结果验证统计
  const obs = listDir(wb, 'observations')
  const exps = listDir(wb, 'expectations')
  const verif = { confirmed: 0, partial: 0, refuted: 0, unknown: 0 }
  let pendingExp = 0
  let invalidExp = 0
  const invalidExamples = []
  for (const f of exps) {
    // v1.1.2：统计口径与 verify 统一——唯一结果节、唯一判定、状态行与判定一致才计入 verified；待验证且无判定才算 pending；
    // 其余（重复结果节/重复判定/状态与判定对不上/读不出结构）一律算坏卡，单列不计成功
    const pe = parseExpectation(fs.readFileSync(path.join(wb, f.file), 'utf8'))
    if (pe.state === 'verified') verif[pe.verdict]++
    else if (pe.state === 'pending') pendingExp++
    else {
      invalidExp++
      if (invalidExamples.length < 5) invalidExamples.push(f.name)
    }
  }
  const assumptions = obs.filter((f) => {
    const t = fs.readFileSync(path.join(wb, f.file), 'utf8')
    const m = t.match(/^-\s+\*\*时间\*\*[^\n]*?类型\*\*[：:]\s*(fact|assumption|inference)/m)
    return m && m[1] === 'assumption'
  }).length
  const resume = buildResume(wb, open)
  const bStats = beliefStats(wb)
  const team = teamList(wb)
  const time = timeReport(wb, { limit: 50 })
  return {
    title: '工作台 · 效率工具（dsh-eff）',
    workbench: wb,
    counts: {
      tasks: tasks.length,
      openTasks: open.length,
      briefs: listDir(wb, 'briefs').filter((f) => f.name.startsWith('T-')).length,
      retros: listDir(wb, 'retros').filter((f) => f.name.startsWith('T-')).length,
      cases: listDir(wb, 'cases').filter((f) => f.name.startsWith('C-')).length,
      heuristics: heurs.length,
      pendingHeuristics: pending.length,
      ledgerEvents: ledger.length,
      digests: listDir(wb, 'meta').length,
    },
    v11: { observations: obs.length, assumptions, expectations: exps.length, pendingExpectations: pendingExp, verified: verif, invalidExpectations: invalidExp, invalidExamples },
    v12: {
      beliefs: bStats,
      revisions: ledger.filter((e) => e.kind === 'belief_revised').length,
      recalls: ledger.filter((e) => e.kind === 'recall').length,
      lastDigest: resume.lastDigest || null,
      openNext: resume.open.map((t) => ({ id: t.id, next: t.next })),
    },
    v13: {
      team: { total: team.total, counts: team.counts, blocked: team.blocked },
      time: { trackedTasks: time.total, spanMin: time.totals.spanMin, waitMin: time.totals.waitMin, rework: time.totals.rework },
    },
    v14: { cited: (() => { const c = collectCited(ledger); return { events: c.events, total: c.total, unique: c.unique } })(), injected: ledger.filter((e) => e.kind === 'injected').length, beliefReview: bStats.review, zeroCitedHeuristics: zeroCitedHeuristics(wb, ledger).total },

    openTasks: open.map((t) => ({ id: t.id, title: t.title, status: t.status, next: t.next })),
    resume,
    pendingHeuristics: pending.map((h) => ({ id: h.id, rule: h.rule, validation: h.validation })),
    recentLedger: ledger.slice(-6).map((e) => ({ ts: e.ts, kind: e.kind, taskId: e.taskId, summary: e.summary })),
    tools: {
      eff: '总览（本工具）',
      eff_task: '接活先写任务卡（目标+约束+六条件）；默认自动取 T-YYYYMMDD-NNN',
      eff_brief: '多方案/超半天/返工风险大 → 设计卡（情境→问题→假设≥2案→推理→检验）',
      eff_log: '干/结果 → ledger 行（kind: action | outcome | checkpoint）',
      eff_retro: '收尾复盘卡（预期vs实际→归因→I/II/III→反例必填→证据）；可带 status 更新任务状态；可选 cited/how 记引用对账；返回 repeatCandidates（gap/cause 与已有 H/B/C 词面相近 → 复犯候选）',

      eff_case: '沉淀案例卡 C-NNN（事/法/坑/结果/适用与不适用/状态）',
      eff_heuristic: '规则 H-NN：list / add / update / falsify（失效留着，不删）',
      eff_digest: '周报（二阶观察）→ meta/YYYY-MM-DD-第N次-试跑周报.md',
      eff_recall: '经验召回（v1.2；v1.4 加别名/同义匹配）：{query?, taskId?, limit?} → 相关规则 H/案例 C/信念 B/观察 O/预期 E + 为什么命中 + 分数；只读不改卡；显式调用记 1 条 recall 计数（不含查询原话）',

      eff_believe: '信念 B（v1.2）：不带 id=新建「陈述/范围/依据/置信」；带 id=修订（至少改一项 + 必给 reason；旧版进账本）；依据里 E 已证伪 → warnings 不拦',
      eff_beliefs: '信念列表/详情（v1.2）：无参=列表+计数；{id}=详情（依据引用存在性 + 修订历史回放）；{query?, status?, limit?} 过滤',
      eff_observe: '环境观察 + 事实/假设/推断分开记：{taskId?, kind: fact|assumption|inference, what, source?, evidence?, confidence?, howKnow?} → observations/O-…md（假设/推断必须写怎么验证或什么会推翻它）',
      eff_expect: '行动前写预期：{taskId, action, expect, check, baseline?} → expectations/E-…md（状态=待验证）',
      eff_verify: '行动后验证结果（v1.1；v1.4 加引用对账）：{id, actual, verdict: confirmed|partial|refuted|unknown, evidence?, note?, cited?, how?} → 写回 E 卡；cited=本次实际用到的经验 id（H/C/B，给了就要 how=怎么用的）→ 记引用对账；判定与预期不一致就回头看假设，不硬圆',

      eff_team: '协作台账（v1.3；v1.4 加锁+对账）：{op: list|set|handoff|done|check}；set/handoff/done 写；list/check 只读（check=与 .dsh-team/board.json、桥白名单对账）；只写工作摘要',

      eff_time: '耗时粗算（v1.3，只读）：{period?, taskId?, limit?} → 等待/首末/跨天/返工代理（从 ledger 时间戳算，含挂机/并行）；含 md 表',
      eff_find: '检索/找回上下文：{query?, scope?, limit?}；无 query=索引+最近台账',
    },
    flow: '① eff（看 resume / v12 / v13 / v14：上次做到哪、信念与修订、协作/耗时、引用对账）+ 接活/开工先 eff_recall（按 query/taskId 召回相关经验）→ eff_task（自动附 top3 相关经验）→ ②（需时）eff_brief → ③ eff_observe → ④ 有判断就 eff_believe → ⑤ eff_expect → ⑥ 干活 + eff_log → ⑦ eff_verify（写清 cited/how：实际用了哪些 H/C/B、怎么用的；refuted/partial 看 suspects）→ ⑧ 需要就 eff_believe 修订 / eff_heuristic update / eff_case → ⑨ eff_retro（+status；写 cited/how；看 repeatCandidates 复犯候选）→ ⑩ eff_case / eff_heuristic → ⑪ 每 2–3 件或每天 eff_digest（含经验健康与趋势：零引用 H/待复核 B/复犯候选/较上期）；多 AI 用 eff_team set/handoff/done、对账 eff_team check；收尾 eff_time',

    boundary: '只动工作台目录；不编经历（没验证照实写）；事实/假设/推断分开记（assumption/inference 要写怎么验证或什么会推翻它）；预期先写再干，结果按证据判 confirmed/partial/refuted/unknown、不硬圆；信念 B 必须带范围与依据、修订必须给原因且旧版留账；收尾写清 cited/how（实际用到哪些 H/C/B、怎么用的；给了 cited 必给 how）；复犯候选只提示不自动改；eff_recall 只读不改卡（显式调用只在 ledger 记 1 条 recall 计数，不记原话）；不删东西；不自动改配置/权限/他人文件；不自动改 B/H/C（只提示 + 显式调用才改）；eff_team 只写工作摘要（不写私聊/凭据）、不替代桥接/看板；eff_team check 只读对账；team 写有本机文件锁（非分布式）；eff_time 只读粗算（含等待/挂机）；不预设讨喜、不自动升级。',

  }
}

export function findInWorkbench(wb, a = {}) {
  const scopeIn = a.scope === undefined || a.scope === null || a.scope === '' ? 'all' : String(a.scope)
  if (!SCOPES.includes(scopeIn)) throw new Error(`scope 只能是：${SCOPES.join(' / ')}（收到：${scopeIn}）`)
  const scope = scopeIn
  const limit = Math.min(Math.max(Number(a.limit) || 8, 1), 30)
  const query = String(a.query ?? '').trim()
  if (!query) {
    const tasks = listTasks(wb)
    const heurs = parseHeuristics(wb).rows
    const beliefs = parseBeliefs(wb).rows
    return {
      note: '没给 query → 给索引（要正文检索给 query）；scope: all/tasks/briefs/retros/cases/meta/heuristics/ledger/observations/expectations/beliefs/team',
      heuristics: heurs,
      beliefs: beliefs.map((b) => ({ id: b.id, statement: b.statement, scope: b.scope, confidence: b.confidence, status: b.status })),
      team: parseTeam(wb).rows,
      tasks: tasks.map((t) => ({ id: t.id, title: t.title, status: t.status, goal: t.goal })),
      cases: listDir(wb, 'cases').map((f) => f.name),
      retros: listDir(wb, 'retros').map((f) => f.name),
      digests: listDir(wb, 'meta').map((f) => f.name),
      observations: listDir(wb, 'observations').map((f) => f.name),
      expectations: listDir(wb, 'expectations').map((f) => f.name),
      recentLedger: readLedger(wb).slice(-10),
    }
  }
  const files = []
  const addDir = (sub, prefix) => {
    for (const f of listDir(wb, sub)) files.push({ rel: `工作台/${f.file}`, full: path.join(wb, f.file) })
  }
  if (scope === 'all' || scope === 'tasks') addDir('tasks', 'T')
  if (scope === 'all' || scope === 'briefs') addDir('briefs', 'T')
  if (scope === 'all' || scope === 'retros') addDir('retros', 'T')
  if (scope === 'all' || scope === 'cases') addDir('cases', 'C')
  if (scope === 'all' || scope === 'meta') addDir('meta', 'm')
  if (scope === 'all' || scope === 'observations') addDir('observations', 'O')
  if (scope === 'all' || scope === 'expectations') addDir('expectations', 'E')
  if (scope === 'all' || scope === 'beliefs') {
    if (fs.existsSync(path.join(wb, BELIEF_FILE))) files.push({ rel: `工作台/${BELIEF_FILE}`, full: path.join(wb, BELIEF_FILE) })
  }
  if (scope === 'all' || scope === 'team') {
    if (fs.existsSync(path.join(wb, TEAM_FILE))) files.push({ rel: `工作台/${TEAM_FILE}`, full: path.join(wb, TEAM_FILE) })
  }
  if (scope === 'all' || scope === 'heuristics') {
    if (fs.existsSync(path.join(wb, 'heuristics.md'))) files.push({ rel: '工作台/heuristics.md', full: path.join(wb, 'heuristics.md') })
  }
  if (scope === 'all' || scope === 'ledger') {
    if (fs.existsSync(path.join(wb, 'ledger.jsonl'))) files.push({ rel: '工作台/ledger.jsonl', full: path.join(wb, 'ledger.jsonl') })
  }
  if (scope === 'all' && fs.existsSync(path.join(wb, 'README.md'))) files.push({ rel: '工作台/README.md', full: path.join(wb, 'README.md') })
  const q = query.toLowerCase()
  const matches = []
  let total = 0
  for (const f of files) {
    let text = ''
    try {
      text = fs.readFileSync(f.full, 'utf8')
    } catch {
      continue
    }
    const lines = text.split(/\r?\n/)
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].toLowerCase().includes(q)) {
        total++
        if (matches.length < limit) matches.push({ file: f.rel, line: i + 1, text: lines[i].trim().slice(0, 200) })
      }
    }
  }
  // 注意：不要放 undefined 字段（DSH 的 output 校验要求 JSON 无损）
  const out = { query, scope, total, matches }
  if (total > matches.length) out.note = `只列前 ${matches.length} 条（共 ${total} 条命中）；加 query 或换 scope 缩小范围`
  return out
}

/* ---------------- v1.4：别名 / 引用对账 / 复犯候选 / 协作对账 ---------------- */
// 别名表：同义/近义/误写组（检索里查询词命中任一 alias 也算命中；why 仍显示查询词）
const RECALL_ALIAS = [
  ['校验', '验证', '验收', '复验', '评审', '核查', '审查', '检查', '审核', '复核'],
  ['复核', '重看', '回顾', '复查', '复看'],
  ['复犯', '重复犯错', '重犯', '重复犯', '同一个坑', '老毛病', '再次犯', '复发', '重复出现'],
  ['引用', 'cite', 'cited', '对账', '引用对账', '引用了'],
  ['召回', '检索', '找经验', '回忆', '查经验', 'search', '找规则'],
  ['注入', '提醒', '主动提示', '自动提示', '注入提示', '触发层'],
  ['交接', 'handoff', '转交', '接力', '移交'],
  ['卡住', '阻塞', 'blocked', '卡点', '等回执'],
  ['团队', '成员', '协作', '多 AI', '多AI', 'team', '队友'],
  ['基线', 'fixture', '夹具', '固定基线', '示例区', '固定样例'],
  ['写死', '硬编码', '硬写', '固定值', '固定日期'],
  ['失败', '报错', '错误', '出错', 'bug', '故障', '异常', '崩了', '崩溃'],
  ['备份', '回滚', '回退', '还原', '快照'],
  ['删除', '删掉', '清理', '清理旧', '移除', '清空'],
  ['失联', '失效', '过期', '漂移', '过期未回', '认领'],
  ['信念', '看法', '观点', '主张', 'belief'],
  ['假设', '推断', '猜测', '以为', '猜想', 'assumption', 'inference'],
  ['预期', '期望', '预计', '预设', 'expect'],
  ['事实', '观察', '看到', 'fact', 'observation'],
  ['任务', '任务卡', '卡片', 'task'],
  ['耗时', '时长', '粗算', 'span', 'wait'],
  ['草稿', '摘要', '会话草稿', 'digest', '周报', 'session'],
  ['隐私', '私密', '脱敏', '去敏', '敏感'],
  ['并发', '同时', '并行', '竞争', '竞态', 'race', '锁'],
  ['聊天', '聊天记录', '会话记录', '对话', '消息记录'],
  ['书', '书籍', '原文', '原典', '读书笔记', '精读'],
  ['人格', '虚拟人格', '人设', 'persona', '记忆', '成长'],
  ['时间', '小时', '分钟', '天', '日期', '多久'],
]
let RECALL_ALIAS_CACHE = null
function recallAliasMap() {
  if (RECALL_ALIAS_CACHE) return RECALL_ALIAS_CACHE
  const m = new Map()
  for (const group of RECALL_ALIAS) {
    const toks = new Set()
    for (const phrase of group) for (const t of recallTokens(phrase)) toks.add(t)
    for (const t of toks) {
      if (!m.has(t)) m.set(t, new Set())
      for (const x of toks) m.get(t).add(x)
    }
  }
  RECALL_ALIAS_CACHE = m
  return m
}
function recallAliases(tok) {
  const s = recallAliasMap().get(String(tok))
  return s ? [...s] : []
}

// 引用对账：cited=本次实际用到的经验 id（H/C/B），how=怎么用的；校验存在性，不通过零变更
function normCited(v) {
  if (v === undefined || v === null || v === '') return []
  const arr = Array.isArray(v) ? v : String(v).split(/[,，;；\s]+/)
  const ids = [...new Set(arr.map((x) => String(x ?? '').trim().toUpperCase()).filter(Boolean))]
  for (const id of ids) if (!/^[HBC]-\d{1,3}$/.test(id)) throw new Error(`cited 的 id 只能是 H-NN / C-NNN / B-NN（收到：${id}）`)
  return ids
}
function checkCited(wb, ids) {
  for (const id of ids) {
    if (id.startsWith('H-')) {
      if (!parseHeuristics(wb).rows.some((h) => h.id === id)) throw new Error(`cited 里的 ${id} 在工作台找不到（heuristics 没有）`)
    } else if (id.startsWith('C-')) {
      if (!listDir(wb, 'cases').some((f) => f.name.startsWith(`${id}-`))) throw new Error(`cited 里的 ${id} 在工作台找不到（cases 没有）`)
    } else if (id.startsWith('B-')) {
      if (!parseBeliefs(wb).rows.some((b) => b.id === id)) throw new Error(`cited 里的 ${id} 在工作台找不到（beliefs 没有）`)
    }
  }
}

// v1.4.2：how 最小内容校——≥4 字且带锚点（文件/路径/工具名/编号/数字/动作词）；与所引经验原文覆盖 >0.7 且 ≥10 字 → 疑似抄原文（只 warning，不拦截）
const HOW_ANCHOR = /[A-Za-z]+-\d+|eff_[a-z_]+|[/\\]|\d|先|后|再|改|按|因为|所以|避免|核对|查|读|用|见|写|跑|取|换|留|加|删|分|比|测|验|看|做|走|进|对|照|拿|置|补|记|列|问|找|跟|选|省|防|把|将|从|到|里|中/
function checkHow(wb, ids, how) {
  const h = String(how ?? '').trim()
  if (h.length < 4 || !HOW_ANCHOR.test(h)) {
    throw new Error('how 太短/缺锚点：写你实际怎么用的（≥4 字，带文件/工具名/编号/数字或动作词，如「按 H-14 先查本地原书再降级」）；只写编号或 x 不算')
  }
  const hToks = [...new Set(recallTokens(h).filter((x) => !/^[a-z]{1,3}-\d+$/.test(x)))]
  const texts = []
  for (const id of ids) {
    if (id.startsWith('H-')) {
      const r = parseHeuristics(wb).rows.find((x) => x.id === id)
      if (r) texts.push([r.rule, r.validation, r.counterexample].join(' '))
    } else if (id.startsWith('C-')) {
      const f = listDir(wb, 'cases').find((x) => x.name.startsWith(`${id}-`))
      if (f) {
        try {
          texts.push(fs.readFileSync(path.join(wb, f.file), 'utf8'))
        } catch {
          /* 忽略 */
        }
      }
    } else if (id.startsWith('B-')) {
      const b = parseBeliefs(wb).rows.find((x) => x.id === id)
      if (b) texts.push([b.statement, b.scope, b.basis].join(' '))
    }
  }
  if (hToks.length >= 4 && h.length >= 10) {
    const cSet = new Set(recallTokens(texts.join(' ')))
    const inter = hToks.filter((t) => cSet.has(t)).length
    if (inter / hToks.length > 0.7) return 'how 与被引用的经验原文重合 >0.7：看起来像直接抄原文；建议写「你实际怎么用的」（哪一步、怎么改的、为什么）'
  }
  return null
}

// 复犯候选（v1.4.2 按同事 T-007 建议重做）：gap / cause / gap+cause 各算取最高；内容词=2-gram+拉丁词（ID 不算）；
// 原词命中 1、别名命中 0.5；base=命中/查询词；matched≥2 且 base≥0.15 才进候选；final=0.7*base+0.15*状态分(有效/活跃 1、待验/待复核 0.7)；
// final≥0.30=strong、≥0.15=weak；只提示，不自动改；note 说明分档。
function repeatCandidates(wb, gapText, causeText = '', limit = 3) {
  const contentToks = (t) => recallTokens(String(t ?? '')).filter((x) => !/^[a-z]{1,3}-\d+$/.test(x))
  const toksOf = (t) => [...new Set(contentToks(t))]
  const qg = toksOf(gapText)
  const qc = toksOf(causeText)
  const qgc = [...new Set([...qg, ...qc])]
  if (qg.length + qc.length < 2) return { total: 0, hits: [], note: 'gap/cause 内容词太少（至少 2 个词），没算复犯候选' }
  const cands = []
  for (const h of parseHeuristics(wb).rows) {
    if (h.status === '已证伪') continue
    cands.push({ kind: 'heuristic', id: h.id, title: h.rule.slice(0, 60), status: h.status, file: '工作台/heuristics.md', text: [h.rule, h.validation, h.counterexample].join(' ') })
  }
  for (const b of parseBeliefs(wb).rows) {
    if (b.status === '已证伪' || b.status === '已替代') continue
    cands.push({ kind: 'belief', id: b.id, title: b.statement.slice(0, 60), status: b.status, file: '工作台/beliefs.md', text: [b.statement, b.scope].join(' ') })
  }
  for (const f of listDir(wb, 'cases')) {
    let t = ''
    try { t = fs.readFileSync(path.join(wb, f.file), 'utf8') } catch { continue }
    const m = t.match(/^#\s*案例卡\s*·*\s*([^·\n]+?)\s*·\s*(.+)$/m)
    const cid = m ? m[1].trim() : f.name.replace(/-.*$/, '')
    const title = m ? m[2].trim() : pickBullet(t, '一句话')
    const t2 = [title, pickBullet(t, '一句话'), pickBullet(t, '坑'), pickBullet(t, '法'), pickBullet(t, '结果')].filter(Boolean).join(' ')
    cands.push({ kind: 'case', id: cid, title: title.slice(0, 60), status: '—', file: `工作台/${f.file}`, text: t2 })
  }
  const scoreField = (cSet, q) => {
    if (!q.length) return null
    const exact = q.filter((tok) => cSet.has(tok))
    const aliasHits = []
    for (const tok of q) {
      if (cSet.has(tok)) continue
      const al = recallAliases(tok).find((a) => cSet.has(a))
      if (al) aliasHits.push(`${tok}~${al}`)
    }
    const n = exact.length + 0.5 * aliasHits.length
    return { q, n, matched: exact.length + aliasHits.length, base: n / q.length, labels: [...aliasHits, ...exact] }
  }
  const stateOf = (st) => (st === '有效' || st === '活跃' ? 1 : st === '待验' || st === '待复核' ? 0.7 : 0)
  const scored = []
  for (const c of cands) {
    const cToks = recallTokens(String(c.text ?? '').slice(0, 240))
    if (!cToks.length) continue
    const cSet = new Set(cToks)
    const fields = [scoreField(cSet, qg), scoreField(cSet, qc), scoreField(cSet, qgc)].filter(Boolean)
    // 每个候选取 gap / cause / gap+cause 里最高（gap+cause 会稀释 → 分开算取 max）
    fields.sort((x, y) => y.base - x.base || y.matched - x.matched)
    const best = fields[0]
    if (!best || best.matched < 2 || best.base < 0.15) continue
    const final = 0.7 * best.base + 0.15 * stateOf(c.status)
    if (final < 0.15) continue
    scored.push({ kind: c.kind, id: c.id, title: c.title, status: c.status, why: best.labels.slice(0, 4).join(' '), matched: best.matched, base: Number(best.base.toFixed(2)), band: final >= 0.30 ? 'strong' : 'weak', score: Number(final.toFixed(2)) })
  }
  scored.sort((x, y) => y.score - x.score || y.base - x.base || recallIdRank(y.id) - recallIdRank(x.id) || (x.id < y.id ? -1 : 1))
  const hits = scored.slice(0, Math.max(1, Math.min(limit, 5)))
  const strong = hits.filter((h) => h.band === 'strong').length
  return {
    total: scored.length,
    hits,
    note: hits.length
      ? `疑似复犯候选（strong ${strong} 条 / weak ${hits.length - strong} 条）：gap/cause 与已有 H/B/C 词面相近——strong 更像同一个坑，weak 只是相近；是就 eff_heuristic update / eff_case 引用它，别再新开一条（只提示，不自动改）`
      : '没发现复犯候选（= 没发现相近经验；和已有 H/B/C 都不像）——可能是新坑，不等于没复犯',
  }
}

// 引用/使用统计（v1.4）：cited 账本事件 + recall hits + 信念依据 → 哪些 H 从没被用到
function collectCited(ledger) {
  const events = ledger.filter((e) => Array.isArray(e.cited) && e.cited.length)
  const all = []
  for (const e of events) for (const id of e.cited) all.push(String(id))
  return { events: events.length, total: all.length, unique: new Set(all).size, ids: [...new Set(all)] }
}
function usedExperienceIds(wb, ledger) {
  const used = new Set()
  for (const id of collectCited(ledger).ids) used.add(id)
  for (const b of parseBeliefs(wb).rows) for (const r of beliefRefs(wb, b.basis)) used.add(r.ref)
  for (const e of ledger) if (e.kind === 'recall' && Array.isArray(e.hits)) for (const id of e.hits) used.add(String(id))
  return used
}
function zeroCitedHeuristics(wb, ledger) {
  const used = usedExperienceIds(wb, ledger)
  const rows = parseHeuristics(wb).rows.filter((h) => h.status !== '已证伪')
  const zero = rows.filter((h) => !used.has(h.id)).map((h) => h.id)
  return { total: zero.length, ids: zero, totalHeuristics: rows.length }
}

// 协作对账（只读）：台账 team.md vs 全局看板 .dsh-team/board.json + 桥接白名单；不改任何东西
export function teamCheck(wb, a = {}) {
  const rows = parseTeam(wb).rows
  const ws = path.dirname(wb)
  const boardPath = a.boardPath || path.join(ws, '.dsh-team', 'board.json')
  const bridgePath = a.bridgePath || path.join(os.homedir(), '.dsh', 'cross-session-bridge', 'state.json')
  const issues = []
  const info = []
  let entries = []
  let boardRead = false
  try {
    const j = JSON.parse(fs.readFileSync(boardPath, 'utf8'))
    entries = Array.isArray(j.entries) ? j.entries : Object.entries(j.entries || {}).map(([k, v]) => ({ sessionId: k, ...v }))
    boardRead = true
  } catch {
    info.push(`看板读不到（${boardPath}）——不算错，只是没对账`)
  }
  let allowed = null
  try {
    const st = JSON.parse(fs.readFileSync(bridgePath, 'utf8'))
    const list = st && st.config && st.config.allowedSessions
    if (Array.isArray(list)) allowed = list.map(String)
  } catch {
    info.push('桥接 state 读不到——跳过白名单对账')
  }
  const bySession = new Map(entries.filter((e) => e && e.sessionId).map((e) => [String(e.sessionId), e]))
  const toBoard = { 进行中: 'doing', 等回执: 'doing', 卡住: 'blocked', 空闲: 'done', 完成: 'done' }
  for (const r of rows) {
    const sess = r.session && r.session !== '—' ? r.session : ''
    if (!sess) continue
    if (allowed && !allowed.includes(sess)) issues.push(`团队行 ${r.id} ${r.member}：会话 ${sess} 不在桥接白名单（桥的 allowedSessions）`)
    if (boardRead) {
      const be = bySession.get(sess)
      if (!be) {
        if (r.status !== '空闲' && r.status !== '完成') issues.push(`团队行 ${r.id} ${r.member}：看板里没有该会话条目（台账状态=${r.status}）`)
      } else {
        const want = toBoard[r.status] || r.status
        if (be.status && be.status !== want) issues.push(`团队行 ${r.id} ${r.member}：台账=${r.status} 而看板=${be.status}（对不上；改台账或 post 看板）`)
      }
    }
  }
  if (boardRead && allowed) {
    for (const s of allowed) {
      if (s && !rows.some((r) => r.session === s)) info.push(`白名单里的 ${s} 未出现在台账（可选补一行；不是错）`)
    }
  }
  return {
    ok: issues.length === 0,
    issues,
    info,
    checked: { teamRows: rows.length, boardEntries: entries.length, allowed: allowed ? allowed.length : null },
    note: '只读对账（不改 team/看板/桥）；issues=要处理的；info=可选的；看板/桥读不到只提示不算错',
  }
}

// 周期内复犯候选（digest 用）：近周期 retro 的「差在哪/归因」 vs H/B/C
function periodRepeatCandidates(wb, retroFiles, inRange) {
  const out = []
  for (const f of retroFiles) {
    if (inRange && !inRange('retros', f.name)) continue
    let t = ''
    try { t = fs.readFileSync(path.join(wb, f.file), 'utf8') } catch { continue }
    const gm = t.match(/^-\s*差在哪[：:]\s*(.+)$/m)
    const cm = t.match(/^-\s*为什么（归因[^）]*）[：:]\s*(.+)$/m)
    const gap = gm ? gm[1].trim() : ''
    const cause = cm ? cm[1].trim() : ''
    const r = repeatCandidates(wb, gap, cause)
    for (const h of r.hits) out.push({ taskId: f.name.replace(/-复盘卡\.md$/, ''), kind: h.kind, id: h.id, title: h.title, why: h.why, score: h.score, band: h.band, matched: h.matched, base: h.base })
  }
  const seen = new Set()
  const hits = out
    .sort((x, y) => y.score - x.score)
    .filter((x) => {
      const k = `${x.taskId}|${x.id}`
      if (seen.has(k)) return false
      seen.add(k)
      return true
    })
    .slice(0, 8)
  return { total: hits.length, hits }
}

/* ---------------- v1.2（最小）：上次做到哪 / 经验召回 ---------------- */

// 周报排序键：日期优先 + 「第N次」按数字（字典序会把第10次排到第2次前 → lastDigest 取错）
function digestSortKey(name) {
  const m = String(name).match(/^(\d{4}-\d{2}-\d{2})-第(\d+)次/)
  if (m) return `${m[1]}-${String(Number(m[2])).padStart(4, '0')}`
  return String(name)
}

// 「上次做到哪」：给新会话/新开工用的接续摘要（只读，不写任何文件）
export function buildResume(wb, openTasks) {
  const open = openTasks || listTasks(wb).filter((t) => !['完成', '中止'].includes(t.status))
  const metas = listDir(wb, 'meta')
    .filter((f) => /第\d+次/.test(f.name))
    .map((f) => f.name)
    .sort((a, b) => digestSortKey(a).localeCompare(digestSortKey(b)))
  const resume = {
    note: '上次做到哪：最近 3 个未完成任务的 next + 最近一份周报；新会话开工先看这里',
    open: open.slice(-3).reverse().map((t) => ({ id: t.id, title: t.title, status: t.status, next: t.next })),
  }
  if (metas.length) resume.lastDigest = `工作台/meta/${metas[metas.length - 1]}`
  return resume
}

const RECALL_KINDS = ['heuristic', 'case', 'belief', 'observation', 'expectation']
const RECALL_LIMIT_DEFAULT = 5
const RECALL_LIMIT_MAX = 10
// v1.2 打分可调常量（可测、可解释；不追求语义检索）：
//   score = 查询词覆盖率(|Q ∩ C| / |Q|)  + 状态加权  + 同任务加权；score ≥ RECALL_MIN_SCORE 才进 hits
const RECALL_MIN_SCORE = 0.12
// 状态/同任务只做「小加权」：相关性（查询词覆盖率）优先；有效/活跃 +0.05（≈0.65 个查询词），已证伪/已替代 −0.15，同任务 +0.15
const RECALL_STATUS_BONUS = { 有效: 0.05, 活跃: 0.05, 待验: 0, 待复核: 0, 已证伪: -0.15, 已替代: -0.15 }
const RECALL_SAME_TASK_BONUS = 0.15
const RECALL_STOP = new Set([
  '我们', '你们', '他们', '这个', '那个', '一个', '什么', '怎么', '不是', '可以', '就是', '还是', '因为', '所以', '如果', '然后',
  '但是', '而且', '已经', '现在', '一下', '这样', '那样', '没有', '需要', '应该', '可能', '自己', '这边', '那边', '以及', '或者',
  'the', 'and', 'for', 'with', 'this', 'that', 'from', 'into', 'are', 'was', 'not', 'you', 'your', 'our', 'but', 'have', 'has',
])

// 词：拉丁/数字整词（≥2 字符）+ 中文 2-gram（连续段）；去停用词
function recallTokens(text) {
  const s0 = String(text ?? '').toLowerCase()
  const toks = new Set()
  for (const m of s0.matchAll(/[a-z0-9][a-z0-9_.\-/]{1,}/g)) if (!RECALL_STOP.has(m[0])) toks.add(m[0])
  for (const seg of s0.match(/[\u4e00-\u9fff]+/g) || []) {
    if (seg.length < 2) continue
    for (let i = 0; i + 2 <= seg.length; i++) {
      const g = seg.slice(i, i + 2)
      if (!RECALL_STOP.has(g)) toks.add(g)
    }
  }
  return [...toks]
}

// 取 bullet 字段（`- **一句话**：…`；v1.2.3：标签后允许括号说明，如 `- **事**（当时局面）：…`）——案例卡/观察卡用
function pickBullet(text, label) {
  const m = text.match(new RegExp(`^\\s*-\\s*\\*\\*${label}\\*\\*\\s*(?:[（(][^）)\\n]*[）)])?\\s*[：:]\\s*(.+)$`, 'm'))
  return m ? m[1].trim() : ''
}

function pickSection(text, heading) {
  const re = new RegExp(`^##\\s*${heading}[^\\n]*\\n+([^\\n#]+)`, 'm')
  const m = text.match(re)
  return m ? m[1].trim() : ''
}

// 「较新的在前」的 id 比较：数字部分按数值（C-9 比 C-11 旧；O/E 带日期）；不能用字符串比（"C-9" > "C-11"）
function recallIdRank(id) {
  const s = String(id ?? '')
  const oe = s.match(/^[OE]-(\d{8})-(\d+)$/)
  if (oe) return Number(oe[1]) * 1e4 + Number(oe[2])
  const n = s.match(/^[A-Za-z]+-(\d+)$/)
  if (n) return Number(n[1])
  return 0
}

// 经验召回（v1.2）：可解释的关键词打分（2-gram / 拉丁整词；状态加权 + 同任务加权；阈值 0.12）；
// 不建目录、不改任何卡片；显式调用（opts.log !== false）且 query 有可用词时往账本记 1 行 `recall` 计数
// （只记命中 id/条数，不记查询原话；空词不记）；eff_task 自动提示不记。
export function recallExperience(wb, a = {}, opts = {}) {
  const taskId = a.taskId ? String(a.taskId).trim() : ''
  const queryIn = String(a.query ?? '').trim()
  if (!taskId && !queryIn) throw new Error('eff_recall 需要 query 或 taskId（给一个才能找相关经验）')
  let task = null
  if (taskId) {
    task = findTask(wb, taskId)
    if (!task) throw new Error(`找不到任务 ${taskId}（taskId 得是工作台里已有的任务）`)
  }
  const text = queryIn || `${task.title} ${task.goal}`
  const limitIn = a.limit === undefined || a.limit === null || a.limit === '' ? RECALL_LIMIT_DEFAULT : Number(a.limit)
  const limit = Math.min(Math.max(Number.isFinite(limitIn) ? Math.floor(limitIn) : RECALL_LIMIT_DEFAULT, 1), RECALL_LIMIT_MAX)
  const qToks = recallTokens(text)
  const out = { query: text, source: queryIn ? 'query' : 'taskId', taskId: taskId || null, limit, total: 0, hits: [] }
  out.kinds = RECALL_KINDS
  out.note2 = '只提示，不强制读；命中理由=共同词（why；含别名/同义：校验↔验证↔评审…）；分数=查询词覆盖（原词命中 1、别名命中 0.5，除以查询词数）+ 状态加权 + 同任务加权；排序=分数↓→同任务→新的（id 数字）优先；显式调用只在 ledger 记 1 条 recall 计数（不含查询原话）'

  const log = (hitIds) => {
    if (opts.log === false || !qToks.length) return
    const p = nowParts()
    appendLedger(wb, {
      ts: p.ts,
      kind: 'recall',
      hits: hitIds,

      taskId: taskId || null,
      summary: `召回：${hitIds.length ? `${hitIds.slice(0, 3).join(',')}${hitIds.length > 3 ? '…' : ''}（共 ${hitIds.length} 条）` : '0 命中'}`,
      evidence: '工作台/ledger.jsonl',
    })
  }
  if (!qToks.length) {
    out.note = '这句里没有能匹配的词（至少 2 个字 / 一个英文词）；换个具体点的 query 再试'
    return out
  }
  // 候选：H（规则/验证/反例）、C（标题/一句话/事/法/坑/结果）、B（陈述/范围/依据）、O（看到了什么）、E（预期/怎么知道）
  // 每类只取最关键字段（打分时再截前 200 字，避免长文淹没）
  const cands = []
  for (const h of parseHeuristics(wb).rows) {
    const t = [h.rule, h.validation, h.counterexample].join(' ')
    cands.push({ kind: 'heuristic', id: h.id, title: h.rule.slice(0, 60), file: '工作台/heuristics.md', status: h.status, sameTask: false, text: t })
  }
  for (const f of listDir(wb, 'cases')) {
    let t = ''
    try {
      t = fs.readFileSync(path.join(wb, f.file), 'utf8')
    } catch {
      continue
    }
    const m = t.match(/^#\s*案例卡\s*·*\s*([^·\n]+?)\s*·\s*(.+)$/m)
    const cid = m ? m[1].trim() : f.name.replace(/-.*$/, '')
    const title = m ? m[2].trim() : pickBullet(t, '一句话')
    const src = (t.match(/- \*\*来源任务\*\*[：:]\s*([^\n｜|]+)/) || [])[1] || ''
    const st = (t.match(/\*\*状态\*\*[：:]\s*([^｜|\n]+)/) || [])[1] || '—'
    // 案例卡是 bullet 字段（一句话/事/法/坑/结果）不是 `##` 节：用 pickBullet 取；标签后可能跟括号说明
    const t2 = [title, pickBullet(t, '一句话'), pickBullet(t, '事'), pickBullet(t, '法'), pickBullet(t, '坑'), pickBullet(t, '结果')].filter(Boolean).join(' ')
    cands.push({ kind: 'case', id: cid, title: title.slice(0, 60), file: `工作台/${f.file}`, status: st.trim(), sameTask: !!taskId && src.includes(taskId), text: t2 })
  }
  for (const b of parseBeliefs(wb).rows) {
    const t = [b.statement, b.scope, b.basis].join(' ')
    cands.push({ kind: 'belief', id: b.id, title: b.statement.slice(0, 60), file: '工作台/beliefs.md', status: b.status, sameTask: false, text: t })
  }
  for (const f of listDir(wb, 'observations')) {
    let t = ''
    try {
      t = fs.readFileSync(path.join(wb, f.file), 'utf8')
    } catch {
      continue
    }
    const oid = f.name.replace(/\.md$/, '')
    const what = pickSection(t, '看到了什么') || oid
    const tid = (t.match(/- \*\*关联任务\*\*[：:]\s*(T-\d{8}-\d{3})/) || [])[1] || ''
    const kd = (t.match(/类型\*\*[：:]\s*(fact|assumption|inference)/) || [])[1] || ''
    cands.push({ kind: 'observation', id: oid, title: what.slice(0, 60), file: `工作台/${f.file}`, status: kd || '—', sameTask: !!taskId && tid === taskId, text: what })
  }
  for (const f of listDir(wb, 'expectations')) {
    let t = ''
    try {
      t = fs.readFileSync(path.join(wb, f.file), 'utf8')
    } catch {
      continue
    }
    const eid = f.name.replace(/\.md$/, '')
    const act = pickSection(t, '预期') || pickSection(t, '行动预期') || eid
    const tid = (t.match(/- \*\*关联任务\*\*[：:]\s*(T-\d{8}-\d{3})/) || [])[1] || ''
    const st = (t.match(/- \*\*时间\*\*[^\n]*?状态\*\*[：:]\s*([^\n｜|]+)/) || [])[1] || '—'
    const t2 = [act, pickSection(t, '怎么知道')].filter(Boolean).join(' ')
    cands.push({ kind: 'expectation', id: eid, title: act.slice(0, 60), file: `工作台/${f.file}`, status: st.trim(), sameTask: !!taskId && tid === taskId, text: t2 })
  }
  const scored = []
  for (const c of cands) {
    const cToks = recallTokens(String(c.text ?? '').slice(0, 200).toLowerCase())
    if (!cToks.length) continue
    const cSet = new Set(cToks)
    // v1.4.2：原词命中算 1，别名命中算 0.5（高风险通用词已从别名表删；why 里标「原词~别名」）
    const exact = qToks.filter((tok) => cSet.has(tok))
    const aliasHits = []
    for (const tok of qToks) {
      if (cSet.has(tok)) continue
      const al = recallAliases(tok).find((a) => cSet.has(a))
      if (al) aliasHits.push(`${tok}~${al}`)
    }
    const n = exact.length + 0.5 * aliasHits.length
    if (!n) continue
    // 查询词覆盖率（原词 1 + 别名 0.5，除以查询词数）：长文不因词多被额外罚
    const base = n / qToks.length
    const bonus = (RECALL_STATUS_BONUS[c.status] ?? 0) + (c.sameTask ? RECALL_SAME_TASK_BONUS : 0)
    const raw = base + bonus
    if (raw < RECALL_MIN_SCORE) continue
    scored.push({ kind: c.kind, id: c.id, title: c.title, why: [...aliasHits, ...exact].slice(0, 4).join(' '), file: c.file, status: c.status, score: Number(raw.toFixed(2)), sameTask: c.sameTask })
  }
  scored.sort((x, y) => y.score - x.score || (y.sameTask ? 1 : 0) - (x.sameTask ? 1 : 0) || recallIdRank(y.id) - recallIdRank(x.id) || (x.id < y.id ? -1 : x.id > y.id ? 1 : 0))
  out.total = scored.length
  out.hits = scored.slice(0, limit)
  if (!scored.length) out.note = '没找到相关经验（正常；做完记得 eff_case / eff_heuristic）'
  else if (scored.length > out.hits.length) out.note = `只列前 ${out.hits.length} 条（共 ${out.total} 条候选）；加词/换 query 或 limit 可缩小/扩大`
  out.kinds = RECALL_KINDS
  log(out.hits.map((h) => h.id))
  return out
}
