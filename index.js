/**
 * dsh-eff —— 效率工具 v0.2 落地：把「工作台」的轻量 md 流程跑成 DSH 插件。
 *
 * 依据：CHANGELOG.md（设计/取舍记录）（§5 对象与数据模型、§6 五步流程、§7 边界、§9 插件化）。
 * 数据：工作台/（tasks / briefs / retros / cases / heuristics.md / meta / ledger.jsonl）。
 *
 * 工具（17，v1.3 加 eff_team / eff_time）：eff（总览）、eff_task、eff_brief、eff_observe、eff_expect、eff_verify、eff_believe、eff_beliefs、eff_log、eff_retro、eff_case、eff_heuristic、eff_digest、eff_recall、eff_find。
 * v1.2：长期经验记忆（eff_recall 打分召回 + eff_task 自动 top3 + 显式召回记账）+ 信念修订（beliefs.md + eff_believe / eff_beliefs，旧版留账）+ 证据→suspects（eff_verify refuted/partial 列出可能受影响的 B/C/H）+ 度量（overview.v12 / digest 经验与信念）+ 跨会话（纯文件、无进程内状态）。
 * 边界：只动工作台目录；只追加/新建卡片与 ledger；不删东西、不改配置/权限、不自动升级、不编经历。
 */
import * as S from './lib/store.js'

export const name = 'eff'
export const inject = ['tools']

const out = {
  schema: { type: 'object', additionalProperties: true },
  render: (_, value) => [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }],
}

const STR = { type: 'string' }
const obj = (props, required) => ({
  type: 'object',
  properties: props,
  ...(required && required.length ? { required } : {}),
  additionalProperties: false,
})

