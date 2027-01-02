# Runtime 与 authority

## 主生成恢复

按[主生成重试](../reference/GENERATION-RETRY.md)维护失败目标、替代尝试、预算与手动决定。调度由持有原库的 Runtime 负责。一次生成已报错结束、没有交付正文或产生未决动作时，按原策略恢复；可根据明确的拒绝、用户停止或退避证据限制派发。仅有思考仍可恢复。执行前重新核对当前授权与停点；已完成的工具结果继续有效。等待、已派发未决、已结算三种事实跨重开可区分，丢失活体凭据不再宣称仍在运行。

## 模块关系

受信任 bootstrap 持有 Host/Runtime 控制权，配置批准 profile、Session 预算和存储，并可提供原生 Pi Models 或 getter。原生 Pi 执行和存储的 mutable handles 封闭在 `@pakka/agent` 内部适配壳中，公开入口仅暴露根导出 `"."`；Models、凭据及配置加载器属于可信装配，操作调用者接收冻结 DTO 与身份绑定命令。生产依赖图、dist 和安装产物使用 Durable adapter；AgentSession adapter 位于测试目录，作为 oracle 使用。

Pi 集成使用公开 API。下游 [Durable 源补丁](durable-patch.md)为 generation 提供明确拒绝与请求级检查，包含版本固定的源补丁、基线、构建锁及安装归档；真实回归与兼容性变化分别由构建/集成测试和追加式账本承接。

工具的文件与命令能力通过[执行环境](execution-environment.md)绑定到可信 bootstrap 批准的目标；原生工具及合作插件共享 invocation 校验，模型、存储和插件承载进程各有自己的执行边界。

本页描述跨模块关系；核心语义与 API 条件由[架构契约](../development/ARCHITECTURE.md)及下表所列领域细则维护。

## 跨模块条件

