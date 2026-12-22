# 可演进对象能力 Agent Runtime 契约设计

## Context

当前 `@pakka/agent` 在 `origin/dev`（`c3775e27da59c327011a4c65a8a75487c4279225`）上具备严格的独占 writer、双阶段提交与权限重验，但在面向长周期版本演进、`Prefix KV-Cache` 计费效率、渐进工具编排与共享前端宿主（#16）时暴露出六处结构性耦合：

1. **故障域过宽**：`packages/agent/src/durable-adapter.ts`（第 4280–4382 行）在 `beforeRequest` 中渲染 `RuntimeContextSource`、校验单次主请求 65536 code units 时，若抛错则调用 `adapter?.markFailed(failure)`，在零外部副作用下永久封死宿主；同时本地执行环境未对纯只读失败、驱动明示零变更（`effectState: "none"`）的前置拒绝以及进程/spill 结算后回调异常与真实未知写入副作用分层。
2. **安全批准与兼容声明混为一谈**：`RuntimeDoc` 仅存在于 managed 路径，且将安全边界与文案/参数声明压平为单一不可逆 SHA-256 摘要（其中原生 Models 模式仅哈希 `modelAccess: "native-v1"`，辅助推理部分未哈希 `inference.configured.policies`，执行指纹包含 `powershellPrograms`）。同时重开核验必须先于 `pi-durable` 任何数据库恢复写入，`pakka-profile-migration` 现有预览路径先取 writer 并打开可写 SQLite 的做法也须重构。
3. **无会话级渐进能力准入与编排沙箱**：`AgentFacet` 仅在 Runtime 启动前静态绑定并默认全量暴露；原生 `tool_search` 返回的 `control: { addTools }` 在工具返回后的轮末独立事务（`harness/generation.js:1046–1069`）中无条件写入；`@earendil-works/pi-codemode@1.7.0` 虽已在根锁文件，但未列入 `packages/agent/package.json` 生产依赖，且关闭其模型工具面必须通过 `createCodemodeExtension({ sandbox, models: false })` 而非仅配置 `CodemodeSandbox`。
4. **工具返回与归因能力偏薄**：公开工具契约仅支持 `Promise<string>`，缺崩溃恢复重放分级、四维输出/深度上限、多模态内容块、结构化输出与调用归因句柄。
5. **请求前缀稳定组装与下游分纪元投影存在两处真实阻塞**：
   - `beforeRequest` 在 `control.project()` 之后以递增 `Date.now()` 将 `RuntimeContextSource` 拼在请求尾部，静态工作区文本无法在宿主前缀分区保持恒等，且投影器无法计量已挂载上下文槽；与此同时，`pi-durable` 的 `PromptSection` 会将增量写入 `EntryArchive`，在 `render` 抛错时触发 `runtime.report`（导致整条 Session 熔断）并回退至过期 `shown` 文本，且 `supportsMidConvoSystemMessages: true` 的 provider 会把历史增量 `pi.system` 留在后续消息流中。
   - `durable-adapter.ts`（第 7649、7675–7677、7857–7868 行）虽使用原生 active entries 与有效 contributions 构建 `ContextFrame.projection`，但未对齐 `pi-durable` `context.js:194-209`（`leadWithSystem` 与 `edit` / `pi.reset`）；`strategy-projection.ts`（第 53–55、145–189 行）与 `strategy-control.ts:824-850` 将所有 `boundary: "system"` 条目一概视为不可跨越屏障。
6. **单文件维护瓶颈与共享宿主观察缺口**：`durable-adapter.ts` 已达 8,420 行，`scripts/check-boundaries.mjs` 尚未按文件限制 `@earendil-works/pi-durable` 运行时值导入（基线 `conversation-preview.ts`、`entry-preview.ts` 含只读 `import type`）；共享 WebUI/TUI 宿主仍缺少支持主动撤权断流与有界缓冲隔离（慢消费者不阻塞执行）的只读增量观察流。

## Goals / Non-Goals

### Goals

- **G1 故障域收敛**：将预留前零副作用请求拒绝、纯只读执行错误、驱动显式零变更证明的前置拒绝与进程/spill 结算后回调异常与真正的未知持久化/变更副作用分离；明确预留后（含 `onPayload`）`check()` 拒绝的 1 次 attempt 保扣减结算语义。
- **G2 先于恢复写入的结构化重开治理**：以按 profile 归属的 `ProfileApprovalDescriptor` 分离安全批准边界与兼容声明摘要（`declarationDigest`），在启动 `pi-durable` 恢复写入之前只读完成校验；按“逐项可证明原则”约束旧库升级，并将 `pakka-profile-migration` 的 `migrateRuntimeProfiles` 预览重构为真正只读预检。
- **G3 会话级 `opt-in` 能力、轮末事务防 ABA 与封闭推理沙箱**：在保留宿主全局 `AgentFacet` 发布权与所属 Profile 天花板的前提下，支持保持 `ConversationRef.incarnation` 稳定且在真实 `addTools` 写入事务执行 `facetAdmissionEpoch` CAS 的会话级 `opt-in` facet 启停；通过 `createCodemodeExtension({ sandbox, models: false })` 封闭模型工具面并按 Conversation 执行环境控制代理落盘。
- **G4 统一计量的富工具契约与调用归因**：一次性升级 `HostOptions["tools"]` 与 `AgentFacetDefinition["tools"]`，支持 `replay` 分级、四维统一计量上限、多模态、结构化输出与 `invocationFor(scope)`。
- **G5 持久单调追加 × 下游分纪元投影**：保持 `EntryArchive` 严格单调追加；通过请求级前导合并实现 `durable-prefix` / `ephemeral-tail` 上下文槽与 `ContextFrame.contextSlots` 只读度量；保持原生规则下的前导基线 `pi.system` 排序，明确被跨越未编辑中途增量 `pi.system` 不列入 `sourceEntryIds` / `SourceJob.targetEntryIds` 并按原序保留。
- **G6 共享宿主只读增量观察流**：定义按精确 `ConversationRef`、每次投递同步 read 核验与主动撤权/取消信号受控、有界缓冲隔离并携带 `observationRevision` 的实时观察流。
- **G7 架构适应度函数守护**：在 `packages/agent/test/` 为上述不变量建立默认运行且可回放的 Architectural Fitness Functions。

### Non-Goals

- 不改变 `@pakka/agent` 包名，不放宽 `packages/agent/package.json` 仅暴露根导出 `"."` 的公开出口约束。
- 不将 `@pakka/dynamite` 的投影策略、记忆编排或摘要算法反向并入 `@pakka/agent`。
- 不开放 `codemode` 沙箱的子模型推理工具面，不允许 `codemode` 在只读 profile 或未授权目录落盘。
- 不替换 Windows 上 `@cwdRoots` 与 `provenance.json` 的非 native `fs.realpathSync` 持久身份语义，不通过 profile 迁移改写 `provenance.json` 根身份或单 Host 存储。
- 本阶段不编写业务代码、不修改 `packages/` 或 `apps/`，亦不在本设计中定案 #16 具体传输帧格式与图像自动缩放默认像素阈值。

