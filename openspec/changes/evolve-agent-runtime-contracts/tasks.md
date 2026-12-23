# Tasks

## 预期采用与设计定稿（本阶段）

- [x] 核查 `packages/agent`、`@earendil-works/pi-durable@1.7.0-pakka.1`、`@earendil-works/pi-ai`、`scripts/check-boundaries.mjs`、在途工作树 `pakka-profile-migration` 与下游 `@pakka/dynamite` 投影接缝源码，锁定故障域、按 profile 归属的结构化批准边界、请求级前缀槽、`tool_search` 轮末事务与 `createCodemodeExtension` 装配事实。
- [x] 按 `state-evo` 规范更新 `docs/state/runtime.md`、`docs/state/execution-environment.md`、`docs/state/conversation-observation.md` 与 `docs/OVERVIEW.md`，并在 `docs/reference/RUNTIME-API.md` 清晰区分现行 `0.7.0` 接口与已采用演进目标。
- [x] 建立 `openspec/changes/evolve-agent-runtime-contracts/`（`proposal.md`、`design.md`、`specs/conversation-runtime/spec.md`、`tasks.md`）、`docs/changes/agent-runtime-evolution.md` 与本地 `docs/.temp/active-plan.md`，隔离活前提与未决候选。
- [x] 通过 `openspec validate evolve-agent-runtime-contracts --strict`、文档本地链接核对与 `git diff --check`。
- [x] 完成 `AgentRouter/gpt-6.2-astra:xhigh` `reviewer` subagent 基线规范签核与显式刷新原语签核（Pass，基线签核 Run `217a831d-5952-497b-ad9f-ca55c5b0a00b`；显式刷新与单槽单飞签核 Run `e63ba155-e1e6-46cf-b849-232e86cebb7b`）。
- [x] 完成 `AgentRouter/gpt-6.2-astra:xhigh` `reviewer` subagent 对移除 65536 硬上限与清理过度 `fail-closed` 增量的最终签核（Pass，项 2–7 签核 Run `8123ff1d-4112-4107-92e3-c5ea74f12908`，项 1 补全 `pocket-workspace.ts:1210` 后最终签核 Run `28eb5805-411a-4101-b245-ee5beb16bc6b`）。

## 分批实施与门禁计划（Batch 1–4，独立工作分支 → `dev` PR）

### Batch 1 — 包内无句柄模块拆解、新增导入门禁与故障域止血（#39.4a + #38.1 + #38.2）

- [x] 在保持 `packages/agent` 唯一根导出 `"."` 与公开类型签名零破坏的前提下，将纯计算、冻结 DTO 校验、批准描述规范化、执行错误分级与投影辅助函数拆入 `packages/agent/src/internal/`，并在 `scripts/check-boundaries.mjs` **新增静态路径门禁**：除 `packages/agent/src/durable-adapter.ts` 外禁止任何对 `@earendil-works/pi-durable` 的运行时值导入或动态导入（仅允许显式白名单只读 `import type`）。
- [x] 移除 `RuntimeContextSource` 的 65536 字符共享硬上限（`durable-adapter.ts:4360`）、Catalog 投递/原请求查询（`:6917, :6206`）、协议层 `submit`（`packages/protocol/src/pocket.ts:1356–1364`）以及 WebUI 原请求查询 `inputReceipt`（`apps/server/src/pocket-workspace.ts:1210`）的单条 65536 字符硬上限（保留 MAS `inform` 自身预算与富工具 `tool-output-limits-v1` 默认表）；修复 `beforeRequest` 中 `RuntimeContextSource` 渲染异常、非法返回与前置 `check()` 拒绝的错误处理：在 `#reserveAttempt("primary")` 之前以零预留、零 HTTP 的 `{ block: reason }` 结算；预留提交后（含 `onPayload`）的 `check()` 拒绝保留已提交 1 次预留并阻止 HTTP，`Host` 均保持 `ready`。
- [x] 收敛早期过度 `fail-closed` 触发点：未转交持久化的 `prompt`/`steer`/`followUp`/`branch` 前置失败（含显式检查 `#prepareModels()` 不可用与分支前置校验）按原请求身份结算且不连坐 `#failSession`（生命周期切换不强置 `ready`）；`#refreshCacheOnce` 仅降级已分类瞬态只读错误（绝不吞掉 `:7361–7365, :7386–7393` 日志完整性失败且过期缓存禁派发）；全局 `onReport` 按结构化 `Report.kind` 与可验证单会话归属白名单隔离（`storage_failed`、缺省归属字段的 `extension_error`、`listener_error` 与未分类扩展故障维持 `#failSession`）；`faulted`/`orphaned` 终态按任务/调用/回执核对且不覆盖已确认提交/答案（`busy` 由实际 run 决定，纳入 `:8083–8099` `unknown` 分支）；仅在具备逐次 HTTP 重发前授权、取消与独立预算预留门禁的传输组合中启用有界流式瞬态重试（无法逐次门禁的 provider 保持 `maxRetries: 0`，保持 generation retry 与 `compaction.enabled` 关闭及禁止重放 `"unsafe"` 工具）；策略协议损坏、未知持久提交与未确认变更性副作用维持失败关闭。
- [x] 在本地执行环境与 `boundExecutionAccess` 落地双维错误收敛：纯只读方法失败、由驱动显式附带 `effectState: "none"` 的单步前置拒绝，以及在子进程退出与输出 spill 已完整结算后由适配层捕获的调用方 `callback_error` 返回 `ok: false` 结构化封套；多步建父目录后写入、已打开写入中途失败、无 `effectState: "none"` 证明的变更错误、未结算 `callback_error` 及 `cleanup` 失联维持 `Host.markFailed`。
- [x] 接入 **Fault-Domain Confinement Probe** 回归（覆盖超 65536 上下文源与产品端 `submit → input.lookup`（经 `pocket-workspace.ts:1210`）/Catalog 长文本投递按原身份查回、预留前后拒绝、未转交提交/排队/分支前置失败不连坐与日志完整性失败不吞错、`onReport` 白名单隔离 vs 无归属/未分类故障关闭 Session、`faulted`/`orphaned` 子工具终态与 `unknown` 分支、逐次门禁流式重试含 429 后撤权/预算仅剩 1 零第 2 次 HTTP 反例，以及执行双维收敛），更新 `scripts/test-selection.mjs` 分类，通过 `npm run check`、`scripts/check-boundaries.mjs`、受影响回归与 `npm run smoke:package`。

