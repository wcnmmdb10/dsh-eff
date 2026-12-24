# CHANGELOG · dsh-eff

## v1.4.2（2026-12-25 01:48）——同事 T-007 建议 + 同事锁压测：复犯分档 / how 校 / 别名收敛 / 锁 / taskId

同事 `文档\项目\1.4-同事-设计建议.md`（113 行）：repeatCandidates 0.34 阈值在真实 retro 上 0 命中（T-013→B-02 0.29、H-16 0.24、T-006→H-14 0.21、T-016→C-005 0.14）；how 非空即过；别名有 30 组风险（判断→belief、内存泄漏→隐私、角色→人格、卡→卡住）；附 15 条验收用例。同事 16 进程×8 轮压测：2 次各 1 个 EPERM 丢写（锁 open 竞争抛 EPERM 非 EEXIST；busy 超 1.5s 低概率）→ 要求把 EPERM 纳入重试并给 taskId 校验/check 口径意见。

1. **复犯候选重做**：`repeatCandidates(wb, gap, cause)`——gap / cause / gap+cause 各算取 max；内容词去 ID（`T-…`/`H-…`/`C-…` 不算）；原词 1/别名 0.5；**matched ≥2 且 base ≥0.15** 才进候选；`final = 0.7×base + 0.15×状态分`（有效/活跃 1、待验/待复核 0.7）；`band`: strong ≥0.30 / weak ≥0.15；hit 带 `band/matched/base/why`；已证伪 H 不算；note 报 strong/weak 条数；digest §7 `periodRepeatCandidates` 同步带 band（回放真实 T-006/013/016 样本：0.34 阈值下 0 命中 → 新版 T-013→B-02 strong、T-006→H-14 strong、T-016→C-005 weak）。
2. **how 最小内容校**：`checkHow(wb, ids, how)`——≥4 字且带锚点（`H-12` 编号/工具名/路径/数字/动作词）；与所引 H/C/B 原文 2-gram 覆盖 >0.7 且 ≥10 字 → `howWarning`（疑似抄原文，不拦截）；`verify` 的 how 校移到重复/坏卡检查之后；retro 被拒零变更。
3. **别名收敛 + 0.5 折**：删「判断/角色/泄漏/等待/触发/计划/记录/阅读」；recall 与 repeat 都按原词 1、别名 0.5；`why` 标「原词~别名」（别名优先显示）；`note2` 更新。
4. **锁**：`withTeamLock` 捕 `EEXIST/EPERM/EBUSY/EACCES` 重试；陈旧锁/等待上限不变。
5. **team set taskId 校验**：形如 `T-YYYYMMDD-NNN` 须存在于工作台（报错零变更）；`doing` 与 `taskId` 同时给 → doing 文字、账本记 taskId；只给 taskId → doing=taskId。
6. **测试**：新增 `_test_v16.mjs` **47/47**；`_test_v14` B7 顺序校正后 87/87；全套 **843** + `_validate` 45（1.4.2）；`_fixture` 未动。

未做（留给 v1.5 判断力账本/后续）：repeatCandidates 语义近似；别名表按同事 T-009 词表再校；injected 去重/5 分钟合并/zero_cited 拆分（判断力账本一起做）；team 锁非分布式。

## v1.4.1（2026-12-25 01:2x）——同事 01:06 bug 清单 6 组修复（口径 / 校验，不改数据格式）

同事对 v1.3/1.4 读码式审查提 6 组（P0 三组 + P1 三组）；修时不改卡片/账本格式、不新增工具（仍 17 工具）、不动使用者工作台：