## Decisions

### D1. 包内无句柄模块拆解与新增导入门禁（#39.4a）

- 将 `packages/agent/src/durable-adapter.ts` 维持为 `@pakka/agent` 内唯一持有 `@earendil-works/pi-durable` **运行时值导入与可变句柄**的适配壳，将不接触任何原生可变句柄的纯计算、冻结 DTO 校验与状态机决策抽入 `packages/agent/src/internal/`：
  1. `internal/approval-descriptor.ts`：按 profile 归属的 `ProfileApprovalDescriptor` 规范化、安全边界比对、`declarationDigest` 计算与逐项可证明的旧库升级判定；
  2. `internal/execution-errors.ts`：执行环境错误分级（只读 / 显式 `effectState: "none"` 前置拒绝 / 结算后回调异常 / 未知副作用）；
  3. `internal/context-envelope.ts`：`durable-prefix` / `ephemeral-tail` 请求级前导合并算法、单槽单飞刷新状态机与 `ContextFrame.contextSlots` 摘要生成；
  4. `internal/tool-contract.ts`：工具声明校验、四维上限检查、`structuredOutputSchema` 校验与 `WeakMap<ToolInvocationScope, FrozenToolInvocation>` 归因辅助；
  5. `internal/observation-buffer.ts`：有界观察队列、慢消费者 `resyncRequired` 状态机与事件冻结拷贝。
- **Batch 1 新增静态边界门禁**：现有 `scripts/check-boundaries.mjs` 尚未按文件限制 `@earendil-works/pi-durable` 导入（基线 `conversation-preview.ts`、`entry-preview.ts` 含只读 `import type`）。Batch 1 在 `scripts/check-boundaries.mjs` 中新增规则：
  - `packages/agent/package.json` `exports` 仅允许暴露根导出 `"."`；
  - `packages/agent/src/` 中除 `durable-adapter.ts` 外，禁止任何对 `@earendil-works/pi-durable` 的运行时值导入或动态导入；只读 `import type` 仅允许登记在显式白名单文件中（不含 `src/internal/*`）。

### D2. 故障域收敛、可用性去硬限与 `Host.markFailed` 边界（#38.1 + #38.2）

- **移除早期硬编码文本长度上限**：
  - 移除 `RuntimeContextSource` 的写死 65536 UTF-16 code units 共享总上限（`durable-adapter.ts:4360`），窗口与字节预算交由模型与下游策略投影器按需管理（保留 MAS `inform` 自身 `maxContextCharacters` 预算与富工具 `tool-output-limits-v1` 默认表）；
  - 移除 Catalog 投递（`durable-adapter.ts:6917`）、Catalog 原请求查询（`durable-adapter.ts:6206`）、协议层 `submit`（`packages/protocol/src/pocket.ts:1356–1364`）以及 WebUI 原请求查询 `inputReceipt`（`apps/server/src/pocket-workspace.ts:1210`，由 `apps/webui/src/webui-services.ts:193–196` `input.lookup` 调用）的单条 65536 字符硬拒绝（注：`packages/agent/src/host.ts:386–390` 的 `Client.submit` 本身无此限制），保留基础类型与非空合法性校验，使产品端 `submit → input.lookup` 与 SDK/Catalog 全链路支持长日志、长文档与长代码片段并可按原身份查回。
- **请求准备两阶段结算边界**：
  - **预留前阶段**（执行于 `#reserveAttempt("primary")` 之前）：`RuntimeContextSource.render()` 抛错、返回非法结构或异步 `check`，或前置 `check()` 抛出拒绝时，立即以原生 `{ block: reason }` 结算本次 generation，**零 attempt 预留、零 HTTP 派发**，`Host` 与所属 Session 保持 `ready`。
  - **预留后阶段**（`#reserveAttempt("primary")` 已提交，含异步凭据解析后的 `onPayload` 边界）：此时 `check()` 抛错仍按 `blocked` 阻止实际 HTTP 派发，**已提交的 1 次 attempt 预留按既有预算契约保留不退还**，`Host` 与所属 Session 保持 `ready`。
- **提交/排队/分支前置异常、只读刷新、`onReport` 分级、任务终态与受控流式重试**：
  - **未转交提交/排队/分支前置失败与只读刷新**：
    - `prompt` / `steer` / `followUp` 在**尚未转交 `conversation.submit()` 持久化之前**的前置失败（包括显式检查 `#prepareModels()` 返回 `"unavailable"`、前置参数/模型配置不可用、或生命周期切换导致 `!canStart()`），按原 `requestId` 结算为明确的未转交拒绝（使 `host.ts:439–449` 已发出的 `queued` 回执可被确定性观测，生命周期切换绝不强置 `ready`），绝不连坐 `#failSession`；一旦进入 `conversation.submit()`、`abortSubmission()` 或 `sub.wait()`（`durable-adapter.ts:8074`）之后且持久化结果无法确认，仍保持 `unknown` 并按所属失败域关闭。
    - `branch()` 在 `fork` 持久提交前的前置校验失败必须使分支拒绝显式可见且不连坐 `#failSession`（禁止在未确认前置合法性前静默轮换分支身份并吞掉错误）。
    - `#refreshCacheOnce()` 仅对**已分类的瞬态只读错误**降级为标记读缓存过期/返回可重试错误，**绝不吞掉 `durable-adapter.ts:7361–7365, 7386–7393` 的日志完整性校验失败**（损坏/篡改仍按所属失败域关闭），且在读缓存未刷新成功前**绝不用过期缓存继续派发**。
  - **全局 `onReport` 按结构化 `Report.kind` 与可验证归属白名单隔离**：对齐主规 `openspec/specs/conversation-runtime/spec.md:42–49` 与 `pi-durable/dist/types.d.ts:165–175`，默认失败关闭、白名单局部隔离——**仅当** `Report` 具有结构化 `Report.kind` 且携带**可验证的单条 Conversation 归属**（例如 `extension_error` 明确携带有效 `conversationId` 且已证不涉及共享存储或宿主状态）时，才将故障隔离于该条 Conversation；`storage_failed`、缺省 `.conversationId` 的 `extension_error`、无归属字段的 `listener_error`，以及任何无法排除共享影响的未分类扩展故障，**必须继续调用 `#failSession` 关闭所属 Session**（绝不把“不是 `storage_failed`”当作局部性证明）。
  - **任务终态 `faulted` / `orphaned` 按任务/调用/回执核对**：对齐 `pi-durable/dist/harness/live.js:215–222, 236–249`，终态本身不证明外部效果且不与 `Host` 强行回到空闲绑定——按任务类型、工具调用与持久回执核对：已证无未决变更性外部副作用且无未确认持久化时，仅结算对应任务或工具槽的明确失败/中断记录（绝不覆盖已确认的输入提交或已生成的答案；`busy`/`ready` 由实际活跃 run 决定，子工具终态只结束工具槽而不强切父 run 状态）；存在未确认写入、未确认变更性工具效果、未确认 `cleanup()` 所有权，或 `durable-adapter.ts:8083–8099` 无法核验结果的 `unknown` 分支时，仍保留 `unknown` 并按所属失败域关闭。
  - **逐次门禁的受控有界流式瞬态重试**：实测确认固定版 `pi-ai@1.7.0` 将 `onPayload` 放在 `stream.maxRetries` 循环之外，**禁止**仅靠调大 `stream.maxRetries` 开启无门禁重试。启用受控有界流式瞬态网络/429/5xx 重试的硬前置条件为：**每次实际 HTTP 重发之前**均须重新同步核验当前授权、`AbortSignal` 与“尚未产生不可逆输出”，并取得独立 `RuntimeLimits` 预算预留；**对无法提供逐次重发前授权与预算门禁的 provider/传输组合，必须保持 `maxRetries: 0`（零重试）**。同时保持原生 generation retry 关闭、`compaction.enabled: false` 与禁止自动重放 `"unsafe"` 工具。
  - **失败关闭维持项**：策略投影协议损坏（非法 `entryId`、跨越受保护锚点、破坏前导基线）、未确认 Durable 存储提交或预留提交未知、无归属/未分类扩展故障与 `storage_failed`、日志完整性校验失败以及未确认变更性外部副作用继续沿原有失败域关闭 `Host` 或整条 Session。
