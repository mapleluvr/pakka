# conversation-runtime Specification (Delta)

## ADDED Requirements

### Requirement: 请求准备拒绝与确定性执行错误的故障域收敛

`@pakka/agent` SHALL 将经证明零未确认副作用的请求准备拒绝、纯只读执行操作失败、由驱动显式证明尚未产生变更的前置拒绝以及子进程与输出 spill 完整结算后的观察回调异常，与未知持久化提交或未知变更性外部副作用隔离在不同的故障域中。

#### Scenario: 预留前上下文源异常或前置拒绝保持 Host 可用且零预留，移除 65536 文本硬上限

- **WHEN** 主请求在提交 `#reserveAttempt("primary")` 之前调用 `RuntimeContextSource.render()` 抛出异常、返回非法结构或异步 `check`，或前置同步 `check()` 拒绝
- **THEN** 本次 generation MUST 以被拦截（`blocked`）结算且不发起 provider HTTP 请求
- **AND** 本次请求 MUST 不提交主要推理 attempt 预留
- **AND** 所属 `Host` 与 Session MUST 保持 `ready`，idle 后可接受新的有效输入或配置修正
- **AND** `RuntimeContextSource` 累计文本以及协议层 `submit`、WebUI `input.lookup`（`pocket-workspace.ts:1210` `inputReceipt`）、Catalog 投递与原请求查询的单条文本 MUST 不受写死的 65536 字符硬上限拒绝（超 65536 字符的合法上下文贡献与长文本投递 MUST 正常受理，并经产品 `submit → input.lookup` 与 Catalog 原身份查回一致，MAS `inform` 自身预算与富工具 `tool-output-limits-v1` 默认表维持不变）

#### Scenario: 预留后 onPayload 边界 check 拒绝阻止派发并保留已提交预留

- **WHEN** `#reserveAttempt("primary")` 已提交，随后在异步凭据解析之后的 `onPayload` 边界同步 `check()` 抛出拒绝
- **THEN** 运行时 MUST 阻止实际 provider HTTP 派发并以被拦截（`blocked`）结算
- **AND** 已提交的 1 次主要推理 attempt 预留 MUST 保留不退还
- **AND** 所属 `Host` 与 Session MUST 保持 `ready`

#### Scenario: 纯只读失败、零变更前置拒绝与结算后回调异常返回结构化错误

- **WHEN** 合作工具经 `executionFor(scope)` 调用纯只读方法失败，或调用单步变更方法返回携带 `effectState: "none"` 证明的前置确定性拒绝，或在子进程已退出且输出 spill 完整结算后调用方输出观察回调抛出异常
- **THEN** 运行时 MUST 向调用工具返回 `ok: false` 结构化错误封套并保持 `Host` `ready`
- **AND** 多步建父目录后写文件失败、已打开写入中途失败、未附带 `effectState: "none"` 证明的变更错误、未结算 `callback_error`、`cleanup()` 失联、策略投影协议损坏与未确认 Durable 存储提交 MUST 继续触发 `Host.markFailed` 或整条 Session 关闭

#### Scenario: 未转交前置失败、白名单结构化 onReport、无副作用任务终止与逐次门禁流式重试