- Session/Conversation、generation、incarnation、host epoch、admission branch identity 分别用于资源定位、绑定失效与接纳作用域校验。
- `RuntimeOptions.contextSources` 的 `RuntimeContextSource` 只提供当次主请求的受控 text（保持原始对话历史不变），不设写死的 65536 字符总共享硬上限，窗口与字节预算由模型和下游策略投影器按需管理。来源按 `placement` 选择请求信封的前导前缀槽（`durable-prefix`，内容与有效作用域未变时宿主前缀分区跨轮保持确定性字节恒等；撤权、切换目录或显式返回 `null` 时从当次待发请求中完整移除，覆盖两类 provider 系统消息模式）或尾部瞬态槽（`ephemeral-tail`，附加在当次请求尾部），并可声明刷新策略 `refresh`（`per-request` 每轮重渲染，或 `explicit` 在进程内按精确会话引用、目录与已选 skills 固定快照直至显式刷新或作用域变化；重开后重新按当前授权渲染）。受控端口提供面向当前已批准 `explicit` 上下文源的显式刷新操作（支持空闲与工具执行期间触发，保持 `ConversationRef.incarnation` 稳定且不影响在飞请求），供用户命令、按需工具或策略纪元切换组合使用；宿主观测到作用域或生命周期变更时即时清除快照，无论采用何种刷新策略，每次派发前与 `onPayload` 边界均同步复查来源 `check()`，发现失效即清除快照并阻止派发。`ContextFrame` 向持有 `real_context.write` 的策略投影器公开各已挂载槽位的只读 UTF-16 code units 长度与内容指纹。预留主要推理尝试前的来源渲染异常、非法返回或前置 `check()` 拒绝以零预留、零 HTTP 的 `blocked` 结算；预留提交完成后（含异步凭据解析后的 `onPayload` 边界）`check()` 拒绝保留已提交的 1 次 attempt 预留并阻止 HTTP 派发，`Host` 均保持 ready；存储读取或预留提交未知仍按所属失败域关闭。
- client 绑定持有调用身份；操作 capability 绑定有效作用域；可序列化资源引用用于寻址。读取与效果各自校验所需权限。
- prompt、steer、followUp 使用原生各自的 placement/drain 时机。工作中的 prompt 被拒绝，steer 与 followUp 按原生调度接纳。
- 主请求对已纳入的原输入、纠偏、工具组和每次主尝试保留独立证据。受信任宿主按当前路由声明本地编码和可选输入硬上限；投影器通过同一请求可重复的只读预演决定如何处理历史。宿主复核最终编码、协议和授权，将投影采用与对应尝试原子关联，先持久标记可能发送再放行。明确、无输出的联合超限可在同等授权下按可用空间精确缩小一次输出；输入超限和未决尝试均禁止自动重发。原工作只读核对无需推进任务。准备期未发须与原生失败终点共同核对，后续本地拒绝保留先前已确认的路由限制；显式续行沿原生停点单胜者提交，保留旧回执和未知边界。见 [主请求核对与续行](../reference/RUNTIME-API.md#主请求核对与续行)、[投影预演和采用](../reference/STRATEGY-API.md#final-request-preview-and-adoption)。
- 接纳、输入持久化、placement、generation、应用回复和工具效果各自核对。用户输入（含协议层 `submit`）与跨会话投递及原请求查询不设写死的 65536 字符单条硬上限（窗口预算与展示截断分别由下游投影器与有界观察层管理）；底层流式传输保持零重试；网络中断、限流和不明拒绝保留实际证据，不自动重放不安全工具。尚未转交持久化的提交/排队/分支前置失败按原请求身份结算为明确拒绝且不连坐其他 Conversation；已分类的只读缓存刷新瞬态错误不直接永久熔断（日志完整性校验失败仍按失败域关闭，且未刷新成功前不得用过期缓存派发）；派发前请求准备拒绝（含策略主动拦截与上下文源拒绝）、普通模型生成错误以及经核对无未决变更性副作用且不覆盖已确认提交/答案的任务故障或孤儿终止保留明确结算记录（`busy`/`ready` 由实际活跃 run 决定）；全局 `onReport` 按结构化 `Report.kind` 与可验证单会话归属分流，仅已证明局部且不涉共享状态的异常可隔离于单条 Conversation，`storage_failed` 与无法排除共享影响的未分类扩展故障（含缺省归属字段的报告）继续封闭所属 Session。未确认的 Durable 存储提交与采纳、未确认的变更性执行效果、未确认的执行资源清理所有权以及策略投影协议违约仍沿所属失败域封闭 `Host` 或整条 Session。字面文本可以以斜杠开头，明确命令使用注册 dispatcher。作用域变更且输入尚未转交时可释放接纳；已排队输入的释放以 Durable 精确确认撤回且未发生 placement 为条件。
- 持久化或工具结果未确认时保持 unknown，并按所属失败域关闭。后续核对沿用原请求身份；重新接纳须满足所属契约的明确条件。
- 每次效果前以及异步等待后重新检查 authority、作用域和有效引用。invocation、lease 与其原 Session 和 generation 绑定，失效后拒绝调用。合作工具与 facet 工具声明崩溃恢复重放等级（`replay: "safe" | "unsafe"`，省略时取 `"unsafe"`）以及四维输出限额（正文 UTF-16 字符与 UTF-8 字节、媒体块解码后原始字节、以及 `structuredOutput` 与 `details` 的 JSON UTF-8 字节与嵌套深度；未声明时适用宿主默认上限），支持返回多模态内容块、经 schema 校验的 `structuredOutput` 与展示 `details`，并可通过 `invocationFor(scope)` 从存活的 `ToolInvocationScope` 读取经宿主核验的只读调用归因（精确 `ConversationRef`、Session/Conversation ID 与 `callId`）；崩溃恢复重放仅在当前重开授权下自动重新执行 `"safe"` 工具，未决 `"unsafe"` 调用按中断未知副作用结算。
- reopen 在启动任何恢复写入之前，先只读核对物理路径、所有权、来源记录、按 profile 归属的结构化安全批准边界与预算记录；缺失、损坏、异属存储、未确认的 writer claim 或越出原批准边界使打开在零数据库恢复写入前拒绝，仅在本次已取得 claim 且确认句柄关闭后释放本次 claim。落在原批准边界内的兼容声明更新允许常规重开，并在打开提交中原子更新声明摘要与演进审计（重开路径零模型、零工具、零后台任务执行）；无法从旧持久记录证明原已批准的权限变更拒绝常规重开，managed Runtime 的可迁移项须经离线预览、未完成工作门禁与显式确认迁移（具体边界与迁移细则见 `evolve-agent-runtime-contracts` 设计与参考文档）。持久身份、记录和已消费额度按契约保留；进程内 admission ledger 的寿命随宿主结束，grants、leases 和操作 capability 由受信任 bootstrap 显式创建。
- `AgentFacet` 受宿主全局发布权与所属 profile 天花板双重约束，声明 Conversation 默认准入模式（`enabled` 或 `opt-in`）与工具暴露元数据（`namespace`、`deferred`、`callers`、`structuredOutputSchema`）。经绑定当前授权与原请求身份的受控管理端口，在宿主已发布且处于所属 profile 天花板内启停 Conversation 级 `opt-in` facet 保持 `ConversationRef.incarnation` 稳定，保留其他活跃扩展已装载的延迟工具，移除被停用 facet 的已装载工具，并在实际工具装载事务上按会话准入分代拦截迟到或停用再启用（ABA）的过时装配与在途调用后续效果；忙碌期间登记的准入变更在下一次 generation 准备边界一次性同步。启用渐进工具检索（`tool_search`）与沙箱编排（`codemode`）时，`codemode` 通过扩展注册层关闭模型推理工具面（无直接模型调用工具与脚本级文件/网络 API）：内嵌异步工具调用绑定父 `codemode` invocation 与目标工具 caller 许可双重实时核验并在未授权时零副作用拒绝，长输出/图像代理落盘仅在当前 Conversation 批准执行环境允许临时写入时写入受管目录并随生命周期清理，`Runtime.close()` 等待全部沙箱 Worker 线程实际退出结算后返回。
- Conversation 数量、主要推理尝试和辅助推理尝试是三个独立的 Session 上限。每项为非负安全整数；0 表示该项不限制，不是剩余量为 0。即便没有上限，创建和尝试仍照常计数。它不放宽策略、单个 job、模型、队列、资源容量或权限。省略 `runtime.limits` 时，新 Session 三项均为 0；重开原 Session 时保留其持久政策，不将新默认覆盖旧配置。显式给出时必须给齐三项；改变显式 bootstrap 值仍按原规则产生审计，未改变的值不覆盖管理修改。
- 配置可追加新的批准 profile，不替换已有执行定义或目录边界。预算政策使用版本与原请求身份，调整和审计在同一原生事务提交；累计预留及消费不退款、不清零。原 bootstrap 值不覆盖运行期间的管理调整，明确变更 bootstrap 值才形成新政策。审计按版本分页。预算备注可省略内容，以空字符串保存；时间、操作者、版本与原请求身份仍自动记录。预算提交前的参数或版本冲突由 `BudgetChangeRefusedError` 表示本次尝试明确拒绝，原请求的已有回执仍独立核对；写入或提交后授权状态未知仍按所属失败域处理。
- 策略通过 owner/lease、受控 frame、journal 和有限 inference job 工作；模型与工具效果使用宿主批准的端口和预算。
- 通过 Pi 目录配置的辅助推理，按本次操作、SourceJob 与模型请求逐层约束发送范围。Pocket 扩展调用从授权后、首次异步查重前固定目录与 Provider 访问代际；单次推理和连续修正的每一跳都在凭据解析后、派发前核对当前目录、Provider、模型定义、请求目标和权限。同代等值模型可用。刷新涉及的目录、切换路由、登录或登出所选 Provider 会拒绝旧尝试，即使同 key 的配置恢复原值。保留已花预算、已知结果与原回执查询；本地发送拒绝须有失败结算，恢复不得据此重发。新操作独立核验；详见 [Strategy API](../reference/STRATEGY-API.md#persistence-inference-and-limits)。
- 辅助 inference 可声明一个 output tool；完整且符合 schema 的单次调用作为冻结 DTO 返回，经同一 job/source、预算、completion 与采用回执约束。调用的执行和产物采用由策略的受控端口承担。细则见 [Tool Calling 场景](../../openspec/changes/add-auxiliary-tool-output/specs/auxiliary-tool-output/spec.md)。

## 受管原库

`RuntimeOptions.reopenGuard` 仅用于已指定原路径和保留身份的受信重开。宿主在只读预检与持有本次独占登记后都可拒绝；取得独占后，首次写打开前再验来源、物理文件、原生批准、维护状态、当前权限与本次登记原字节。原登记由宿主指明并保全，仅在退出已证实且原身份仍有效时才可释放。竞争失败不向新持有者沿用原证明。普通打开保留遇占用即拒绝的规则。上层适配见[接续与只读预检](../reference/MOD-FOUNDATION.md#接续与只读预检)。

## 长期历史与投递

托管运行时在[有界观察](../reference/CONVERSATION-READING.md#实时观察与存档)中分别处理已提交的记录和仍在变化的生成进度。模型片段的合并周期独立于工具进度。读者可以按自己的节奏处理观察结果。命中相同投影时仍需核对当前权限；原生提交令归档范围失效时，后续读取重新建立投影。

持久化服务于长期任务执行：底层轨迹档案单调追加，原请求身份、完整输入、原生回执及历史按原样持续保留。送给模型的请求上下文由持有 `real_context.write` 的下游策略维护分纪元请求投影（纪元内维持追加稳态，纪元切换点批量应用内容修补与连续区间摘要替换）；历史的持久容量与单次上下文窗口分别管理。无论是否安装下游投影器，宿主在 Pi 消息层均按原生公开上下文的基线身份与编辑/重置规则保持有效前导基线系统消息排序；下游连续摘要区间（目标仅列明有序非系统对话条目）可跨过经来源确认为未编辑中途增量的系统条目并按原序保留，经编辑系统条目、宿主压缩摘要与上下文重置边界维持受保护锚点。

同 Session Catalog 按请求 ID 保存独立投递记录，接纳索引只保存成员、顺序指针及每个收件人的未完成工作。新输入的接纳核对该收件人的 queued/placed 集合；已完成历史增长不构成累计次数额度。每次接纳仍满足当前权限、原生调度、预算和单次载荷条件。原请求复用、内容冲突、unknown 和 writer 约束按原身份继续执行。

历史通过有界页读取；按 ID 核对原回执与历史页的选择相互独立。检索与定位复用同一可见档案和原文跨度，区分覆盖、缺口和提交水位变化，仅投影可显示的历史字段及可证时间。参见[读取端口](../reference/RUNTIME-API.md#conversation-读取与显示端口)。受控迁移在同一原生提交中保存拆分记录和索引，并保留原生 submission、Conversation 与 Session 身份。详细兼容条件见 [MAS API](../reference/MAS-API.md)，采用和迁移依据见[长期投递记录](../changes/long-lived-deliveries.md)。

## 契约定位

| 领域                                   | 详细声明                                                                                                                                                                                                              |
| -------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Host、策略、admission、失败与存储      | [架构](../development/ARCHITECTURE.md)、[策略 API](../reference/STRATEGY-API.md)                                                                                                                                      |
| Managed Runtime、多 Conversation、预算 | [Runtime API](../reference/RUNTIME-API.md)、[基础场景](../../openspec/specs/conversation-runtime/spec.md)、[Agent 演进场景](../../openspec/changes/evolve-agent-runtime-contracts/specs/conversation-runtime/spec.md) |
| 模型目录、Agent 预设与 WebUI 配置边界  | [Runtime 场景补充](../../openspec/changes/pakka-webui/specs/conversation-runtime/spec.md)、[配置契约](../development/WEBUI-DEVELOPMENT.md#独立选择模型和-conversation-工作目录)                                       |
| HTTP/browser 与独立的人类认证接口      | [应用领域规范](../../openspec/specs/authenticated-mas-apps/spec.md)、[WebUI 桥接补充](../../openspec/changes/pakka-webui/specs/authenticated-mas-apps/spec.md)                                                        |
| 单 writer、包依赖与支持范围            | [仓库规范](../development/MONOREPO-CONVENTIONS.md)、[支持矩阵](../guides/MAS-PRODUCT-SUPPORT.md)                                                                                                                      |
