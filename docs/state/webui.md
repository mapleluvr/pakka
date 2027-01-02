# WebUI 服务与扩展

[核对原操作](../reference/WEBUI-SERVICES.md#核对原操作)：三路 RPC 在 Client 上区分本地取消与服务裁定；读结果按当前任务采用，合格写回执按原号保留。当前管理者只可查本人对应的原始会话元数据回执，旧代次不授予写入资格。

支持[主生成重试](../reference/GENERATION-RETRY.md)的节点单独发布 `generation-retry.read`，授权用户可按原条目读回次数和资格，跨页按原操作核对。重连或倒计时到期只触发读取。旧端保留原生记录和输入。

## 前端宿主、接入与交付

pakka-webui 是独立维护、构建和发布的前端。前端宿主拥有共享 React 19 / TypeScript/TSX / Astryx 环境、通用容器、导航、组件和插件实例；Pakka 接入层负责认证接线、公开客户端、资源解析、发现与受控调用。执行、权限、持久化、Backend 服务和 Node 产品启动由 Pakka 管理。

前端和插件通过公开 SDK、协议及固定制品消费能力；浏览器安装/构建与后端源码和运行时依赖分离。Pakka 默认发行选择明确版本/hash 的前端产物，`pakka` 启动直接提供这些字节。WebUI 服务使用 `/pakka-webui` 命名空间，独立开发通过保持 Host/Origin/Cookie/CSRF 边界的同源代理联调。

服务契约、UI SDK/renderer 和资产身份分别声明兼容性；不兼容在相应安装、加载或功能启用前明确呈现。职责、源码位置与公开接口见[架构说明](../development/WEBUI-ARCHITECTURE.md)。

完整前端静态归档及受支持组合固定于 [产品装配](../../product/README.md)，UI SDK 归档独立供插件构建消费。部署方从获准记录取得归档与 manifest 摘要并在解包前核对归档；可信 Node 装配在 Session 打开前核对 manifest、资产格式、服务版本、HTML 入口与文件字节。切换前端保持原 Session 的正常停止和显式重开语义；前端回退不还原数据库、不取消工作、不抹去 unknown。

RSI、MAS、Memo 的可视化、业务控制及管线由各自插件按[开发契约](../development/WEBUI-DEVELOPMENT.md)实现，不进入 WebUI 核心领域模型。宿主负责通用页面/容器、资源导航、连接、受控命令/操作观察和插件生命周期；所属服务保留对象、授权及持久效果。插件系统按公开能力满足这些需求，真正的通用缺口须先由消费路径证明，不为某个领域新增私有核心接缝。

采用与任务见[独立插件规划](../../openspec/changes/plan-independent-webui-plugins/proposal.md)；远端需求见[通用插件能力](../requirements/WEBUI-PLUGIN-CAPABILITIES.md)。

## 默认启动与停止

`pakka` 无参数启动前台 WebUI；`--connection` 保留协议客户端。Session 预算默认为三个独立的 0（不限制），控制和新建子 Session 使用同一启动规则；已有有限政策及消耗不会因升级自动清空。默认本地产品无需宿主 JSON 或已选模型，模型配置来自 Pi agent directory。PAKKA_HOME 保存已选启动来源、工作区、原控制 Session 和数据；首次启动绑定当前目录，之后重开该已记录工作区，不因 shell 当前目录改变而替换存储。高级 JSON 或可信模块仍可显式选用。

初始 owner 登录链接只写入新私密文件并用于登录 fragment，不打印密钥。正常停止关闭 owned 资源后释放 writer；关闭网页不停止工作。`--no-open` 不调用 OS 浏览器。未确认启动要求显式 `--recover` 或同一 reopenSessionFile；恢复核对原定位，不猜测缺失状态、不清 writer 锁、不创建替代库或重放输入。启动和重开不提交模型工作。

本机启动器通过 `pakka pair` 签发一次性设备配对码。独立的回环监听端口和每次启动随机生成的控制凭据位于 `<dataDir>/pair-control/active.json`，读取时校验文件及目录的私有权限。指定 `--owner-file` 时还会校验该私密文件及其与节点的关联。浏览器兑换初始登录链接后，该链接失效，本机仍可签发配对码。

可信本机宿主通过同一私密监听器调用 `GET /pakka-webui/local-status` 和 `POST /pakka-webui/local-stop`，全部控制路由使用 `X-Pakka-Pair-Control`。监听器只绑定 `127.0.0.1` 的临时端口，核对精确 Host、43 字符随机凭据及恒时比较；浏览器、Cookie、Authorization、代理转发或 Fetch 元数据头均以 403 拒绝。控制凭据只在本机私密文件保存，正常关闭时移除该文件。

状态响应包含进程、节点、启动、监听器、端点和原 Session 身份；owner 文件、ready 启动记录、启动来源与维护定位全部落盘前返回 `503 {"error":"OPENING"}`。停止操作只有可信宿主注入回调时启用，接受空正文或最多 64 字节的空 JSON 对象；先完成 `pakka.local.stopping` 响应，再幂等请求正常关闭。该响应确认接纳停止请求，实际进程退出及 writer 释放仍须分别观察。状态请求拒绝非空正文，控制路由拒绝查询参数；未启用的停止入口返回 404。相关采用与场景见[本机宿主控制](../changes/local-host-control.md)。

设备使用 Bearer 访问 Pocket RPC、扩展 RPC、服务、清单、资产和 SSE 时，`X-Pakka-Person` 与 `X-Pakka-Server` 必须匹配当前 Person 和监听实例。Pocket `hello` 可省略这两项以取得绑定。SSE 也接受 `expectedPersonId` 和 `expectedServerId` 查询参数，同时提供的绑定必须一致。

`GET /pakka-webui/modpack` 中可读取的 WebUI 资产提供 `url`、`sha256` 和字节数。带正确 `?sha256=<digest>` 的 URL 允许私有不可变缓存。相同版本的无摘要 URL 使用强 ETag 并要求重新验证。服务只返回当前已发布快照的字节。

## 人类身份与资源

实时流的每个目标绑定当前登录的撤销通知与连接寿命。登录截止和主动撤权在空闲时仍终止观察，载荷交付前逐次核验。一个目标失效可结束整条多目标流；独立流按自身登录和目标判断。管理员变更人员授权时，原有登录按既定策略失效。观察不延长通用短期授权、邀请、材料或插件调用的时限。

pakka-webui 的人类身份与权限由服务端绑定，浏览器请求按该绑定解释。邀请消费、登录 session/role、资源 scope 与当前 driver 分别约束读取和相应效果；整组 Agent profile ceiling 约束工具/指令预设。单独选择模型共用 Conversation 配置权限，完整模型目录来自可信宿主注入的 Pi Models；原生 provider/modelId、真实能力和可用认证状态不以 Agent profile 数量或伪造的统一元数据代替。

模型契约由 pi-ai 提供；产品通过公开 pi-coding-agent ModelRuntime 接入原生配置、目录和认证状态。pi-coding-agent 的模型/Thinking 选择器提供交互参考，pi-tui 提供界面基础设施；Conversation 配置经 Pakka 提交到 pi-durable。没有选定模型或配置暂不可用时，工作台仍可打开；目录采用有限查询与后台更新，完整可选范围可访问。

支持 [从本人输入查看工作](../reference/WEBUI-SERVICES.md#从本人输入查看工作) 的节点按当前读权限、本人原始直接投递和现行持久资源核对。允许回查换绑前的输入。按工作版本提供有限的尝试与工具组记录，分别说明接纳、回执、未决和资格；另一项工作的答复不改变原结论。无活动 owner 时仍可核对获准存档。核对不产生新的执行或权限。

模型设置可按 `provider-models.list` 能力向节点请求指定提供商的在线模型 ID。节点核对配置管理权限和已加载的连接配置，使用主机凭据读取模型列表并处理分页。读取列表与保存模型定义是两个独立操作。

当前模型/Thinking 归当前 Conversation，沿用其配置权限。人类显式保存的默认归 Person，在后端持久化以便跨设备，用于其新建 Conversation 的缺省选择；已有 Conversation 和 MAS/工作流显式选择保持自身配置。提供商、端点和模型定义归 Pakka 实例，由有配置权限者管理；模型使用与连接配置分别授权。

输入框 `/model` 打开悬浮搜索选择器，完整 provider/model 命令准确直接选择；`/thinking` 与点击/触控共用紧贴入口的级别菜单，只展示当前模型支持的级别并标记当前配置。保存与未知结果继续沿用原配置请求及核对路径。命令属于人类界面操作，普通选择只改变当前 Conversation。设置提供提供商/模型参数可视化编辑及经校验的高级编辑，保留适用的原生继承与覆盖语义；秘密和可执行配置来源由可信后端管理。

支持 [Provider 配置凭据](../reference/WEBUI-SERVICES.md#provider-配置凭据) 的节点允许个人模式本人、多人模式全局管理员在新建或编辑提供商时单独设置、替换和移除 `models.json` 的 `apiKey` 与可编辑的请求头。读取只给配置状态和安全头名；普通修改不传秘密。内置提供商沿用 Pi 的连接保护；自定义提供商的既有凭据受原连接目标约束。配置保存沿用原版本和原回执，丢响应按私密校验生成的非秘密标识只读核对。账号登录、配置凭据与 Conversation 的模型选择各自独立。

发现、HTTP/RPC、SSE、assets、历史、查询、导出和操作核对在序列化前按当前授权过滤。撤权停止后续读写与事件发布；已发布字节处于接收端。旧单端点模型密钥通过独立的受控凭据命令提交、保存和解析；输入提交后清空，状态读取返回版本与 configured。表单回填、通用 settings、URL、浏览器持久存储、模型历史和广播对已存模型密钥仅读取公开配置状态。

人类协作按原 Session/Conversation 处理 side chat、notes、pins/reactions 和 driver 的 scope、授权及版本冲突。修改效果与原请求回执在协作协调存储的同一次 CAS 中提交；纯查询匹配原发起人、完整原请求和旧绑定，并核对当前所需授权。历史回执与当前共享状态分别读取。presence 为短期状态，所属观察结束时停止其心跳与事件读取；SSE 重连以当前身份和 snapshot 恢复。模型输入由明确发送动作提交，原生准入核对当前 driver 与期限。

## 个人模式与设备

宿主在 People 存储域保存 personal/collaboration 模式。已有实例按 collaboration 读取；当前唯一活跃 Person 为全局管理员时，可按版本和稳定请求号启用 personal。仍有其他活跃成员时拒绝切换，保留其原权限和历史作者。切换为 personal 时撤销未兑换的新成员邀请；后续设备连接必须指向本人，以独立登录凭据复用同一 Person。

「设备与访问」显示当前使用模式与本人有效登录，支持单独撤销其他设备。当前设备通过退出登录结束凭据。设备清单只含公开登录标识、有效期和是否当前设备，不包含秘密。模式切换、撤销效果与回执在同一次 People CAS 中提交；版本冲突保留草稿，响应未知按完整原请求查询。

个人模式的各设备拥有一致的人类操作权限，默认模型、Thinking、文件夹与排序沿同一 Person 共享。登录姓名可省略，已有身份沿用原姓名；通知、麦克风、输入草稿和布局仍有各自的设备作用域。Agent 的工具权限、审批与模型策略继续独立核验。

个人模式跳过人类 driver 领取、续期与接管，并在模式切换后使旧 driver 租约失效；原生输入队列、Steering/Follow-up、并发版本检查与原请求恢复继续生效。个人模式不装配人类聊天、提及、reaction、在场或 driver 管理，不发布其能力和事件；仅可核对历史原请求。协作模式恢复独立聊天入口以及原服务保存的聊天记录和聊天置顶。

个人模式下本人可在新建 Session、创建或修改 Conversation 时选择主机上任意现存可访问目录；服务规范化 realpath 并在提交时检查当前身份和模式。选定 cwd 持久化，原 Session 重开继续生效。协作模式沿宿主 roots 范围选择。文件访问与执行隔离由 opt-in EI 独立承担；选择 cwd 不自动装配 EI 或扩大 Files 插件授权。

cwd 选择器可通过 `creation.directory.create` 或 `directory.create` 在目标主机的当前获准父目录创建单个子目录，沿用创建或目标 Conversation 配置权限。创建立即生效，选择及保存 cwd 各自显式完成；同名路径拒绝覆盖，结果未知时刷新核对且不自动重试。完整边界见[目录创建契约](../../openspec/changes/add-cwd-directory-creation/design.md)。

## Session 管理与个人导航

一个 WebUI 身份可管理多个真实 Durable Session；每项各有独立 storage、writer、Runtime 和原生预算，服务按完整 Session/Conversation 地址路由。New Session 复用现有创建权限，稳定原请求登记与 native ready 确认分别核对；unknown 不自动初始化、解锁或重放。已有单 Session 的资源 grant 不向另一个 Session 的同号 Conversation 扩权。

个别已确认子 Session 打开失败时，工作台保留原登记并显示 unavailable，健康成员继续服务。具有全局 Session 创建权限的人类可显式请求重新打开该原身份；重开保留原存储与 unknown 登记，不重放历史输入。普通打开遇 writer 占用即停；显式配置 Modpack 的托管打开只对可证实的原库和已退出的原登记执行[保全与独占重验](../reference/MOD-FOUNDATION.md#接续与只读预检)。运行中已封闭或清理未确认的 Runtime 不通过此动作再次打开。状态与结果发布前重新检查当前权限；底层异常不作为公开诊断正文。

个人单层文件夹和 Sort Per Session / Default 偏好在控制 Session 的每人 namespace 中持久化，只整理当前可读资源，不改变原生归属或新增 ACL。具体命令、有限容量、重开与恢复边界见[开发契约](../development/WEBUI-DEVELOPMENT.md#session-管理创建与个人导航)，界面见[前端声明](frontend.md#创建与导航)。

插件可持有稳定资源引用、注册所属资源视图并请求通用导航。已知、宿主可解析且获准访问的另一 Session 的原 Conversation 可进入并浏览真实过程；持久身份与当前运行绑定由所属服务解析，引用本身不提供权限。已加载/未加载、不可得、无权、身份不符分别呈现；宿主负责容器、focus、返回与状态，插件拥有业务资源的解释。

浏览与执行分别操作。已加载历史通过原 owner 的公开服务读取；未加载的已知来源由受权后端通过原生只读 reader 读取。后端核对原 Session/Conversation 身份和当前权限，读取后重验并输出 DTO。导航保持 writer/Runtime 所有权和恢复停机状态；原 Session 的进入不提交模型工作、重派任务、清锁或以替代对象冒充原身份。保存的执行状态与当前 live 绑定分别表达。

## 插件自主交互

WebUI API 2 的 manifest 包含必填用途、发布方、声明来源、交互说明和能力/数据用途；entries 与 residents 均为可选声明，可不提供任何 view。Conversation 菜单与工作台按插件登记呈现，设置页由宿主统一生成元信息与能力控制。声明的 app/conversation 作用域保持原语义；API 2 实例级发现保留对话 UI 描述，打开与服务调用再按目标重新授权。API 1 保留可读与控制，缺失元信息标为待完善。

独立 WebUI SDK 提供驻留生命周期、当前阅读上下文和 custom 浮层。领域交互、订阅与数据解释由所属插件维护；宿主按 publication 和身份释放实例。公开协议只声明通用能力，Memo/Patchouli 等业务对象不进入宿主。具体接口见独立 WebUI 的 UI-SDK 文档；采用记录见[插件自主交互](../changes/plugin-ui.md)。

## 受权材料

[材料契约](../reference/MOD-MATERIALS.md)允许受信 UI 宿主在用户同意向目的主机传输后发布有界 PNG 局部或 UTF-8 文本。发布、交接、本人输入各自持有原操作身份。服务按登录、完整目标、来源加载代、原资源条件和读写权限复核，限时提供分段读取、整体验证、原发布查询和撤回。重开只在仍可证实的范围内重取。失效的读票不能再取内容；原发布在记录保留期内仍按原登录、原目标和当前读权查询。独立副本归接收域按权保管。来源撤权阻止新取用，已授权交付给原对话的历史内容随该对话权限及上下文投影管理。材料操作不提交消息或启动模型。

## 受信 Mod 组合

[Mod 契约](../reference/MOD-FOUNDATION.md)分别说明显式选择、装配就绪、原 Session 实际依赖和当前登录的协议校对。受限 Action 在服务端绑定本人、登录、节点启动、原目标、版本、分面代与当前权限。同一登录的 Client 各自校对，页面证明有界且可重新取得。处理中的调用按自己的实时授权核验，页面重校不影响它；真正撤权仍阻断发布。校对不授予新权限。确认写前竞争时仅拒绝当前调用。读原操作按原身份和现有授权独立核对；与调用者失联、协商失败或升级均不触发重发。

Conversation 状态、格式要求和原回执在所属 Session 的一个有界事务内发布。旧格式读、原位写、接手续行分别判断。失去可选实现仍可使用其他分面；证据不足时仅停止依赖它的操作。访问旧登记时，在线运行报告与只读预检分别标识。

## 服务与可选 facets

HTTP listener 自动分配端口时，仅发布 Fetch 与浏览器可访问的端口；遇到被 Fetch 禁用的临时端口先关闭该监听再有限重选。显式指定禁用端口时拒绝，不擅自改端口，不修改系统范围或关闭浏览器保护。

前端宿主提供通用 UI 生命周期，Pakka 接入层连接明确的公开服务；服务端绑定身份、权限、资源与持久效果。可信扩展可分别提供 Agent、Backend、WebUI、Client facets，启停各自表达：

- 声明与 browser 入口提供公开协议、组件和浏览器侧绑定，共用宿主 React/Astryx、主题及浮层环境；server、存储和推理由显式后端启动流程建立。纯 UI 插件无需工作 Session，Agent/headless import 不加载浏览器或产品启动。
- 自定义页面、panel、sheet、settings 与导航通过公共 slots 及宿主绑定的接口接入，内容可以包含表格、关系图、报告、控制表单和管线。插件可直接使用上游公开 UI 能力，局部样式与宿主焦点/可访问性约定共同生效。共享 SVG 图标通过独立 WebUI SDK 的 `@pakka/webui-sdk/icons` 公开入口消费，构建依赖与宿主 import map 须提供该入口；图标名称与使用说明由独立前端维护。
- RSI、MAS、Memo 的可视化、业务控制和管线由各自插件维护；默认和普通业务插件使用相同公开能力。插件通过所属服务的有限分页、搜索、固定版本及按引用读取取得完整合法数据，重连核对身份/资源/版本。
- slash、suggestion 和等价按钮使用同一 namespaced dispatcher；人类命令处理协作与显示，模型输入由明确的工作发送动作提交。
- 外层 operation、内层 job/native receipt 和实际业务效果各自核对。界面关闭、wait 取消和卸载处理各自生命周期；已接纳工作及其结果继续由所属服务管理，效果终态依据该服务的原生记录与实际结果确认。
- generation、resource、actor 与 open-instance 共同绑定调用。回调只作用于仍有效的所属实例；UI 卸载清理订阅、监听、计时器和可中止读取，业务记录与已接纳工作由所属服务保留。安装/handler 未确认时保持闭锁并核对原操作。
- 文件/Git、审批、owned browser、Memory、schedules、Webhook、通知和语音分别通过有限服务访问批准资源。每项效果按该服务的 schema、权限和资源 scope 校验。
- owned browser 进程停止与临时 profile 删除分别确认；OS 占用导致残留时保留私密清理记录，不通过强删或终止其他组件伪造清理完成。浏览器缓存不属于 Session 持久历史或备份。

每个已批准 facet 以自身的 version、generation 与 phase 发现和控制。Backend 调用使用 Backend generation，WebUI/Client 资产使用所属 facet 的 generation；控制要求安装权限、预期 generation 和稳定原请求身份，结果由独立控制回执核对。Backend 停用仍保留经权限过滤的命令声明，使界面可识别命令并报告不可用。

Agent 贡献由可信启动明确批准 profiles，以 pi-durable 的公开 Registry 发布工具与指令；停用撤回后续接纳资格，已接纳工作保留所属生命周期。WebUI publication 拥有其实例集合，关闭清理所属实例并使旧回调失效；清理失败及未确认初始化保持可见的 unknown 状态。具体契约见[服务手册](../reference/WEBUI-SERVICES.md)与[分 facet 场景](../../openspec/changes/plan-independent-webui/specs/extension-facet-control/spec.md)。

默认前端的搜索与输入记录采用独立浮窗；拖动、手机单窗切换和预览分层由独立 WebUI 管理，继续消费既有读取、停止、撤回与原请求核对服务。交付形成见[搜索与输入浮窗](../changes/conversation-panels.md)。

页面结构、菜单位置和视觉交互见[前端声明](frontend.md)。服务 schema、请求身份、期限与权限由[WebUI 开发契约](../development/WEBUI-DEVELOPMENT.md)及公开 exports 维护；独立前端/插件契约见[独立 WebUI 场景](../../openspec/changes/plan-independent-webui/specs/independent-webui/spec.md)，采用来路与实施安排见[分仓规划](../changes/independent-webui.md)。

## Agent Presets 与 Conversation Profile

`agent-presets` 管理节点级版本化模板。全局目录写入要求节点管理权限，从 Fork 提升还要求管理源 Conversation。单次批量变更使用预期版本并原子发布，原请求可查询提交结果。Portable JSON schema 为 `pakka.agent-preset.v1`，可省略 cwd。

`conversation-profile` 在 Workspace 身份和当前管理权限下保存模型、Thinking、目录、指令、Agent facets 与 Skills。Runtime 校验模型、目录和能力，通过同一事务保存期望配置、修改当前 Conversation 并记录回执。配置生成新的 Conversation incarnation，原 Session 与 Conversation ID 继续使用。可选插件或 Skill 不可用时保留期望选择，执行使用可用部分。模型、Thinking 或目录不兼容时保留原执行配置。

追加模式具有来源版本和本地覆盖。节点保存新版本后尝试同步已加载的空闲对话，尚未同步的对话在获准读取 Profile 时再尝试。无重叠字段继承新值，重叠字段保留对话值并等待审阅。删除模板时保留对话快照并转为 Fork。Fork 冻结来源版本，切回追加时保留当前期望值并以来源最新版本计算覆盖。旧节点继续公布既有对话配置能力。

## 领域场景

| 主题                                                                                 | 维护位置                                                                                                                          |
| ------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------- |
| 产品、files/Git、审批/browser、配置、通知、schedules、Memory、Webhook、context、语音 | [pakka-webui 场景](../../openspec/changes/pakka-webui/specs/pakka-webui/spec.md)                                                  |
| 人类角色、协作、stream 与远程部署                                                    | [协作场景](../../openspec/changes/pakka-webui/specs/pocket-collaboration/spec.md)                                                 |
| facets、command、RPC、assets、生命周期及 unknown                                     | [扩展场景](../../openspec/changes/pakka-webui/specs/webui-extensions/spec.md)                                                     |
| browser-safe 协议与独立的 WebUI 桥接                                                 | [应用 API](../guides/MAS-APPLICATION-API.md)、[桥接场景](../../openspec/changes/pakka-webui/specs/authenticated-mas-apps/spec.md) |

## Conversation 历史阅读

实时观察只确认当前有界末段。客户端按自己的阅读预算保留已交付范围，不能用末段变化证明更早记录已删除或两段相邻。观察服务在本连接积压时合并通知，保留当前授权、版本与传输基线校验；恢复后允许用已授权的原档案坐标继续阅读。详见[实时观察与存档](../reference/CONVERSATION-READING.md#实时观察与存档)。

节点单独发布[当前助手正文](../reference/ASSISTANT-TEXT.md)的可选读取能力，每次按当前主体和原 Conversation 核权。运行中的来源只用于观察与核对提交位置。重新接入先核服务、人员和目标。旧版本仍可读原有快照和档案。

[历史检索与定位](../reference/CONVERSATION-READING.md)按原节点、登录和目标核权，分别发现搜索与邻近窗口能力，按命中跳到原条目或取原文。搜索范围只含可见的已提交字段，缺口、过期、版本变化与权限拒绝分别表示。受权范围内始终保留独立可用的原页与原文能力，单节点状态不推断其他节点。切主体或撤权后不再披露原受限内容。

## Conversation 笔记与置顶

顶部「我的输入」「笔记与置顶」为独立 SVG 图标按钮，有名称、提示与至少 44×44px 命中区。笔记与置顶分两页：宽屏（≥1280px）与阅读区并排，小桌面可移动，手机与搜索、输入记录共享单活动面板。关闭保留该 Conversation 的本地草稿；保存是显式操作。

Note 拥有独立 ID、版本、正文、来源及归属信息；Pin 是可排序、按规范目标去重的关系。保存笔记不向 Agent 发送输入。置顶不复制目标正文；打开原消息或结果时以所读 Session/Conversation 的权限重新解析固定 Entry 与内容位置。笔记摘录是独立正文，已保存来源不可读并不禁止编辑本笔记。并发修改同一笔记保留本机草稿、原版与服务版，删除笔记同时移除它的 Pin。未确认提交只核对该对象原请求。

目录授权按实际操作绑定 Runtime 采用的 canonical cwd；MAS 通过原所有者服务传递同一条件。管理子 Session 的原请求与初始目录、roots 分别保存。新登记的重开不跟随旧别名；旧登记的身份核验、可转换范围及资料不足的边界见[开发规范](../development/WEBUI-DEVELOPMENT.md#目录提交与子-session-重开)。