1. **`eff_time` 口径矛盾（P0）**：`eff_time` 不给 period 实际被 `periodRangeOf(undefined)` 当成"今天"（store.js:653/1403–1405），而工具说明写"不给=全部事件" → 改为 `hasPeriod`：**不给 = 全部事件**（`period` 标签 `全部事件`，`inRange` 恒真）；`period` 非法（`2026-13-40`）、倒序（`2026-12-25 ～ 2026-12-24`）、识别不出（`不知道`）→ 抛错；`taskId` 未知 → 抛错。`eff_time` 说明同步。
2. **`session_digest.mjs`（P0）**：`--date` 计算了 cutoff 但**从未过滤**（旧版会列今天全部会话）→ 按会话日志 mtime 日期真过滤；`--out` 相对路径无条件拼 `工作台\` → 相对工作区根（`主 AI/`）；`--since-hours 0` 被 `Number(...) || 24` 吃成 24 → `0` = 不限，非法/负数报错；新增 `--sessions a,b`（标题/短 id，绕日期）；标题 `|` 转义；title 取 `session/title` 事件（fallback 首条用户文字）。
3. **`timeReport` 复盘数（P0）**：`retroFiles.filter(f => f.name.startsWith(id))` 不过滤周期且前缀会撞（`T-…-1` 撞 `T-…-10`）→ `startsWith(`${id}-`)` 且复盘卡 mtime 日期在周期内（不给 period = 全部）；`retroInRange` 同 `timeReport` 口径。
4. **`team.md` 异常（P1）**：`parseTeam` 静默忽略 >8 列行/未知状态/重复成员 → 单列 `issues`（行号+原因）；`counts.unknown`；`eff_team`（list/set/check）都返回 `issues`；重复成员 `set` 仍只改首行但 `issues` 里报出（不静默改坏 `teamList`）；`writeTeam` 遇到异常表拒写（validate-before-write）。
5. **`eff_team` 动作（P1）**：`set` 的 `session:''` 旧值被 `=== undefined ? old : (… || '—')` 吞掉、清不掉 → `a.session === ''` 时清为 `—`；`done` 旧版不清 `next` → 一并清 `—`；`handoff` 旧版不校验 `from` 且直接**覆盖**接收方 blocked → 先查 `to` 再查 `from`（缺 → `找不到 from「…」`），原 blocked 追加保留（`旧卡点；等 from：content`）。
6. **`periodRangeOf` 与周报 `teamChanges`（P1）**：日期不合法/倒序不报错、`2026-99-99` 静默当合法 → 加 `validYmd` + `invalid`/`reversed`/`empty` 标记；`createDigest` 在 `range.parsed=false` 时 `teamChanges: null`（旧版 `handoffs: 0` 与 `—` 并存）。

测试：新增 **`_test_v15.mjs` 46/46**（A eff_time 口径/校验 11；B 复盘周期+前缀 4；C team 异常 9；D session 清空/handoff/done/list 只读 7；E digest null 5；F session_digest 10）；全套 **`_test` 138 / `_test_v11` 80 / `_test_v111` 93 / `_test_v112` 46 / `_test_v12` 231 / `_test_v13` 75 / `_test_v14` 87 / `_test_v15` 46 = 796**，`_validate` **45**；`_fixture`/使用者工作台未动（测试只动 _fixture 副本）。档：`CHANGELOG.md` §十六。

## v1.4.0（2026-12-25 01:07）——引用对账(cited/how) + 复犯候选 + 别名召回 + team 锁/check + 周报健康趋势

用户 00:5x 拍板三件 + 独立评审 00:38 提案最小落地（只追加、不改既有卡/账格式；不自动改 B/H/C；复犯候选是词面近似提示，不升级为语义）：

1. **引用对账**：`eff_verify` / `eff_retro` 新增可选 `cited: string[]` + `how: string`（cited 时 how 必填）；cited 校验存在（H/C/B/O/E）；账本 `verification` / `retro_done` 透传 cited/how；`eff` 总览 `v14: {cited, injected, beliefReview, zeroCitedHeuristics}`；周报 §7 统计 cited 事件/引用/unique/零引用 H/待复核 B。
2. **复犯候选**：`repeatCandidates(wb, {gap, cause, taskId})`（中文 2-gram 词面近似）；`eff_retro` 返回 `repeatCandidates`（只读不写）；周报 §7 也列候选；不自动改。
3. **别名/近义召回**：`eff_recall` 用 `RECALL_ALIAS` 常见组（验证↔对账↔核验、锁↔并发、基线↔fixture、复犯↔重复…）扩展命中；`why` 标 `原名~别名`；`note2` 说明同义词扩展。
4. **`eff_team` 锁 + 对账**：`team.md` 写加本机锁（`team.md.lock` O_EXCL + 陈旧 >10s 可抢 + 等待 ≤1.5s + 报错释放；并发 set 不丢行）；`eff_team{op:"check"}` 只读对账台账 vs 看板（`.dsh-team/board.json`）/桥白名单（state.json）：issues + info + checked 计数；不改 team/看板/桥。
5. **周报 §7 健康与趋势**：正文「健康」block（零引用 H 列表、待复核 B、gap 复犯候选、cited/recall/injected 计数、`<!-- counts:{...} -->` 机器注释）；`trend`（与上一份 digest 的 counts 对比：prev / prevFile / delta）；digest 返回 `health`、`trend`。
6. **修**：`appendLedger` 白名单只收固定字段 → 丢 `cited/how/hits/before/after/reason`（v1.2.3 的 before/after 从未真落账）→ 透传 JSON 可序列化扩展字段（≤4000 字符/字段）；digest trend 的 `curKey` 改字符串比较；`_test_v13` A2 enum 加 `check`。
7. **测试**：`_test_v14.mjs` **87** 项（A 注册/参数；B verify cited/how；C retro cited/how+复犯；D 别名召回；E overview.v14；F digest §7 健康/trend；G team 锁；H team check；I 不变量）；`_test` 138、`_test_v11` 80、`_test_v111` 93、`_test_v112` 46、`_test_v12` 231、`_test_v13` 75、`_validate` 45 → **合计 750+45**；`_fixture` 未动；使用者工作台 T-010 复验（O-05、E-04（cited H-21/H-22 confirmed）、log、retro（cited + H-24）、digest #13→#14 trend（prev #13，delta cited +2 / retros +1）、eff_team set×5 并发成功 + check 只读）。

未做/边界：**触发层自动注入未做**（`injected` 计数先占位，需 DSH 钩子调研——同事 T-008）；`eff_team check` 只对账本机看板/桥，不做分布式/强一致；复犯候选不做语义/embedding；独立评审复验待额度。

## v1.3.1（2026-12-25 00:41）——v1.3 收尾：自用试跑 + `session_digest` 默认筛噪 + 文档收口

自用试跑（T-20261225-006，使用者工作台/真实日志）：`eff_team` list 5 行（M-01..M-05；独立评审=卡住·额度紧）；`eff_time` 2026-12-25 8 任务（wait 3 / span 37 / actions 4 / outcomes 2 / retros 3 / rework 0）；`session_digest` 草稿。

改动（**仅脚本+文档；插件 17 工具 / store.js / index.js 未动**，663+45 测试不变）：
1. `tools/session_digest.mjs`：默认筛掉「空会话 / 无用户消息 / 全失败（有错误且无成功回复）」的会话；新增 `--all`（看全量）、`--exclude id1,id2`（排除指定会话，如归档旧会话）；草稿头注明口径。默认 8 → 5 会话（同事/主 AI/同事/独立评审/同事）。
2. 1.3 设计稿 §5/§7、试跑记录 §十四、README 对应行：补自用试跑结果；独立评审 00:38 的「自动召回注入 / 引用对账 / 复犯候选 / 度量」列为 **1.4 候选·未做**（用户 00:38：先按放宽边界最小实现 = 1.3、自己跑一下 1.3、先把 1.3 做完）。

## v1.3.0（2026-12-25 00:2x）——最小组合：eff_team 协作台账 + eff_time 粗算 + 会话只读草稿

用户 00:09 放开边界 → 先要利弊分析 → 00:15「最小组合，顺便搓 1.3 设计稿」→ 00:18「最小组合，顺便扒独立评审与我的对话」。按最小组合落地：

1. **eff_team（协作台账，工具 16/17）**：`工作台/team.md`（M-01…；成员/会话/现在做/状态/最近活动/卡点等谁/下一步）；`op=list`（默认只读）/`set`/`handoff`/`done`；parseTeam 全表扫描+表头容错（id/编号）+异常 issues→写操作拒写；写后全表读回、失败回滚；账本 `team_set`/`handoff`/`team_done`；`KINDS`、`SCOPES` +team；`ensureWorkbench` 自动建 team.md；`overview.v13.team`；`eff_find` 索引/scope team；`eff_digest` 加「协作（v1.3）」段 + `counts.team` + `teamChanges`。
2. **eff_time（耗时粗算，工具 17/17，只读）**：`{period?, taskId?, limit?}` → 等待分钟/首末分钟/跨天/action/outcome/复盘/返工代理 + `md`；覆盖 T-006/007/008/017/018/023 等（**注意 H-08：无 taskId 的 ledger 行不计入**）。
3. **tools/session_digest.mjs（只读会话草稿）**：只读本机示例区会话日志（cwd 匹配），抽 标题/轮数/用户消息数/工具 top6/错误首行/最后回复前 80 字 → `工作台/inbox-sessions/2026-12-25-session-digest.md`；不写账本/不进插件/不含用户原文；8 个会话。
4. **设计稿**：`文档/项目/效率工具-v1.3-设计稿-20261225.md`（最小组合取舍表：P1 做、P3 只粗算、P2 只读草稿、P4 不做）；独立评审×用户对话导出 `文档/用户/独立评审与用户对话-导出-20261225.md`（423 行/58,403 字；仅本地）。

测试：`_test.mjs` 138、`_test_v11.mjs` 80、`_test_v111.mjs` 93、`_test_v112.mjs` 46、`_test_v12.mjs` 231、**`_test_v13.mjs` 75** = **663**；`_validate.mjs` **45**。修：teamOp 不先 ensureWorkbench（报错零变更）；eff_team 缺省 op=list；测试 baseHash 改内容快照只查旧文件不变。
真跑：T-20261225-003；eff_team set M-01..M-05 + handoff（主 AI→同事 T-017）+ list（5 行/blocked 2）；eff_time 6 行；eff_digest 第 11 次；热重载 set_bundle 关→开 applied。
边界：不做外部服务/付费 API、UI/甘特图、自动入账/认领；md 表读-改-写无锁（H-22：别并发改同一张表）；会话草稿不筛归档/空会话（噪音已知）。

## 未发布 · 2026-12-25 00:09 边界放开（用户拍板）

用户 00:09 引用 README §四「不做」清单并说「**这些边界放开**」：`eff_team`（多 AI 协作台账）、从 DSH 会话自动抓记录、时间追踪/甘特图/多用户、外部服务/付费 API —— 从「不做」改为**二期候选·待设计**（**当前仍未实现**；不改变 v1.2.3 行为/测试）。

边界（先对质再动）：① 会话抓取只读本机 DSH 会话、不偷听外部平台/不读无关私聊，抓取范围与写入位置先确认；② `eff_team` 先定「谁记、记什么、多 AI 节点怎么标识、冲突/重复怎么处理」；③ 时间追踪/甘特图/多用户先定数据从哪来（ledger 时间戳？会话时间？）；④ 外部服务/付费 API 用前须用户明确授权与预算，先说清费用、数据去向、失败/回滚。工作台建 **T-20261225-002**（待设计）；设计稿：`文档/项目/效率工具-二期（放开边界）-设计稿-20261225.md`（待出）。

## v1.2.3（2026-12-25 00:1x）——独立评审独立验收 1.2.2 六项修复

独立评审（msg_my1qurmg）对 1.2.2 独立验收结论：**暂不通过**（本地 630/630 中 1 处、隔离原生 26 调用 15 工具、公开副本 630/630；B 引用存在/B-03 翻史/H-20/第 9 次周报新增 3、修订 1 属实），提 6 项：
1. **信念表完整性（高）**：临时库把表头改 `| 编号 |` 或两行间空一行再加 → 旧信念直接消失；`**test**  x` 读回失败但已改、账零追加 → `parseBeliefs` 表头容错 + 全表扫描 + `issues`；`writeBeliefs` 遇旧表异常拒写；`believe` 写入前校验全部旧行 + `normBeliefField` 同路往返 + **写后全字段读回、失败回滚原文件不记账**。
2. **修订可回放（高）**：旧→新仅 40 字摘要、原因 60 字、`taskId` 恒 null → `belief_added/revised` 账本存完整 `before/after`、完整 `reason`、`taskId`；`history` 返回 `restorable`（旧记录标不可完整还原）。
3. **精确引用（中）**：`E-…-10` 误中 `E-…-100` / 两位以上 E/O 不识别 → lookbehind/lookahead 精确 token 提取、E/O 支持两位以上、C/H/B 整 ID；`suspectSets` 按精确 token + 任务号（B 反查账本 `taskId`）。
4. **召回（中）**：案例 bullet 标签后带括号说明（`- **事**（…）：…`）取不到字段 → `pickBullet` 支持括号；显式召回账本曾记查询原话 30 字 → 改为**不记原话**（只记命中 id/条数；空词不记）；README/注释同步为「只读不改卡；显式调用记 1 条 recall 计数（不含查询原话）；自动 top3 不记」。
5. **周报与测试（中）**：`newH` 按事件计（1 新增+更新+证伪=新 3）→ 按**新增 ID**（各 H 最早事件；多 H 一事件也识别）；`_test_v111` D 段复制使用者工作台还硬编码基线 → 动态基线（`basePartial/baseRefuted/baseUnknown/baseInvalid`）；E-05 追加勘误；README 例子同步。
6. **fixture 脱敏（中）**：`_fixture` 的 examples/ledger/卡片仍有真实工作区名/仓库名/评审名/用户决策；`_pub_eff` 残留扫描漏 `.jsonl` → `_fixture` 13 文件全合成化（`示例区`/`example-plugin`/`评审`/合成 ledger）；`TEXT_EXT` 加 `.jsonl`；示例任务文件名改为 `…示例插件v1.0.2.md`（发布副本仍 1.0.0）。

测试：`_test.mjs` **138/138**、`_test_v11.mjs` **80/80**、`_test_v111.mjs` **93/93**、`_test_v112.mjs` **46/46**、`_test_v12.mjs` **231/231**（C22 5→4 行 + C22b 不记原话 + K 段动态算）、`_validate.mjs` **43/43**（1.2.3/15 工具）——**合计 631**；`_fixture` 私密词 0；使用者工作台未动。
未做/边界：独立评审第 7 轮复验未做（额度紧）；`eff_recall` 仍是词法召回；信念 ≤40；`restorable=false` 的旧账只能看摘要。

## v1.2.2（2026-12-24 23:45）——v1.2 完整版（用户 23:28「你先把 1.2 完整跑出来」「做出来」）

v1.2.0 最小三件（eff_recall/eff_task top3/resume）→ v1.2.1 自审纠错 → v1.2.2 按设计稿做完：
1. **信念 B**：`工作台/beliefs.md`（表；`B-01`…；≤40）+ `eff_believe`（新建/修订；修订必须 reason；validate-before-write+写后读回；依据引用 O/E/C/H 校验 → warnings）；`eff_beliefs`（列表/详情/筛选；basisRefs/修订史/来源）；账 `belief_added`/`belief_revised`；**不自动改信任/信念**。
2. **`eff_verify` suspects**：refuted/partial → 依据含该 E 或任务号的 B、提到该 E/任务的 C/H（只提示，不改）。
3. **`eff_recall` 升级**：加信念 B；打分=**查询词覆盖率**+状态/同任务小加权（有效/活跃 +0.05、已证伪/已替代 −0.15、同任务 +0.15）；阈值 0.12；只读；显式记 `recall` 账；`eff_task` 自动 top3 `log:false` 不记账；案例候选改 `pickBullet`（修 bullet 取不到 bug）。
4. **`eff_digest` 经验与信念**：信念统计/本周期新增 B/修订/待复核/新 H·C；`counts.beliefs` + `beliefChanges`；`beliefAdded` 兜底仅在周期含今天时按日期计（1999 不再误计）。
5. **`overview.v12`**（信念/修订/召回/新增/lastDigest/openNext）、`eff_find` scope `beliefs`、15 工具注册与文档。

测试：`_test_v12.mjs` 重写 **230/230**（含跨进程子进程召回 L 段、beliefs H 段、suspects I 段、digest K 段、G 回归 14 项）；`_test.mjs` 138、`_test_v11.mjs` 80、`_test_v111.mjs` 93、`_test_v112.mjs` 46、`_validate.mjs` 43（version 1.2.2 / 15 工具）→ **合计 630**；`_fixture` 未动；使用者工作台 T-019 走 full 流程 + 回填 B-01..B-03 + 一次修订 + 周报第 9 次；`本仓库` 同步并 push（v1.2.2）。

未做：v1.3（双环/学习层次）、v2.0（接觉觉寺/人格/自学习）；`eff_recall` 无向量/无语义判重；`eff_believe` 依据只校验存在/状态不判真假；suspects 不做语义判断；跨进程测试仅同机新 node 进程（非第二 DSH 会话实测）。

## v1.2.1（2026-12-24 22:37）——自审纠错（用户 22:33「我需要你去纠错1.2版本」）

自审 v1.2（读 `store.js`/`index.js`/测试 + 探针 `_probe_v12.mjs`）找到 **4 个真 bug + 1 个测试假断言**，已修并加回归（G 段 14 项）：

1. **周报排序（`buildResume`）**：`metas.sort()` 字典序 → `第10次` 排到 `第2次..第9次` 前，`lastDigest` 取到第 9 次 → 新增 `digestSortKey`（日期优先 + 「第N次」按数字补零）；跨天取次日。
2. **并列「新在前」（`recallExperience` 排序）**：`y.id < x.id` 字符串比 → 非补零 id 反了（`C-9` 被当比 `C-10` 新）→ 新增 `recallIdRank`（数字部分按数值；O/E = 日期×1e4+序号），同 rank 按 id 升序兜底。
3. **`eff_recall` 真只读**：开头 `ensureWorkbench(wb)` 在缺 `observations`/`expectations` 等子目录时会**建目录**（探针：fixture 无两目录，召回后出现）→ 去掉该调用；`listDir`/`parseHeuristics`/`findTask` 本就容忍缺失。
4. **空词路径形状**：`query` 全为停用词/单字时返回缺 `kinds`/`note2` → 提前写入，与正常路径一致。
5. **测试假断言**：`_test_v12.mjs` F12 原为 `readdirSync(SRC)` 自比较（恒真）→ 改内容级 `snapshotDir(SRC)` 基线对比全程；新增 G 段：G1 干净副本只读（不建目录、账本 8 行）、G2 第10次+跨天、G3 `C-11>C-10>C-9`、G4 空词形状、G5 无关词任务 total=0+note+resume 新在前。

测试：`_test.mjs` 138、`_test_v11.mjs` 80、`_test_v111.mjs` 93、`_test_v112.mjs` 46、`_test_v12.mjs` **94/94**、`_validate.mjs` **41/41**（1.2.1）→ 合计 **492**；`_fixture` 未动、使用者工作台未动（只读）。`package.json`/`_validate.mjs` → 1.2.1；`本仓库` 同步（重建+公开副本测试+commit+push）。无新固定安全规则（仅检索排序/只读实现修正）；独立评审复核未做（不在/无额度）。

## v1.2.0（2026-12-24 20:20）——最小 1.2：经验召回 + 自动 top3 + resume

用户 20:00「先聊天，不开工。先做最基本的 1.2，其他复杂的东西暂时不要动」→「好」：只做三件、不动复杂东西。

1. **`eff_recall`（经验召回，只读）**：`{query? 或 taskId?, limit?}`；在 规则 H / 案例 C / 观察 O / 预期 E 中按中文 2-gram + 拉丁词（停用词去掉）匹配；排序 = 命中词数降序 → 同任务优先 → id 大（新）优先；limit 默认 5、上限 10；返回 `query/source/taskId/limit/total/hits[{kind,id,title,why,file,sameTask,score}]/note`（被截断才有 note；空命中/单字 query 给说明）；**不写账本、不改任何文件**。
2. **`eff_task` 自动附 `recall`**：建卡后按「标题+目标」给 top3 相关经验（只提示）；返回新增 `recall:{hits,total,note}` 字段，旧字段不变（`note` 仍提示六条件等）。
3. **`eff` 总览加 `resume`**：`{open:[{id,title,status,next}]（≤3 个进行中）, lastDigest, note}`——"上次做到哪"；旧 `counts` 形状/数值不变；`tools` 加 `eff_recall`；`flow` 提 `eff_recall`。
4. 注册 **13 个工具**；`_test.mjs`/`_test_v11.mjs` A1 名单 → 13；`_validate.mjs` → 1.2.0 / 13 工具 / 41 项；`package.json` 1.2.0。
5. **未做（用户：暂时不要动）**：信念层（`beliefs.md`/`eff_believe`/`eff_beliefs`/suspects/修订史/置信）、度量 `v11`/`v12`、`eff_digest` 改动、`eff_find` scope 扩展、跨进程（新 Node 进程）召回测试、`本仓库` 同步与 GitHub push。
6. **测试修复（非功能）**：`_test_v111.mjs` D 段原写死「使用者工作台 confirmed=1」，使用者工作台随后增长到 2 → 改为动态基线 `baseConfirmed/basePending/baseExp`（`_test_v111` 93/93）；`package.json` 曾被 PS5 写出 BOM → 去 BOM。

测试：`_test_v12.mjs` **80/80**（新）；`_test.mjs` **138/138**、`_test_v11.mjs` **80/80**、`_test_v111.mjs` **93/93**、`_test_v112.mjs` **46/46**、`_validate.mjs` **41/41**；合计 **478**。`_fixture` 未动；使用者工作台未动（测试只用临时副本）。

边界：词法召回（近义/换说法可能漏）；top3 只是"可能相关"；resume 只列 ≤3 个进行中任务、最近周报只看 `meta/` 文件名；未做任何新固定安全规则；`本仓库` 仍是 v1.1.2（未同步）。

## v1.1.2（2026-12-24 19:09）——独立评审 19:05 第四轮复验 2 项修复

独立评审对 v1.1.1 独立复验：138+80+87+40=345 全过、隔离 DSH 原生管线 221 调用、101 O+101 E 条条读回、99/100/101 核验、checkpoint/标题/CRLF/`$` 字面/重复核验拒绝均过；使用者工作台 5 任务/O-01/O-02/E-01/37 行有效 JSON、无 T-006/E-02 及账。但整版暂缓，提 2 项：

1. **工作台目录解析（高；误写根因）**：`resolveWorkbench` 原按 `[env, config, 默认]` 逐个 `existsSync` 回退——显式 `config.workbench` / `EFF_WORKBENCH` 指向不存在目录时会**静默回退到使用者工作台**（18:53 曾因此误建 T-006/E-02）→ 改为**选定唯一来源**：`EFF_WORKBENCH`（非空白）> `config.workbench` > 默认 `~/Downloads/工作台`；**显式来源无效（不存在/不是目录）直接抛错、不回退**；只有未指定（env 空白/未设且 config 空）才走默认；默认缺失也抛错。测试：`_test_v111`/`_test_v112` 清 env 覆盖并断言解析到 tmp；用模拟 `USERPROFILE`/`HOME` 测默认目录（不碰真实）。
2. **预期卡结构统一（高）**：`eff_expect` 原不拦保留标题，`expect` 里塞 `## 结果验证\n- **判定**：confirmed` 会写出「2 个结果节」的坏卡；`overview` 又把它算成 `confirmed=1` 而 `verify` 拒绝 → ① `createExpectation` 入库前拒绝正文独占一行的 `## 结果验证` / `- **判定**：…`（`action/expect/check/baseline` 都查；行内提到允许）；② `parseExpectation` 增结构状态：`verified`（唯一结果节、唯一判定、状态行=`已核验（verdict）`）/ `pending`（待验证且无判定）/ `malformed`（>1 结果节或 >1 判定）/ `inconsistent`（其余：状态≠判定、已核验无判定等）；③ `overview.v11` 用同一状态统计：`verified` 只计 `verified` 态、`pending` 只计 `pending` 态，其余**单列 `invalidExpectations` + `invalidExamples`（不計成功/不計待验）**；④ `verify` 只接受 `pending` 态，写后校验 `state==='verified'` 且判定一致。

