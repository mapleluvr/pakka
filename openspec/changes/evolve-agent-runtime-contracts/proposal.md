# 可演进对象能力 Agent Runtime 契约

## Why

用户在围绕 `pakka` issue #37、#38、#39 的架构讨论中明确采纳两项核心判断，并要求将其整合为 `state-evo` 规范体系：

1. **从全量静态锁死演进为受架构适应度函数守护的可演进能力运行时**：收窄经证明零副作用的前置请求拒绝、纯只读执行操作错误与进程/spill 结算后观察回调异常的 `Host.markFailed` 熔断域；以按 profile 归属的结构化 `ProfileApprovalDescriptor` 在任何恢复写入前分离安全批准边界与兼容声明演进；支持在宿主全局发布权与 profile 天花板内保持 `ConversationRef.incarnation` 稳定且在轮末写入事务执行 `facetAdmissionEpoch` CAS 的会话级 `opt-in` `AgentFacet` 准入、渐进工具检索（`tool_search`）、经扩展层关闭模型面（`createCodemodeExtension({ sandbox, models: false })`）且受控落盘的 `codemode` 沙箱、四维上限富工具契约与调用归因（`invocationFor(scope)`），以及面向共享宿主的只读增量观察流。
2. **持久轨迹单调追加与下游分纪元请求投影分层**：严格 `Append-Only` 仅约束宿主的持久真相层（`EntryArchive`），发往模型的请求上下文保留为持有 `real_context.write` 的下游策略（如 `@pakka/dynamite`）自主编排的分纪元请求投影，避免为迎合 `Prefix KV-Cache` 将请求视图锁死为只增不减而丧失上下文压缩与降噪能力。

### 既有约定与维持边界

- **`provide-as-is` 单向依赖**：`@pakka/agent` 提供请求级确定性前缀/尾部上下文槽位、通用显式刷新原语（`refresh?: "per-request" | "explicit"` 与受控 `refreshContextSources`）、投影帧槽位度量、遵守原生编辑/重置语义的前导基线 `pi.system` 排序保持与未编辑增量 `pi.system` 跨段摘要放行原语；何时维持纪元内追加稳态、何时经 Slash Command / `deferred` 工具 / 投影纪元切换触发刷新或翻转投影纪元归下游自主决策，`@pakka/agent` 不反向依赖 `@pakka/dynamite` 或具体资源加载器。
- **封装与导出边界**：`@pakka/agent` 保持原包名并仅暴露根导出 `"."`（冻结 DTO 与身份绑定命令闭包）；原生 Pi 可变存储与执行句柄封闭在 `packages/agent/src/durable-adapter.ts`，`packages/agent/src/internal/*` 仅承载无原生句柄的纯计算、冻结 DTO 校验与投影辅助模块，并将在 Batch 1 中通过 `scripts/check-boundaries.mjs` 新增针对 `@earendil-works/pi-durable` 运行时值导入的静态路径门禁。
- **路径身份与维护安全**：Windows 上 `@cwdRoots` 与 `provenance.json` 继续保留非 native `fs.realpathSync` 持久身份，目录选择继续使用启动时固定的 native canonical roots；重开校验先于一切数据库恢复写入，重开、备份、恢复与离线迁移路径零模型、零工具、零后台任务执行；未知持久化或未知变更性外部副作用保持失败关闭。

### 代码基线与现场观察

评估基线为 `origin/dev` `c3775e27da59c327011a4c65a8a75487c4279225`（捆绑 `@earendil-works/pi-durable@1.7.0-pakka.1`，根锁文件已含 `@earendil-works/pi-codemode@1.7.0` 与 `quickjs-wasi@3.6.2`），并衔接在途工作树 `pakka-profile-migration`（离线 `migrateRuntimeProfiles` 预览与摘要确认门禁）。源码核查确认以下事实：

- `packages/agent/src/durable-adapter.ts` 存在多处早期过度 `fail-closed` 与硬编码可用性上限：第 4280–4382 行在 `#reserveAttempt("primary")` 之前执行 `RuntimeContextSource` 渲染与写死的 65536 code-unit 共享上限，其 `catch` 对普通 `Error` 调用 `adapter?.markFailed(failure)`；第 3809–3816 行写死 `stream: { maxRetries: 0 }` 且 `onReport` 无条件调用 `#failSession` 连坐整条 Session；第 7221–7222、7684、8074–8110、8143、8337 行将无未确认副作用的任务终态、只读缓存刷新异常以及提交/排队/分支前置失败直接升级为 `markFailed` 或 `#failSession`；第 6917 行（Catalog 投递）、第 6206 行（Catalog 原请求查询）、`packages/protocol/src/pocket.ts:1356–1364`（协议层 `submit`）及 `apps/server/src/pocket-workspace.ts:1210`（WebUI `input.lookup` → `inputReceipt`）写死 65536 字符硬拒绝；第 4964/5098/5113 行与 `entry-preview.ts:136` 在观察快照或历史预览超字节/节点预算时直接抛错阻断界面观察。
- `@earendil-works/pi-durable/dist/harness/prompt.js`（第 19–35 行）的 `renderSections` 在 `PromptSection.render` 抛错时调用 `runtime.report`（触发 `durable-adapter.ts:3812` 的 `#failSession`）并回退至上轮缓存的 `shown` 文本；同时 `PromptSection` 的变更以增量 `pi.system` 写入 `EntryArchive`，在 `supportsMidConvoSystemMessages` 为 `true` 的 provider（如 OpenAI Completions）中会继续留在后续消息流，因此 `durable-prefix` 须采用请求级前导合并而不经 `PromptSection` 持久化到 `EntryArchive`。
- `packages/agent/src/durable-adapter.ts`（第 7649、7675–7677、7857–7868 行）使用原生 active entries 与有效 contributions 构建 `ContextFrame.projection`，但未对齐 `pi-durable` `context.js:194-209` 的最终消息排序（`leadWithSystem`）与系统边界出处（`edit` / `pi.reset` vs 未编辑中途增量）；`packages/agent/src/strategy-projection.ts`（第 53–55、145–189 行）与 `strategy-control.ts:824-850` 在启用投影器或校验 `SourceJob` 时将所有 `boundary: "system"` 条目一概视为不可跨越屏障。
- `durable-adapter.ts`（第 2783–2836、3822–3869 行）仅为 managed 路径写入 `RuntimeDoc`，且将安全边界与文案/参数声明混合为单一不可逆 SHA-256 `profileHash`（其中原生 Models 模式仅哈希 `modelAccess: "native-v1"`，辅助推理部分未哈希 `inference.configured.policies`，执行指纹包含 `powershellPrograms`）；同时 `pakka-profile-migration` 当前预览路径先取得 writer 并打开可写 SQLite，Batch 2 需重构为先只读预检。
- `scripts/check-boundaries.mjs`（第 60–94、136–149 行）检查依赖声明、私有路径、跨包引用与导出，但尚未按文件限制 `@earendil-works/pi-durable` 导入（基线 `conversation-preview.ts`、`entry-preview.ts` 含只读 `import type`）；`packages/agent/package.json` 尚未将 `@earendil-works/pi-codemode` 列入生产依赖。

