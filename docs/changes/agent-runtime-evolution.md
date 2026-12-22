# Agent Runtime 可演进契约与分纪元投影边界

2026-12-11，用户围绕 `pakka` issue #37、#38、#39 审定 `@pakka/agent` 的可演进运行时设计，明确要求将持久轨迹层的严格单调追加（`EntryArchive`）与下游策略自主编排的分纪元请求投影分层，并整合为 `state-evo` 规范体系。本阶段交付采用的预期声明、形成记录与四批次实施规格；代码拆解与运行时能力尚未实现。

## 完整变更引用

- [evolve-agent-runtime-contracts change](../../openspec/changes/evolve-agent-runtime-contracts/)。
- [proposal](../../openspec/changes/evolve-agent-runtime-contracts/proposal.md)。
- [design](../../openspec/changes/evolve-agent-runtime-contracts/design.md)。
- [tasks](../../openspec/changes/evolve-agent-runtime-contracts/tasks.md)。
- 全部 delta：[conversation-runtime delta](../../openspec/changes/evolve-agent-runtime-contracts/specs/conversation-runtime/spec.md)。
- 相关主规范：[conversation-runtime](../../openspec/specs/conversation-runtime/spec.md)、[dynamite-persistence](../../openspec/specs/dynamite-persistence/spec.md)。
- 当前声明：[Runtime 与 authority](../state/runtime.md)、[执行环境](../state/execution-environment.md)、[Conversation 观察与完整内容](../state/conversation-observation.md)。

## 后续形成记录