- **执行环境双维错误收敛**：
  - 仅在以下三类情形返回 `ok: false` 结构化错误封套并保持 `Host` `ready`：
    1. **纯只读操作失败**：`readFile`、`stat`、`listDir`、`readChunk` 等无文件系统变更原语的错误；
    2. **经驱动显式零变更证明的前置拒绝**：变更方法返回的结构化错误明确携带 `effectState: "none"`（仅限单步内核调用在创建/修改/移动发生前即返回确定性错误码）；
    3. **进程与 spill 完全结算后的观察回调异常**：在子进程已退出且输出 spill 落盘/截断已确认完成后，由适配层捕获并隔离的调用方 `onStdout`/`onStderr` 异常。
  - 以下情形必须继续调用 `Host.markFailed`：包含递归建父目录（`mkdir({ recursive: true })`）后写文件的多步变更在中途失败、文件句柄已打开写入后的中途错误、未携带 `effectState: "none"` 的变更错误、命令输出 spill 失败或进程结算尚未确认时发生的 `callback_error`、无法识别的结果封套、驱动报告 `unknown` 效果，以及 `cleanup()` 失联。

### D3. 先于恢复写入、按 Profile 归属的 `ProfileApprovalDescriptor` 与离线迁移（#38.3）

- **校验时序硬约束**：无论常规重开还是离线迁移预览，打开现有存储时**必须在启动 `pi-durable` 原生任务恢复或执行任何数据库写入事务之前**，通过只读路径核对物理路径、所有权、`provenance.json`、`ProfileApprovalDescriptor` 与预算记录。核验失败时以零数据库写入拒绝；**仅当本次打开已取得 writer claim 且已确认存储句柄关闭时**释放本次 claim（未取得或句柄未确认关闭时绝不释放）。
- **按 Profile 归属的结构化安全批准边界（`ProfileApprovalDescriptor`）**：常规重开严格区分“禁止删除的 profile”与“必须核对安全边界的 profile”——`default` 与所有在用 profile 禁止删除，而**全部继续保留的已登记 profile（无论当前是否已有 Conversation 引用）**均须按归属完整核对以下集合，任一项漂移均拒绝常规重开：
  - **Session 级**：Session 所有权与模式（`owner`、单 Host / managed Runtime 模式）、显式与有效目录根集合（`@cwdRoots`，任何新增 profile 的 `cwd` 不得越出既有有效目录根）；
  - **按全部保留 profile 归属**：
    - `cwd` 与完整 `executionFingerprint`（包含 `id`、原生 `tools` 与 `powershellPrograms`）；
    - 主模型访问模式：原生 Models 模式批准的是 **`modelAccess: "native-v1"` 动态目录访问模式**（与现行 `RUNTIME-API.md:9,66` 及 `native-models.test.ts` 动态目录刷新契约一致）；legacy 模式批准该 profile 的 bootstrap 固定 `{ endpoint, model }`（同时保留现行重开规则：单条 Conversation 历史上允许选用全部已批准 profile 的模型集合，见 `durable-adapter.ts:4430-4441`）；
    - 完整辅助推理政策：`inference.models`（去敏）、`inference.policies` 与 `inference.configured.policies`；
    - 归属于该 profile 的获准工具清单（每项工具的 `name`、`callers`、`replay`）；
    - 归属于该 profile 的获准 `AgentFacet` 清单（每项 facet 的 `id`、`defaultAdmission`、其工具 `name` 与 `callers`/`replay`）；
    - 该 profile 的 `codemode` 启用开关与受控临时落盘许可；
    - 归属于该 profile 的 `RuntimeContextSource` 清单（每项来源的 `id`、`placement` 与 `refresh`）。
