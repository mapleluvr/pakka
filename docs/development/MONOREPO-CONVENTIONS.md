# Pakka monorepo 仓库规范

状态：当前采用的仓库规范。`@pakka/agent` 保留现名；agent、MAS、DevPack、protocol/client、server/CLI 和 WebUI 均已有实际消费者。

当前契约见 [ARCHITECTURE.md](ARCHITECTURE.md)、[API 参考](../reference/README.md)及对应公开声明。工作接续见[工作入口](../OVERVIEW.md)。

## 1. 目录与命名

下图用于当前源码定位；独立前端边界已采用，实施阶段见[分仓规划](../changes/independent-webui.md)。`apps/webui` 的混合实现不是应整体搬到新仓的目标结构。

```text
pakka/
├── packages/
│   ├── agent/                 @pakka/agent：受控运行时与权限执行边界
│   ├── mas/                   @pakka/mas：资源、所有权策略、A2A 与恢复
│   ├── protocol/              @pakka/protocol：browser-safe schemas
│   └── client/                @pakka/client：共享连接与受控请求
├── apps/
│   ├── server/                装配、认证、transport 与 worker 启动
│   ├── cli/                   操作员命令入口
│   └── webui/                 @pakka/webui：pakka-webui 工作台与公开扩展 SDK
├── product/                  固定外部交付物与显式产品装配清单
│   └── vendor/               当前 frontend、SDK 与扩展归档
├── consumer/                  仓库外打包归档消费与声明探针（零下游反向依赖）
├── patches/
│   └── pi-durable/<revision>/ 固定基线、源码 patch、构建锁与产物身份
├── scripts/                   仓库构建、打包、边界扫描与验证运行器
├── docs/                      契约、状态和验证摘要
└── artifacts/                 被忽略的本地构建与调查输出

外部独立仓库（单向消费 pakka 公开 exports）：
├── mapleluvr/pakka-dynamite      @pakka/dynamite
├── mapleluvr/pakka-mas-devpack   @pakka/mas-devpack
├── mapleluvr/pakka-memo          @pakka/memo
├── mapleluvr/pakka-rsi           @pakka/rsi
└── mapleluvr/pakka-webui         独立前端与 @pakka/webui-sdk
```

package/app 的建立以实际消费者和可执行路径为依据；产品组成见[产品预期](../state/product.md)。

`packages/` 放可复用库及 extension；`apps/` 放可执行产品与 composition root。pakka-webui 前端及纯浏览器 SDK 在独立仓库维护，Pakka 保留 Node 装配与后端服务并消费固定前端产物；服务 protocol/client 继续由 Pakka 维护并提供独立消费制品。确切 SDK 包/出口按真实消费者形成，不预建空包，也不为旧 WebUI/SDK 兼容保留 facade。进程部署拓扑与 package/repository 数量分别设计。