### Batch 2 — 按 Profile 归属的结构化批准重开演进、富工具契约与调用归因（#38.3 + #39.1 + #39.2）

- [x] **重构**并合流 `pakka-profile-migration` 的 `migrateRuntimeProfiles`（预览阶段改为真正零写入只读打开核对，对旧单哈希库显式呈现 `旧哈希已知 / 旧结构化值不可证明 -> 拟批准值` 差异绑定 `confirmDigest`，并按迁移后的批准模型集合核对全部已存 Conversation 的实际模型选择——若删除未引用 profile 会移除任一已存 Conversation 当前所选模型的最后一个批准来源，预览须列出须先重选模型的受影响成员并阻止确认；确认阶段在独占权下复验快照、模型可重绑性与未完成工作门禁后原子提交）；将 `RuntimeDoc` 演进为先于 `pi-durable` 恢复写入执行只读核验、覆盖**全部继续保留的已登记 profile** 的 `ProfileApprovalDescriptor` 与 `declarationDigest`；落地逐项可证明的旧 managed 库升级判据（须具显式 `@cwdRoots`、无非空 `inference.configured.policies`、旧哈希匹配且新权限取旧默认值）、旧单 Host 独立判据（`provenance.json` 匹配时允许旧版既有字段（含当次 bootstrap 传入的 `inference.configured.policies`）按当次 bootstrap 新授权重开且绝不写入历史批准，`provenance.json` 不匹配或启用新版扩展权限时拒绝）与禁止迁移边界（`provenance.json`、单 Host、删除 `default`/在用 profile）。
- [x] 一次性升级 `HostOptions["tools"]`、`AgentFacetDefinition["tools"]` 与包内 `#registeredTool`：支持 `replay?: "safe" | "unsafe"`（默认 `"unsafe"`）、发布并执行版本化四维默认限额表 `tool-output-limits-v1`（含独立可触发的正文 65536 UTF-16 与 131072 UTF-8 字节上限，精确验收各维度恰好上限通过与超 1 单位拒绝）、多模态内容块、`structuredOutputSchema` / `structuredOutput`、`details`、`isError`、`deferred`、`callers`，保持 `Promise<string>` 向后兼容。
- [x] 实现基于调用期 `WeakMap<ToolInvocationScope, FrozenToolInvocation>` 的 `invocationFor(scope)`，校验多会话并发调用同一 `AgentFacet` 的精确 `ConversationRef` / `callId` 归因与返回后立即失效。
- [x] 接入 **Schema Evolution Reopen Probe**（含零恢复写入前拒绝、未引用保留 profile 的 `powershellPrograms` 变更拒绝、旧 managed 不可证明项拒绝、旧单 Host 当次 bootstrap 传入 `inference.configured.policies` 的正例与越权新版能力负例对照、以及重构后只读预览列出受影响成员并阻止破坏模型可重绑性的删除检查）与工具重放/归因回归，更新 `scripts/test-selection.mjs`，通过 `npm run check`、核心/重开回归与 `npm run smoke:package`。