测试：新增 `_test_v112.mjs` **46/46**（R 目录解析 12 项：显式无效报错/env>config/空白 env/文件非目录/模拟默认/默认缺失/工具指向 tmp；S 结构 34 项：保留结构拒绝×5、行内示例允许、伪造坏卡不计 confirmed/pending、双判定、状态≠判定、已核验无判定、修回正常核验成功、守恒）；`_test.mjs` **138/138**、`_test_v11.mjs` **80/80**、`_test_v111.mjs` **93/93**（D 段按新口径：重复结果节→invalid 单列；+ 清 env/解析断言）、`_validate.mjs` **40/40**；`_fixture` 未动、使用者工作台未动（observations 2 / expectations 1 / ledger 37）。

未做/边界：v1.2（长期经验/信念修订/跨会话学习）、v1.3（双环学习）、v2.0（接人格/心理/动机/环境系统）仍未做；独立评审建议修完进入**真实任务试运行**。`overview.v11` 新增 `invalidExpectations/invalidExamples` 字段（旧字段不变；对 18:51 之前读 v11 的脚本是新增键，不破坏）。

## v1.1.1（2026-12-24 18:58）——独立评审 18:51 复验 5 项修复

独立评审对 v1.1.0 独立复验：基础 138/138、静态 40/40、隔离 33 调用通过；但整版暂没过，提 5 项（含 2 项高优先）。逐项修完（只改插件/测试/文档，**没动使用者工作台**；`_fixture` 未动）：