- **兼容声明摘要（`declarationDigest`）**：在 `ProfileApprovalDescriptor` 完全匹配（或仅新增不突破既有有效目录根与已批准天花板的未引用 profile）时，以下演进归入 `declarationDigest` 并允许常规重开：`instructions` 文案更新、工具 `description`/参数 JSON Schema/`structuredOutputSchema`/有界输出上限/`deferred`/`namespace`、保持 `id`/`placement`/`refresh` 不变的上下文源兼容 `version` 递增，以及不扩大工具集或 `callers`/`replay`/`defaultAdmission` 权限的兼容 `AgentFacet` 版本升级。常规重开通过后，在同一原生打开事务中原子更新 `declarationDigest` 并写入版本化配置演进审计（重开路径零模型、零工具、零后台任务执行）。
- **逐项可证明的旧库升级判据（区分“原记录可证明 / 可证明不扩权默认值 / 不可证明项”）**：
  - **managed Runtime 旧单哈希库**（已有 `RuntimeDoc` 但尚无 `ProfileApprovalDescriptor`）：
    - _原记录可证明项_：`provenance.json`（`sessionId`/`cwd`/`execution`）、旧 `RuntimeDoc.profiles` 哈希覆盖的各保留 profile 的 `resolve(cwd)`、完整 `executionFingerprint`、原生 `native-v1` 或 legacy profile bootstrap `{ endpoint, model }`、`inference.models`、`inference.policies`、工具/facet/上下文源集合，以及存在显式 `@cwdRoots` 时的显式目录根集合；
    - _可证明不扩权的旧默认值_：全部新增权限字段（`callers`、`defaultAdmission`、`replay`、`codemode`、落盘许可、`placement`、`refresh`）均取旧版等价默认值（含 `placement: "ephemeral-tail"` 与 `refresh: "per-request"`）；
    - _不可证明项_：① 任何非空 `inference.configured.policies`（旧哈希未覆盖）；② 未持久化显式 `@cwdRoots` 的旧 managed 库（仅有 `resolve(cwd)` 拼写、没有独立历史记录可证明当时批准的物理目录根）；③ 旧哈希不匹配或任一新增权限字段偏离旧版等价默认值。
    - 仅当旧库已持久化显式 `@cwdRoots` 且与当前显式根匹配、旧哈希匹配、不含非空 `inference.configured.policies` 且全部新增权限字段取旧版等价默认值时，允许常规重开并升级写入 `ProfileApprovalDescriptor`；凡存在任一不可证明项，常规重开必须拒绝，须经离线 `migrateRuntimeProfiles` 显式确认，绝不自动将当前输入记作“原已批准”。
  - **旧单 Host 存储**（基线不建 `RuntimeDoc`，仅有 `provenance.json`）：
    - _原记录可证明项_：仅 `provenance.json` 的 `sessionId`、`cwd` 与可选完整 `execution` 指纹；
    - _不可证明项_：主模型端点、全部辅助推理配置（含 `inference.models`/`policies`/`configured.policies`）、工具/facet 集合与上下文源；
    - _升级与兼容边界_：旧单 Host **绝不**将本次打开输入升格写入为“历史已批准的 `ProfileApprovalDescriptor`”；常规重开继续核对 `provenance.json`，并将本次受信任 bootstrap 传入的旧版既有字段（含 `strategy-configured-models.test.ts` 中的 configured 辅助推理政策）明确视为**当次 bootstrap 新授权**而非历史批准；若单 Host 重开尝试启用新版扩展权限能力（`codemode`、代理落盘、`replay: "safe"`、`opt-in` facet、扩大 `callers`，或 `placement: "durable-prefix"` / `refresh: "explicit"`），拒绝重开并要求使用新 Session（单 Host 不支持 profile 迁移）。
- **离线迁移重构（`migrateRuntimeProfiles`）**：Batch 2 须**重构** `pakka-profile-migration` 的预览路径（而非直接沿用其“先取 writer + 打开可写 SQLite”的实现）：
  - **预览阶段**：纯只读打开核对物理路径、`provenance.json`、预算记录与结构化 `ProfileApprovalDescriptor`（对尚无 descriptor 的旧单哈希库，预览显式呈现 `旧哈希已知 / 旧结构化值不可证明 -> 拟批准结构化值` 条目，不伪造不存在的旧结构化差异），并**按迁移后的批准模型集合核对全部已存 Conversation 的当前实际模型选择**（若删除未引用 profile 会移除任一已存 Conversation 当前所选模型的最后一个批准来源，预览必须列出须先重选模型的成员并阻止确认迁移），计算绑定完整差异与不可证明声明的 `confirmDigest`（零数据库写入、零恢复事务）；
  - **确认阶段**：取得独占 writer claim，在独占权下复验快照哈希、已存 Conversation 模型可重绑性及未完成工作（`pendingTasks`/`queuedInputs`/`pendingRecords`）门禁后原子提交，确认存储句柄关闭后再释放 writer claim；
  - `provenance.json` 根身份、单 Host 存储、以及删除 `default` 或任何在用 profile 均禁止迁移。

### D4. 宿主全局发布权、轮末事务防 ABA 与扩展层封闭 `codemode`（#37）

- **宿主全局发布权 + 会话级准入 + 轮末事务 ABA CAS**：
  - 保留 `createAgentFacet` 初始 `disabled`、经宿主 `setEnabled(true)` 动态发布的全局控制权；`AgentFacetDefinition` 新增 `defaultAdmission?: "enabled" | "opt-in"`（默认 `"enabled"`）、`namespace?: string` 与有界延迟工具容量上限，会话级准入仅对**宿主已发布且处于所属 profile 天花板内**的 facet 生效。
  - 新增受控会话级准入命令端口（绑定调用者当前授权、精确 `ConversationRef` 与原请求身份）：在宿主已发布且处于 profile 天花板内启停 `opt-in` facet 时，**保持 `ConversationRef.incarnation` 稳定**（模型、目录或基础 Profile 等其他配置变更仍按既有规则轮换 `incarnation`），同时单调递增该 Conversation 的持久 `facetAdmissionEpoch`，并在同一原生事务原子更新 `ComposedProfileDoc` 与 `AgentDoc`（保留其他活跃扩展的 `AgentDoc.modelTools.add`，移除被停用 facet 的已装载工具，并立即撤销该 facet 在途调用的实时授权句柄）。
  - **真实写入事务中的双层 ABA CAS**：原生 `pi-durable/dist/tool-search/tool-search.js` 返回的 `control: { addTools }` 会在工具返回后的轮末独立事务（`harness/generation.js:1046–1069`）中无条件写入，仅在工具执行前检查 epoch 或仅检查最终布尔发布状态均无法阻止“搜索已返回、轮末尚未提交”窗口内的两类 ABA（会话级停用→再启用；以及宿主全局 `setEnabled(false)` → `setEnabled(true)`，此时 `agent-facet.ts` 的 `generation` 已轮换但最终 phase 仍为 `ready`）。因此 Pakka **不**向原生 `endToolRound` 透传无条件 `control: { addTools }`，而是在搜索阶段同时捕获会话级 `facetAdmissionEpoch` 与各候选 facet 的宿主发布代次 `hostFacetGeneration`（来自 `facet.status().generation`），并在真正执行 `addTools` 写入的**同一原子事务**中联合校验三项：`ComposedProfileDoc.facetAdmissionEpoch === capturedEpoch`、对应 facet 当前会话已准入，且 `agentFacetSource(facet).check(capturedHostGeneration)` 通过。忙碌态准入变更在下一轮 generation `prepare` 边界合并为最终有效声明集合。