- **WHEN** `prompt`/`steer`/`followUp`/`branch` 在尚未转交持久化前发生模型不可用或前置校验失败、只读缓存刷新遇到已分类瞬态读错、`onReport` 收到结构化 `Report`、原生任务以 `faulted`/`orphaned` 终态结束，或流式传输在产生不可逆输出前遇到瞬态网络/429/5xx 抖动
- **THEN** 未转交持久化的提交/排队/分支前置失败 MUST 按原请求身份结算为明确拒绝且 MUST NOT 触发 `#failSession`（生命周期切换不强置 `ready`）；已分类瞬态只读缓存错误 MUST 不直接熔断（日志完整性校验失败仍按失败域关闭，且未刷新成功前 MUST NOT 使用过期缓存继续派发）；已进入持久提交或 `sub.wait()` 后结果无法确认时 MUST 仍保持 `unknown` 并按所属失败域关闭
- **AND** 全局 `onReport` MUST 按结构化 `Report.kind` 与可验证单会话归属白名单隔离：仅明确携带有效 `conversationId` 且已证不涉共享状态的局部故障可隔离于该条 Conversation，`storage_failed`、缺省归属字段的 `extension_error`、`listener_error` 以及任何无法排除共享影响的未分类扩展故障 MUST 继续调用 `#failSession` 关闭所属 Session
- **AND** `faulted`/`orphaned` 任务终态 MUST 按任务、调用与持久回执核对：仅在已证无未决变更性副作用且无未确认持久化时结算对应任务/工具槽的明确失败记录，MUST NOT 覆盖已确认的输入提交或答案（`busy`/`ready` 由实际活跃 run 决定）；存在未确认写入、工具效果、清理所有权或 `unknown` 结算分支时 MUST 仍关闭所属失败域
- **AND** 底层流式瞬态重试 MUST 仅在每次实际 HTTP 重发前均重验当前授权、`AbortSignal`、尚未产生不可逆输出并取得独立 `RuntimeLimits` 预算预留的传输组合中启用（429 后撤权或预算耗尽时 MUST 零第 2 次 HTTP）；无法逐次重发门禁的 provider MUST 保持 `maxRetries: 0`，且原生 generation retry、`compaction.enabled: false` 与禁止自动重放 `"unsafe"` 工具均 MUST 保持

### Requirement: 先于恢复写入、按 Profile 归属的结构化安全批准边界与兼容声明重开

`@pakka/agent` SHALL 在启动 `pi-durable` 任何任务恢复或数据库写入事务之前，只读核验按 profile 归属的 `ProfileApprovalDescriptor`（结构化安全批准边界），并与兼容声明摘要（`declarationDigest`）分层治理。

#### Scenario: 落在安全批准边界内的兼容声明演进允许零副作用常规重开

- **WHEN** 打开既有存储时，Session 所有权与模式、有效目录根、以及**全部继续保留的已登记 profile（无论当前是否已有 Conversation 引用）**按归属的主模型访问模式（原生 `native-v1` 动态目录模式或 legacy profile bootstrap `{ endpoint, model }`）、完整辅助推理政策（含 `inference.configured.policies`）、`cwd` 及完整 `ExecutionConfiguration` 指纹（含工具与 `powershellPrograms`）、归属工具/facet 的 `callers`/`defaultAdmission`/`replay`、`codemode`/落盘许可与上下文源 `id`/`placement`/`refresh` 均与已持久化 `ProfileApprovalDescriptor` 匹配，仅文案、工具描述或参数 schema、有界输出上限、渐进暴露元数据或兼容版本号演进
- **THEN** 常规重开 MUST 允许打开原存储，在同一原生打开事务原子更新 `declarationDigest` 并记录版本化演进审计
- **AND** 重开路径 MUST 不执行模型调用、工具调用或后台任务

#### Scenario: 安全批准边界漂移或旧库无法证明原已批准时在零恢复写入前拒绝

- **WHEN** 常规重开检测到任一保留 profile 的 `ProfileApprovalDescriptor` 字段漂移，或旧 managed 单哈希库存在不可证明项（旧哈希不匹配、存在非空 `inference.configured.policies`、未持久化显式 `@cwdRoots` 导致无法证明历史物理目录根，或新权限字段偏离旧版等价默认值），或旧单 Host 存储 `provenance.json` 不匹配或尝试启用新版扩展权限能力（`codemode`、代理落盘、`replay: "safe"`、`opt-in` facet、扩大 `callers`，或 `placement: "durable-prefix"` / `refresh: "explicit"`）
- **THEN** 打开过程 MUST 在启动 `pi-durable` 任何恢复写入之前拒绝，数据库字节保持不变，且仅在本次打开已取得 writer claim 并确认存储句柄关闭后释放本次 claim
- **AND** 旧单 Host 在 `provenance.json` 匹配且仅使用旧版既有字段（含当次 bootstrap 传入的 configured 辅助推理政策）时，重开 MUST 允许按当次 bootstrap 新授权运行，且 MUST 不得将当次输入升格写入为历史持久批准的 `ProfileApprovalDescriptor`
- **AND** managed Runtime 的可迁移变更 MUST 经重构后的只读预览 `migrateRuntimeProfiles` 计算绑定完整结构化差异（含旧单哈希库 `旧哈希已知 / 旧结构化值不可证明 -> 拟批准值` 声明）的摘要，并按迁移后的批准模型集合核对全部已存 Conversation 的实际模型选择（若删除未引用 profile 会移除任一已存 Conversation 当前所选模型的最后一个批准来源，预览 MUST 列出须先重选模型的成员并阻止确认），在独占权下通过快照复验、模型可重绑校验与未完成工作门禁后原子提交；`provenance.json` 根身份、单 Host 存储以及删除 `default` 或在用 profile MUST 禁止迁移