1. **两位以上编号（高）**：`nextRecordId` 原只认两位数字，单日第 100 条起 99→100→100 撞号（覆盖第 100 条、账 101 卡 100、verify 拒 `E-…-100`）→ 改为完整匹配 2 位以上至 `.md`（`(\d+)\.md$`）；新增 `allocateRecord()`（`flag:'wx'` 独占新建，撞号递增重试 ≤50 次），`eff_observe`/`eff_expect` 都走它。
2. **状态字段（高）**：标题「部署｜状态：异常」/「部署 | 状态：异常」仍被误读 → 读/写共用同一套：只认**元数据行**（`- `/`* ` 开头，或行首独立 `状态：…`），不认 `#` 标题与正文里的「…｜状态：」；支持 `│`/`｜`/`|` 三个分隔符；值取本行、去 `\r`；写前读回校验（值≠目标 → 报错且不写盘）。
3. **checkpoint**：`index.js` 对外支持 `checkpoint` 而 `store.js` 只认 action/outcome → `logEvent` 接受 `action|outcome|checkpoint`；文案更新。
4. **预期解析/替换**：`verifyExpectation` 重写 —— 新增 `parseExpectation()`（状态只读元数据行；判定只在「## 结果验证…」节内、行首 `- **判定**：` 才算，正文示例不算）；CRLF 卡可核验并写回 LF；结果节整节按行拼接替换（不经 `String.replace`，`$&`/`$'` 字面不展开）；重复结果节/已核验/写后校验不过 → 报错且零变更；`overview` 用同一解析器统计。原 bug：正文含「示例: - **判定**：confirmed」未核验即计 confirmed；CRLF 卡重复结果节、占位还在；`｜` 卡报成功但状态仍待验证；actual 字面 `$&` 被展开。
5. **测试 J4**：`_test_v11.mjs` 原假定使用者工作台无 `observations/expectations`（v1.1 试跑后已有）→ 改前后快照对比（`J4a/J4b`）。