- **扩展层封闭推理且受控落盘的 `codemode`**：
  - `packages/agent/package.json` 显式声明 `@earendil-works/pi-codemode@1.7.0` 生产依赖，由 `scripts/check-boundaries.mjs --require-dist` 与仓库外 `npm run smoke:package` 验证打包闭环。
  - **关闭模型工具面的正确装配点**：经核验 `pi-durable/dist/codemode/codemode.js:78–85,195`，必须在调用 **`createCodemodeExtension({ sandbox, models: false })`** 时传入 `models: false`（仅给 `CodemodeSandbox` 传该字段仍会注册 `pi.codemode.models.classify` 与 `pi.codemode.models.generateImages`）。适应度函数直接断言实际注册工具集中不存在任何 `pi.codemode.models.*` 工具。
  - **受控代理落盘边界**：`codemode` 对超长文本和生成图像的临时落盘经当前 invocation 的 `api.env` 权限控制，仅在当前 Conversation 批准的 `ExecutionConfiguration` 允许临时写入时写入受管临时目录并随生命周期确定性回收；只读 profile（如 `pakka-local-readonly-v1`）禁用沙箱落盘（改为截断或有界内联错误拒绝）。
  - **内嵌调用双重授权与 Worker 退出结算**：每次内嵌工具调用必须实时通过父 `codemode` invocation 存活/未撤权校验（含 `facetAdmissionEpoch`）与目标工具 `"tools"` caller 许可，未授权时零副作用拒绝；`Runtime.close()` 必须等待全部沙箱 QuickJS Worker 线程实际退出结算后才返回。

### D5. 统一计量的富工具契约与 `invocationFor(scope)` 调用归因（#39.1 + #39.2）

- `HostOptions["tools"]` 与 `AgentFacetDefinition["tools"]` 统一升级（向后兼容返回 `Promise<string>` 的既有工具）：
  - `replay?: "safe" | "unsafe"`（省略时取 `"unsafe"`）：崩溃恢复时，仅 `"safe"` 工具可在当前重开授权下自动重放，未决 `"unsafe"` 调用按中断未知副作用结算；
  - **统一四维输出与深度计量（版本化默认表 `tool-output-limits-v1`）**：工具可声明更严格的自定义限额，不可放宽宿主硬天花板；未显式声明时全部适用 `tool-output-limits-v1` 固定默认值（不由 `pi-durable` 默认文本截断替代验收，Batch 2 须按表内数值验收“恰好上限通过 / 超 1 单位拒绝”）：
    1. **正文文本**：同时约束 **UTF-16 code units 上限**（默认 `65536`）与 **正文自身 UTF-8 编码字节上限**（默认 `131072` bytes / 128 KiB，确保纯 ASCII 可独立触发 65536 字符边界、多字节 UTF-8 文本可在字符限额内独立触发 131072 字节边界）；
    2. **媒体块**：按**原始解码后二进制字节（raw bytes）**计量单块上限（默认 `5242880` bytes / 5 MiB）与单次调用合计上限（默认 `10485760` bytes / 10 MiB），并同步校验 base64 编码长度不越界；
    3. **`structuredOutput`**：约束 **JSON UTF-8 序列化字节上限**（默认 `262144` bytes / 256 KiB）与 **JSON 嵌套深度上限**（默认 `32`，根值深度为 0）；
    4. **`details`**：约束 **JSON UTF-8 序列化字节上限**（默认 `131072` bytes / 128 KiB）与 **JSON 嵌套深度上限**（默认 `16`，根值深度为 0）；
       任一维度超限或未通过 `structuredOutputSchema` 校验均返回结构化工具错误；
  - 支持多模态内容块（文本 + 受检媒体 DTO）、`structuredOutputSchema` / `structuredOutput`、`details`、`isError`、`deferred` 与 `callers`。
- `invocationFor(scope)` 基于调用期私有 `WeakMap<ToolInvocationScope, FrozenToolInvocation>` 解析经宿主核验的只读调用归因（精确冻结 `ConversationRef`、`sessionId`、`conversationId`、`callId`）；工具返回或中断后立即移除映射条目。

### D6. 持久追加与下游分纪元投影：请求级 `durable-prefix` 与公共区间契约（#39.3）