RSI、MAS、Memo 经自身插件实现可视化、控制和业务管线，按公开 SDK 和服务契约组合；宿主与领域职责见[WebUI 声明](../state/webui.md#前端宿主接入与交付)。

`@pakka/agent` 是宿主与权限执行包的正式名称。文档可用“gate 职责”描述其作用；生产 import 和 metadata 使用同一名称。

## 2. 职责与依赖方向

| 组件                 | 拥有的职责                                                                      | 不应获得的职责                                                      |
| -------------------- | ------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| `@pakka/agent`       | Pi 适配、身份与 capability、admission、生命周期、请求授权、受控存储和 inference | MAS 算法、Dynamite 算法、产品 UI 和默认装配                         |
| `@pakka/mas`         | 资源登记、membership、所有权策略、消息路由、投递恢复与编排                      | 原始 Pi handles、模型凭据、另一个权限内核或复制的 Durable scheduler |
| `@pakka/mas-devpack` | 独立仓库中的工具、指令、调用 scope 与公开资源服务                               | 自行授予权限、开启任意 endpoint、直接管理 storage/进程              |
| `@pakka/dynamite`    | 编号、窗口、reduce、摘要计划、策略记录及 Pakka binding adapter                  | 直接发送主输入、获取凭据、绕过 inference 预算或依赖 MAS CLI         |
| server / CLI / GUI   | 产品装配或客户端入口                                                            | 在客户端重建权限、直接读写宿主内部文件或修改 Pi 对象                |
| Durable patch        | 下游 Durable 契约与可重建产物                                                   | 安装后动态修改另一份 Durable、MAS 产品逻辑                          |

目标调用方向：

```text
server bootstrap ──→ @pakka/agent + @pakka/mas + 可选 extensions/策略
@pakka/mas       ──→ @pakka/agent 的受控 runtime ports
MAS DevPack      ──→ principal-bound MAS port
pakka 默认入口    ──→ @pakka/webui 产品启动装配
CLI --connection / GUI ──→ MAS client 或服务接口
Dynamite adapter ──→ principal-bound StrategyBinding
@pakka/agent     ──→ 固定的 patched Durable + pi-ai/chord
```

MAS 和 Dynamite 不依赖 CLI；agent 不反向 import MAS、DevPack 或 Dynamite。`apps/` 可以装配库，核心库不能依赖 app。可选 extension facet 只消费其需要的公开 SDK：浏览器 UI 面归独立前端，Backend/Agent 服务面归所属后端；不得 import executable、私有 store/router/backend startup。Agent-only 不加载 WebUI；纯 SDK 的 runtime/声明图、GUI-only/headless 与标准安装分别验收。默认启用、工具组合、模型配置来源、认证、预算与 worker 隔离由受信任 bootstrap 明确装配；产品不再用 Agent profile 列表充当模型目录或另加逐模型 ACL。

MAS policy 决定资源关系和可授予的动作；agent 在实际效果边界绑定调用身份、目标与有效期，并执行授权。MAS 通过窄端口完成登记和编排，不能取得可任意调用的原始事务或 Harness。可信 bootstrap 的控制端口与 agent-facing 端口必须分别授予。

库之间只 import 已声明的 package exports；禁止跨包引用 `src/`、`dist/`、workspace 路径或 sibling checkout。内部子模块优先留在所属包中；只有真实消费者和独立契约出现后才拆成新包，不建立无归属的通用 `utils` 包。

### 2.1 独立能力与下游适配

独立 package/repo 以自身的 provide-as-is 能力和产物契约形成解耦边界。在一条依赖关系中，被依赖方是上游，使用其能力的依赖方是下游。上游负责面向通用下游的最小而充分的能力集合；下游负责把这些公开能力组合、转换为自身业务语义。最小性约束接口与职责，充分性要求下游能据此完成实际需要的行为。

下表表示能力依赖方向，箭头为**依赖方 → 被依赖方**：

| 依赖方   | 被依赖方      | opt-in 被依赖方 |
| -------- | ------------- | --------------- |
| Memo     | Dynamite、MAS | RSI、EI         |
| Dynamite | MAS           | EI              |
| RSI      | EI、MAS       | —               |

这些关系规定组件之间的能力组合；公开入口、实际依赖声明和支持的安装配对分别按消费路径核验。可选组合由下游或宿主显式装配，未启用时保留核心能力的独立使用路径。包依赖与进程、Session、存储所有权分别设计。

- 上游按自身对象、权限、版本、效果与错误契约提供通用能力和原样产物；其契约可随真实通用能力缺口演进。
- 下游拥有格式转换、来源登记、业务映射、组合流程及自己的发布边界。例如 Memo 对 Dynamite 的图书馆适配属于 Memo/消费者，Book 仍由 Dynamite 服务。
- 能力是否充分，通过实际公开消费路径核对。接口数量少但迫使下游访问私有状态或复制上游核心机制，不满足充分性；把下游专有业务加入上游，也不满足解耦目的。
- 变更先区分上游自身契约缺陷、通用能力缺口和下游适配缺陷。已有能力足够时修正下游适配；确有缺口时，以通用能力表述演进上游，并分别验证能力本身与下游组合。
- 审查与测试按上述职责归属验收。某个下游场景失败是调查入口，修复位置和接口形状由能力分析决定。

## 3. Pi、扩展与权限边界

生产 Pi 执行和存储的可变对象继续封装在 `packages/agent/src/durable-adapter.ts`；多 Conversation/Session 支持也经过该适配边界。可信 bootstrap 可以构造或注入原生 `Models`/getter，WebUI 产品通过公开 Coding Agent `ModelRuntime` 加载模型与认证配置，但不构造 `AgentSession`；独立 agent SDK 不依赖 Coding Agent。操作型调用方接收冻结 DTO 与身份绑定的命令 closure，不能读回凭据或原生可变对象。测试 oracle 不进入生产 graph、声明或安装产物。

[WebUI/扩展契约](WEBUI-DEVELOPMENT.md)定义可选 Agent、Backend、WebUI、Client facets，包含版本、激活/卸载、受限服务端口与 generation/invocation 生命周期。用户授权安装插件即确认代码可信，不代表每个被邀请人获得其业务权限，也不构成恶意插件沙箱。领域插件通过相同的公开插槽实现；WebUI-only 不自动安装模型工具，Agent-only 不依赖 Web 产品启动。包入口不得通过自动发现、import 副作用或直接注册原生 Pi hook 绕过受控接口。

普通 hook 抛错仍可能被 Durable report-and-skip。拒绝生成使用受支持的 block/check 路径，在全部 hook 之后和 provider payload 边界重验；不以错误日志代替零 HTTP 证据。

工具参数中的 `from`、principal、owner 或目标 ID 只能作为数据，不能自证权限。宿主根据实际调用 Conversation、task/invocation 和已认证主体确认来源。旧 invocation、旧 lease、复制或序列化 capability 不得取得新的权限。

## 4. 身份、所有权与故障域

| 概念                            | 必须保持的含义                                                             |
| ------------------------------- | -------------------------------------------------------------------------- |
| Durable Session / storage scope | 一条原子提交线与持久化域                                                   |
| Harness                         | Session 上的调度与运行时                                                   |
| Conversation                    | transcript、active context、inbox、agent 配置与 provider identity 的作用域 |
| provider session identity       | provider affinity 身份；与上述持久化域分别记录                             |
| principal                       | 已绑定的调用主体                                                           |
| task ownership                  | Durable 的等待、取消和完成传播关系                                         |
| MAS ownership / grants          | 应用层资源控制与授权关系                                                   |
| AgentRef / SessionRef           | 可寻址的逻辑引用；引用本身不提供 authority                                 |

Pakka `sessionId` 标识宿主持久域；Conversation ID 和 provider identity 各有独立含义。DTO 与 receipt 显式绑定目标 Session、Conversation、incarnation/generation 及相关 principal/lease/invocation，字段由其公开契约维护。

上下文 owner、frame、projection permit、输入 admission 和策略产物必须绑定目标 Conversation。多 Conversation 的策略记录至少以 Session、Conversation、strategy、journal kind 分域。Session 级总预算与 Conversation 级预算分别定义，不能因新增 agent 自动重置或扩大已消耗额度。

Durable ownership 是生命周期关系，不是 ACL。应用 ownership 变更不能伪装成重写原生不可变 owner edge。长期成员、task-owned worker 与 background anchor 的取消/等待语义必须分别定义。

创建能力分开表达三个维度：

- 位置：已有 Session 或新 Session。
- 寿命：task-bound、长期存在或临时使用。
- 执行隔离：同进程或独立 worker/process。

新 Session 不自动代表新进程；同进程多个 Harness 仍共享 OOM、进程退出和运行时风险。同 Session 的 storage poison 影响整个提交域。Conversation/task 局部失败、Session 失败和进程退出分别上报；当前单 Host 的 fail-closed 行为不能在结构调整中被静默放宽。

每个 storage 只允许一个存活 writer。跨进程访问通过有明确 owner 的 worker 和消息端口完成，不能让多个 Harness 同时打开同一 storage。

当前 Durable 没有公开 Conversation 物理删除接口。`temporary`、reset、compaction 和 task 结束均不代表历史被删除。生命周期操作采用停止准入、abort/drain、retire/tombstone；物理 GC 必须另有保留规则和对 fork、task、receipt 引用的完整检查。未知效果或仅已请求 abort 不足以证明可回收。

## 5. A2A 与初始化

通信权限和管理权限分别授予。域内发现、发送和回复可以比 configure、steer、abort、retire 更广；收件方准入、预算、限流和退役规则仍须执行。允许通信不隐含读取完整 transcript、修改目标上下文或删除目标的权利。

消息 envelope 明确 message/request identity、经宿主确认的来源、目标、payload、关联与回复关系。普通消息、steer、follow-up 分别使用原生 admission/placement 语义；被动消息是否触发生成、如何进入模型上下文必须明示，不能自动拼接全部其他 agent 的历史。

投递 receipt 分别说明传输接收、目标 admission、queued/placed 和生成终态。目标 admission 不等于运行成功；超时、断线或 abort 请求后无法确认的状态保留为 `unknown`。幂等 request ID 去重不是 provider/tool execution 的 exactly-once 保证。同 key 的 payload/mode 冲突必须在受控边界拒绝。

同 Session 内的创建、agent 配置、初始文档和 membership 可以经受控端口放在同一次 Durable commit；provider 调用、环境分配和工具效果不能放进该原子性声明。已确认拒绝与无法确认的 commit/adoption 结果分别记录；unknown 不能推断成回滚成功。跨 Session 使用可恢复、幂等的 enrollment/activation 和 outbox/inbox，保留中间状态，不声明分布式原子提交。

跨重启的请求去重必须由目标侧持久 admission/inbox 记录与 Durable submission 身份共同支持，明确 payload 冲突检查、存储原子边界和记录保留期；Host 的进程内直接输入回执 ledger 不足以证明这一性质。可恢复运行状态与运行时 authority 分开恢复，旧 capability 不复活。

长期通信保存逻辑地址和 durable receipts，由 broker/reporter task 重新取得当前权限；不持久化 invocation-bound ConversationHandle 或 capability。

## 6. 协议与客户端的抽取条件

`@pakka/protocol` 与 `@pakka/client` 已有实际浏览器／CLI 消费。Headless v1 保留显式 loopback token 边界；pakka-webui 使用独立 version-2 schema/client 入口、person-scoped read model 与 SSE。产品范围见[产品声明](../state/product.md)，对应开发接口见 [WebUI 规范](WEBUI-DEVELOPMENT.md)。

协议层只包含可序列化引用、命令、事件、错误、receipt、runtime schema 和版本协商；不能依赖 Node 文件系统、Pi runtime、server 启动或进程内 capability。TypeScript interface 不能替代消息 runtime validation。

远端客户端使用认证身份和服务端授权。跨网络 authority 若需要传输，须单独设计可撤销、可审计的授权机制；不能把现有 WeakMap token JSON 化。操作型客户端不能取得已保存的模型/provider 凭据、原始 Harness 或直接写 storage 的能力；连接服务所需的认证使用独立 scope。WebUI 原生认证表单可以一次性提交用户输入的凭据，提交后清空且不写入页面持久存储，不提供已存密钥回读；CLI 的可信本地启动装配与其远端协议客户端模式分别处理。

## 7. Durable patch 与包发布

`patches/pi-durable/<revision>/` 是构建与兼容性输入，不是安装时执行的 runtime package。agent 只使用一份受支持的 patched Durable 实现，不能同时依赖 patch wrapper 和另一份自行解析的上游 Durable。

保留固定 commit、source patch、build lock、回归测试、artifact hash 和追加式 [兼容性账本](../PI-DURABLE-COMPATIBILITY.md)。不得修改已安装依赖、fuzz-apply 到新版本、改写旧账本结论或用根 overrides 代替消费者契约。补丁等价行为及移除条件见[补丁声明](../state/durable-patch.md)。

当前 `npm run pack:agent` 的 staging/bundle 路径继续有效。任何目录或打包调整都必须验证安装产物；不改用已被 guard 拒绝的 hoisted workspace raw pack。私有 package 保持私有，文档采用不构成发布或推送授权。

每个库维护真实 exports、声明、构建范围和依赖。版本根据公开行为/DTO/schema 的兼容变化推进，不能让相同 `0.1.0` 代表任意新字节和不同受支持行为。未发布开发产物另外固定 commit、tarball SHA/integrity、patch identity 和运行工具链；版本号不能替代构建身份。

## 8. 外部组件与验收

默认 `pakka` 产品由受信任 bootstrap 装配 Dynamite，上下文政策见[产品声明](../state/product.md)。独立 SDK/headless 宿主选择自己的策略；agent 的依赖方向保持独立。程序化接入遵循[持久化契约](../state/dynamite-persistence.md)，headless server 可选贡献遵循通用的 `@pakka/server/contributions` 契约（见[领域独立仓库](../state/domain-repositories.md)）。

`@pakka/dynamite` 继续位于 [mapleluvr/pakka-dynamite](https://github.com/mapleluvr/pakka-dynamite)。其 engine/ports 与 Pakka adapter 可以在同一包内分层；engine 与 adapter 使用明确端口分层；算法通过宿主 inference/source 端口取得批准能力。

`product/` 保存当前产品所需的固定外部归档和清单。Dynamite 领域测试在独立仓库维护，Memo 的 Book 组合用例位于独立 `pakka-memo/consumer/history`；产品安装验证由 `scripts/pack-smoke.mjs` 承担。历史来源与许可见 `docs/archive/integrations/`。外部 checkout 位于忽略目录或显式 sibling 路径；固定源码和归档摘要，避免浮动 HEAD、机器绝对路径与共享 node_modules。经核对的产品 vendor 与 Durable vendor 按各自交付契约纳入 Git。

必须同时保留 source/workspace 回归与仓库外安装验收。安装消费者不携带根 overrides、不解析 workspace 私有源码、不加载 oracle；检查实际 exports/声明/依赖，并对本地确定性 HTTP 与真实 storage 断言效果。

权限、持久化、scope、wire 或恢复边界改变时，需要可重复的失败先行回归，以及实施阶段的独立只读对抗复审。证据记录实际 commit/产物、请求与工具次数、终态、原始存储、命令结果和残余限制；测试数量本身不能证明产品能力。纯文档修改检查内容、链接与格式，不要求重跑无关模型集成矩阵。

## 9. Repository 拆分规则

| 组件                                | 当前选择                              | 重新评估的条件                                  |
| ----------------------------------- | ------------------------------------- | ----------------------------------------------- |
| agent / gate 职责 / Durable adapter | 同仓、同包                            | 存在真实独立消费者、稳定端口和独立发布需要      |
| Durable patch                       | Pakka 内版本化 patch                  | 有其他 downstream 消费者和独立发布/回归流程     |
| MAS 基本能力 / DevPack              | MAS 留 Pakka；DevPack 独立仓库        | 按公开能力、工具与用户交互职责维护              |
| Memo / RSI                          | 各自独立仓库                          | 领域服务、适配、工具和 UI 由各自仓库维护        |
| Dynamite                            | 保持现有独立仓库                      | 通过固定版本的跨仓验收维护兼容                  |
| pakka-webui                         | 独立前端仓库；Node 产品装配留在 Pakka | 先独立消费/最小真实切片，再搬仓并按固定制品验收 |
| CLI / server                        | 同仓应用                              | 出现独立维护、发布或部署需求                    |

独立 package 可以拥有自己的版本而留在同仓；独立进程也可以由同仓应用启动。只有消费契约、release 和集成验收均可独立时才拆 repo。涉及上游材料时保留来源、许可和固定版本；跨组件接入由公开契约和固定安装消费者核对。