### Batch 3 — 宿主发布权下的会话级 `opt-in` `AgentFacet`、轮末事务防 ABA 与扩展层封闭 `codemode`（#37）

- [x] 扩展 `AgentFacetDefinition` 支持 `defaultAdmission?: "enabled" | "opt-in"`（默认 `"enabled"`）、`namespace` 及有界延迟工具容量，并保持宿主全局 `setEnabled` 发布权为前置条件；默认产品组合仅将宿主已发布且 `"enabled"` 的 facet 纳入初始激活集。
- [x] 新增经当前授权与原请求身份受控、保持 `ConversationRef.incarnation` 稳定且推进 `facetAdmissionEpoch` 的会话级 `opt-in` facet 增量准入操作：单事务更新 `ComposedProfileDoc` 与 `AgentDoc`，保留其他活跃扩展的 `AgentDoc.modelTools.add`，剔除停用 facet 的已检索工具，并在**实际写入 `addTools` 的同一原子事务**中联合执行会话级 `facetAdmissionEpoch`、会话准入状态与搜索捕获的宿主 `AgentFacet` 发布代次（`generation`）双层 CAS（不透传无条件原生 `control: { addTools }`），拦截“搜索已返回、轮末尚未提交”窗口内的会话级停用再启用与宿主全局 `setEnabled(false) -> setEnabled(true)` 双层 ABA 迟到装配；忙碌态准入合并至下一轮 generation `prepare` 同步为最终有效声明集合。
- [x] 在 `packages/agent/package.json` 声明 `@earendil-works/pi-codemode@1.7.0` 生产依赖，通过 `createCodemodeExtension({ sandbox, models: false })` 装配封闭模型工具面的 `codemode`（实际注册表零 `pi.codemode.models.*` 工具），绑定当前批准执行环境的临时写权限控制长输出/图像落盘（只读 profile 禁止落盘），保证内嵌工具调用经父 invocation 与 `"tools"` caller 双重实时重验，在 `Runtime.close()` 确定性等待 Worker 退出回收，并验证 `CodemodeJournalDoc` 崩溃恢复。
- [x] 接入 **Codemode Closed-Inference & Smoke Probe**（含注册表零模型工具断言、只读 profile 零落盘，以及搜索返回后/轮末提交前会话级与宿主全局双层 ABA 回归），通过 `npm run check`、`scripts/check-boundaries.mjs --require-dist` 与仓库外 `npm run smoke:package`。

### Batch 4 — 请求级前缀上下文槽、公共区间投影对齐与只读增量观察流（#39.3 + #39.4b）

