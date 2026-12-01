# Pakka

Pakka 将 Pi Durable 的 Conversation、权限、持久化与 MAS 协作能力接到默认 WebUI 入口及公开 SDK。

## 当前工作

[领域独立仓库](changes/domain-repositories.md)：Memo、RSI、MAS DevPack 独立维护，Pakka 保留 MAS 基本能力、通用 Runtime contribution 与固定产品装配。旧 Board 退出，原成员 Conversation、历史与回执沿公开资源服务保留。

[integrations 工程入口退出](changes/integrations-exit.md)：产品固定输入集中到 product/，Memo 组合测试和 Dynamite 独立 Book 检查归属各自消费者；历史来源原样归档。

[插件自主交互](changes/plugin-ui.md)：UI API 2 元信息、可选入口与驻留声明，默认产品采用独立 WebUI 管理页与 Dynamite 对话入口。

[紧凑对话目录](changes/conversation-directory.md)：默认应用采用逐行摘要、身份展开和按需管理窗口，沿已有工作区与原请求服务。

[内置提供商账户与模型目录](changes/provider-accounts.md)：原生登录、凭据来源、提供商目录刷新及本地参数覆盖。

[Conversation 用量与独立 Dynamite 插件](changes/conversation-usage.md)：有界原调用报告、配置模型推理和 Conversation 生命周期；领域配置与页面在 Dynamite 包中提供。[执行任务](../openspec/changes/add-conversation-usage-plugin/tasks.md)记录安装与本机验收。

[模型配置参考](changes/model-reference.md)：管理者搜索独立 pi.dev 目录，核对并应用草稿；宿主按实际 Pi 版本获取兼容资料。[累计候选复验](verification/MODEL-CARD-CANDIDATE.md)覆盖目录、模型和默认前端装配。

[个人工作目录](changes/personal-directories.md)：个人模式可选择主机可访问目录，Runtime 持久化精确选择，独立前端提供目录窗口；协作与 EI 边界保持独立。

[Pi Durable 1.7.0](changes/durable-1-7-0.md)：迁移三项通用补丁能力，使用 Chord 公共只读接口；Pakka 观察与任务适配、旧 Session 升级及仓外消费已完成；全仓首轮与四份失败文件复验结果保存在[验证记录](verification/DURABLE-1.7.0.md)，接续见 [tasks](../openspec/changes/upgrade-durable-1-7-0/tasks.md)。

[Conversation 笔记与置顶](changes/conversation-notebook.md)：顶部图标打开独立笔记和原文置顶；个人模式不装配人类聊天。当前固定应用要求 services 7 / workbench 3 / extensions 3。

[Tool Calling 与共享图标](changes/tool-calling.md)：默认前端以轻量调用目录展示命令、路径与逐次展开的结果；公共 UI SDK 图标供其他 WebUI extension 复用。

[Thinking 级别菜单](changes/thinking-picker.md)：默认前端采用紧贴输入区入口的级别选择器，保留现有配置服务与原请求核对。

[搜索与输入浮窗](changes/conversation-panels.md)：默认前端采用桌面可拖动搜索与输入记录浮窗、手机单窗切换及分层回执；服务契约沿用既有版本。