主请求的本地预演、持久尝试与显式续行的形成依据见 [D10](../../openspec/changes/evolve-agent-runtime-contracts/design.md)，[当前契约](../reference/RUNTIME-API.md#主请求核对与续行)与[策略预演](../reference/STRATEGY-API.md#final-request-preview-and-adoption)分别承接调用和投影边界。

受信任路由策略的产品装配见 [change](../../openspec/changes/configure-primary-route-capacity/)、[proposal](../../openspec/changes/configure-primary-route-capacity/proposal.md)、[design](../../openspec/changes/configure-primary-route-capacity/design.md)、[tasks](../../openspec/changes/configure-primary-route-capacity/tasks.md)、[pakka-webui delta](../../openspec/changes/configure-primary-route-capacity/specs/pakka-webui/spec.md) 与 [Conversation Runtime 主规范](../../openspec/specs/conversation-runtime/spec.md)；产品边界见 [产品声明](../state/product.md)。

## 留存活前提

- **沙箱推理封闭（`createCodemodeExtension({ sandbox, models: false })`）与受控落盘**：`@earendil-works/pi-durable/codemode` 通过扩展注册参数 `models: false`（而非仅在 `CodemodeSandbox` 配置）决定是否注册 `pi.codemode.models.*` 子模型工具；Pakka 固定通过扩展层关闭模型工具面，防止模型脚本绕过 `model.infer` 授权、辅助推理模型白名单与 `RuntimeLimits.maxAuxiliaryAttempts` 持久预算门禁；同时仅在当前 Conversation 批准执行环境允许临时写入时，允许将代理产物落盘到受管临时目录并在生命周期结束回收，禁止沙箱破坏只读 profile 边界。
- **`ConversationRef.incarnation` 稳定性、宿主全局发布权与轮末事务双层 ABA 防护**：在宿主全局已发布且处于所属 Profile 天花板内启停会话级 `opt-in` `AgentFacet` 时，保持 `ConversationRef.incarnation` 不变（避免外部频道订阅、审批单与跨会话投递路由因日常开启扩展而断联；模型、目录或基础 Profile 等切换仍按既有规则轮换 `incarnation`）。同时在真正写入 `addTools` 的原子事务中联合校验三项：会话级单调 `facetAdmissionEpoch`、该 facet 当前会话已准入状态、以及搜索捕获的宿主 `AgentFacet` 发布代次（`generation`），拦截“搜索已返回、轮末尚未提交”窗口内的会话级停用再启用及宿主全局 `setEnabled(false) -> setEnabled(true)` 双层 ABA 滞后装配。
- **请求级确定性前缀槽、显式刷新原语与无状态撤权移除**：`pi-durable` 的 `PromptSection` 会把变更以增量 `pi.system` 写入 `EntryArchive`，在 `render` 抛错时触发 `runtime.report`（导致整条 Session 熔断）并回退至过期 `shown` 文本，且 `supportsMidConvoSystemMessages: true` 的 provider 会把历史增量 `pi.system` 留在后续消息流中。因此 `durable-prefix` 不经 `PromptSection` 写 `EntryArchive`，而在 `beforeRequest` 请求信封阶段按稳定键序与固定时间戳合入当次前导 `system` 消息并在 `onPayload` 边界保留同步 `check()`：宿主保证自身前缀分区逐字节恒等，撤权/换目录/`text: null` 在两类 provider 模式下均零旧贡献（实际 provider 缓存命中率受 provider 实现与尾部折叠影响，作为观测指标而非宿主硬性承诺）。同时通过通用的 `refresh?: "per-request" | "explicit"` 与受控 `refreshContextSources` 端口（不轮换 `incarnation`，进程内按精确会话引用、目录与区分缺省/空集的 `skillsKey` 固定快照，区分懒刷新与 `eager` 预热复用、以单槽单飞与 `(epoch, fillId)` 独占所有权保护跨代及同代并发填充并执行异步等待后授权重验、且将当次 `render` I/O 的 `AbortSignal` 与跨轮 `check()` 权限校验解耦），让 `localResources` 等下游在修订 `AGENTS.md`/`SKILL.md` 时免于每轮静默打爆前缀缓存，并支持由 GUI Slash Command、`tool_search` 披露式工具或下游投影纪元切换显式触发重载。
- **逐项可证明的结构化批准与旧库升级**：重开核验须在 `pi-durable` 任何恢复写入前只读完成，对全部继续保留的已登记 profile 按归属核对模型访问模式（原生 `native-v1` 动态目录模式 vs legacy profile bootstrap `{ endpoint, model }`）、完整辅助推理政策（含 `inference.configured.policies`）、目录根、完整执行指纹（含 `powershellPrograms`）、工具/facet 权限属性与上下文源 `id`/`placement`/`refresh`（`default` 与在用 profile 另受禁止删除约束）。旧 managed 单哈希库仅在每项安全边界均有旧持久证据或可证明旧等价值时常规重开并升级（已持久化显式 `@cwdRoots` 且匹配、旧哈希匹配、不含非空 `inference.configured.policies`、新权限取旧默认值）；凡无显式 `@cwdRoots` 或存在其他不可证明项须走离线 `migrateRuntimeProfiles` 显式确认（预览按迁移后批准模型集合核对全部已存 Conversation 的实际选择，若删除未引用 profile 会移除任一在用模型的最后一个批准来源，须列出受影响成员并阻止确认，且确认阶段在独占权下复验）。旧单 Host 无 `RuntimeDoc`，在 `provenance.json` 匹配且仅使用旧版既有字段（含当次 configured 辅助推理政策）时按当次 bootstrap 新授权重开且绝不升格写入历史批准，尝试启用新版扩展权限能力或 `provenance.json` 不匹配时拒绝。
- **上游槽位原语与下游投影主权分离（`provide-as-is`）**：宿主负责保证 `EntryArchive` 单调追加、遵守原生公开上下文规则的前导基线 `pi.system` 排序保持以及仅对未编辑中途增量 `pi.system` 放行连续摘要跨段（被跨越的增量系统条目不列入 `sourceEntryIds` / `SourceJob.targetEntryIds` 并按原序保留）；纪元内何时保持追加稳态、何时在纪元边界批量重投影完全归下游策略决定。
- **富工具版本化四维默认限额（`tool-output-limits-v1`）**：正文默认同时约束 `65536` UTF-16 code units 与正文自身 `131072` UTF-8 bytes（128 KiB，两维度可独立精确触发边界）；媒体块解码后原始二进制单块 `5242880` / 合计 `10485760` bytes；`structuredOutput` JSON UTF-8 `262144` bytes / 深度 `32`；`details` JSON UTF-8 `131072` bytes / 深度 `16`（根深度为 0）。
- **清理早期硬编码可用性上限与过度 `fail-closed` 连坐**：移除 `RuntimeContextSource`（`durable-adapter.ts:4360`）、Catalog 投递/原请求查询（`:6917, :6206`）、协议层 `submit`（`packages/protocol/src/pocket.ts:1356–1364`）与 WebUI 原请求查询（`apps/server/src/pocket-workspace.ts:1210` `inputReceipt`）写死的 65536 字符硬上限（保留 MAS `inform` 自身预算与 `tool-output-limits-v1` 工具输出默认表）；按原请求身份收敛未转交持久化的提交/排队/分支前置失败与已分类瞬态只读缓存错误（日志完整性失败仍关闭、过期缓存禁派发）；全局 `onReport` 严格按结构化 `Report.kind` 与可验证单会话归属白名单隔离（`storage_failed` 与无归属/未分类扩展故障继续关闭 Session）；按任务/调用/回执核对 `faulted`/`orphaned` 终态（不覆盖已确认提交或答案、`busy` 由实际 run 决定）；仅在具备逐次 HTTP 重发前授权、取消与独立预算预留门禁的传输组合中启用有界流式瞬态重试（无法逐次门禁的 provider 保持零重试）；并将观察快照/预览分页超字节或节点预算（含 `entry-preview.ts:136`）降级为可放进整页预算的显式截断最小摘要（仅已发布持久字段附固定原文引用，live 字段标为仅预览，绝不伪造引用）。

未定案候选（策略自定义前缀钉选槽、#16 具体网络帧协议与连接池配比、多模态图像自动缩放默认像素阈值）保留在 OpenSpec `design.md` 与本机计划中，未写入 `docs/state/`。
