# Conversation 用量与插件装配

2026-11-29，采用已确认的 Dynamite 配置 / Conversation 用量 A/B 设计。Dynamite 的配置、策略和 WebUI facet 均在独立仓库；宿主增加原调用报告投影、Conversation 生命周期和配置模型推理能力。

实现前公开消费发现两个通用缺口：插件无法在原 Conversation 重开后、接纳输入前恢复设置；辅助推理只看启动时硬编码模型表。新增 setupConversation 与 configured inference，保留旧身份指纹、发送前授权和原回执。默认 CLI 用固定插件归档装配；独立 SDK 显式选择。

预期见 [state](../state/conversation-usage.md)。完整提案、设计、任务和增量规范见 [OpenSpec](../../openspec/changes/archive/2026-12-01-add-conversation-usage-plugin/proposal.md)、[design](../../openspec/changes/archive/2026-12-01-add-conversation-usage-plugin/design.md)、[tasks](../../openspec/changes/archive/2026-12-01-add-conversation-usage-plugin/tasks.md)、[spec](../../openspec/changes/archive/2026-12-01-add-conversation-usage-plugin/specs/conversation-insight/spec.md)。相关既有契约见 [WebUI](../state/webui.md)、[Runtime](../state/runtime.md)及 [Dynamite 持久化](../state/dynamite-persistence.md)。

安装升级发现备份清单仍只接受 schema 1 的 managed Session 登记，而个人目录保存已使用 schema 2。备份读取同步接受两版；仍逐项验证登记的子 Session 存在，未知版本继续拒绝。真实双 Session 备份及缺失子 Session 回归覆盖此边界。

固定安装、回归与本机结果见 [验证摘要](../verification/CONVERSATION-USAGE.md)。

调用数据复用有界历史与原引用。已有历史缺少耗时和压缩应用事件；本轮用量页只统计已保存的主 Conversation 响应，界面明确范围，不从 Session 累计值猜测单次数据。