- **请求级 `durable-prefix`（明确区分宿主保证与 provider 缓存观测）**：
  - `durable-prefix` 与 `ephemeral-tail` **统一在 `beforeRequest` 请求信封阶段组装，绝不写入 `EntryArchive`**：
    - `durable-prefix` 来源按稳定 `id` 字典序与固定时间戳合入当次请求前导 `system` 消息的宿主前缀分区。**宿主保证**：只要各 `durable-prefix` 来源返回的 `text` 与有效作用域未变，宿主前缀分区跨轮逐字节恒等；当来源撤权、切换 `cwd` 或返回 `text: null` 时，原文本从当次待发请求中完整移除（对 `supportsMidConvoSystemMessages` 为 `true` 与 `false` 两种 provider 均成立）。
    - **provider 载荷差异边界**：在 `supportsMidConvoSystemMessages: true` 的 provider 上，前导 `system` 消息独立于尾部 `ephemeral-tail`；在 `supportsMidConvoSystemMessages: false` 的 provider 上，`pi-ai` 的 `resolveTranscript` 会将尾部 `ephemeral-tail` 折入首条系统消息，因此完整首条消息是否恒等取决于是否存在变化的尾部槽位。实际 provider 缓存命中率作为 provider 侧观测指标，不作为宿主的无条件硬承诺。
    - 两种槽位不再受写死的 65536 UTF-16 code units 共享硬上限约束，并在 `beforeRequest` 与 `onPayload` 边界执行同步 `check()`。
  - **通用显式刷新原语（`refresh?: "per-request" | "explicit"` 与受控 `refreshContextSources`）**：
    - `RuntimeContextSource` 新增可选 `refresh?: "per-request" | "explicit"`（默认 `"per-request"`）。声明 `"explicit"` 的来源在进程内内存中按精确键 `(sessionId, conversationId, incarnation, cwd, skillsKey, sourceId)` 缓存最近一次成功渲染的不可变快照与对应的同步 `check()` 门禁（**绝不写入 `EntryArchive` 或数据库**；Runtime 重开后首次主请求重新按当前授权 `render()`）。其中 `skillsKey` 必须区分缺省（`skills === undefined`，表示全部 skills）与显式空数组（`skills: []`，表示不选任何 skill），采用无歧义规范编码（如 `"*"` vs 排序去重 JSON 数组）。
    - **失效边界与发现时机**：宿主可直接观测的作用域与生命周期变更（`cwd` 变化、`skillsKey` 变化、`incarnation` 轮换、Conversation 停止/dispose 或 `Runtime.close()`）即时清除对应内存快照；来源内部授权撤销由于通过同步 `check()` 暴露而非推送事件，在下一次使用前（主请求 `beforeRequest`、`onPayload` 边界或 `eager` 预热检查）执行 `check()` 时立即发现、清除该快照并阻止派发（若来源需防止“撤权后再授权”复活旧快照，应将其 `check()` 绑定到单调不可复活的授权代次）。
    - **取消信号与跨轮 `check()` 解耦**：传给 `render({ target, cwd, signal, skills })` 的 `signal` 仅用于取消当次 `render()` I/O；`refresh: "explicit"` 来源返回的 `check()` 必须支持跨多轮重复同步调用且仅校验该来源自身授权与业务前提，不得绑定单次已结束/已取消 generation 的 `AbortSignal`（当前 generation 的取消、有效 `ConversationRef`、`cwd` 与 `skills` 由宿主独立复查）。每次主请求 `beforeRequest`（预留前）与 `onPayload`（预留后）均继续同步执行 `check()`，拒绝时清除对应快照并按既有两阶段 `blocked` 结算，绝不泄漏旧快照。
    - **单槽单飞与 `(epoch, fillId)` 独占所有权（覆盖跨代与同代全部并发填充）**：每个精确六元槽位 `(sessionId, conversationId, incarnation, cwd, skillsKey, sourceId)` 维护有限状态 `empty | filling(epoch, fillId) | ready(epoch, fillId, snapshot)`，每次新的填充分配单调唯一 `fillId` 并完整捕获八元组 `(expectedEpoch, fillId, sessionId, conversationId, incarnation, cwd, skillsKey, sourceId)`：
      - **同代单飞协调**：当 `eager: true` 清槽并递增 `contextRefreshEpoch` 至 `E` 时，槽位立即进入 `filling(E, F_eager)`；若普通 `beforeRequest` 在预热尚未发布时命中同槽 `filling(E, F_eager)`，不得在同一代次 `E` 上并发启动第二个互相覆盖的 `render()`，而是等待该在途预热完成（等待受普通请求自身 `AbortSignal` 取消约束，取消普通请求不中止预热本身）：若预热成功发布 `ready(E, F_eager, A)`，该普通请求与后续主请求均直接复用 `A`（仅同步复查 `check()`、不再重复 `render()`）；若预热失败、失权清回 `empty` 或被更新代次 `E'` 取代，普通请求醒来后按当前槽位状态独立重新评估或登记新的 `fillId`。
      - **唯一所有权发布与清除**：异步 `render()` 完成后，仅当目标槽位仍精确处于 `filling(expectedEpoch, fillId)` 且六元键未变时才可转态为 `ready(expectedEpoch, fillId, snapshot)`，否则丢弃迟到结果绝不覆盖；失败方仅当目标槽位仍精确处于 `filling(expectedEpoch, fillId)` 时将其清回 `empty`，**绝不覆盖或删除已处于 `ready(...)` 的快照或属于其他 `epoch`/`fillId` 的槽位**。
    - **受控管理端口 `refreshContextSources(ref, options)`**：要求同步调用权检查 `check`，支持可选 `sourceIds?: readonly string[]`、`eager?: boolean`（默认 `false`）以及工具调用触发时的存活 `scope?: ToolInvocationScope`。调用时先校验当前授权、精确 `ConversationRef`（工具触发时另校验存活 `scope` 绑定同一 `ConversationRef`）与目标集合合法性：省略 `sourceIds` 时默认作用于当前 profile 已批准且声明 `refresh: "explicit"` 的全部上下文源；显式传入未知、未获准或声明为 `refresh: "per-request"` 的 `sourceId` 时直接拒绝。操作**不轮换 `ConversationRef.incarnation`**，支持空闲态与忙碌态（含工具执行期间）调用且绝不干扰在飞 HTTP 请求，按模式确定性执行：
      - **`eager: false`（懒刷新，默认）**：原子清除目标 `sourceIds` 槽位至 `empty` 并递增 `contextRefreshEpoch`；下一次主请求 `beforeRequest` 因缓存缺失登记新 `fillId` 重新执行 `render()` 并按 `(epoch, fillId)` 独占所有权发布新快照。
      - **`eager: true`（预热刷新）**：原子清除目标 `sourceIds` 旧槽位、递增 `contextRefreshEpoch` 至 `E` 并将槽位转入 `filling(E, F_eager)`，随后执行 `render()` 并校验返回结构与来源 `check()`；在异步等待结束后、发布快照及返回摘要**之前**，必须重新同步校验调用者当前授权、精确 `ConversationRef`（及工具触发时的存活 `invocation`）与来源 `check()`；全部通过且槽位仍为 `filling(E, F_eager)` 时，原子转态为 `ready(E, F_eager, snapshot)` 并返回冻结的 `{ status: "refreshed", sourceIds, slots }`。`sourceIds` 列明所选来源，`slots` 复用投影帧的只读摘要；下游按 `sourceId` 对比自身基线与新摘要的 `fingerprint` 判断变化（预热成功时所选来源无摘要表示 `text: null`，懒刷新返回空摘要列表）——**下一次主请求直接复用该已预热快照（不再重复调用 `render()`，仅同步复查 `check()` 授权）**；若预热失败、等待后失权或被更新代次取代，仅在槽位仍为 `filling(E, F_eager)` 时清回 `empty`（绝不回退旧快照，绝不删改其他 `epoch`/`fillId` 或 `ready` 快照），返回结构化错误且不触发 `Host.markFailed`。
    - 下游自由装配：`apps/webui/src/product-runtime.ts` 与 `product-resources.ts` 将 `localResources` 迁入 `placement: "durable-prefix"` + `refresh: "explicit"`（保留 `product-resources.ts:53-58` 的 `render()` I/O 取消检查，解除 `:89` 返回 `check` 对单次 `render` `signal` 的捕获），供 `pakka-gui` 通过 Slash Command 或配合 `tool_search` 的 `deferred: true` 工具按需重载（例如高频修订 `AGENTS.md` / `SKILL.md` 期间保持前缀缓存稳定，修订完成后显式触发重载），也可由下游投影策略在纪元切换点合并刷新。
  - `ContextFrame.contextSlots` 向持有 `real_context.write` 的策略投影器暴露只读摘要（`id`、`placement`、`refresh`、UTF-16 code units 长度、内容 SHA-256 指纹），不含私密原文或可变句柄。