结果：`_test.mjs` **138/138**（本地×2、TZ=UTC、TZ=LA 都过）；`_test_v11.mjs` **80/80**；新增 `_test_v111.mjs` **87/87**（A 编号 27、B 标题/分隔 14、C checkpoint 4、D 解析/替换 38、E 使用者工作台 3；含 101 条压力）；`_validate.mjs` **40/40**；`_fixture` 未动、使用者工作台未动（observations 2 / expectations 1 / ledger 37）。**仍未做 v1.2**（独立评审建议：先保记录不丢、事实不误判、验证不被伪造/覆盖）。

## v1.1.0（2026-12-24 18:40）——环境观察 · 事实与假设区分 · 行动预期 · 结果验证

按用户 12-24 傍晚的路线图先做 **v1.1**（不碰 v1.2/v1.3/v2.0）；独立评审额度用完，本轮无独立复核（测试与文档自证）。

- 新增 `eff_observe`（环境观察 + 事实/假设/推断分开记）：`kind: fact|assumption|inference`；假设/推断必须写 `howKnow`（怎么验证、或什么情况会推翻它）；`source/evidence/confidence`；自动 `O-YYYYMMDD-NN` → `工作台/observations/O-….md`；ledger `observation`。
- 新增 `eff_expect`（行动前写预期）：`taskId/action/expect/check/baseline`；自动 `E-YYYYMMDD-NN` → `工作台/expectations/E-….md`（状态=待验证）；ledger `expectation`。
- 新增 `eff_verify`（行动后验证结果）：`id/actual/verdict: confirmed|partial|refuted|unknown/evidence/note`；写回 E 卡（状态行 → 已核验（verdict）；结果验证节）；**不重复核验**；ledger `verification`；不一致/未知时提示"回头看假设"，不硬圆。
- 更新：`overview` 增顶层 `v11` 字段（不破坏旧 `counts` 形状）：observations/assumptions/expectations/pendingExpectations/verified；`tools` 增 3 项；`flow`/`boundary` 更新（事实/假设/推断分开、预期先写再干、不硬圆）；`eff_find` scope 增 `observations`/`expectations`、**非法 scope 改为报错**；`eff_log` kind 增 `checkpoint`；`KINDS`/`SUBDIRS`/`SCOPES` 扩展。
- 测试：`_test.mjs` **138/138**（A1 改 12 工具）；新增 `_test_v11.mjs` **79/79**（注册/初始 v11/observe 负例+正例/expect 负例+正例/verify 负例+正例（含重复核验零变更）/总览统计/检索（新 scope + 非法 scope）/digest 兼容/使用者工作台未动）；`_validate.mjs` **40/40**（12 工具 + version 1.1.0）。
- 未改：`_fixture/`（保持 v1.0 基线，v1.1 测试用临时副本）；未做：v1.2（长期经验记忆/信念修订/跨会话学习）、v1.3、v2.0。