### Requirement: 宿主全局发布权、轮末事务防 ABA 的会话级 opt-in AgentFacet 与扩展层封闭 codemode

`@pakka/agent` SHALL 在保留宿主全局 `AgentFacet` 发布权的前提下，支持在所属 profile 批准天花板内以单调 `facetAdmissionEpoch` 启停会话级 `opt-in` `AgentFacet`，并通过扩展层 `models: false` 关闭 `codemode` 模型工具面。

#### Scenario: 会话级启停 opt-in facet 保持 incarnation 稳定并在实际写入事务拦截 ABA

- **WHEN** 受控管理端口携带有效当前授权、精确 `ConversationRef` 与原请求身份，对宿主已全局发布且处于所属 profile 天花板内的 `defaultAdmission: "opt-in"` `AgentFacet` 执行启停
- **THEN** 运行时 MUST 保持 `ConversationRef.incarnation` 稳定，递增该 Conversation 的 `facetAdmissionEpoch`，并在同一原生事务更新 `ComposedProfileDoc` 与 `AgentDoc`
- **AND** 启用时 MUST 保留其他活跃扩展已通过 `tool_search` 装载的工具；停用时 MUST 清理该 facet 已装载工具并同步撤销其在途调用权限
- **AND** 任何将搜索结果写入 `AgentDoc.modelTools` 的事务 MUST 在该同一原子事务中联合校验会话级 `facetAdmissionEpoch`、会话准入状态与搜索捕获的宿主 `AgentFacet` 发布代次（`generation`），拦截在“搜索已返回、轮末尚未提交”窗口内发生的会话级停用再启用及宿主全局 `setEnabled(false) -> setEnabled(true)` 双层 ABA 迟到装配；忙碌态准入变更 MUST 在下一轮 generation `prepare` 合并为最终有效声明

#### Scenario: codemode 经扩展层封闭模型工具面、受控落盘并按双重授权执行内嵌调用

- **WHEN** 已批准启用 `codemode` 的 Conversation 装配并运行沙箱编排脚本
- **THEN** 宿主 MUST 通过 `createCodemodeExtension({ sandbox, models: false })` 装配扩展，实际注册工具集中 MUST 不存在 `pi.codemode.models.*` 子模型工具且沙箱不暴露脚本级文件系统/网络 API
- **AND** 每次内嵌工具调用 MUST 实时通过父 `codemode` invocation 存活/未撤权校验（含 `facetAdmissionEpoch`）与目标工具 `"tools"` caller 许可，未授权时零副作用拒绝
- **AND** 代理长输出或图像落盘 MUST 仅在当前批准执行环境允许临时写入时写入受管临时目录并随生命周期回收，只读 profile MUST 禁止落盘
- **AND** `Runtime.close()` MUST 等待全部沙箱 Worker 线程实际退出结算后返回

### Requirement: 统一计量的富工具契约、崩溃重放分级与 invocationFor(scope) 调用归因

`@pakka/agent` SHALL 统一升级合作工具与 facet 工具契约，支持崩溃重放分级、四维统一计量上限、多模态/结构化输出以及基于存活作用域的调用归因。

#### Scenario: 工具重放分级、四维统一计量上限与调用归因生效