## What Changes

- 更新 `docs/state/runtime.md`、`docs/state/execution-environment.md`、`docs/state/conversation-observation.md`、`docs/OVERVIEW.md`，并在 `docs/reference/RUNTIME-API.md` 清晰区分现行 `@pakka/agent@0.7.0` 可调用接口与已采用演进目标。
- 建立 `evolve-agent-runtime-contracts` 完整设计、`conversation-runtime` 增量规格、四批次正交实施任务及 `docs/changes/agent-runtime-evolution.md` 形成记录，将架构不变量对应到可执行适应度函数（Architectural Fitness Functions）。
- 本阶段仅交付采用的预期状态、形成记录与分批实施规格；代码拆解与运行时能力尚未实现，不据文档更新宣称功能已交付。

### 补充：已接纳操作的辅助推理来源

目录可在每次查询时构造等值模型，产品工作台也会在创建 SourceJob 前异步探测凭据。改用分层核验：WebUI 产品装配固定已授权扩展调用的目录与 Provider 代际，Agent 将 job 和每次请求限制在有效来源。保留本地拒绝回执，防止重开恢复把拒绝当作待发送计划。适用 `packages/agent` 与 `apps/webui`；沿用 Pi 公开目录、既有策略和预算端口，保留固定模型与只读能力。

### 补充：主请求容量与原工作停点

工具已执行而下一跳受阻时，原投递回执只能证明旧结算。受信任路由的最终输入计量、投影与实际请求的一致性、每次主尝试的保守发送边界及原生继续资格属于通用 Runtime。公开同请求只读预演、可核对的投影采用、原工作查询与单次显式继续。整理策略、历史选择与回读交互归各消费方。沿用当前单 writer 和原生调度，不重排非空余队，不升级原投递身份，不自动补发结果未知的模型请求。

## Capabilities

### Modified Capabilities

- `conversation-runtime`: 收窄经证明零副作用的前置请求拒绝、纯只读执行操作错误与进程/spill 结算后观察回调异常的故障域；以按 profile 归属的 `ProfileApprovalDescriptor` 建立先于恢复写入的结构化安全批准边界、逐项可证明的旧库升级判据与兼容声明演进治理；定义在宿主全局发布权与 profile 天花板内保持 `incarnation` 稳定且在真实写入事务执行 `facetAdmissionEpoch` CAS 的会话级 `opt-in` `AgentFacet` 准入、渐进工具检索与经扩展层关闭模型面（`createCodemodeExtension({ sandbox, models: false })`）/受控落盘的 `codemode` 沙箱；升级四维计量富工具契约、重放分级与 `invocationFor(scope)` 调用归因；打通请求级 `durable-prefix` 前缀上下文槽、通用显式刷新原语（`refresh` 与受控 `refreshContextSources`）、遵循原生规则的前导基线 `pi.system` 保持与未编辑增量 `pi.system` 跨段摘要；定义具备主动撤权断流、有界缓冲与 `observationRevision` 重同步语义的只读增量观察流。

## Impact

本阶段仅变更 `docs/` 与 `openspec/`。后续代码实施按四个独立工作分支向 `dev` 提交 PR，主要涉及 `packages/agent/`（保留 `durable-adapter.ts` 为唯一 `pi-durable` 运行时值导入壳并向 `src/internal/*` 拆解无句柄纯模块、`types.ts`、`agent-facet.ts`、`strategy-projection.ts`、`strategy-control.ts`、`package.json` 及契约测试）、`scripts/check-boundaries.mjs`、`docs/reference/STRATEGY-API.md`、`apps/webui/src/product-runtime.ts` 与 `apps/webui/src/product-resources.ts`（`localResources` 迁入 `durable-prefix` + `refresh: "explicit"` 并解耦 `check()` 与单次 `render` 取消信号）、重构合流 `pakka-profile-migration` 的只读预览与结构化迁移门禁，以及面向 #16 的协议/观察接缝。未定案候选（策略自定义前缀钉选槽、#16 具体传输帧格式与连接池参数、图像自动缩放默认像素阈值）保留在设计与本地计划中，未写入 `docs/state/`。