## v1.0.0（2026-12-24）

把《效率工具 v0.2 设计稿》落地为 DSH 插件（`@local/dsh-eff`）：9 个 `eff_*` 工具读写 `工作台/`。

- 新增 `eff`（总览）、`eff_task`（任务卡：目标+约束+资源+预算+验收+六条件+下一步；自动 T-YYYYMMDD-NNN；缺六条件时提示）、`eff_brief`（设计卡：情境→问题→≥2 假设→推荐→约束→透镜→验收→清单→预算→回滚；不覆盖）、`eff_log`（action/outcome → ledger.jsonl 追加）、`eff_retro`（预期vs实际→归因→I/II/III→反例必填→证据→检查点；可带 status 更新任务卡）、`eff_case`（C-NNN 案例卡）、`eff_heuristic`（H-NN 规则：list/add/update/falsify；已证伪保留反例）、`eff_digest`（周报：第 N 次不覆盖；自动统计）、`eff_find`（索引/逐行检索；scope/limit）。
- 存储层 `lib/store.js`：本地时间带 +08:00、自动编号、ledger append-only、heuristics.md 表解析/回写（待验/已证伪加粗）、md 渲染（任务/设计/复盘/案例）、状态校验（非法状态在写盘前报错）、错误信息说人话+给下一步。
- 元数据：`cordis.patch.yml`（`- insert: - id: eff / name: '@local/dsh-eff' / config: {workbench: '~/dsh-eff/workbench'}`）、`package.json`（dsh.bundle.patch）、`locale/zh.json|en.json`、`icon.svg`。
- 测试：`_test.mjs` 100 项全过（9 工具正/负路径、错误路径零变更、自动编号、重复卡不覆盖、反例必填、heuristics 增/改/证伪、周报第 N 次、eff_find scope/limit/索引、ledger 只追加、原 T-001 与全部原文件未动）；`_validate.mjs` 检查元数据/连接点/工作台存在性/9 工具注册。
- 边界：只动工作台；不删、不编、不覆盖旧卡、不自动升级；`eff_team` 与"会话自动提取"未做（二期）。
- 接线（本机 profile）：`dependencies` `@local/dsh-eff` → link；`dsh.profile.bundles` 追加；`node_modules/@local/dsh-eff` Junction；profile `cordis.patch.yml` 末尾 `- id: eff / disabled: false`；备份在 `备份/profile-eff-20261224/`。**本机实测未重启 DSH 即生效**（`plugin_manager list_bundles` enabled=true，工具表出现 9 个 `eff_*`；若别的环境没热加载则重启）。
- 真事务试跑（2026-12-24 13:38，使用者工作台 T-20261224-002）：`eff`→`eff_task`→`eff_brief`→`eff_log`×2→`eff_retro`(完成)→`eff_case`→`eff_heuristic add`→`eff_digest`→`eff_find` 全通；工作台新增 T-002 卡/设计卡/复盘卡/C-002/H-11/第 2 次周报 + ledger 7 条追加；T-001 等原卡未动。记录：`CHANGELOG.md`。