- **WHEN** 合作工具或 facet 工具声明 `replay`（省略默认 `"unsafe"`）、输出上限与 `structuredOutputSchema`，并在执行期间调用 `invocationFor(scope)`
- **THEN** `invocationFor(scope)` MUST 返回经宿主核验的冻结 `ConversationRef`、`sessionId`、`conversationId` 与 `callId`，并在该次调用返回或中断后立即失效
- **AND** 运行时 MUST 按版本化默认限额表 `tool-output-limits-v1`（正文默认 `65536` UTF-16 code units 且正文自身 UTF-8 编码 `131072` bytes；媒体块解码后单块 `5242880` / 合计 `10485760` raw bytes；`structuredOutput` `262144` JSON UTF-8 bytes / 深度 `32`；`details` `131072` JSON UTF-8 bytes / 深度 `16`，根深度为 0；工具仅可收紧不可越过宿主硬天花板）强制校验四维上限，任一超限或 schema 校验失败 MUST 返回结构化工具错误
- **AND** 崩溃恢复时，仅 `replay: "safe"` 工具可在当前重开授权下自动重放；未决 `"unsafe"` 工具调用 MUST 按中断未知副作用结算

### Requirement: 请求级确定性前缀上下文槽与公共区间契约对齐的下游分纪元投影

`@pakka/agent` SHALL 维持 `EntryArchive` 严格单调追加，通过请求级 `durable-prefix` / `ephemeral-tail` 槽位与 `ContextFrame.contextSlots` 支撑确定性宿主前缀组装，并在遵守原生公开上下文规则与统一区间契约的前提下放行下游对未编辑中途增量 `pi.system` 的连续跨段摘要。

#### Scenario: 请求级 durable-prefix 宿主前缀分区稳定且撤权或换目录时完整移除

- **WHEN** `RuntimeContextSource` 声明 `placement: "durable-prefix"` 并参与主请求组装
- **THEN** 运行时 MUST 在 `beforeRequest` 请求信封阶段按稳定键序与固定时间戳将其合入前导 `system` 消息的宿主前缀分区，且 MUST NOT 将其内容写入 `EntryArchive`
- **AND** 内容与有效作用域未变时，宿主前缀分区跨轮序列化 MUST 逐字节恒等，`ContextFrame.contextSlots` MUST 公开各已挂载槽位的只读 `placement`、`refresh`、UTF-16 code units 长度与内容指纹
- **AND** 当来源撤权、切换目录或返回 `text: null` 时，原文本 MUST 从当次待发请求中完整移除（同时适用于 `supportsMidConvoSystemMessages` 为 `true` 与 `false` 两种 provider，且不以未折叠尾部变化时的 provider 缓存命中作为宿主硬保证）

#### Scenario: 显式刷新上下文源固定进程内快照并由受控端口按需重载

- **WHEN** `RuntimeContextSource` 声明 `refresh: "explicit"`，并在同一 `(ConversationRef, cwd, skillsKey)` 作用域内经历多轮对话，或通过受控端口调用 `refreshContextSources(ref, options)`（空闲态或工具执行期间）
- **THEN** 运行时 MUST 仅在进程内按 `(sessionId, conversationId, incarnation, cwd, skillsKey, sourceId)` 缓存不可变快照（`skillsKey` 区分缺省全部与空数组 `[]`；MUST NOT 写入 `EntryArchive`；重开后首次主请求重新按当前授权 `render()`）；`cwd`、`skillsKey`、`incarnation` 变更或会话/Runtime 关闭时 MUST 即时清除快照；每次主请求 `beforeRequest` 与 `onPayload` MUST 继续同步执行与单次 `render` `AbortSignal` 解耦的 `check()`，发现撤权或拒绝时 MUST 清除快照并阻止派发
- **AND** 每个精确六元槽位 `(sessionId, conversationId, incarnation, cwd, skillsKey, sourceId)` MUST 维护单槽单飞状态 `empty | filling(epoch, fillId) | ready(epoch, fillId, snapshot)` 与唯一单调 `fillId`：当 `eager: true` 清槽递增至代次 `E` 处于 `filling(E, F_eager)` 期间，同槽到达的普通 `beforeRequest` MUST 等待并复用该在途预热结果（等待受普通请求自身 `AbortSignal` 约束且取消普通请求不中止预热），不得在同代 `E` 上并发启动第二个覆盖性 `render()`；任何异步填充发布时 MUST 校验槽位仍精确处于 `filling(expectedEpoch, fillId)` 与完整六元键，失败方 MUST 仅在槽位仍精确处于 `filling(expectedEpoch, fillId)` 时清回 `empty`，MUST NOT 覆盖或删除已发布的 `ready` 快照或属于其他 `epoch`/`fillId` 的槽位
- **AND** `refreshContextSources` MUST 校验当前授权、精确 `ConversationRef`（工具触发时另校验存活 `ToolInvocationScope` 绑定同一 `ConversationRef`）与目标集合（省略 `sourceIds` 作用于当前 profile 全部已批准 `explicit` 来源；显式传入未知、未获准或 `per-request` 来源 MUST 拒绝），保持 `ConversationRef.incarnation` 稳定且不干扰在飞 HTTP 请求
- **AND** `eager: false`（默认懒刷新）MUST 将目标槽位清回 `empty` 并递增 `contextRefreshEpoch`，使下一次主请求重新执行 `render()`；`eager: true`（预热刷新）在清槽、递增代次并转入 `filling(E, F_eager)` 完成预热 `render()` 后，MUST 在转态 `ready(E, F_eager, snapshot)` 与返回摘要前重新同步校验当前调用权、精确 `ConversationRef`（及存活工具 scope）与来源 `check()`，成功发布后下一次主请求 MUST 直接复用该已预热快照（仅重做同步 `check()`、新增 `render` 为 `0`），预热失败、失权或竞态失配 MUST 不回退旧快照、返回结构化错误且 MUST NOT 触发 `Host.markFailed`