- **公共区间契约（对齐原生 `context.js` 与 `SourceJob` / `STRATEGY-API.md`）**：
  - 修正 `ContextFrame.projection` 构建、无投影器直通路径、`strategy-projection.ts` 与 `strategy-control.ts`（含 `SourceJob` 范围校验），对齐 `pi-durable` `context.js:194-209` 的原生公开上下文规则（`leadWithSystem`、`edit` 与 `pi.reset`）。
  - **显式公共区间语义**：
    - `replacements[].sourceEntryIds` 与 `SourceJob.targetEntryIds` **仅列明有序的非系统对话条目**；**被区间跨越的未编辑中途增量 `pi.system` 条目不列入 `sourceEntryIds` / `targetEntryIds`，不可被替换或省略**；
    - 宿主按可见序列展开连续区间时，自动放行并**按原序保留**夹带其间的未编辑中途增量 `pi.system` 条目（并向投影帧提供显式边界来源标记，下游无需从文本猜测）；
    - **经编辑的 `pi.system` 条目、宿主压缩摘要（`host-summary`）与上下文重置（`pi.reset`）边界**既不可列入目标 ID，也不可被连续区间跨越。
  - Batch 4 同步更新 `docs/reference/STRATEGY-API.md` 以消除与现行文档第 124 行的语义分歧。

### D7. 面向共享宿主的只读增量观察流（#39.4b）

- 面向 #16 等低延迟共享宿主（WebUI/TUI）提供绑定精确 `ConversationRef` 的只读增量观察流订阅入口，并消除只读观察与预览页的单条超大硬拒：
  - 每次派发不可变冻结事件前均同步复查当前 `read` 权限，并接受宿主/调用方传入的主动撤权或取消信号（`AbortSignal` 或撤权回调句柄）；即使会话处于空闲态，收到撤权、取消、`incarnation` 轮换、会话停止或 `Runtime.close()` 信号时，立即清空缓冲队列并同步注销订阅。
  - 慢消费者通过固定有界缓冲区隔离于模型执行与持久化关键路径之外（慢消费者绝不阻塞执行）；缓冲溢出时发送携带当前权威进程内 `observationRevision` 的 `resyncRequired` 事件引导从权威快照重同步。
  - 观察快照与历史预览分页（`durable-adapter.ts:4964, 5098, 5113` 及 `entry-preview.ts:136` 节点预算）遇到超出字节或访问节点预算的单条记录或大参数工具卡时，不再抛出 `MutationDenied` 或节点预算错误阻断观察/翻页，而是降级为**确保连同游标必能落入整页 `maxBytes` 预算并可向前翻页**的显式截断最小有界预览摘要：仅对**已发布且版本匹配的持久字段**附带固定原文按需读取引用（不放松原文读取授权）；对**未发布的 live 参数或源端已丢弃的输出**明确标注“仅预览 / 源端已截断”，绝不伪造固定原文引用（保持与 `docs/state/conversation-observation.md:23–25` 一致）。

### D8. 架构适应度函数（Architectural Fitness Functions）

以下五组契约探针作为默认运行测试纳入 `packages/agent/test/` 与 `scripts/test-selection.mjs`：

1. **Fault-Domain Confinement Probe**（Batch 1）：覆盖超 65536 字符上下文源以及产品端 `submit → input.lookup`（经 `pocket-workspace.ts:1210`）与 Catalog 投递长文本按原身份查回正常放行、预留前上下文源抛错/非法返回/前置拒绝（零预留、零 HTTP、`Host` 保持 `ready`）、预留后 `onPayload` `check()` 拒绝（保 1 次预留、零 HTTP、`Host` 保持 `ready`）、未转交提交/排队/分支前置失败按原请求身份结算且不连坐 `#failSession`（含生命周期切换不强置 `ready`）、已分类瞬态只读刷新不熔断（对照日志完整性失败仍关闭且过期缓存禁派发）、`onReport` 结构化白名单隔离（对照 `storage_failed`、缺省 `conversationId` 的 `extension_error` 与 `listener_error` 仍关闭 Session）、`faulted`/`orphaned` 任务按调用/回执核对且不覆盖已确认答案（含子工具终态保持父 run `busy` 与 `adapter:8083–8099` `unknown` 分支）、受控流式瞬态重试正负例（**含 429 后撤权或剩余预算仅剩 1 时零第 2 次 HTTP，以及无法逐次门禁的 provider 保持零重试**）、纯只读与 `effectState: "none"` 单步拒绝、进程/spill 结算后 `callback_error`，对照多步写入中途失败与未知持久提交继续触发 `Host.markFailed` / `#failSession`。
2. **Schema Evolution Reopen Probe**（Batch 2）：覆盖在 `pi-durable` 零恢复写入前拒绝安全边界漂移（含**未引用但继续保留的既有 profile** 的 `cwd` / `powershellPrograms` 变更、按 profile 归属的模型访问模式/固定目的地、含 `inference.configured.policies` 的辅助推理政策、`replay` 放宽、`callers` 扩大、`placement` 或仅 `refresh` 变更、新增越界目录根、旧 managed 库不可证明项（如非空 `inference.configured.policies` 或无显式 `@cwdRoots`）），以及旧单 Host 正例/负例对照（`provenance.json` 匹配且当次 bootstrap 传入 configured 辅助推理政策时允许作为当次授权重开且绝不写入历史批准；`provenance.json` 不匹配或启用新版扩展权限能力时拒绝），对照兼容声明更新零模型零工具常规重开并落审计，以及重构后 `migrateRuntimeProfiles` 只读预览（含 `旧结构化值不可证明 -> 拟批准值` 差异与摘要绑定、以及删除未引用 profile 时对已存 Conversation 模型可重绑性的阻止检查）、独占确认与禁止迁移边界。
3. **Codemode Closed-Inference & Smoke Probe**（Batch 3）：直接断言扩展注册表中不存在 `pi.codemode.models.*` 工具、只读 profile 零沙箱落盘、宿主全局发布权生效、会话级 `opt-in` facet 启停保持 `incarnation` 稳定，并在**搜索已返回、轮末尚未提交**窗口分别覆盖两类 ABA（会话级停用→再启用；以及宿主全局 `setEnabled(false)` → `setEnabled(true)` 导致 `generation` 轮换）均被写入事务双层 CAS 拦截、内嵌工具双重授权、`Runtime.close()` Worker 退出回收与仓库外 `smoke:package`。
4. **Prefix Stability Probe**（Batch 4）：分别验收宿主 `durable-prefix` 分区跨轮字节恒等、`supportsMidConvoSystemMessages` 为 `true` 与 `false` 两种 provider 的实际待发载荷差异、撤权/换目录/`text: null` 下两种 provider 均零旧贡献且不污染 `EntryArchive`、`ContextFrame.contextSlots` UTF-16 度量准确性，以及 `refresh: "explicit"` 与 `refreshContextSources` 闭环（高频外部文件变动期间快照固定不变、`skills === undefined` vs `[]` 键隔离、懒刷新与 `eager: true` 预热复用分别验收实际载荷与 `render` 次数、跨代普通 `beforeRequest` 迟到写回与同代交错（预热清槽递增至 `E` 尚未发布时普通 `beforeRequest` 进入，单飞复用预热结果 `A`，且成功预热后的下一次主请求发送 `A` 并产生 `0` 次新增 `render()`）均受单槽单飞与 `(epoch, fillId)` 独占所有权保护、失败方不删改 `ready` 或其他 `fillId`/`epoch` 槽位且不熔断、`eager` 等待后重验调用权与工具 scope、跨轮 `check()` 解耦单次 `render` signal 并在下次使用前发现撤权清除快照阻止派发）。
5. **Projection × System-Delta & Leading-Baseline Probe**（Batch 4）：覆盖无投影器路径、`status: "disabled"`、`status: "apply"` 与 `SourceJob` 校验，验证前导基线 `pi.system` 排序与原生 `context.js` 一致、`sourceEntryIds` / `targetEntryIds` 不含增量 `pi.system` 但跨段后原序保留未编辑增量，对照经编辑系统条目、`host-summary` 与 `pi.reset` 拒绝跨越；并验证空闲态撤权即时注销、慢消费者 `observationRevision` 重同步，以及单条超大历史/大参数节点（含 `entry-preview.ts:136` 节点超限与 `adapter:5098, 5113` 页字节超限）降级为可放进整页预算且可向前翻页的最小有界预览（已发布持久字段附固定原文引用、live/源端丢弃字段标为仅预览且不伪造引用）。