- [x] 为 `RuntimeContextSource` 增加 `placement?: "durable-prefix" | "ephemeral-tail"`（默认 `"ephemeral-tail"`）与 `refresh?: "per-request" | "explicit"`（默认 `"per-request"`），向 `ContextFrame` 公开只读 `contextSlots`（含 `placement`、`refresh`、UTF-16 code units 长度与内容指纹），并实现受控 `refreshContextSources(ref, options)`（省略 `sourceIds` 默认全部已批准 `explicit` 来源、拒绝未知或 `per-request` 来源、不换 `incarnation`、支持空闲/工具执行期间触发、区分缺省与空数组的 `skillsKey`、落地单槽单飞状态机 `empty | filling(epoch, fillId) | ready(epoch, fillId, snapshot)` 与 `(epoch, fillId)` 独占发布/清除所有权（覆盖跨代普通渲染迟到写回与预热未决期间同代普通请求交错单飞复用，失败不删改 `ready` 或其他 `epoch`/`fillId` 槽位）、区分懒刷新重渲染与 `eager: true` 预热复用且等待后重验调用权与工具 scope、跨轮 `check()` 与单次 `render` `AbortSignal` 解耦）；通过请求级前导合并在 `beforeRequest` 与 `onPayload` 边界落地 `durable-prefix` 宿主前缀分区与撤权/换目录/`text: null` 即时完整移除（不写入 `EntryArchive`，覆盖两种 provider 模式）；将 `apps/webui/src/product-runtime.ts` 与 `product-resources.ts` 的 `localResources` 迁入 `durable-prefix` + `refresh: "explicit"`（保留 `:53-58` 的 `render` I/O 取消检查，解除 `:89` 返回 `check` 对单次 `signal` 的捕获）并同步更新 `docs/reference/RUNTIME-API.md`。
- [x] 修正 `ContextFrame.projection`、无投影器路径、`packages/agent/src/strategy-projection.ts` 与 `strategy-control.ts`（含 `SourceJob` 校验），遵守 `pi-durable` 原生公开上下文规则（`leadWithSystem`、`edit` 与 `pi.reset`），落地统一区间契约（`sourceEntryIds` / `SourceJob.targetEntryIds` 仅列明非系统对话条目，宿主自动跨过并原序保留未编辑中途增量 `pi.system`，拒绝跨越经编辑系统条目、`host-summary` 与 `pi.reset`），同步更新 `docs/reference/STRATEGY-API.md`。
- [x] 配合 #16 共享宿主真实消费路径，落地绑定精确 `ConversationRef`、每次投递同步 read 权限核验与主动撤权/取消信号的有界缓冲隔离只读增量观察流（慢消费者不阻塞执行，空闲态撤权即时清缓冲注销，溢流发送携带进程内 `observationRevision` 的 `resyncRequired` 重同步通知），并修复观察快照与历史预览分页（`durable-adapter.ts:4964, 5098, 5113` 及 `entry-preview.ts:136` 节点预算）在遇到单条超大记录或大参数工具卡时降级为可放进整页预算并可向前翻页的显式截断最小有界预览（仅已发布持久字段附固定原文引用、live/源端丢弃字段标为仅预览且不伪造引用），不再抛出 `MutationDenied` 或节点预算错误阻断界面。
- [x] 接入 **Prefix Stability Probe** 与 **Projection × System-Delta & Leading-Baseline Probe**，完成跨仓 `@pakka/dynamite` 投影联调、`test:release` 与 `smoke:package`。检查范围、Windows 平台限制和全仓格式差异见 [Batch 4 验证记录](../../../docs/verification/AGENT-RUNTIME-BATCH4.md)。

`request-projection`、`native-models` 与 `codemode-and-facet-admission` 留在 core，分别覆盖投影区间与刷新竞态、两种 provider 的实际载荷、嵌套工具进度与消费者隔离。真实 Pi、SQLite 和 HTTP 路径均按 heavy 串行运行。在线与离线大记录分页、产品资源与 SSE 走相应 affected 和完整 release；外部安装消费走 `smoke:package`。

### 合入后的测试精简

- [x] 复用同一条真实请求链验证 `tool_search` 披露、工具调用和刷新生效。将观察流的慢读、撤权、取消与最终文本断言并入 codemode 嵌套调用，核对父子调用身份。
- [x] 保留 `runtime-safety` 的真实 SQLite 写锁竞争。让 `runtime-records` 在插入时触发失败，重开后核对记录和回执均未写入。单源与多源各保留一条超过旧上限的全文检查。工具输出仍逐维检查边界值和越界值。见[测试精简验证](../../../docs/verification/RUNTIME-TEST-DEDUP.md)。

### 工具后主请求结算边界 · 2026-12-22

- [x] `post-tool-settlement` 覆盖同次投影修正或拒绝、预留后来源失效、凭据失败与收包后断线，对照原 Catalog 投递、重开后并发同身份提交、授权回读的完整工具原文、预留和实际 HTTP。复用真实 Pi / SQLite / HTTP fixture，按 heavy 串行纳入 affected runtime 与 release；现有 core 保留投影与模型路径，新增组合不进入 core，沿用现有选择规则。独立 Harness 的续行、异常退出及 Pocket 回执对照仅作专项验证。
- [x] Windows、Node 24.15.0、npm 11.12.1，`ce56fd5` 加测试候选：build、check、11 个文件 58 项回归和两个测试文件格式通过。另在该基线与 `17b6a8b` 各复跑 38 组本机探针；同身份投递保留原结算，跨暂停续行资格仍未提供。未改变公共接口、产品归档或 Durable；未做全量发布验证。本地证据包 `B-host-continuation-20261222.zip`（172379 B），SHA-256 `6ecfa7b889471d01047b4068d0ca3bd3476fa453ef9ca14c06f1523958ac4cb7`。

### 已配置辅助推理来源 · 2026-12-22