[品牌、配色与悬浮输入](changes/independent-webui.md#品牌配色与悬浮输入交付)：默认前端固定到包含首页、四组主题、运行时原位停止与独立阅读宽度的产物；服务协议保持 services 6 / workbench 3 / extensions 3。[验证](verification/FLOATING-COMPOSER.md)记录安装与原 Session 保全。

[个人模式与设备](changes/personal-mode.md)：宿主持久模式、同身份设备登录与独立撤销、可选预算备注；客户端配对为 services 6 / workbench 3。

[Session 预算](changes/session-budget.md)：默认不限制，升级重开保留既有政策；前后端与外部工作台客户端的配对要求见[服务契约](reference/WEBUI-SERVICES.md)。

[独立 WebUI 与通用插件](changes/independent-webui.md)已完成阶段 0–5 的所选范围：独立 React/Astryx 前端与公开 SDK、原 Session 只读历史、独立 facets、完整工作台/所选业务插件，以及默认固定产物装配。Node 24 最终归档安装、headless 隔离、默认 CLI、PC/390px、TLS 代理及兼容前端 A → B → A 已通过；旧 UI/SDK/重复构建按[覆盖记录](verification/WEBUI-COVERAGE-TRANSITION.md)退出。release 274 文件全部完成，三文件经修正/短目录复验收口；平台跳过、Windows 深目录 ACL、真实录音授权跳过和旧 worker 迟到正文未覆盖分支见[阶段 5 验证](verification/INDEPENDENT-WEBUI-PHASE-5.md)。[任务](../openspec/changes/plan-independent-webui/tasks.md)与[阶段 5](../openspec/changes/plan-independent-webui/phase-5.md)维护交付；两仓工作分支 PR、集成、公共发布与 OpenSpec 归档分别记录。Conversation 内的 `/login` 命令单独延期；账户管理入口位于设置页。

[MAS Telegraph](changes/mas-telegraph.md)提供版本化、显式加载的 Skill，以及按批准 profile 独立开启的紧凑 reasoning/communication 提示。实现与验证见[任务](../openspec/changes/add-mas-telegraph/tasks.md)，集成来源为 [PR #18](https://github.com/mapleluvr/pakka/pull/18)。

[MAS A2A 意图分离](changes/mas-a2a-intent.md)实现被动 inform、具体请求和单根关联 response 的分界；inform 通过公开 RuntimeRecords 持久化，仅在精确目标的自然请求中提供上下文，并因缺乏确切 GenerationTask completion callback 而维持 pending/at-least-once。实现和聚焦验证任务见[OpenSpec tasks](../openspec/changes/distinguish-mas-a2a-intent/tasks.md)。

[History Book 与 opt-in Historian](changes/history-book.md) 已形成 Dynamite 独立 Book/Agent、异步记史、原结果恢复与真实 Patchouli→Memo DB 的 headless 候选，完成多轮运行验证及限定审查整改，整包收口仍接续 [tasks](../openspec/changes/add-history-book/tasks.md)。当前契约见 [state](state/history-book.md)，本阶段保存的开发分支及其参考性质见[候选记录](changes/history-reference-branches.md)。

[独立 WebUI 与插件需求](requirements/WEBUI-PLUGIN-CAPABILITIES.md)：pakka-webui 由独立仓库交付，RSI/MAS/Memo 通过各自插件实现可视化、控制与管线；规划与接续见[任务](../openspec/changes/plan-independent-webui-plugins/tasks.md)。

[RSI 原工作与独立报告](changes/rsi-work-reports.md)通过 [PR #14](https://github.com/mapleluvr/pakka/pull/14) 引入 headless 服务：可信原工作、报告自身修订、独立状态操作及保存后可选 MAS 通知，选定的源码与仓库外消费验证已完成。当前契约见 [RSI](state/rsi.md)，固定结果与限制见[验证摘要](verification/RSI-WORK-REPORTS.md)，本地接续见[任务](../openspec/changes/separate-rsi-work-reports/tasks.md)。新报告 GUI、交接展示和跨 Session 过程浏览由 RSI 插件接续，不进入宿主核心。

[Memo 知识服务与持久 Patchouli](changes/memo-knowledge.md)已完成实现、安装消费与独立复审：Wiki、版本、来源、书库权限、综合检索及按需读取可独立使用，馆员按显式请求与原 MAS 身份推进。当前预期见 [Memo](state/memo.md)，固定结果见[验证摘要](verification/MEMO-KNOWLEDGE.md)。本分支已有 History Book 真实生产/消费候选；Issue #9 的小恶魔和 GUI 仍未完成，后续见 [tasks](../openspec/changes/add-memo-knowledge/tasks.md)。

[测试反馈成本](changes/test-feedback.md)已完成第一批：默认核心/影响域/发布集合、维护测试合并与下沉、隔离运行和有限并行。固定结果见[验证摘要](verification/TEST-FEEDBACK-COST.md)，已通过 [PR #11](https://github.com/mapleluvr/pakka/pull/11) 合入 dev；交付记录见 [tasks](../openspec/changes/reduce-test-feedback-cost/tasks.md)。

[RSI 长期工单持久化](changes/rsi-persistence.md) 已完成实现与独立复审：承接 #5 的 UI/Bot/MAS 薄层，采用按记录原子存储、详情分页、原请求核对及显式恢复。当前预期见 [RSI](state/rsi.md)，固定结果见[验证摘要](verification/RSI-PERSISTENCE.md)，已通过 [PR #10](https://github.com/mapleluvr/pakka/pull/10) 合入 dev，交付记录见 [tasks](../openspec/changes/persist-rsi-ticket-records/tasks.md)。

[PR #8](https://github.com/mapleluvr/pakka/pull/8) 已合入 dev；长期投递、本机维护和懒观察的关键结果保留在各自 [verification](verification/README.md)。原始验证证据只在本地归档，Git 仅记录关键结果和整体 hash。

当前采用[默认 Dynamite 上下文策略](changes/default-dynamite-context.md)，[所属 tasks](../openspec/changes/adopt-default-dynamite-context/tasks.md)区分已完成的预期调整与尚未开始的产品接入。后续设计需落实模型/预算默认值、Conversation 生命周期和安装消费。

[Git 协作与项目元数据](changes/git-workflow-and-project-metadata.md)已由 [PR #2](https://github.com/mapleluvr/pakka/pull/2) 合入 `dev`。独立实现按[贡献指南](../CONTRIBUTING.md)从最新 `origin/dev` 建立工作分支。

本地执行安排在已忽略的 `docs/.temp/active-plan.md`；文件缺失时从所属 tasks 接续。

## 产品后续入口

- WebUI 重构先读[开发原则](development/FRONTEND-GUIDELINES.md)、[独立前端职责与接口](development/WEBUI-ARCHITECTURE.md)和[阶段设计](../openspec/changes/plan-independent-webui/design.md)。React 19 / Astryx 的共享运行时、完整应用与默认安装已按阶段核对；业务功能由新 SDK 插件提供。比较来路见[调研](development/WEBUI-DESIGN-SYSTEMS.md)与[原文档交付](changes/webui-design-principles.md)。
- [Runtime 与默认入口](../openspec/changes/enable-product-runtime-and-launcher/tasks.md)：受控长上下文/重试、附件、长期容量治理；固定结果见[验证记录](verification/PRODUCT-RUNTIME-LAUNCHER.md)。
- [资源压力](../openspec/changes/add-local-maintenance-and-delivery/tasks.md#near-term-resource-pressure)：冷浏览/有界观察已交付；完整执行上下文、活跃 Runtime 预算、闲置卸载及独立 worker/OOM 恢复仍需接续。
- [工作台导航与本机恢复](../openspec/changes/improve-webui-navigation-and-local-recovery/tasks.md)：维护与登录由本轮接续，可寻址设置及逐页交互仍待办。
- [前端交付](../openspec/changes/adopt-devin-frontend/tasks.md)与[服务生命周期](../openspec/changes/pakka-webui/tasks.md)：各自未完成的产品与验证范围。
- [Compresser 会话](../openspec/changes/add-compressor-repair-session/tasks.md)：原生并发、修复和封存的后续工作；组合条件见[当前声明](state/compressor-session.md)。
- [验证文档整理](../openspec/changes/streamline-verification-and-patch-state/tasks.md)：方法补充与历史材料整理的待决定事项。

## 阅读与维护

- [README](../README.md)介绍产品和启动；[文档导航](README.md)提供使用、API 与开发入口。
- [state](state/README.md)承载采用的预期并映射详细契约；[开发规范](development/README.md)和[Git 工作流](development/GIT-WORKFLOW.md)维护操作方法。
- [changes](changes/README.md)索引形成记录，完整 proposal/design/tasks/specs 由 [OpenSpec](../openspec/changes/)管理；[verification](verification/README.md)保存固定结果，[追加式兼容性账本](PI-DURABLE-COMPATIBILITY.md)保存 Pi 变更身份。
