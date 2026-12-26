## 1. 本轮规划修订

- [x] 1.1 固定用户指定 history-book 需求版本，对照 dev 公开接口/导航/生命周期形成 G1–G6 初步映射，区分现有基础、已见差异和未验证项。
- [x] 1.2 同步已采用的分仓、模型作用域、旧实现清理、插件职责及跨 Session 浏览到 state、开发入口和本地计划；Provider `/login` 继续延期。
- [x] 1.3 核对完整文档 diff、内部链接/锚点、格式、主动 LSP 与 OpenSpec strict，记录实际检查及未运行的产品验证；见[核对记录](../../../docs/verification/WEBUI-DESIGN-PRINCIPLES.md#独立前端规划修订)。

阶段 0 已完成并以 29cb207 交付。用户随后授权建立 public pakka-webui 仓库（0ee6bdc），并于 2026-11-14 授权执行阶段 1；具体边界和接缝设计见 [phase-1](phase-1.md)。旧 monorepo WebUI 不作为新 UI 的设计起点，必要时重写。默认发行切换、完整页面、Provider /login、npm 发布和合并不在本轮；用户随后要求先完成阶段 1 验收再进入阶段 2；该顺序已获授权，阶段 2 的能力须由实际应用切片另行验收。

## 2. 阶段 0：完整基线与消费清单

- [x] 2.1 固定实施源码/制品候选及与参考分支的关系，保全现有工作树；列出需保留功能、旧实现清理项及未采用 backlog。
- [x] 2.2 盘点全部浏览器网络/资产入口和 `/pakka-webui` 所需变更，包含同源代理、认证、SSE、下载、通知、worker、扩展资产。
- [x] 2.3 盘点各 package/export 的真实消费者及 runtime/声明图，区分 browser SDK、服务协议/client、Backend/Node 装配。
- [x] 2.4 逐 G1–G6 追踪公开消费路径，核对通用资源视图、原 Session 解析和分 facet 启停；以通用缺口说明必要演进，不据业务失败推导专用核心 API。
- [x] 2.5 固定一个无关业务的 GUI-only 插件、一个新 SDK 真实业务切片（优先 RSI 公开读取/编辑）及两 Session 原历史样例；不搬旧 Preact browser facet。

执行结果在 [inventory](inventory.md)，方法/限制与证据包在[阶段 0 核对](../../../docs/verification/INDEPENDENT-WEBUI-PHASE-0.md)。2.5 固定的是阶段 2 的插件/数据生成方案与真实验收对象，不表示新插件或样例数据库已创建。

## 3. 阶段 1：可独立消费的接缝

- [x] 3.1 根据消费清单确定 SDK/协议/client/Backend 包出口和固定开发制品渠道，避免根 overrides、私有路径和重复定义。
- [x] 3.2 形成最小贡献/实例、资源引用/解析、显式服务绑定及分 facet 生命周期契约，分别处理持久身份、当前运行绑定、权限和不可用状态。
- [x] 3.2.1 按已授权的[只读接缝](readonly-history.md)形成 Chord 只读生命周期与 Durable 原生 reader，真实 SQLite 回归覆盖持久性、schema、WAL/一致性、分叉与失效视图。
- [x] 3.2.2 固定新下游 SDK/Chord companion 源、构建锁、归档及追加式兼容记录；公开 exports 在隔离安装中消费，不修改已安装依赖。
- [x] 3.2.3 接通 Pakka 已知未加载原 Session 的受权读取与状态，验证同号隔离、原身份、撤权及读取不恢复执行。
- [x] 3.2.4 完成受影响类型/构建/回归与固定开发制品核对，记录实际能力、剩余独立 facet 缺口和阶段 2 未验收边界；[核对记录](../../../docs/verification/READONLY-SQLITE-HISTORY.md)保留环境/上游限制和原始失败，不将其改写为全量通过。
- [x] 3.2.5 按[独立 facet 控制](facets.md)以公开 pi-durable Registry 形成可信 approved-profile Agent 接缝，核对实际工具/指令、停用、在途工作和重开边界。
- [x] 3.2.6 形成逐 facet 发现/身份、受权控制与原请求回执，真实 HTTP 核对 Backend/WebUI/Client/Agent 的独立性、部分失败和持久状态。
- [x] 3.2.7 补齐纯浏览器 WebUI facet 实例清理与旧结果隔离、extension wire 3 制品配对及仓库外实际安装消费；记录选定回归和剩余产品范围。
- [x] 3.3 形成 `/pakka-webui` 服务与初始版本组合，保留运行时校验、原请求和安全边界；不复用旧模型 transport 为新公共形状。
- [x] 3.4 落实已采用模型作用域的保存/创建接线、公共配置校验/写入/冲突/回执及重载；复用公开 Pi 能力，Provider `/login` 不提前实施。
- [x] 3.5 明确共享 React/Astryx/JSX runtime、主题/portal、模块映射与 CSS/worker/CSP/资产身份的构建契约。
- [x] 3.6 用仓库外干净消费者验证 browser SDK、GUI-only/headless 的声明/运行图和安装闭包；记录实际固定产物与限制。

阶段 1 已形成独立 SDK/协议/client、服务/配置与固定资产接缝，检查见[阶段 1 验证](../../../docs/verification/INDEPENDENT-WEBUI-PHASE-1.md)。3.2 已完成：贡献/实例、显式 bindings、已加载资源解析、完整资产身份和多 Session reconnect 已核对；未加载原历史见[只读核对](../../../docs/verification/READONLY-SQLITE-HISTORY.md)；独立 facet 原生/HTTP/浏览器/安装与 335 个 release 文件的分轮结果见[facet 核对](../../../docs/verification/INDEPENDENT-FACET-CONTROL.md)。原长路径 ACL、上游声明失败与跳过保持明确，不改写为全量无条件通过。runtime entry:null 与临时浏览器宿主不代替完整应用，后续产品任务不因这些检查而勾选。

## 4. 阶段 2：最小真实前端

阶段 1 接缝验收已完成；按用户授权进入本阶段，实施边界与切片见 [phase-2](phase-2.md)。最小真实应用从已采用需求与公开制品形成，旧 monorepo 页面作为功能/边界参考；不会把临时验收宿主直接宣称为正式应用。

- [x] 4.1 在已授权创建的独立前端仓库形成可独立安装/构建的前端，真实挂载 GUI-only 插件，核对共享 runtime/主题/portal/focus 及打开/关闭零新增模型请求。
- [x] 4.2 新 SDK 业务插件连接真实受权服务，读取有限数据，完成一次受控写入与丢响应后的原请求核对；关闭/替换清理不取消服务工作。
- [x] 4.3 按稳定引用进入两个真实 Session 的原 Conversation 并读取历史；验证同号不串线、未加载/不可得/无权/错身份和旧结果隔离；公开读取接缝不足则记 blocker。
- [x] 4.4 跑通模型悬浮选择、完整身份直接选择、Thinking 双入口和参数编辑，经真实 Pakka + pi-durable + pi-ai 本地确定性请求验证作用域、配置保全与回执。

阶段 2 的源码、安装、真实浏览器/HTTP、模型请求、回执和清理结果见[阶段 2 核对](../../../docs/verification/INDEPENDENT-WEBUI-PHASE-2.md)。336 文件回归的长路径维护失败与短目录 13 项通过分别记录。输入原请求保护已修正，但公开输入回执查询仍在 6.2；完整功能、发布、默认切换及跨候选交付验证不因本阶段通过而完成。

## 5. 阶段 3：实际分仓与制品配对

- [x] 5.1 前序退出条件成立后，按建仓/可见性/渠道授权迁移已独立的前端工程、SDK、文档与许可；不复制整个混合产品包或原始证据。
- [x] 5.2 接通 Pakka 固定前端产物装配，在无后端源码的干净 checkout 验证构建；用两个前端候选连接同一未修改后端，核对不兼容处理。

用户在阶段 2 收口后批准本阶段。独立仓库与许可已有单一维护源；本轮补齐静态应用归档和固定配对。两个候选按相同服务/runtime 组合使用同一安装版后端，正常停止并显式重开原 Session，以 A → B → A 证明前端代码可独立改变和恢复。B 是隔离 GUI-only 插件变体，未发布。启动前拒绝、边界修正和实际范围见 [phase-3](phase-3.md)及[阶段 3 核对](../../../docs/verification/INDEPENDENT-WEBUI-PHASE-3.md)。

## 6. 阶段 4：按功能与所有者补齐

用户已授权在阶段 3 完成后执行本阶段；实施安排、首项原请求查询与验证选择见 [phase-4](phase-4.md)。条目按实际完整能力验收，首项通过不等于整阶段完成。

- [x] 6.1 补齐人类身份、工作台/导航与所选 Session/Conversation 入口，保持授权与原对象关系。
- [x] 6.2 补齐 Conversation 输入、正文/工具/历史分页/原文和观察恢复，保留原生调度意图与原请求核对。
- [x] 6.3 补齐模型参数、个人默认、预算、人员等设置及 PC/移动交互；Provider 登录仍由单独开始条件控制。
- [x] 6.4 各所有者通过新 SDK 提供所选业务插件；用两种业务插件确认相同公开机制与非特权能力，不将 RSI/MAS/Memo 管线写入核心。
- [x] 6.5 对照阶段 0 功能清单补齐所选其余功能或记录延期/取消依据，不把清理旧代码等同于删除功能。

各批局部结果与限制记录在 [phase-4](phase-4.md)：定时输入、Webhook 与人类协作的原请求恢复、实际投递/准入、PC/移动、数据与页面生命周期、权限核对分别完成。Webhook 最终 10 文件/38 项回归与 8 文件新 LSP 通过；协作四文件/14 项回归、五文件主动 LSP 类型检查和实际 driver/只读/撤权/390px 通过，辅助建议与探针失败分别保留。通知原生推送/Windows 显示、外观、语音草稿与最终 Node 24 固定安装现已完成各自检查；真实录音由用户因无设备授权跳过，质量保留未验证。扩大回归仍有 13 个失败文件、1 个未完成文件，旧默认页面和检查接续保持待办。以上为阶段 4 当时的结果；阶段 5 已逐项完成其覆盖接续、默认装配和剩余回归复验，6.1–6.5 按所选范围收口。历史[阶段 4 候选](../../../docs/verification/INDEPENDENT-WEBUI-PHASE-4.md)保留原失败，当前结果见[阶段 5 验证](../../../docs/verification/INDEPENDENT-WEBUI-PHASE-5.md)。

阶段 4 的双端接续、模型换绑后原输入/定时计划核对、WebUI #2 与材料修订试验按[并发交付计划](shared-host.md)执行。

## 7. 阶段 5：默认交付与清理收口

- [x] 7.1 在固定组合核对干净安装、pakka 启动/重开、PC/移动、支持的代理/TLS/同源、安全、缓存/worker 与新 SDK 更新生命周期。
- [x] 7.2 按发布授权切换固定前端产物、核对兼容前端回退，并收口剩余旧实现/重复构建；UI 清理不删除原 Session、凭据、持久记录或已接纳工作。
- [x] 7.3 同步两仓安装/开发/SDK/支持组合说明，分别记录工作分支、集成、发布与归档；产品验收未完成时不归档为已实现。

阶段 5 使用最终固定前端完成全套安装消费、默认 CLI、PC/390px、兼容前端 A → B → A、TLS 代理和清理验证。release 274 文件全部完成，三文件定点复验后两轮覆盖 878 项通过、3 项平台跳过；Windows 深目录 ACL 限制及通知/录音未验证分支保留。源码与旧消费者清理见 [phase-5](phase-5.md) 和[覆盖接续](../../../docs/verification/WEBUI-COVERAGE-TRANSITION.md)。本轮交付到两仓工作分支及其既有 PR；合并、公共 registry 发布和 OpenSpec 归档未执行。

## 后续固定前端交付

- [x] 2026-11-28：接入独立前端品牌首页、四组主题、悬浮输入及阅读宽度；保持原服务协议，以标准归档和源码输入摘要固定候选。
- [x] 完成隔离安装、输入／停止／Steering／Follow-up／丢响应核对及桌面手机检查；8854 重开原 Session 后资产一致，历史与用量不变。范围见[验证](../../../docs/verification/FLOATING-COMPOSER.md)。

本轮按影响域选用前端类型、构建、制品安装及浏览器实际流程；后端仅调整固定资产选择，不增加重复行为测试。后续交付范围与[形成记录](../../../docs/changes/independent-webui.md#品牌配色与悬浮输入交付)对应。

## Tool Calling 与共享图标

- [x] 采用用户确认的轻量调用目录与逐次展开详情，配对 SDK 新增公开 `@pakka/webui-sdk/icons` 入口。
- [x] 标准构建和类型检查、原文/错误既有 9 项回归、独立 SDK 安装消费通过。后端保持原服务，按前端消费风险选用浏览器与固定资产验证，不增加镜像实现测试。
- [x] 完成隔离手机、错误与原文搜索检查，上线 8854 并核验全部 716 项资源及浏览器共享模块。见[变更](../../../docs/changes/tool-calling.md)和[验证](../../../docs/verification/TOOL-CALLING.md)。

## 验证选择

阶段 0 已选用静态消费调查、结构化枚举、JS/声明图投影和文档检查；投影使用 --noCheck，不是产品类型检查，其结果范围保持原记录。

阶段 1 选择独立安装、真实公开 SDK/服务接缝、类型/构建与必要的既有安全/恢复回归。已运行隔离 ModelRuntime 配置校验及 SQLite readonly 初始化探针，结果见 phase-1 的能力边界；这不是新 UI 或未加载历史浏览通过。新增长期测试须说明未覆盖的独特兼容、安全或持久效果风险。按用户要求由主会话核对，不使用 subagent review/委派调查。

## Conversation 笔记与置顶

- [x] 采用独立 Note/Pin/ContentRef 和纯图标入口；services 7 与固定前端/SDK 配对；个人模式不装配人类聊天。
- [x] 原服务保留旧聊天及历史回执，非空单笔记确定性迁移，拒绝旧写入。
- [x] `conversation-notebook.test.ts` 归入 webui affected/release 重型队列，覆盖真实 fork 读权、原子删除回执与重开；前端不冻结 DOM/props。
- [ ] 独立安装与浏览器验收由主会话记录；本次不操作 8854。

## Provider 配置凭据

- [x] 为 `@pakka/protocol/webui` 与 client 增加显式状态读取、独立凭据字段和原操作 proof；保留旧端脱敏读取及普通请求。
- [x] 在实例管理服务核对原版本、授权、字面量、逐模型路由、内置连接和独立存储账号，复用私密文件、原子保存、重载与回执。
- [x] 沿用 `webui-services.test.ts` 两个测试文件的分类。Client 轻量测试以旧响应缺失凭据证据为反例；宿主重型测试覆盖真实 HTTP、Pi、SQLite、重开、权限与保密，均归 webui affected 和 release，不新增默认 worker。GUI 配对由独立消费方验收。
- [x] 2026-12-27 · Runtime B 自查（Windows、Node 24.15.0、npm 11.12.1，基线 `d7758a3` 加工作区变更，`release.json` SHA-256 `b64ce50b8ee54261b6d6767fdddc0e0a03b8aaabb2ecc30184a9bd2791762381`）：`check`、`pack:release`、本项 OpenSpec strict、定向 11 文件 67/67 通过。七包 SHA 和 1,165 个 dist 文件逐一核对；使用工作树公开 dist 做隔离联调，无外部模型调用。
- [x] 外部效果、恢复和撤权：首次新建、仅替换 Key、旧环境模板改为字面量共 3 次保存，25 次服务、5 次本机目录请求，错误、回执、核对记录和诊断未见哨兵值。个人模式重开可核对保存；改权前旧登录被撤销，发布后失权在另一已授权设备重开仍查到 unknown，无重放。模型级私有头随地址切到同一 Provider 另一既有端点的反例已修复。未覆盖真实账号、外部编辑器并发、GUI 与完整发行回归。
- 本地证据 `B-provider-credentials-20261227.zip`（113011 B），SHA-256 `37c8719c2c6a460dff1a9107dadaa5c1f86f10a49433c11250a8418f9112170a`。