### D9. 目录模型的来源和发送资格

- 同一份 `models.json` 或同值覆盖可在每次查询时返回不同对象；仅比较对象引用会误拒，仅比较模型 key 会放行同名换源。按目录、Provider 身份与宿主提供的访问代际确定来源，选择时复制完整模型定义；派发前再核当前定义与实际目标。对旧地址和新地址分别计收包，不能用预算变化代替发包证据。
- 扩展操作准备阶段可能先通过 `modelChoices()` 解析凭据。产品装配在授权后首次异步等待前截取代际，只有查重与竞争后实际执行的 handler 进入该异步作用域。全量刷新与按 Provider 的更新分别计代，过渡开始和结束均推进；作用域随 handler 结算。SourceJob 独立固定其可用来源，覆盖计划落盘、调度与修正，长驻服务下次执行重取授权。代际和凭据均不进入协议、持久工作或修正提示。
- 在子会话启动前确认的来源拒绝仍提交原 job 的失败结果。否则计划可能停在 `planned`，恢复时把旧材料投给新地址。Session 预算随真实预留保留，已落盘的外部效果不明继续隔离。显式恢复以原工作身份、原结果和当前权限核对；此变更不引入跨进程的凭据代际，也不开放主模型跨暂停续行。

### D10. 主尝试证据与原生停点

1. **发送前。** 只有原生模型编码后才能得到包含工具、请求槽与实际输出参数的正文。用公开 API 对同一 frame 重复本地编码，禁用传输且无需解析凭据；固定当前模型、Provider 与配置代际。计量限定于显式编码的两种完整历史协议。返回指纹只能绑定本次预演的消息与 artifact 版本；真实 onPayload 再核对，历史采用和原尝试引用在同一 journal 事务提交。
2. **发送与拒绝。** 每项工作由 Session 文档族保存，按 Conversation、回执和续行 ID 建索引。原生 submission/entry 保留原文，按所有已纳入输入及原生 task 链接每次尝试。分别持久化预留、进入可能发送区和匹配结果；中断在边界上保留未知。只允许对能复核唯一 HTTP 反证的联合拒绝缩小一次输出，第二次独立预留、核对无余队及同一请求。更早的网络错误按未决处理。Pi Models 通过 `transformHeaders` 在凭据解析结束与进入 Provider 之间划界。只有该次尝试仍在准备阶段、未见 payload、HTTP 状态、流进度或输出且原生空错误与模型相符，才记录尝试 ID 及错误时间用于归属核对。
3. **查询与继续。** 原身份查询在只读视图核对，缺失文档也不落盘。独立的历史装载可供冷启动回源。继续按当前有效资源、工作 revision、原停止任务、叶节点、队列、主体与动作身份检查；原生 continue 与动作索引同事务落盘。继续仍走原任务授权与请求门禁。输入超限时原地址保留一次性裁切条件；换路后沿新路由重新判断，无来源或证据不足时仅开放获准的读取。旧身份查回、重开和人工调整均不能自行推进。凭据准备失败和收包后断线都可能结算为 `model_error`，前者须同时匹配原输入、任务、准备期证据和紧邻的唯一空错误 entry 才可续行。此前已核实的容量拒绝按路由分别保存至正常响应。旧记录中的输入裁切目标与最后一次联合拒绝可分属不同路由；查询时分别还原，接纳显式操作时随原生继续一同持久化。裁切授权绑定本次操作的路由和目标。
4. **成本与范围。** 用额外提交换取崩溃窗口可辨，工作记录按尝试数增长，完整 frame 的显式装载按历史规模增长。工具配对证据不代替工具外部系统的实际效果回执。保持单 writer；未接管的旧历史、未决尝试及非空余队不开放继续。详见 [Runtime API](../../../docs/reference/RUNTIME-API.md#主请求核对与续行)。

## Risks / Trade-offs

- **请求级前导合并 vs. 不支持中途 system 消息的 provider 折叠**：请求级 `durable-prefix` 避免了 `EntryArchive` 历史污染与撤权残留，但在 `supportsMidConvoSystemMessages: false` 的 provider 上，若同时存在变化的 `ephemeral-tail`，`pi-ai` 折叠后首条消息仍会变化；通过分别验收宿主前缀分区稳定性和两种 provider 载荷，避免对 provider 缓存命中做过度承诺。
- **逐项可证明的旧库升级严格性 vs. 历史库升级摩擦**：对含非空 `inference.configured.policies`、缺失显式 `@cwdRoots` 或旧哈希不匹配的**旧 managed 单哈希库**要求走一次离线 `migrateRuntimeProfiles` 显式确认会增加一次性运维动作，但彻底杜绝将未经证明的权限误记为“原已批准”（旧单 Host 不走 profile 迁移，维持当次 bootstrap 授权契约）。
- **`durable-adapter.ts` 保持唯一 `pi-durable` 运行时值导入壳**：配合 Batch 1 新增的 `scripts/check-boundaries.mjs` 路径门禁，可机械守住零原生可变句柄外泄边界。

## Open Candidates (Deferred, Not Adopted into `docs/state/`)

以下候选项尚待后续实证，不作为当前已采用契约：

- 策略自定义静态前缀钉选槽（是否允许策略在 `durable-prefix` 内声明自主锚点）；
- #16 共享宿主跨进程/跨网络的具体传输帧编码与连接池配比；
- 多模态图像工具结果的自动像素缩放默认阈值。