## v1.0.1（2026-12-24 13:50）——独立评审独立验收后的修订

独立评审只读复核（13:45）用独立 DSH 原生管线跑了 40 次调用，提了 5 个问题；逐项修（只改代码/测试/文档，不碰使用者工作台）：

- **`eff_find` 返回带 `note: undefined`** → DSH output 校验报 "value is not lossless JSON"（total ≤ matches 时必现；limit 截断时反而正常）。改为只有被截断时才加 `note` 字段；`_test` 加无损 JSON 往返断言（L1）。
- **手改状态行**：`updateTaskStatus` 原来只认 `**状态**：`，手改成 `状态：…` 就更新失败；且 `createRetro` 先写复盘卡+ledger 再改状态 → 失败留脏账、重试被"已存在"拒。改为：状态行同时认 `**状态**：`/`状态：`（含 `｜状态：`）；`createRetro` 先算好状态新文本（失败零变更）→ 成功才一起落盘（L2/L3）。
- **heuristics 反例/规则**：`parseHeuristics` 原来 `split('|')`，不认 `cell()` 的 `\|` 转义 → 规则含 `A | B` 会错列；`update` 写 `counterexample` 是覆盖（应追加），ledger 也没记原反例。改为：按未转义 `|` 切行；反例/备注追加保留旧值；ledger summary 注明"原反例保留"；`falsify` 继续追加（L4）。
- **`_test.mjs` 不可重复**：原来复制真实 `工作台/` 并硬编码 T-20261224-002/003/004 → 复跑必坏（使用者工作台已有 T-002）。改为用固定基线 `dsh-eff/_fixture/`（13 文件，无 T-002）+ 动态任务号；连跑两遍同结果；不碰使用者工作台（L6）。
- **`eff_digest` 的 `period` 只是标签**：计数是工作台累计却被当"新增"（`period='1999'` 仍把今天任务算进去）。改为：`counts`=累计（明说"累计，工作台现状"）；新增 `newInPeriod`（按周期内文件日期算）+ `periodRange`；`period` 给日期/年份才算新增、识别不出则 `null` 并在周报里注明；周报文本加"本周期新增"行（L5）。