#### Scenario: 前导基线 pi.system 保持原生排序且未编辑增量可被跨越并原序保留

- **WHEN** 持有 `real_context.write` 的策略投影器或 `SourceJob` 对包含中途 `pi.system` 增量的历史提交连续区间操作
- **THEN** 无论是否安装下游投影器，宿主均 MUST 按 `pi-durable` 原生公开上下文规则（含 `leadWithSystem`、`edit` 与 `pi.reset`）维持有效前导基线 `pi.system` 排序
- **AND** `replacements[].sourceEntryIds` 与 `SourceJob.targetEntryIds` MUST 仅列明有序非系统对话条目（被跨越的未编辑中途增量 `pi.system` 条目不列入目标 ID 且不可被替换或省略），宿主在展开区间时 MUST 按原序保留其间夹带的未编辑中途增量 `pi.system` 条目
- **AND** 经编辑的 `pi.system` 条目、宿主压缩摘要（`host-summary`）与上下文重置（`pi.reset`）边界 MUST 既不可列入目标也不可被跨越

### Requirement: 已配置辅助模型的来源绑定与派发核验

宿主 SHALL 按已接纳操作、SourceJob 和实际模型请求分别限制派发资格；单发和连续修正使用同一来源契约。

#### Scenario: 目录为同一模型构造等值对象

- **WHEN** 目录、Provider、访问代际和完整模型定义保持不变，原生文件目录或同值覆盖返回新对象
- **THEN** 具备当前授权且已取得预算的合法请求 MUST 可向原目标派发，策略仅获得受控结果与回执

#### Scenario: 扩展已接纳至实际发送之间变更访问

- **WHEN** 已授权的产品扩展操作正在查重、准备模型、登记工作、解析凭据或生成下一轮修正，所选 Provider 发生登录、登出，或相关目录刷新、失效、切源或切回原值
- **THEN** 旧操作的待发请求 MUST 在派发前拒绝，原地址和替代地址均不得收到该请求；不得释放已提交的预留
- **AND** 已确认的本地派发拒绝 MUST 保留失败结果，恢复不得把该拒绝作为未执行计划重送；效果未知仍隔离
- **AND** 当前授权内既有回执查询、无关 Provider 与另行接纳的新操作 MUST 独立可用

### Requirement: 同请求预演、可信上限与投影采用

Runtime SHALL 允许当前投影器按同一工作与有效 basis 无效果地重复预演，按受信任路由的显式硬限检查实际编码，并在派发前核对授权、协议、请求指纹与采用回执。

#### Scenario: 输入刚好达到硬限或缺少可信编码