export function apply(ctx, config = {}) {
  const wb = () => S.resolveWorkbench(config)

  ctx.effect(() =>
    ctx.tools.register({
      name: 'eff',
      host: 'independent',
      description:
        '效率工具（工作台）总览与用法：任务卡/设计卡/复盘卡/案例卡/规则 H/账本 ledger/周报。不知道从哪开始或想看成状态时调这个。',
      parameters: { type: 'object', properties: {}, additionalProperties: false },
      output: out,
      isConcurrencySafe: () => true,
      async execute() {
        return S.overview(wb())
      },
    }),
  )

  ctx.effect(() =>
    ctx.tools.register({
      name: 'eff_task',
      host: 'independent',
      description:
        '接活先写任务卡（工作台/tasks/T-YYYYMMDD-NNN-短名.md）+ ledger task_created。必填 title、goal；建议把六条件（physio/psych/env/history/lens/express）各写一句——写不出就写"没印象/没查"。',
      parameters: obj(
        {
          title: { ...STR, description: '一句话任务名（短）' },
          goal: { ...STR, description: '能验收的一句话目标（必填；没写清目标不动手）' },
          constraints: { ...STR, description: '现实约束：时间/权限/数据/不能动的东西' },
          resources: { ...STR, description: '可用资源：谁/什么/钱/额度/时间' },
          budget: { ...STR, description: '时间预算｜token/花费' },
          acceptance: { ...STR, description: '怎样算成（数字/路径/可见结果）' },
          who: { ...STR, description: '谁干：AI/用户/谁等谁' },
          physio: { ...STR, description: '六条件·生理：谁的精力/时段（例：用户深夜；AI 长会话）' },
          psych: { ...STR, description: '六条件·心理：意愿/情绪/期待（用户要什么、不要什么）' },
          env: { ...STR, description: '六条件·环境：工具/时间/资源/限制/团队（affords：能做什么+代价）' },
          history: { ...STR, description: '六条件·个人历史：上次怎么做/过去的教训/相关旧文件' },
          lens: { ...STR, description: '六条件·认识：用哪 1–2 个透镜看处境（如 no-ground/leap/teach/…）' },
          express: { ...STR, description: '六条件·表达：最后给用户什么形式（表格/文件/一句话）' },
          next: { ...STR, description: '下一步' },
          status: { ...STR, enum: S.TASK_STATUS, description: '默认 进行中' },
          id: { ...STR, description: '可选：手动指定 T-YYYYMMDD-NNN（一般不用，自动取下一个）' },
        },
        ['title', 'goal'],
      ),
      output: out,
      isConcurrencySafe: () => false,
      async execute(args) {
        const r = S.createTask(wb(), args || {})
        // v1.2（最小）：新建任务时自动附 top3 相关经验（只提示，不强制读；召回失败不影响任务卡）
        let recall
        try {
          const rr = S.recallExperience(wb(), { taskId: r.id, limit: 3 }, { log: false })
          recall = { total: rr.total, hits: rr.hits, note: rr.total ? '相关经验（只提示，不强制读）；要深挖用 eff_recall' : '没找到相关经验（正常；做完记得 eff_case / eff_heuristic）' }
        } catch {
          recall = { total: 0, hits: [], note: '相关经验召回失败（不影响任务卡）；可用 eff_recall 手动查' }
        }
        return { ...r, recall }
      },
    }),
  )

  ctx.effect(() =>
    ctx.tools.register({
      name: 'eff_brief',
      host: 'independent',
      description:
        '写设计卡（工作台/briefs/<任务号>-设计卡.md）+ ledger brief_done：情境→问题→假设 A/B（≥2 案，含代价/适合条件）→推荐+理由→推理→检验。多方案/超半天/返工风险大时才写。',
      parameters: obj(
        {
          taskId: { ...STR, description: '任务号 T-YYYYMMDD-NNN（先 eff_task）' },
          situation: { ...STR, description: '情境：发生了什么/谁受影响/不做会怎样' },
          affected: { ...STR },
          ifNot: { ...STR },
          problem: { ...STR, description: '一句话问题（必填）' },
          notWhat: { ...STR, description: '不是什么（划界，防跑偏）' },
          hypotheses: {
            type: 'array',
            minItems: 2,
            items: {
              type: 'object',
              properties: {
                label: { ...STR, description: 'A/B/…（可选）' },
                plan: { ...STR, description: '方案名（必填）' },
                what: { ...STR, description: '做什么' },
                cost: { ...STR, description: '代价/风险' },
                fit: { ...STR, description: '适合条件' },
              },
              additionalProperties: true,
            },
            description: '至少两案：[{plan, what, cost, fit}, …]',
          },
          recommend: { ...STR, description: '推荐哪案 + 理由（必填；可写"推荐 B；理由：…"）' },
          reason: { ...STR, description: '理由（目标/约束/资源）' },
          affords: { ...STR, description: '环境 affords：能做什么（工具/权限/人）+ 代价' },
          against: { ...STR, description: '对照现实约束逐条' },
          history: { ...STR, description: '个人历史/上次教训' },
          lens: { ...STR, description: '透镜看处境（1–2 个）' },
          acceptance: { ...STR, description: '验收标准（数字/可见物）' },
          checklist: { ...STR, description: '清单（step by step）' },
          budget: { ...STR, description: '预算：时间 ≤ ___｜花费 ≤ ___' },
          rollback: { ...STR, description: '失败预案/回滚' },
        },
        ['taskId', 'problem', 'hypotheses', 'recommend'],
      ),
      output: out,
      isConcurrencySafe: () => false,
      async execute(args) {
        return S.createBrief(wb(), args || {})
      },
    }),
  )

  ctx.effect(() =>
    ctx.tools.register({
      name: 'eff_log',
      host: 'independent',
      description: '记一条 ledger 事件：action（干了啥/结果）或 outcome（回执/结果数字）。追加到工作台/ledger.jsonl。',
      parameters: obj(
        {
          taskId: { ...STR, description: '任务号 T-YYYYMMDD-NNN' },
          kind: { ...STR, enum: ['action', 'outcome', 'checkpoint'], description: 'action=干了啥；outcome=结果/回执；checkpoint=中途状态（做了一半的中间态）' },
          summary: { ...STR, description: '一句话（必填）' },
          evidence: { ...STR, description: '证据路径/数字/链接' },
        },
        ['taskId', 'kind', 'summary'],
      ),
      output: out,
      isConcurrencySafe: () => false,
      async execute(args) {
        return S.logEvent(wb(), args || {})
      },
    }),
  )

  ctx.effect(() =>
    ctx.tools.register({
      name: 'eff_retro',
      host: 'independent',
      description:
        '收尾写复盘卡（工作台/retros/<任务号>-复盘卡.md）+ ledger retro_done：预期vs实际→差异/归因→下次改什么（I/II/III）→反例/张力（必填）→证据→下次检查点。可带 status 改任务状态；可选 cited/how 记引用对账；返回 repeatCandidates（复犯候选：gap/cause 与已有 H/B/C 相近）。',

      parameters: obj(
        {
          taskId: { ...STR, description: '任务号 T-YYYYMMDD-NNN' },
          expected: { ...STR, description: '预期（做之前以为）' },
          actual: { ...STR, description: '实际（结果/耗时/返工）' },
          gap: { ...STR, description: '差在哪（一句话，也进 ledger summary）' },
          cause: { ...STR, description: '归因（判断错/信息缺/执行错/环境变了/运气）' },
          levelI: { ...STR, description: 'I 改答案（下次注意的小事）' },
          levelII: { ...STR, description: 'II 改策略（换方法/流程/顺序/人）' },
          levelIII: { ...STR, description: 'III 改学习方法（只记录不自动）' },
          counterexamples: { ...STR, description: '反例/张力（必填；不许写空）' },
          evidence: { ...STR, description: '证据：路径/文件/数字/测试结果' },
          nextCheck: { ...STR, description: '下次什么情况下该想起这条' },
          newStuff: { ...STR, description: '新 case/heuristic：如 C-002、H-11（无则写无）' },
          cited: { type: 'array', items: { type: 'string' }, description: '可选：本次实际用到的经验 id（H-NN / C-NNN / B-NN）；给了就要 how' },
          how: { ...STR, description: '可选：怎么用的（一句话；给了 cited 必填）' },

          status: { ...STR, enum: S.TASK_STATUS, description: '可选：同时把任务卡状态改成 完成/中止/待验收' },
          level: { ...STR, description: '可选：ledger level 标注（默认 I/II）' },
        },
        ['taskId', 'expected', 'actual', 'gap', 'cause', 'counterexamples'],
      ),
      output: out,
      isConcurrencySafe: () => false,
      async execute(args) {
        return S.createRetro(wb(), args || {})
      },
    }),
  )

  ctx.effect(() =>
    ctx.tools.register({
      name: 'eff_case',
      host: 'independent',
      description:
        '沉淀案例卡（工作台/cases/C-NNN-一句话名.md）+ ledger case_added：一句话/事/法/坑/结果/何时适用·何时不适用/状态（有效|待验|已证伪）。来源任务可填 taskId。',
      parameters: obj(
        {
          title: { ...STR, description: '一句话名（短）' },
          oneLine: { ...STR, description: '一句话：这招是什么' },
          matter: { ...STR, description: '事：当时局面/要解决什么' },
          method: { ...STR, description: '法：具体步骤' },
          pitfall: { ...STR, description: '坑：踩了什么/差点踩什么' },
          result: { ...STR, description: '结果：数字/可见物/证据路径' },
          fitWhen: { ...STR, description: '何时适用' },
          fitNot: { ...STR, description: '何时不适用（边界/反例）' },
          status: { ...STR, enum: S.CASE_STATUS, description: '默认 待验' },
          success: { type: 'integer', minimum: 0, description: '成功次数（默认 0）' },
          fail: { type: 'integer', minimum: 0, description: '失败次数（默认 0）' },
          taskId: { ...STR, description: '来源任务 T-…（可选）' },
          related: { ...STR, description: '关联：H-xx / 其他 case' },
        },
        ['title', 'oneLine', 'matter', 'method', 'result', 'fitWhen', 'fitNot'],
      ),
      output: out,
      isConcurrencySafe: () => false,
      async execute(args) {
        return S.createCase(wb(), args || {})
      },
    }),
  )

  ctx.effect(() =>
    ctx.tools.register({
      name: 'eff_heuristic',
      host: 'independent',
      description:
        '可复用规则 H-NN（工作台/heuristics.md）：op=list 列出；add 加一条（默认 待验）；update 改状态/验证/反例；falsify 标"已证伪"并写反例。失效/反例/证伪都留着，不删。',
      parameters: obj(
        {
          op: { ...STR, enum: ['list', 'add', 'update', 'falsify'], description: '默认 list' },
          id: { ...STR, description: 'H-NN（update/falsify 必填；add 可省略自动取下一个）' },
          rule: { ...STR, description: '规则内容（add 必填）' },
          source: { ...STR, description: '来源：C-001 / T-… retro / 09 卡' },
          status: { ...STR, enum: S.HEUR_STATUS, description: '有效/待验/已证伪' },
          validation: { ...STR, description: '验证次数，如 "1 成 / 0 败"' },
          counterexample: { ...STR, description: '反例/备注' },
          reason: { ...STR, description: 'falsify 时：为什么证伪' },
          taskId: { ...STR, description: '可选：关联任务号' },
        },
        [],
      ),
      output: out,
      isConcurrencySafe: () => false,
      async execute(args) {
        return S.heuristicOp(wb(), args || {})
      },
    }),
  )

  ctx.effect(() =>
    ctx.tools.register({
      name: 'eff_digest',
      host: 'independent',
      description:
        '写周报（二阶观察）→ 工作台/meta/YYYY-MM-DD-第N次-试跑周报.md。自动汇总任务/设计/复盘/case/H 数量与 H 状态；可传 realTasks 行、repeatedMistakes、observation、next、unresolved。每 2–3 件真事或每天写一次。',
      parameters: obj(
        {
          period: { ...STR, description: '周期，如 "2026-12-24 ～ 2026-12-26"' },
          realTasks: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                task: { ...STR },
                result: { ...STR, description: '成没成' },
                rework: { ...STR },
                repeat: { ...STR, description: '重复做/重复问' },
                recall: { ...STR, description: '找回上下文耗时' },
                annoyed: { ...STR, description: '用户"烦"' },
              },
              additionalProperties: true,
            },
            description: '可选：这周真事表行（不给则用 tasks 自动生成）',
          },
          falsified: { ...STR, description: '失效/反例一句话' },
          repeatedMistakes: { ...STR, description: '重复犯的错（同一类≥2 次），一行一条' },
          observation: { ...STR, description: '观察方式本身：框架/换框架/偷下判断' },
          next: { ...STR, description: '下周（接下来 2–3 天）要试的 1–2 个改动' },
          unresolved: { ...STR, description: '悬着没解决的（保留矛盾/张力）' },
        },
        [],
      ),
      output: out,
      isConcurrencySafe: () => false,
      async execute(args) {
        return S.createDigest(wb(), args || {})
      },
    }),
  )

  ctx.effect(() =>
    ctx.tools.register({
      name: 'eff_observe',
      host: 'independent',
      description:
        '环境观察 + 事实/假设/推断分开记（v1.1）：{taskId?, kind: fact|assumption|inference, what, source?, evidence?, confidence?, howKnow?} → 工作台/observations/O-…md。事实=看到/验过；假设=猜的还没验；推断=从别的推的。假设/推断必须写 howKnow（怎么验证、或什么情况会推翻它）。',
      parameters: obj(
        {
          taskId: { ...STR, description: '可选：关联任务号 T-YYYYMMDD-NNN（给了就得存在）' },
          kind: { ...STR, enum: S.OBS_KINDS, description: 'fact=事实 / assumption=假设 / inference=推断（必填）' },
          what: { ...STR, description: '你观察到了什么 / 猜的是什么（一句话，必填）' },
          source: { ...STR, description: '来源：谁说的 / 哪个文件 / 哪个工具输出' },
          evidence: { ...STR, description: '证据：路径/行号/数字/链接' },
          confidence: { ...STR, enum: S.OBS_CONF, description: '置信度 高/中/低（默认：事实=高，其余=中）' },
          howKnow: { ...STR, description: '怎么验证它 / 什么情况会推翻它（假设、推断必填）' },
        },
        ['kind', 'what'],
      ),
      output: out,
      isConcurrencySafe: () => false,
      async execute(args) {
        return S.createObservation(wb(), args || {})
      },
    }),
  )

  ctx.effect(() =>
    ctx.tools.register({
      name: 'eff_expect',
      host: 'independent',
      description:
        '行动前先写预期（v1.1）：{taskId, action, expect, check, baseline?} → 工作台/expectations/E-…md（状态=待验证）。先说清「我准备做什么 → 预期会发生什么 → 怎么知道成没成」，再动手；干完用 eff_verify 填结果。',
      parameters: obj(
        {
          taskId: { ...STR, description: '关联任务号 T-YYYYMMDD-NNN（必填）' },
          action: { ...STR, description: '你准备做什么动作（必填）' },
          expect: { ...STR, description: '你预期会发生什么（可检验的一句话，必填）' },
          check: { ...STR, description: '怎么知道成没成 / 看什么信号（必填）' },
          baseline: { ...STR, description: '做之前的基线（可选；没有就写没有）' },
        },
        ['taskId', 'action', 'expect', 'check'],
      ),
      output: out,
      isConcurrencySafe: () => false,
      async execute(args) {
        return S.createExpectation(wb(), args || {})
      },
    }),
  )

  ctx.effect(() =>
    ctx.tools.register({
      name: 'eff_verify',
      host: 'independent',
      description:
        '行动后验证结果（v1.1；v1.4 加引用对账）：{id, actual, verdict: confirmed|partial|refuted|unknown, evidence?, note?, cited?, how?} → 写回 E 卡（不重复核验）。cited=本次实际用到的经验 id（H/C/B），给了就要 how=怎么用的（记入 ledger）；判定与预期不一致就回头看假设，不硬圆。',

      parameters: obj(
        {
          id: { ...STR, description: '预期编号 E-YYYYMMDD-NN（eff_expect 返回的 id，必填）' },
          actual: { ...STR, description: '实际发生了什么（别只写「成了」，必填）' },
          verdict: { ...STR, enum: S.VERDICTS, description: 'confirmed|partial|refuted|unknown（必填）' },
          evidence: { ...STR, description: '证据：路径/输出/数字/链接' },
          cited: { type: 'array', items: { type: 'string' }, description: '可选：本次实际用到的经验 id（H-NN / C-NNN / B-NN）；给了就要 how' },
          how: { ...STR, description: '可选：怎么用的（一句话；给了 cited 必填）' },

          note: { ...STR, description: '备注/偏差原因' },
        },
        ['id', 'actual', 'verdict'],
      ),
      output: out,
      isConcurrencySafe: () => false,
      async execute(args) {
        return S.verifyExpectation(wb(), args || {})
      },
    }),
  )

  ctx.effect(() =>
    ctx.tools.register({
      name: 'eff_find',
      host: 'independent',
      description:
        '检索/找回上下文：{query?, scope?, limit?}。有 query=在工作台 md/jsonl 里搜（返文件+行号+片段）；无 query=索引（heuristics/任务/案例/复盘/周报/观察/预期/最近账本）。scope: all|tasks|briefs|retros|cases|meta|heuristics|ledger|observations|expectations。',
      parameters: obj(
        {
          query: { ...STR, description: '关键词（可空）' },
          scope: { ...STR, enum: S.SCOPES, description: '默认 all' },
          limit: { type: 'integer', minimum: 1, maximum: 30, description: '最多命中条数（默认 8）' },
        },
        [],
      ),
      output: out,
      isConcurrencySafe: () => true,
      async execute(args) {
        return S.findInWorkbench(wb(), args || {})
      },
    }),
  )

  ctx.effect(() =>
    ctx.tools.register({
      name: 'eff_recall',
      host: 'independent',
      description:
        '经验召回（v1.2）：{query?, taskId?, limit?} → 在规则 H / 案例 C / 信念 B / 观察 O / 预期 E 里找相关经验，返回命中 + 为什么命中（why=共同词）+ 分数。开工前/接活时用；只提示，不强制读。排序：查询词覆盖率↓→同任务优先→新的（id 数字）优先；不给 query/taskId 会报错。只读（不改任何卡/规则/目录）；显式调用在 ledger 记 1 条「recall」计数（只记命中 id 与条数，不记查询原话；空词不记）；eff_task 自动 top3 不记。',
      parameters: obj(
        {
          query: { ...STR, description: '关键词/短语（中文按 2-gram、英文按整词匹配；可空，但得给 taskId）' },
          taskId: { ...STR, description: '按任务找：用该任务的标题+目标当查询（T-YYYYMMDD-NNN）' },
          limit: { type: 'integer', minimum: 1, maximum: 10, description: '最多几条（默认 5）' },
        },
        [],
      ),
      output: out,
      isConcurrencySafe: () => true,
      async execute(args) {
        return S.recallExperience(wb(), args || {})
      },
    }),
  )

  ctx.effect(() =>
    ctx.tools.register({
      name: 'eff_believe',
      host: 'independent',
      description:
        '信念 B（v1.2）：不带 id=新建一条判断（statement 陈述 / scope 范围 / basis 依据 / confidence 置信 必填，status 默认「活跃」）；带 id=修订（至少改一项 + 必给 reason；旧版进账本可回放）；依据引用 O/E/C/H/B 会校验存在性（找不到给 warnings；引用的 E 已证伪给 warning，不拦截）；不自动改任何东西。',
      parameters: obj(
        {
          id: { ...STR, description: '要修订的信念编号，如 B-03（不给=新建）' },
          statement: { ...STR, description: '陈述：一句可检验的判断（新建必填）' },
          scope: { ...STR, description: '适用范围/不适用什么（新建必填）' },
          basis: { ...STR, description: '依据：引用 O-…/E-…/C-…/H-…/B-… 逗号分隔，可加一句说明（新建必填）' },
          confidence: { ...STR, enum: S.BELIEF_CONF, description: '置信：高/中/低（新建必填）' },
          status: { ...STR, enum: S.BELIEF_STATUS, description: '状态：活跃/待复核/已替代/已证伪（新建默认活跃）' },
          reason: { ...STR, description: '修订原因（带 id 修订时必填）' },
          evidence: { ...STR, description: '可选：证据/出处（如 工作台/expectations/E-…md）' },
          taskId: { ...STR, description: '可选：关联任务（记到账本）' },
        },
        [],
      ),
      output: out,
      isConcurrencySafe: () => false,
      async execute(args) {
        return S.believe(wb(), args || {})
      },
    }),
  )

  ctx.effect(() =>
    ctx.tools.register({
      name: 'eff_beliefs',
      host: 'independent',
      description:
        '信念列表/详情（v1.2）：不带参数=列表+计数（活跃/待复核/已替代/已证伪）；{id}=详情（依据引用存在性检查 + 修订历史回放）；{query?, status?, limit?} 过滤。',
      parameters: obj(
        {
          id: { ...STR, description: '信念编号，如 B-03（给了=详情）' },
          query: { ...STR, description: '关键词过滤（陈述/范围/依据）' },
          status: { ...STR, enum: S.BELIEF_STATUS, description: '按状态过滤' },
          limit: { type: 'integer', minimum: 1, maximum: 50, description: '最多几条（默认 20）' },
        },
        [],
      ),
      output: out,
      isConcurrencySafe: () => true,
      async execute(args) {
        return S.listBeliefs(wb(), args || {})
      },
    }),
  )

  ctx.effect(() =>
    ctx.tools.register({
      name: 'eff_team',
      host: 'independent',
      description:
        '协作台账（v1.3；v1.4 加锁与对账；v1.4.1 修表异常）：只写工作摘要（不写私聊/凭据/私人内容；不替代桥接与看板，正式消息走桥、全局看板看 board.json））。{op: list|set|handoff|done|check}。list（只读）=成员/状态/卡点 + counts（含 unknown）+ issues（坏行/未知状态/>8 列/重复成员）；set{member|session, doing|taskId?, status?, blocked?, next?}=建/更新成员行（session 传 \'\' 可清空）；handoff{from, to, content, taskId?}=交接（from/to 都要在台账；保留接收方原卡点并追加）；done{member|session}=标完成（清 doing/卡点/next）；check=只读对账（看板/桥/台账）。写操作带本机锁（.team.lock，陈旧 10s 可抢，等 ≤1.5s 报错）。',

      parameters: obj(
        {
          op: { ...STR, enum: ['list', 'set', 'handoff', 'done', 'check'], description: 'list（只读）| set | handoff | done | check（只读对账）' },

          member: { ...STR, description: '成员名（如 主 AI/同事/同事/同事/独立评审/用户）' },
          who: { ...STR, description: 'member 的别名' },
          session: { ...STR, description: 'DSH 会话 id（可省；有会话 id 时可用来定位行）' },
          doing: { ...STR, description: '现在做什么（taskId 或一句话）' },
          taskId: { ...STR, description: '关联任务（set 时可省；handoff 时记到账本）' },
          status: { ...STR, enum: ['进行中', '等回执', '卡住', '空闲', '完成'], description: '状态（set 时用）' },
          blocked: { ...STR, description: '卡点/等谁（set 时用）' },
          next: { ...STR, description: '下一步/交接（set/handoff 时用）' },
          from: { ...STR, description: 'handoff：从谁' },
          to: { ...STR, description: 'handoff：交给谁（要已在台账里）' },
          content: { ...STR, description: 'handoff：交接什么（一句话）' },
        },
        ['op'],
      ),
      output: out,
      isConcurrencySafe: () => false,
      async execute(args) {
        const a = args || {}
        const op = String(a.op ?? 'list').trim()
        if (op === 'list') return S.teamList(wb())
        if (op === 'check') return S.teamCheck(wb(), a)
        return S.teamOp(wb(), a)
      },
    }),
  )

  ctx.effect(() =>
    ctx.tools.register({
      name: 'eff_time',
      host: 'independent',
      description:
        '耗时粗算（v1.3；v1.4.1 修口径，只读）：{period?, taskId?, limit?} → 每个任务：等待分钟（建立→首个 action/outcome/checkpoint）、首末分钟（建立→最后事件，含挂机/并行/跨天）、action/outcome/复盘数、返工代理（outcome>1 或复盘>1 或 action≥4）；附 md 表与合计。**不给 period = 全部事件**；给了就必须是合法日期/年份/范围（倒序、坏日期、识别不出 → 报错，不静默当全部）；复盘数只计周期内。从 ledger 时间戳算，不自动计时、不读系统空闲、不写账。',
      parameters: obj(
        {
          period: { ...STR, description: '周期：如 2026-12-24 或 2026-12-24 ～ 2026-12-25；不给=全部事件' },
          taskId: { ...STR, description: '只看某个任务（如 T-20261224-006）' },
          limit: { type: 'integer', minimum: 1, maximum: 30, description: '最多列几个任务（默认 20）' },
        },
        [],
      ),
      output: out,
      isConcurrencySafe: () => true,
      async execute(args) {
        return S.timeReport(wb(), args || {})
      },
    }),
  )
}