测试：`_test.mjs` **127 passed, 0 failed**（A–K 原 100 项 + 新 L 段 27 项；连跑两遍一致）；`_validate.mjs` 36→**37 passed**；`_fixture` 隔离；使用者工作台未动。原生 DSH 复验（热重载 13:50 后）：`eff_find query=H-11` 7 命中无 note、无损；`eff_find query=任务 limit=2` 19 命中带 note —— 原来的 400 错误不再出现。

## v1.0.2（2026-12-24 14:40）——独立评审第三轮验收后的修订

独立评审 13:55 第三轮独立验收（独立 DSH 原生管线 22 调用 + 真实 `eff_find` 零/全/截断 + 跨天模拟）提了 3 项，逐项修：

- **状态字段匹配器（高优先，`lib/store.js`）**：原写侧正则里的 `\s*` 会跨行——把「｜**状态**：进行中」改成「｜状态：」（空值）后 `eff_retro(status=完成)` 会把下一行目标整行替换成「完成」；原读侧无锚点，标题「部署状态：异常」被误读为状态「异常」；独立行「状态：进行中」读得到、写报找不到（缺 `m`）。改为**读/写共用** `STATUS_FIELD_RE = /(^|[|｜])([ \t]*(?:[-*][ \t]*)?(?:\*\*)?状态(?:\*\*)?[ \t]*[：:][ \t]*)([^\n｜|]*)/m`：只认行首或 `｜`/`|` 之后的「状态：…」，只用水平空白、不跨行；空值就地填本行；写不碰标题/下一行。
- **`_test.mjs` 日期依赖**：`DAY` 原取 fixture 旧卡（20261224），跨天跑必挂（C5/C12 期望错）。改为按「今天」动态取 `DAY`/`DAY_ISO`；任务起号按当天已有编号算（`nextNo`）；周期参数动态传；测试开头 `delete process.env.EFF_WORKBENCH`；E7 时间戳断言放宽为时区偏移正则。实测本地×2、TZ=UTC（模拟 12-25）、TZ=America/Los_Angeles（模拟 12-23）全过。
- **`eff_digest` 周期筛选**：1999 的 `newInPeriod` 已全 0，但「这周真事」仍列今天的任务；改任务文件 mtime 到 1999 会让"新增"0→1。改为：「这周真事」默认只列**本周期有改动**的任务（按文件日期），周期识别不出就不列；「任务新增」改按 **ledger 的 `task_created`** 事件计（改 mtime 不算新增）；周报文本注明口径。

测试：`_test.mjs` **138 passed / 0 failed**（原 127 + L7 段 11 项：标题不误读/空值只填本行/目标原字节保留/独立行状态/1999 不列今天任务/今天列出/新增按 ledger/mtime 改动不改新增）；`_validate.mjs` **37 passed**；`_fixture` 未动；使用者工作台未动。