- **WHEN** 只有预演后的完整请求能确定输入规模
- **THEN** 宿主 MUST 保留原生输出策略；无硬限时不因计量缺失拦截，已知等于硬限时允许通过容量门，明确硬限下缺少可信编码或最终仍超限时只拒绝当次派发

#### Scenario: 预演后已改变版本、正文或授权

- **WHEN** 投影器请求同时采用 journal 记录，实际派发前基线或授权变化
- **THEN** 宿主 MUST 阻止失效的派发，只将真实提交的采用版本关联到原尝试，保留获准的原文和已知计量

### Requirement: 原工作核对、输出调整与显式继续

Runtime SHALL 保留已接纳输入、已纳入纠偏、完整工具组和所有主尝试的关联，分别记录预留、可能发送和匹配结果。原操作核对不得引起新模型或工具效果。

#### Scenario: 拒绝来自输入与输出之和

- **WHEN** 唯一 HTTP 拒绝、原请求、模型、输入、输出和总量能相互核对，无输出、余量至少 4096 且没有未决前序
- **THEN** 重新取得来源、授权、队列及预算许可后 MAY 仅将输出调整为准确余量并再发一次，保存两次独立尝试；输入超限、断线、证据矛盾或切源时 MUST NOT 自动重发

#### Scenario: 原工具已完成，下一跳明确未发

- **WHEN** 重开原 Conversation 并查到本地拒绝，原停点、当前目标与工作版本一致，工具组完整且无余队或未决前序
- **THEN** 宿主 MUST 只在有效授权下原子提交一个原生继续及其身份关联，保留原回执与效果；竞争失败者只能查回或被拒绝

#### Scenario: 凭据准备失败与收包后断线都留下模型错误

- **WHEN** 主尝试保留了未进入 Provider 的准备期证据，停点后仅有其原任务和模型匹配的空错误终点
- **THEN** 宿主 MUST 按确定未发核对本次尝试，保留更早已确认的路由拒绝；缩输出前的联合拒绝仍阻止原路由按原大输出继续
- **AND** 宿主 MUST NOT 仅凭模型错误、空输出或缺失 HTTP 状态推断未发；存在部分输出、未决发送或失败后编辑时不得继续

#### Scenario: 服务商确认输入超限

- **WHEN** 用户换路或对当前工作与同一路由显式授权一次裁切
- **THEN** 宿主 MUST 按当前设置重新投影，原路由须满足授权目标且取得真实采用回执；失败的授权尝试或其他路由的拒绝不得释放此约束，下一次操作重新核对

### Requirement: 面向共享宿主的只读增量观察流

`@pakka/agent` SHALL 提供绑定精确 `ConversationRef`、每次投递同步 `read` 权限核验与主动撤权断流、有界缓冲隔离的只读增量观察流。

#### Scenario: 空闲态主动撤权即时注销且慢消费者经 observationRevision 重同步

- **WHEN** 宿主为精确 `ConversationRef` 建立只读增量观察流订阅
- **THEN** 每次推送不可变冻结增量事件（文本/思考 delta、工具调用与 `codemode` 嵌套进度）前均 MUST 同步复查当前 `read` 权限
- **AND** 即使会话处于空闲状态，收到撤权、取消信号、`incarnation` 轮换、会话停止或 `Runtime.close()` 时，运行时 MUST 立即清空缓冲队列并同步注销订阅
- **AND** 当慢消费者导致有界缓冲溢出时，运行时 MUST 保持有界缓冲隔离使慢消费者不阻塞模型执行路径，并向消费者发送携带当前进程内 `observationRevision` 的 `resyncRequired` 事件以触发权威快照重同步
- **AND** 当观察快照或历史预览分页遇到超出单页/快照字节或访问节点预算的单条记录或大参数工具卡时，运行时 MUST 降级为连同游标可落入整页 `maxBytes` 预算并可向前翻页的显式截断最小有界预览摘要，MUST NOT 整体拒绝观察或阻断翻页；仅已发布且版本匹配的持久字段附带固定原文按需读取引用（不放松原文读取授权），未发布 live 参数或源端已丢弃输出 MUST 标为仅预览/源端已截断且 MUST NOT 伪造原文引用
