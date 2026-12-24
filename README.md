# dsh-eff · 效率工具 v0.2 落地（DSH 插件）

> 把 `工作台/` 的「轻量 md 五步流程」跑成 DSH 插件：接活前把 **目标/约束/六条件** 写清、多方案先写设计卡、干活记账本、收尾写复盘（反例必填）、沉淀案例与规则 H、每 2–3 件或每天写一次周报。
> 设计稿：`CHANGELOG.md（设计/取舍记录）`；工作台模板/示例见 `_fixture/`（`templates/`、`tasks/T-20261224-001…`）。
> 由来：用户 2026-12-24 13:33 让「把设计稿落地」；由作者（lead）实现。**单个 AI、轻量、md 可读可手改**（用户拍板：参考独立评审、单个 AI、轻量）。
> v1.1（2026-12-24 18:40）：按用户给 GPT 的路线图先做 v1.1「环境观察·事实与假设区分·行动预期·结果验证」——加 `eff_observe`/`eff_expect`/`eff_verify` 三工具（12 工具）。
> **v1.2（最小，2026-12-24 20:20）**：用户「先做最基本的 1.2，其他复杂的东西暂时不要动」→ 只做三件：`eff_recall` 经验召回、`eff_task` 自动附 **top3** 相关经验（只提示）、`eff` 总览加 `resume`（上次做到哪）；**13 工具**。信念层/度量/跨进程测试/digest 改/publish 发版暂不做；1.3/2.0 未动。
> **v1.2 完整（1.2.2，2026-12-24 23:45）**：用户 23:28「你先把 1.2 完整跑出来」「做出来」→ 按设计稿把 v1.2 做完：**信念层**（`工作台/beliefs.md` + `eff_believe`/`eff_beliefs` + 修订史/依据引用校验/待复核/上限 40）、**证据→suspects**（`eff_verify` refuted/partial 提示相关 B/C/H，不自动改）、**`eff_digest` 经验与信念**（本周期 B 新增/修订、新 H/C、待复核）、**`eff_recall` 含信念 B**（查询词覆盖率打分 + 状态/同任务小加权；显式召回记 1 行 `recall`；`eff_task` 自动 top3 不记账）、`overview.v12`、`eff_find` 加 scope `beliefs`、跨进程（新 node 进程）召回测试、使用者工作台回填 B-01..B-03 与一次修订。15 工具 / 630 测试。见 §五-补 v1.2.2。
> **v1.4.1（2026-12-25 01:2x，同事 01:06 bug 清单 6 组）**：① `eff_time` 默认 **全部事件**（旧默认其实是"今天"）、非法/倒序/识别不出 period 直接报错、复盘数按 `T-…-` 前缀且只算周期内（复盘卡 mtime 日期；不给 period=全部）；② `session_digest.mjs（主仓 tools/，本仓库不分发）`：`--date` 真过滤、`--out` 相对→`主 AI/`（旧版拼成 `工作台\工作台\`）、`--since-hours 0`=不限、`--sessions` 按标题/短 id、`|` 转义、title 取 `session/title`；③ `team.md` 手改异常单列 `issues`（>8 列/未知状态/重复成员）不再静默；`counts.unknown`；④ `set session:''` 真清空、`done` 清 `next`、`handoff` 校验 `from` 并保留原卡点；⑤ `periodRangeOf` 校验日期合法/倒序；⑥ 周报 `teamChanges` 未识别 period 返回 `null`（不再假装 0）。新增 `_test_v15` **46**；合计 **796+45**。
> **v1.4.2（2026-12-25 01:48，同事 T-007 建议 + 同事锁压测）**：① **复犯候选重做**（旧 0.34 阈值在真实 retro 上 0 命中）——gap / cause / gap+cause 各算取 max（长 cause 不稀释），内容词去 ID，原词 1/别名 0.5，**matched ≥2 且 base ≥0.15** 才进候选；`final=0.7×base+0.15×状态分`，**strong ≥0.30 / weak ≥0.15**；命中带 `band/matched/base/why`；已证伪 H 不算；② **how 最小内容校**：cited 时 how 须 ≥4 字+带锚点（编号/文件/动作词）；与所引原文字面重合 >0.7 且 ≥10 字 → 返回 `howWarning`（疑似抄原文，不拦截），重复核验仍先报「不是待验证」；③ **别名收敛 + 0.5 折**：删「判断/角色/泄漏/等待/触发/计划/记录/阅读」等通用词，`why` 标「原词~别名」且别名优先显示，别名命中分数 ×0.5（原词 1）；④ **team 锁**捕 `EPERM/EBUSY/EACCES`（Windows 删锁竞争；16 进程压测经验）；⑤ **team set 校验 taskId**（形如 `T-YYYYMMDD-NNN` 须在工作台存在）；`_test_v16.mjs` **47** 项；全套 **843** + `_validate` 45。
> **v1.3.0（2026-12-25 00:2x，最小组合）**：用户 00:15「最小组合，顺便搓 1.3 设计稿」→ 按二期利弊分析取最小组合：**`eff_team` 协作台账**（`工作台/team.md`；list/set/handoff/done；只写工作摘要）、**`eff_time` 耗时粗算**（只读；等待/首末/跨天/返工代理；不做图/UI）、**`digest` 协作段**、`overview.v13`、`eff_find` 加 scope `team`、**`session_digest.mjs（主仓 tools/，本仓库不分发）` 只读会话草稿**（写 `工作台/inbox-sessions/`，不写账本/不进插件）；**17 工具 / 663 测试 + 45 校验**。外部服务/UI/甘特图/自动入账/自动认领仍不做。见 §五-补 v1.3.0。
> **v1.4.0（2026-12-25 01:07，用户 00:5x 拍板三件）**：独立评审提案最小落地——① **引用对账**：`eff_verify` / `eff_retro` 可选 `cited` + `how`（校验存在性、写账本；`eff` 的 `v14` 与周报 §7 统计 cited / 零引用 H / 待复核 B）；② **复犯候选**：`eff_retro` 与周报 §7 按 gap/cause 词面比已有 H/B/C（只提示，不自动改）；③ **别名/近义召回**：`eff_recall` 同义词组（`why` 标 `原名~别名`）；④ **`eff_team` 本机锁 + `check` 只读对账**（看板/台账/桥）；⑤ **周报 §7 健康与趋势**（与上一份 counts 对比）；⑥ 修 `appendLedger` 白名单吞扩展字段（v1.2.3 的 before/after 此前未真正落账）。**17 工具 / 750+45 测试**；见 `五-补`。
> **v1.3.1（2026-12-25 00:41，收尾）**：自用试跑 + `session_digest` 默认筛噪（`--all` 全量 / `--exclude` 排除归档旧会话）+ 文档收口；**插件 17 工具 / store / index 未动**（663+45 测试不变）；独立评审 00:38 自动层提案 → 1.4 候选·未做。
> **v1.2.3（2026-12-25 00:1x）**：独立评审独立验收 1.2.2 六项修复（信念表完整性/写后全表读回+失败回滚、账本存完整 before/after+taskId、精确引用+同任务 B 反查、pickBullet 括号+召回不记原话、digest 新 H 按新增 ID+动态基线、`_fixture` 全合成+jsonl 扫描）——见 §五-补 v1.2.3。
> **2026-12-25 00:09 边界放开（用户拍板）**：原「不做」的 5 条改为**二期候选·待设计**（当前仍未实现）：`eff_team`（多 AI 协作台账）、从 DSH 会话自动抓记录、时间追踪/甘特图/多用户、外部服务·付费 API；范围与隐私先对质，设计稿见 `文档/项目/效率工具-二期（放开边界）-设计稿-20261225.md`。
> **v1.2.1（2026-12-24 22:37）**：自审纠错（用户「纠错 1.2 版本」）——周报「第N次」数字排序、并列「新在前」按数字 id、`eff_recall` 真只读（不建目录）、空词路径形状一致、`_test_v12` F12 改内容级快照；新增 G 段 14 项回归。见 §五-补 v1.2.1。
> **v1.1.2（2026-12-24 19:09）**：独立评审 19:05 第四轮 2 项修复（目录解析严格化——显式路径无效直接报错不回退；预期卡结构统一校验——坏卡单列 `invalidExpectations`，不计成功）——见 `五-补`。
> **v1.1.1（2026-12-24 18:58）**：独立评审 18:51 独立复验 5 项修复（两位以上编号/标题不误读/checkpoint/预期结构解析/写后校验）——见 `五-补`。

## 一、它解决什么

- **接活不再抢跑**：`eff_task` 先把一句话目标写出来（没目标不许开工）；六条件（生理/心理/环境/个人历史/认识/表达）各写一句，写不出就写"没印象/没查"（H-06）。
- **多方案先想清楚**：`eff_brief` 强制 ≥2 方案（代价/适合条件）→ 推荐+理由+对照约束+透镜+验收+预算+回滚（模仿杜威思维五步 + 西蒙设计科学）。
- **经历有账**：`eff_log` 把 action/outcome 追加进 `工作台/ledger.jsonl`（append-only；不删、不改旧行）。
- **学了什么有据**：`eff_retro` 写预期 vs 实际 → 差异/归因 → I/II/III（Bateson 学习层次）→ **反例/张力必填** → 证据 → 下次检查点；可顺手把任务卡状态改成 完成/待验收/中止。
- **能复用**：`eff_case` 案例卡 C-NNN（事/法/坑/结果/何时适用·何时不适用/状态）；`eff_heuristic` 规则 H-NN（有效/待验/已证伪；**失效与反例都留着，不删**）。
- **二阶观察**：`eff_digest` 周报（走了几次循环 / 哪条规则被用或被证伪 / 重复犯的错 / 观察方式本身 / 下周 / 悬着没解决的）。
- **找回上下文**：`eff_find` 无 query=索引（规则/任务/案例/复盘/周报/最近账本）；有 query=全工作台逐行检索（返回文件+行号+片段）。

## 二、17 个工具

| 工具 | 作用 | 必填 |
|---|---|---|
| `eff` | 总览：工作台路径/计数/进行中任务/待验规则/**`resume`（上次做到哪：进行中 next + 最近周报）**/最近账本/流程/边界；**不知道从哪开始先调它** | — |
| `eff_task` | 建任务卡 `工作台/tasks/T-YYYYMMDD-NNN-短名.md` + ledger `task_created`；自动取下一个号；六条件缺了给提示；**自动附 `recall` top3 相关经验（只提示）** | `title`、`goal` |
| `eff_brief` | 写设计卡 `工作台/briefs/<任务号>-设计卡.md` + `brief_done`；不覆盖已有 | `taskId`、`problem`、`hypotheses`(≥2)、`recommend` |
| `eff_observe` | 环境观察 + 事实/假设/推断分开记 → `工作台/observations/O-YYYYMMDD-NN.md` + `observation`；假设/推断必须写 `howKnow`（怎么验证/什么会推翻它） | `kind`、`what`；假设/推断加 `howKnow` |
| `eff_expect` | 行动前写预期 → `工作台/expectations/E-YYYYMMDD-NN.md`（待验证）+ `expectation` | `taskId`、`action`、`expect`、`check` |
| `eff_verify` | 行动后验证 → 写回 E 卡（状态行/结果验证节）+ `verification`；不重复核验；不一致提示回头看假设、不硬圆 | `id`、`actual`、`verdict` |
| `eff_log` | 记 `action`（干了啥）或 `outcome`（结果/回执）→ ledger | `taskId`、`kind`、`summary` |
| `eff_retro` | 写复盘卡 `工作台/retros/<任务号>-复盘卡.md` + `retro_done`；可带 `status` 更新任务卡 | `taskId`、`expected`、`actual`、`gap`、`cause`、`counterexamples` |
| `eff_case` | 建案例卡 `工作台/cases/C-NNN-短名.md` + `case_added` | `title`、`oneLine`、`matter`、`method`、`result`、`fitWhen`、`fitNot` |
| `eff_heuristic` | 规则 H：`op=list/add/update/falsify`；add 自动取下一个 H 号；falsify 标已证伪并保留反例 | add：`rule`；update/falsify：`id` |
| `eff_digest` | 写周报 `工作台/meta/YYYY-MM-DD-第N次-试跑周报.md`；自动统计 + 可选 realTasks 表/重复错/观察方式/下周/悬着 | —（建议至少给 observation/next） |
| `eff_find` | `{query?, scope?, limit?}`：无 query=索引；有 query=检索（文件+行号+片段）；scope 含 `team`（v1.3） | — |
| `eff_team` | **协作台账（v1.3 / v1.4.1 校正）**：`op=list`（默认；只读：不写账本；含 `issues`/`counts`含 `unknown`）｜`set`（建/更新成员行：member\|session、doing\|taskId、status、blocked、next；`session:''` 真清空）｜`handoff`（from→to；校验 `from` 存在；接收方原卡点保留追加）｜`done`（清 next）｜`check`（只读对账台账 vs 看板/桥）。写 `team.md` 本机锁（并发/报错不丢行；陈旧锁 >10s）；只写工作摘要，不替代桥接/看板 | 会改 `team.md`（`list`/`check` 只读）；非并发 |
| `eff_time` | **耗时粗算（v1.3 / v1.4.1 校正，只读）**：`{period?, taskId?, limit?}` → 等待分钟/首末分钟/跨天/action/outcome/复盘/返工代理 + `md` 小表；**不给 period = 全部事件**（`period:'全部事件'`）；非法/倒序/识别不出的 period 报错；复盘只计 `T-…-` 前缀且 mtime 在周期内的复盘卡。粗算含等待/挂机/并行；只覆盖记账了的 | 只读 |
| `eff_recall` | 经验召回：`{query? 或 taskId?, limit?}` → 从 规则 H / 案例 C / 观察 O / 预期 E 找相关经验（命中词数↓→同任务优先→新的在前（id 数字比）；limit 默认 5 上限 10）；真只读（不建目录、不写账本） | query 或 taskId |
| `eff_believe` | **信念 B（v1.2）**：不给 `id` = 新建 `B-NN`（陈述/范围/依据/置信 必填；`依据`建议含 `O-/E-/C-/H-` 引用，找不到的引用给 warnings 不拦）；给 `id` = 修订（至少改一项 + `reason` 必填；不改就报错；旧→新记 `belief_revised` 账本；`B-05` 最多 40 条） | 新建：`statement`、`scope`、`basis`、`confidence`；修订：`id`、`reason` |
| `eff_beliefs` | 看信念：无参=列表+计数；`{id}`=详情（`basisRefs` 逐条标存在/状态、`warnings`、修订史、来源）；`{query?, status?, limit?}`=筛 | — |

**典型一轮**（详见 `_fixture/README.md`）：
`eff`（先看 `resume`）→ `eff_task`（自动附 top3；或 `eff_recall`）→（多方案/超半天/返工风险大时）`eff_brief` → `eff_observe`(看清处境/事实与假设) → `eff_expect`(先写预期) → 干活 + `eff_log`(action/outcome) → `eff_verify`(结果验证) → `eff_retro`(带 `status:'完成'`) → `eff_case`/`eff_heuristic` → 有判断/看法要立时 `eff_believe`（有依据才立；证据变了再 `eff_believe` 修订）→ 每 2–3 件或每天 `eff_digest` → `eff_find` 找回。

## 三、放哪 / 怎么装（DSH 插件）

**前置**：DSH 桌面版（0.3.0-rc.4 实测）；一个 profile（如 `~/.dsh/profiles/desktop/`）。

1. **放插件**：把本仓库放到 `~/dsh-eff/`（或任意目录）。
2. **建工作台目录**（唯一事实源，可先空着）：默认 `~/dsh-eff/workbench/`；也可用环境变量 `EFF_WORKBENCH` 指定，或在 `cordis.patch.yml` 的 `config.workbench` 里写你的路径。目录不存在时工具会直接报错（不会悄悄回退到别的目录）；建个空目录即可——首次写入时自动建 `tasks/ briefs/ retros/ cases/ meta/ observations/ expectations/ templates/` 与 `heuristics.md`。
3. **接线到 profile**（和其他 `@local/*` 插件一样）：
   - `package.json`：`dependencies` 加 `"@local/dsh-eff": "link:<你的 dsh-eff 绝对路径>"`；`dsh.profile.bundles` 加 `"@local/dsh-eff"`。
   - `node_modules/@local/dsh-eff` → Junction/symlink 指向插件目录。
   - profile `cordis.patch.yml`（或在 DSH 插件页启用）：加 `- id: eff` / `  disabled: false`。
   - 没重启热加载就重开 DSH；生效看：插件页 `@local/dsh-eff` enabled=true，或会话工具表出现 `eff_*`。
4. **验证**：调 `eff` 看总览（13 工具/工作台路径/流程）；再建一个任务试试。
5. **试跑基线**：`_fixture/` 是一份空白+示例的固定工作台（13 文件），测试拿它复制到临时目录跑——不碰你的真实工作台；想手玩示例可把 `_fixture/` 复制成 `~/dsh-eff/workbench/`（先改 `_fixture/README.md` 里的示例路径即可）。

**回滚**：从 profile `package.json` 删 dep 与 bundles 行 → 删 Junction → 删 `- id: eff` 行 → 重开 DSH。插件只写工作台目录，删插件不影响数据。

## 四、边界（写死在工具与文档里）

- **只动 `工作台/`**；不删东西（文件、规则、反例都保留）；不自动改配置/权限/他人文件；不改 T-001 等旧卡；不覆盖已有任务/设计/复盘卡（重复调用报错）。
- **不编经历**：没验证的写"没验证"；证据/数字/路径要给；ledger 只追加（前 N 行逐字不变）。
- **不预设讨喜、不自动升级**：III 级（改学习方法）只记录、要人审；不自动改 prompt/人设/规则。
- **人是主体**：规则是工作现场的经验，不是对人的规定；无效/反例留着（H-13 精神）；"写不出"就写"没印象/没查"。
- **已放开的边界（用户 2026-12-25 00:09 拍板）**：`eff_team` 协作台账 **已在 v1.3.0 落地**；**已落地（最小版）**：时间追踪粗算（`eff_time`；不做图/UI）、DSH 会话**只读草稿**（`session_digest.mjs（主仓 tools/，本仓库不分发）` → `工作台/inbox-sessions/`；不写账本/不进插件/不自动认领）；**仍未做**：甘特图、多用户、外部服务/付费 API（用前须明确授权与预算、先说清费用与数据去向）；自动入账/自动摘要不做。

### v1.4 用法补充（cited/how、复犯候选、别名召回、team 锁/对账、周报健康）

- **引用对账**：`eff_verify` / `eff_retro` 可带 `cited: ["H-…","B-…","C-…"]` + `how: "怎么用的"`（`how` 必填；cited 引用要存在——H/C/B/O/E，不存在报错零变更；旧调用不传=照旧）。`eff` 总览 `v14{cited, injected, beliefReview, zeroCitedHeuristics}`、周报 §7 会数"被引用过没有"——**不写 cited 就只会显示"零引用"**。
- **复犯候选**：`eff_retro` 与周报 §7 返回 `repeatCandidates`——按这条 gap/cause 里的词和已有 H/B/C 比（词面近似，只提示，不改任何卡）。像有人说过 → 链接过去或 `eff_heuristic update`；不像 → 当新教训。
- **别名召回**：`eff_recall` 自带常见同义/近义组（验证↔对账↔核验、锁↔并发、基线↔fixture、复犯↔重复…）；命中且来自别名时 `why` 会标 `原名~别名`。不是词典，只是省得"换个说法找不到"。
- **eff_team 锁 + 对账**：写 `team.md` 用本机锁（`team.md.lock`，并发/报错不丢行，陈旧锁 >10s 可抢）；`eff_team{op:"check"}` 只读对账台账 vs 看板/桥（issues 要处理；info 可选；看板/桥读不到只提示）。
- **周报 §7 健康与趋势**：零引用 H、待复核 B、gap 复犯候选、cited/recall 计数，以及与上一份周报 `counts` 的对比（`trend`）；上一份没有 counts 注释时 `trend:null`。

### v1.4.1 修正（口径 / 校验——同事 01:06 清单）

- **`eff_time` 口径**：`period` 不给 = **全部事件**（旧版其实按"今天"算了）；`period` 给错（`2026-13-40` / 倒序 / 认不出）→ 直接报错；`taskId` 错 → 报错。复盘数只认 `T-…-` 前缀、且（给了 period 时）只看复盘卡 mtime 日期落在周期内的——跨天的旧复盘不再算到本轮。
- **`session_digest.mjs`**：`--date` 现在真的按会话日志 mtime 日期过滤（旧版形同虚设）；`--out 相对路径` 相对工作区根（`主 AI/`），不再拼成 `工作台\工作台\…`；`--since-hours 0` = 不限（旧版被 `|| 24` 吃掉）；新增 `--sessions a,b`（按标题/短 id，绕日期）；标题写 `|` 会转义；`--date/--since-hours` 非法值报错退出。
- **`team.md` 手改容错**：>8 列 / 未知状态 / 重复成员行 → `eff_team` 的 `issues` 逐行报出（不再静默当正常）；`counts.unknown` 记未知状态数；`eff_team check` 仍可独立对账。
- **`eff_team` 动作**：`set session:""` 真清空会话列；`done` 同时清 `next`；`handoff` 先验 `from` 存在（缺 → 报错），接收方原有 `卡点` 追加保留而非覆盖。
- **周报**：`beliefChanges`/`teamChanges` 在 period 识别不出时为 `null`（不再用 0 假装）；`teamChanges.handoffs` 只数周期内。

### v1.4.2 复犯分档 / how 校 / 别名收敛（同事 T-007 建议 + 同事压测，2026-12-25 01:48）

同事 `文档\项目\1.4-同事-设计建议.md`（113 行）指出 v1.4 三处不足；同事 16 进程压测发现锁的 EPERM 丢写：

1. **复犯候选**：旧 `0.34` 阈值 + `gap+cause` 合算 → 真实 retro 上 **0 命中**（T-013→B-02 0.29、H-16 0.24；T-006→H-14 0.21）→ 改成 gap/cause/gap+cause **分开算取 max**；内容词去 ID（`T-…`/`H-…` 不算）；原词 1 / 别名 0.5；**matched ≥2 且 base ≥0.15** 才进候选；`final = 0.7×base + 0.15×状态分`；`band`: strong ≥0.30 / weak ≥0.15；输出带 `band/matched/base/why`；note 报 strong/weak 条数；已证伪 H 不算；digest §7 的周期候选同样带 band。
2. **how 最小内容校**：`checkHow`——cited 时 how ≥4 字且带锚点（`H-12` 式编号 / `eff_*` / 路径 / 数字 / 动作词）；与被引 H/C/B 原文字面 2-gram 覆盖 >0.7 且 ≥10 字 → 返回 `howWarning`（疑似抄原文，**不拦截**）；`verify` 里 how 校在「重复/坏卡」之后（先报更根本的错）；retro 被拒零变更（不留复盘卡）。
3. **别名收敛**：删高风险通用词（判断/角色/泄漏/等待/触发/计划/记录/阅读），防「判断→信念」「内存泄漏→隐私」「角色→人格」「卡→卡住」误扩；原词命中 1、别名命中 0.5；`why` 标「原词~别名」（别名优先显示）；`note2` 写清口径。
4. **锁**：`withTeamLock` 捕 `EEXIST/EPERM/EBUSY/EACCES`（Windows 删锁 vs `open('wx')` 竞争）；等待上限仍 1.5s → 报「协作台账正忙…」；陈旧锁（>10s mtime）可抢。
5. **team set taskId 校验**：给了且形如 `T-YYYYMMDD-NNN` 就必须是工作台里已有任务（报错零变更）。

测试：新增 `_test_v16.mjs` **47/47**（A 复犯分档 14、B how 校 10、C 别名收敛 9、D team taskId 6、E 锁 4、F 不变量 2）；全套 `_test` 138+80+93+46+231+75+87+46+47 = **843**，`_validate` 45；`_fixture` 未动；`_test_v16` 只用临时副本、不碰使用者工作台。


## 五、测试与验收

```powershell
cd dsh-eff
node _test.mjs        # 138 passed, 0 failed（v1.0 函数级：17 工具注册 + 错误路径 + ledger 只追加 + 原卡不动 + 复验负例）
node _test_v11.mjs    # 80 passed, 0 failed（v1.1 新工具：observe/expect/verify 正负路径 + v11 统计 + 检索圈定 + 零变更）
node _test_v111.mjs   # 93 passed, 0 failed（v1.1.1：101 条编号压力 + 标题/分隔 + checkpoint + 预期解析/替换 + 基线快照）
node _test_v112.mjs   # 46 passed, 0 failed（v1.1.2：R 目录解析 12 项 + S 结构校验 34 项；模拟 HOME 测默认，不碰使用者工作台）
node _test_v13.mjs    # 75 passed, 0 failed（v1.3 最小组合：eff_team list 只读/set/handoff/done/异常表拒写；eff_time 粗算/返工/period；overview v13/find team/digest 协作段）
node _test_v14.mjs    # 87 passed, 0 failed（v1.4：cited/how 校验与账本、复犯候选、别名召回、overview.v14、周报 §7 健康/trend、team 锁/check、appendLedger 透传；合计 750+45（v1.4.0 时；v1.4.1 后 **796+45**））
node _test_v12.mjs    # 231 passed, 0 failed（v1.2 完整+v1.2.3 修复：eff_recall 覆盖率打分/同任务/状态加权/阈值/信念 B/只读+recall 账；eff_task 自动 top3 不记账；eff_believe/eff_beliefs 正负/修订/上限/依据校验；eff_verify suspects；eff_digest 经验与信念；跨进程子进程召回；v1.2.1 回归 G 段）
node _test_v15.mjs    # 46 passed, 0 failed（v1.4.1：eff_time 口径/校验、复盘周期+前缀、team 异常/清空/handoff/done/check、digest null、session_digest --date/--out/--since-hours/--sessions；合计 796+45）
node _test_v16.mjs    # 47 passed, 0 failed（v1.4.2：复犯分档 14 + how 校 10 + 别名收敛 9 + team taskId 6 + 锁 4 + 不变量 2）
node _validate.mjs    # 45 passed, 0 failed（元数据/连接点/根目录文件/工作台存在性/_fixture/17 工具/测试文件）
```

`_test.mjs` 与 `_test_v11.mjs` 都用固定基线 `dsh-eff/_fixture/`（13 文件，无 T-002）复制到 `os.tmpdir()` 的临时目录跑，跑完删临时目录；**不碰使用者工作台**，可重复跑（日期/任务号按「今天」动态取：本地×2、TZ=UTC 模拟 12-25、TZ=America/Los_Angeles 模拟 12-23 都过；v1.1.1 又验证：本地×2、TZ=UTC、TZ=LA）。已测：注册 schema、工具正/负路径、自动编号、重复卡不覆盖、状态校验、反例必填、六条件提示、heuristics 增改证伪与解析、周报第 N 次不覆盖、eff_find 检索/scope/limit/索引、ledger 只追加、原 T-001 未改、原文件不丢；**v1.0.1 复验负例**（L 段 27 项：eff_find 无损 JSON/手改状态行/复盘零变更/规则含 `|`/反例追加/周报周期新增/fixture 不脏）；**v1.0.2 复验负例**（L7 段 11 项：标题含「部署状态：异常」不误读/空值状态行只填本行/下一行目标原字节保留/独立行状态读写/1999 周报不列今天任务/新增按 ledger/mtime 改动不改新增）；**v1.1**（`_test_v11.mjs` 80 项）；**v1.1.1**（`_test_v111.mjs` 87 项：A 两位以上编号 101 条观察+预期不重号可核验 / B 标题「部署｜状态：异常」与 `│`/`｜`/`|`/独立行 状态读写 / C checkpoint / D 正文示例判定不算数、`$&` 字面不展开、CRLF、重复结果节/重复核验零变更、写前校验、非法 scope 报错 / E 使用者工作台前后快照一致）。

**v1.2（最小）**（`_test_v12.mjs` **94 项**：A 13 工具注册 / B 总览+resume / C 召回基线·无关·单字·空参·未知 taskId·limit·只读不写账 / D 自动 top3+taskId 召回 / E 同任务优先+新旧+四类来源 / F 不变量·旧账本一字不动·`_fixture` 未改 / **G 14 项 v1.2.1 纠错回归**：干净副本只读不建目录·账本 8 行 / 周报第10次+跨天 / `C-11>C-10>C-9` / 空词形状 / 无关词任务 total=0+note+resume 新在前）测试只用 `_fixture` 临时副本；使用者工作台未动。

真事务试跑记录与验收（只在本机，含私人细节）：`CHANGELOG.md`；工作台自记录见 `工作台/tasks/T-20261224-001-…` 与 `eff_digest` 周报。

2026-12-24 13:38 真跑（T-20261224-002，使用者工作台）：`eff` → `eff_task` → `eff_brief` → `eff_log`×2 → `eff_retro`(status=完成) → `eff_case` → `eff_heuristic add` → `eff_digest` → `eff_find` 全通；工作台新增 T-002 卡/设计卡/复盘卡/C-002/H-11/第 2 次周报 + ledger 7 条追加（8→15 行）；T-001 等原卡未动。

## 五-补、复核与修订（v1.0.1 13:50 / v1.0.2 14:40 / v1.1.1 18:58 / v1.1.2 19:09 / v1.2 20:20 最小 / v1.2.1 22:37 纠错）

独立评审 13:45 独立只读复核（独立 DSH 原生管线 40 次调用、临时副本）提了 5 个问题，已逐项修并复验；**只改插件/测试/文档，没动使用者工作台**：

1. `eff_find` 全命中时返回 `note: undefined` → DSH 报 "value is not lossless JSON"（limit 截断时反而正常）→ 只有被截断才加 `note`。
2. 任务卡状态行被手改成 `状态：…`（无 `**`）时 `updateTaskStatus` 失败；且 `createRetro` 先写卡/账再改状态 → 失败留脏账、重试被拒 → 状态行两种写法都认；`createRetro` 失败零变更（先算后写）。
3. `parseHeuristics` 用 `split('|')` 不认 `\|` 转义 → 规则含 `A | B` 错列；`update` 写反例是覆盖 → 改为按未转义 `|` 切行；反例/备注追加保留旧值（ledger 记"原反例保留"）；`falsify` 继续追加。
4. `_test.mjs` 复制使用者工作台 + 硬编码 T-002 → 复跑必坏 → 改用 `_fixture/` + 动态任务号；连跑两遍同结果。
5. `eff_digest` 的 `period` 只是标签（`1999` 也算今天任务）→ `counts` 明标"累计"；新增 `newInPeriod`（按周期内文件日期）+ `periodRange`；识别不出日期则 `null` 并在周报注明。

结果：`_test.mjs` **127 passed / 0 failed**；`_validate.mjs` **37 passed**；原生 DSH 热重载后复验：`eff_find query=H-11`（7 命中，无 note）+ `eff_find query=任务 limit=2`（19 命中，带 note）都正常，原 400 不再出现。

**v1.0.2（独立评审 13:55 第三轮验收 3 项，14:40 修）**：

1. **状态字段匹配器（高优先）**：原写侧 `\s*` 会跨行——把「｜**状态**：进行中」改成「｜状态：」（空值）后 `eff_retro(status=完成)` 会把下一行目标整行替换成「完成」；原读侧无锚点，标题「部署状态：异常」被误读成状态「异常」；独立行「状态：进行中」读得到、写报找不到（缺 `m`）。改为读/写共用 `STATUS_FIELD_RE`：只认行首或 ｜/| 之后的「状态：…」，只用水平空白、不跨行；空值就地填本行；写不碰标题/下一行。
2. **测试日期依赖**：`DAY` 原取 fixture 旧卡（20261224），跨天跑必挂（C5/C12）；改为按「今天」动态取 `DAY`/`DAY_ISO`、任务起号按当天已有编号算、周期参数动态传、测试开头 `delete process.env.EFF_WORKBENCH`；E7 时间戳断言放宽为时区偏移。
3. **`eff_digest` 周期筛选**：「这周真事」默认只列本周期有改动的任务（识别不出周期就不列）；「任务新增」按 **ledger 的 `task_created`** 计（改 mtime 不算新增）；周报文本注明口径。

结果：`_test.mjs` **138 passed / 0 failed**（本地×2、TZ=UTC→12-25、TZ=LA→12-23 都过）；`_validate.mjs` 37；`_fixture` 未动、使用者工作台未动。

**v1.1.1（独立评审 18:51 对 v1.1.0 的独立复验 5 项，18:58 修）**：

1. **两位以上编号（高）**：`nextRecordId` 只认两位数字 → 单日第 100 条起 99→100→100 撞号（覆盖第 100 条、账 101 卡 100、verify 拒 `E-…-100`）。改为完整匹配 2 位以上至 `.md`；新增 `allocateRecord()`（`flag:'wx'` 独占新建 + 撞号递增重试），`eff_observe`/`eff_expect` 都走它。
2. **状态字段（高）**：标题「部署｜状态：异常」/「部署 | 状态：异常」仍被误读 → 读/写共用：只认**元数据行**（`- `/`* ` 开头或行首独立 `状态：…`），不认 `#` 标题与正文里的「…｜状态：」；`│`/`｜`/`|` 分隔符都认；值取本行、去 `\r`；写前读回校验（值≠目标 → 报错且不写盘）。
3. **checkpoint**：`logEvent` 接受 `action|outcome|checkpoint`。
4. **预期解析/替换**：新增 `parseExpectation()`（状态只读元数据行；判定只在「## 结果验证…」节内、行首 `- **判定**：` 才算，正文示例不算）；`verifyExpectation` 重写：CRLF 可核验并写回 LF、结果节整节按行拼接替换（`$&`/`$'` 字面不展开）、重复结果节/已核验/写后校验不过 → 报错且零变更；`overview` 用同一解析器统计。
5. **`_test_v11.mjs` J4**：不再假定使用者工作台无 `observations/expectations` → 改前后快照对比。

结果：`_test.mjs` **138/138**、`_test_v11.mjs` **80/80**、`_test_v111.mjs` **87/87**、`_validate.mjs` **40/40**；`_fixture` 未动、使用者工作台未动（observations 2 / expectations 1 / ledger 37）。独立评审建议先不要开 v1.2——先保记录不丢、事实不误判、验证不被伪造/覆盖。

**v1.1.2（独立评审 19:05 对 v1.1.1 的第四轮复验 2 项，19:09 修）**：

1. **目录解析（高；误写根因）**：`resolveWorkbench` 原逐个 `existsSync` 回退——显式 `config.workbench` 或 `EFF_WORKBENCH` 指不存在目录时静默回退使用者工作台（18:53 曾因此误建 T-006/E-02）→ 改为选定**唯一来源**：`EFF_WORKBENCH`（非空白）> `config.workbench` > 默认 `~/Downloads/工作台`；显式来源无效（不存在/不是目录）**直接报错、不回退**；只有未指定才走默认；默认缺失也报错。`_test_v111`/`_test_v112` 清 env 覆盖并断言解析到 tmp；默认目录用模拟 `USERPROFILE`/`HOME` 测（不碰真实）。
2. **预期卡结构统一（高）**：`eff_expect` 入库前拒正文独占一行的 `## 结果验证` / `- **判定**：…`（`action/expect/check/baseline` 都查；行内提到允许）；`parseExpectation` 加 `state`：`verified`（唯一结果节、唯一判定、状态行=`已核验（verdict）`）/ `pending`（待验证且无判定）/ `malformed`（>1 结果节或 >1 判定）/ `inconsistent`（状态≠判定、已核验无判定等）；`overview.v11` 用同一状态：只计 `verified`/`pending`，其余单列 **`invalidExpectations` + `invalidExamples`（≤5，不计成功、不计待验）**；`verify` 只接受 `pending` 态，写后校验 `state==='verified'` 且判定一致。

结果：`_test.mjs` **138/138**、`_test_v11.mjs` **80/80**、`_test_v111.mjs` **93/93**、`_test_v112.mjs` **46/46**、`_validate.mjs` **40/40**；`_fixture` 未动、使用者工作台未动（observations 2 / expectations 1 / ledger 37）。独立评审建议：修完这两项就进入**真实任务试运行**（验证用了之后是否少重复犯错/少返工/省 token/把经验带入下一次行动）。

**v1.2（最小，用户 20:00「先聊天，不开工。先做最基本的 1.2，其他复杂的东西暂时不要动」→「好」，20:20 落地）**：

用户把 GPT 路线图 v1.2（长期经验记忆/信念修订/跨会话学习）缩到「最基本」——只做三件，**不动复杂东西**：

1. **`eff_recall`（经验召回）**：`{query? 或 taskId?, limit?}` → 在 规则 H（rule/source/counterexample）/ 案例 C（标题+一句话+坑+结果）/ 观察 O（看到了什么）/ 预期 E（动作+预期+实际）里找相关经验。词法=中文 2-gram + 拉丁词（去停用词）；按 **命中词数降序 → 同任务优先 → 新的优先**；limit 默认 5、上限 10；命中给 `kind/id/title/why/file/sameTask/score`；只读、不写账本、不改文件（C22–C24 断言）。
2. **`eff_task` 自动附 `recall`**：建卡后按「标题+目标」自动给 **top3** 相关经验（只提示、不强制读；note 说明）；返回新增 `recall` 字段（旧字段全在）。
3. **`eff` 总览加 `resume`（上次做到哪）**：进行中任务（≤3 个）的 `id/title/status/next` + 最近周报；旧 `counts` 形状/数值不变（兼容）。

**故意不做**（用户：其他复杂的东西暂时不要动）：信念层（`beliefs.md`/`eff_believe`/`eff_beliefs`/证据→suspects/修订史/置信）、度量 `v11`/`v12`、`eff_digest` 改、`eff_find` scope 扩、跨进程测试、`本仓库` 发版与 GitHub 推送（等用户定）。**无新固定规则**（2-gram 匹配/排序/停用词表属检索实现，不涉行为门禁）。

测试：新增 `_test_v12.mjs` **80/80**；`_test.mjs` **138/138**、`_test_v11.mjs` **80/80**、`_test_v111.mjs` **93/93**（D 段基线原写死使用者工作台 confirmed=1，使用者工作台随后增长到 2 → 改动态基线 baseConfirmed/basePending/baseExp，非放宽断言）、`_test_v112.mjs` **46/46**、`_validate.mjs` **41/41**；合计 **478**。`_fixture` 未动、使用者工作台未动（测试只用临时副本）。

**v1.2.1（2026-12-24 22:37）——自审纠错（用户 22:33「我需要你去纠错1.2版本」）**：自己审 v1.2 代码 + 探针 `_probe_v12.mjs` 复现 **4 个真 bug + 1 个假断言**：
1. **周报排序**：`buildResume` 用 `metas.sort()` 字典序 → 第10次排到第2次前，`lastDigest` 取到第 9 次 → 改 `digestSortKey`（日期优先 + 第N次按数字补零）；跨天取次日。
2. **并列新在前**：字符串比 id → 非补零时反了（`C-9` 比 `C-10` 当"新"）→ 改 `recallIdRank`（数字按数值；O/E=日期×1e4+序号）。
3. **`eff_recall` 真只读**：开头 `ensureWorkbench` 会在缺 `observations`/`expectations` 等子目录时**建目录** → 去掉（`listDir`/`parseHeuristics` 本就容忍缺失）。
4. **空词路径形状**：`query` 全是停用词/单字时缺 `kinds`/`note2` → 提前写入，形状与正常路径一致。
5. **F12 假断言**：原 `readdirSync(SRC)` 自比较恒真 → 改内容级 `snapshotDir` 基线对比全程；G1 另用干净副本验只读（不建目录、账本 8 行）。
测试：`_test.mjs` 138、`_test_v11` 80、`_test_v111` 93、`_test_v112` 46、`_test_v12` **94/94**、`_validate` **41/41**（1.2.1）→ 合计 **492**；`_fixture` 未动；`package.json`/`_validate` → 1.2.1；已同步 `本仓库` 并 push（v1.2.0 的 4d1c880 之后）。**无新固定安全规则**（仅检索排序/只读实现修正）；独立评审复核未做（不在/无额度）。

**v1.2 完整版（1.2.2，2026-12-24 23:45）——用户 23:28「你先把 1.2 完整跑出来」「做出来」**：按 `文档/项目/效率工具-v1.2-设计稿-20261224.md` 把 v1.2 从"最小"补成完整（v1.2.0 最小三件 → v1.2.1 自审 → v1.2.2 完整版）——

1. **信念层（B）**：新 `工作台/beliefs.md`（表：id｜陈述｜范围｜依据｜置信｜状态｜建立｜更新；`B-01`…，≤40 条）；`eff_believe`（新建/修订；修订必须 `reason`；validate-before-write + 写后读回校验；`依据`里的 `O-/E-/C-/H-` 引用逐个校验存在与状态 → `warnings` 不拦）；`eff_beliefs`（列表/详情/筛选；详情带 `basisRefs`、`warnings`、修订史、来源）；账本新增 `belief_added`/`belief_revised`（旧→新+原因）。**不自动改信念**——证据变了只提示，修订必须显式 `eff_believe`。
2. **证据→修订提示**：`eff_verify` 判 `refuted`/`partial` 时返回 `suspects`（`beliefs` 依据含该 E 或该任务；`cases` 文件提到该 E/任务；`heuristics` 文本提到该 E/任务）；`confirmed` 不提示。只提示、不改卡。
3. **`eff_recall` 升级**：来源加**信念 B**；打分改**查询词覆盖率**（命中词数/查询词数）+ 状态小加权（有效/活跃 +0.05、已证伪/已替代 −0.15）+ 同任务 +0.15；阈值 0.12；`why` 取 4 词、`score` 两位小数；**只读**（不建目录）；显式调用记 1 行 `recall` 账；`eff_task` 自动 top3 不记账（`opts.log=false`）；案例候选改 `pickBullet`（一句话/事/法/坑/结果）——修复 `pickSection` 取不到 bullet 的 bug。
4. **`eff_digest` 经验与信念**：周报加一行「经验与信念（v1.2）」：信念总数/各状态、本周期新增 B、修订、待复核、新 H、新 C；返回 `counts.beliefs`、`beliefChanges{added,revised,review,newHeuristics,newCases}`（周期识别不出=null）；`beliefAdded` 兜底只在周期含今天时按 B 卡日期计（不再把今天算到 1999）。
5. **总览/检索**：`overview.v12`（信念统计 + 修订/召回/新增计数 + lastDigest + openNext）；`eff_find` scope 加 `beliefs`（索引加 beliefs）；`eff` 工具表/流程/边界文案更新。
6. **测试**：`_test_v12.mjs` 重写为 **230 项**（A 15 工具注册 / B 总览+resume+v12 / C 召回覆盖率/同任务/状态加权/阈值/只读+recall 账 / D eff_task 自动 top3 不记账 / E 同任务优先 / F 不变量 / H0 建 E-02.. / H 信念 新增·修订·上限 40·依据校验·筛选·详情·修订史 / I verify suspects / K digest / L 跨进程（`child_process.spawnSync` 新 node 进程召回）/ M find scope+overview / G 回归 14 / N 兼容）；`_validate` 43（1.2.2/15 工具）；`_test.mjs` 138、`_test_v11.mjs` 80、`_test_v111.mjs` 93、`_test_v112.mjs` 46 —— **合计 631**（v1.2.3）。
7. **使用者工作台**：T-20261224-019（v1.2.2 完整版落地）走 full 流程；回填真 B：`B-01`（写文件类工具先校验再写，依据 H-11/H-01…）、`B-02`（新会话/新 id 先核桥白名单，依据 E-03/H-18…）、`B-03`（测试别复制使用者工作台、别写死编号，依据 E-04/H-13/C-003）；并演示一次修订（`B-03` 由「先自审再交付」→「自审只能抓一部分，交付前先自己跑全量测试…」）；`eff_digest` 第 9 次。

**v1.2.3（独立评审 23:56 独立验收 1.2.2 六项，2026-12-25 00:1x 修）**：
1. **信念表完整性**（高）：`parseBeliefs` 表头容错（`id` / `编号`）、**全表扫描**（空行/说明行不再让旧 B 消失）、记 `issues`（非 B 行/列数不足/缺表头）；`writeBeliefs` 遇旧文件异常**拒写**（不静默丢旧判断）；`believe` 写入前规范化+校验全部旧行能读回、**写后全字段读回、失败回滚原文件、不记账**；`normBeliefField` 与解析同一条路（`**` 去掉、`|` 转义、换行变空格——返回的 changed 用规范化值）。
2. **修订可回放**（高）：`belief_revised` 账本存**完整 before/after 字段 + 完整 reason + taskId**；新建也存 `after`/`taskId`；`eff_beliefs{id}.history` 返回 `before/after/reason/restorable`；v1.2.3 之前的旧记录标 `restorable:false`（只有摘要，旧值不可完整还原）。
3. **精确引用**（中）：`REF_RE` 用 lookbehind/lookahead；E/O 支持两位以上（`E-…-100`）；C/H/B 整 ID；`suspects` 按**精确 token** 判 B 引用 E，并加「同任务 B 反查」（账本 `belief_*` 的 `taskId`）——`E-…-10` 不再误中 `E-…-100`。
4. **召回**（中）：`pickBullet` 认标签后的括号说明（`- **事**（…）：…`）；`eff_recall` 显式记 `recall` 账时**不记查询原话**（只记命中 id/条数）；单字/无可用词不记账；公开 README/注释同步为「只读不改卡；显式调用记 1 条 recall 计数（不含查询原话）；自动 top3 不记」。
5. **周报与测试**（中）：`newH` 按**新增 ID**计（每个 H 取最早一条 heuristic 事件；旧账一事件多 H 也能识别）；`_test_v111.mjs` D 段改**动态基线**（basePartial/baseRefuted/baseUnknown/baseInvalid）；`E-20261224-05` 追加勘误；README 例子同步。
6. **`_fixture` 全合成化**：示例任务/设计卡/复盘卡/案例/周报/ledger/README 里的真实工作区名、仓库名、评审名、用户决策全换成合成示例（`示例区`/`example-plugin`/`评审`…）；`_pub_eff.cjs` 残留扫描加 `.jsonl`。
结果：`_test.mjs` **138/138**、`_test_v11.mjs` **80/80**、`_test_v111.mjs` **93/93**、`_test_v112.mjs` **46/46**、`_test_v12.mjs` **231/231**（+C22b 不记原话）、`_validate.mjs` **43/43**（1.2.3/15 工具）；`_fixture` 私密词 0（仅保留通用 "GitHub" 字样）；`_fixture` 13 文件、使用者工作台未动。**注意**：信念字段里的 `**`/`|`/换行会被规范化（记返回/账本的值为准）。

**边界（v1.2 完整）**：`eff_recall` 是词法 2-gram 检索（无向量/无 LLM 判重），近义/换说法可能召回不到；`eff_task` top3 只是"可能相关"；`eff_believe` 依据引用只校验**存在/状态**（不判语义真假）；`suspects` 按引用/任务号/文本提及，不做语义判断；信念 ≤40 条；跨进程测试=同机新 node 进程（状态只在文件，所以任何 DSH 会话/重启后都能召回；未真开第二个 DSH 会话实测）；**未做** v1.3（双环/学习层次）、v2.0（接觉觉寺/人格/自学习）；`_fixture` 未动（不含 beliefs.md，`ensureWorkbench` 首次写入时自动补）。
## 六、已知边界 / 未做

- **v1.2 边界**：见上方「边界（v1.2 完整）」；v1.2.0/1.2.1 的"最小"边界已被完整版覆盖（信念层/指标/跨进程已做）。
- **v1.1.2 边界**：`overview.v11.invalidExpectations/invalidExamples` 是新增键（旧字段不变）；坏卡只能手修（可参考 `moved` 提示或看文件），工具不自动改；`invalidExamples` 只列前 5 个文件名。旧的"坏卡"在 v1.1.2 之前写入的可能保留，须手修才算数。
- **v1.1 新增边界**：`eff_observe` 只记"人（或 AI）自己写下的观察"，不自动读环境/日志/聊天记录（原「不偷听」；**用户 2026-12-25 00:09 已放开**：允许从 DSH 会话自动抓记录，待设计实现；外部平台/无关私聊仍不碰）；事实 vs 假设靠调用者如实填 `kind`，工具只能校验"假设/推断必带 howKnow"，不能替人判断真假；`eff_verify` 的 `confirmed` 也只是"记下的人认为与预期一致"，不是客观证明——证据要自己写进 `actual/evidence`。v1.1 只在 `_fixture` 与使用者工作台试跑各验证一次，无独立评审独立复核。
- `eff_team`、跨会话/多 AI 协作台账、自动从会话提取——**未做**（**用户 2026-12-25 00:09 已放开边界**；二期候选·待设计，设计稿 `文档/项目/效率工具-二期（放开边界）-设计稿-20261225.md`）。
- 工作台是 md 文件（人可直接看/手改）；工具负责格式与追加，不做数据库/并发锁（单人单机用；并发写同一文件不做保护）。
- `eff_find` 是逐行子串搜索（不建索引），工作台大起来后慢——量级到几百文件时再说。
- 只在本机 DSH 0.3.0-rc.4 验证；不要拿到别的环境当"已测"。
- 版本 1.4.2（2026-12-25；1.0.0 首发 → 1.0.1 独立评审第二轮 5 项 → 1.0.2 独立评审第三轮 3 项 → 1.1.0 用户路线图 v1.1：观察/预期/验证 → 1.1.1 独立评审第四轮 5 项 → 1.1.2 独立评审第五轮 2 项 → 1.2.0 最小 v1.2（eff_recall + 自动 top3 + resume）→ 1.2.1 自审纠错 → 1.2.2 完整 v1.2（信念 B/修订/suspects/度量/跨进程）→ 1.2.3 独立评审 6 项 → 1.2.4 收尾 → 1.3.0 最小组合（eff_team/eff_time/会话草稿）→ 1.3.1 收尾 → 1.4.0 cited/how·复犯候选·别名·team 锁/check·周报健康趋势 → 1.4.1 同事 6 组 bug 修复）。；1.4.2：复犯分档（gap/cause 分开 max，strong/weak，band/matched/why，别名 0.5 折）+ how 最小内容校（抄原文 warning）+ 别名高风险收敛 + 锁捕 EPERM/EBUSY + team set taskId 校验

**v1.3.0（2026-12-25 00:2x，最小组合）**：

用户 00:09「这些边界放开」→ 先要利弊分析 → 00:15「最小组合，顺便搓 1.3 设计稿」。按最小组合落地三件：

1. **`eff_team`（协作台账）**：`工作台/team.md`（| id | 成员 | 会话 | 现在做 | 状态 | 最近活动 | 卡点/等谁 | 下一步/交接 |）；`op=list`（默认、只读）/`set`/`handoff`/`done`；解析全表+表头容错（id/编号）+异常表 issues→写操作拒写；写后全表读回、失败回滚；账本 `team_set`/`handoff`/`team_done`。**只写工作摘要**（不写私聊/凭据）；不替代桥接与 `.dsh-team/board.json`。
2. **`eff_time`（耗时粗算，只读）**：等待=建立→首个 action/outcome/checkpoint；首末=建立→最后事件（含挂机/并行/跨天）；返工代理=outcome>1 或复盘>1 或 action≥4；给 `rows`/`totals`/`md`；**只覆盖记账了的事件**（早期卡无 `task_created` 显示 0 分钟——是低估，不是事实）。
3. **`session_digest.mjs（主仓 tools/，本仓库不分发）`（只读会话草稿）**：只读本机 `~/.dsh/sessions/` 中 cwd=主 AI 的会话日志 → 抽 标题/轮数/用户消息数/工具 top6/错误首行/最后回复前 80 字 → 写 `工作台/inbox-sessions/<date>-session-digest.md`；**1.3.1**：默认筛空/无用户消息/全失败会话 + `--all` 全量 + `--exclude id1,id2` 排除指定会话（**草稿，不是记录**）；不写账本/不进插件/不含用户原文/不含思考流；看过再认领。

集成：`overview.v13{team, time}`、`eff_find` 索引/scope 含 `team`、`eff_digest` 加「协作（v1.3）」段 + `counts.team` + `teamChanges{handoffs, blocked}`；`team.md` 由 `ensureWorkbench` 自动建（旧工作台兼容）；`_fixture` 未动。

测试：新增 `_test_v13.mjs` **75/75**；`_test` 138、`_test_v11` 80、`_test_v111` 93、`_test_v112` 46、`_test_v12` 231、`_test_v13` 75 = **663**；`_validate` **45**。真工作台（T-20261225-003）：`eff_team` set 5 成员（主 AI/同事/同事/同事/独立评审）+ handoff（主 AI→同事 T-017）+ list；`eff_time` 6 任务粗算；`eff_digest` 第 11 次。

边界/未做：**不做**外部服务/付费 API、UI/甘特图、自动入账/自动认领；**无新固定安全规则**；md 表读-改-写无锁——多 AI **别并发**改同一张表（串行，或改完 list 核对；H-22）；`session_digest` 默认筛掉空/无用户消息/全失败会话（`--all` 看全量；`--exclude id1,id2` 排除归档旧会话；1.3.1）；独立评审 1.2.3/1.3.0 复验待额度。设计稿：`文档/项目/效率工具-v1.3-设计稿-20261225.md`。

## 七、公开仓库 / 相关

- 本仓库：<https://github.com/wcnmmdb10/dsh-eff>（MIT）
- 姊妹插件：dsh-tanjiu（<https://github.com/wcnmmdb10/dsh-tanjiu>）
- 本仓库是脱敏发布副本：不含本机路径/私人称呼/私有文档；默认工作台 `~/dsh-eff/workbench`；测试以 `_fixture/` 为基线（不碰真实工作台）。