- [x] 区分原生目录的等值对象与同 key 换源。在扩展接纳、SourceJob、单发与连续路径绑定来源；联动全量刷新、按 Provider 刷新与凭据生命周期。明确本地拒绝的失败回执与恢复边界。见 [D9](design.md) 与 [Strategy API](../../../docs/reference/STRATEGY-API.md#persistence-inference-and-limits)。
- [x] 复用扩展双宿主竞争与真实 Pi / SQLite / HTTP fixture；新增组合保持 heavy，纳入 affected runtime、history、webui 和 release。核心测试沿用既有选择，产品扩展实包装配与双地址收包作为专项核对。
- [x] 自查（Rein-runtime）：Windows、Node 24.15.0、npm 11.12.1，基线 `ce56fd5`，运行时代码树 `91207061`，含测试树 `7243eacc`。build / check、39 个文件 250/250、OpenSpec strict 通过；相对基线无新增 Prettier 差异，3 个文件仍有历史差异。使用独立的 Dynamite 实包和本机 HTTP 跑 Pocket 14/14：同源请求每次 1 包；接纳后换地址、原值刷新、切回、登出两端 0 包；本地拒绝后显式恢复未重送。早期候选曾在 job 前换源、未结算计划恢复及拒绝分类上失败，均已复跑。未做全量发布验证。证据包 `B-inference-guard-20261222.zip`（232837 B），SHA-256 `05bd085cd112f5769bb831f1b027f26da6c6a5b4f32a9624383ba0e5cad4bdfc`。

### 主请求与原工作停点 · 2026-12-22

- [x] 增加同请求 preview、最终载荷与版本核对、可信路由策略、采用索引及明确联合拒绝后的单次缩输出。
- [x] 将每次主尝试与原输入、纠偏、工具组及续行身份关联，分开工作查询、冷历史装载与原生 continue，保护当前引用和原停点，保留旧回执。见 [D10](design.md)。
- [x] `primary-request` 用真实 Pi / SQLite / 本地 HTTP 区分预演与发送、容量与不明拒绝、原路由与换路、授权与采纳；冷重开、队列和多主体竞争保留领域交界断言。归 heavy，纳入 affected runtime / history / webui 与 release；现有 core 继续覆盖调度、权限和原生投影。双协议实包回读另作专项。
- [x] Windows，Node 24.15.0，npm 11.12.1，Pi 1.7.0，Durable 1.7.0-pakka.1。B5 联合候选 tree `3bfc4d596c4175d0ab8f6a98ef09a87d8958b810`（含本机路由装配，交付记录另记）：pack:agent（含 build）、check、两项 OpenSpec strict、变更源码格式均通过。19 文件 155/155；含目录失效后保留已完成工具组、恢复后原结果一次续行的回归。B4 扩大到 104 文件时内存保护中止，已完成 10 文件 36 项，无全量或发行验证结论。
- [x] B5 降级自查：真实 Pi 与本机 HTTP，临时 Dynamite A4 双协议 8/8；自动整理关闭、11 次工具、输入上限 8,000 时各 3 次裁切，无上限 0 次；放不下时重开调整后仅一人续行。子进程退出或关闭 4/4，预留后发送前、收包后和关闭在途分别保留 preparing、possible-send 和 unknown，工具各一次，重开无重发。未使用外部模型或变更固定安装。完整本地证据 `B-primary-runtime-B5-20261222.zip`（505064 B），SHA-256 `1664cd1a6a4caa247a4b1412f57db54f73bb53f4268234fcea8e533dbf3a8a9e`。
- [x] 回审 · B7（tree `b2b190765d552e90032b33e0fe07221c94229c00`，环境同 B5）。修正工具后凭据未就绪却误判停点过期；保留此前不同路由的容量拒绝。B 线降级自查：修复后仅新增一次请求，原工具执行一次；改历史、部分输出、失联、缩输出前的原路由及旧记录缺准备证据均不盲续。定向 20 文件 171/171；旧 B5 存储 3/3、真子进程 4/4、双协议 A4 临时实包 8/8；pack:agent、check、本项 OpenSpec strict、变更源码格式通过。完整本地证据 `B-primary-runtime-B7-20261222.zip`（182835 B），SHA-256 `25ad69a7985a5abd56dba962f49a978f9f215943fc89f0fbba714cc39fce9609`。

交付状态区分：每批在独立工作分支完成后向 `dev` 提 PR（附 Intent / Mechanism / Verification），未经明确授权不直接向 `dev` 批量集成或向 `main` 发起发布 PR，亦不在产品验收完成前归档本 OpenSpec change。
