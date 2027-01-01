# Conversation 历史阅读

已有资源历史接口从排他边界向前翻，原文服务按已知引用读分块。查一处旧的工具结果时，预览可能恰好省略匹配的中段；逐行下载原文会把数据量与历史长度绑定。采用[显式有界查找和双向窗口](../reference/CONVERSATION-READING.md)，由原有存储端定位原条目，宿主按当前授权发布。缺口、水位变化和读权变化独立处理。

持续生成时，同一已提交末段会被多次读取。按实际剩余字节区间复用没有变动的投影，合并积压提示；仍在每个观察连接上独立检查授权与基线。客户端阅读窗口可以跨过多次末段更换，缺口用原有的稳定坐标补读。观察和渲染均不改变模型的请求上下文。

- 当前约束：[Runtime](../state/runtime.md)、[WebUI](../state/webui.md)。
- 形成与执行：[proposal](../../openspec/changes/read-conversation-windows/proposal.md)、[design](../../openspec/changes/read-conversation-windows/design.md)、[tasks](../../openspec/changes/read-conversation-windows/tasks.md)、[增量规范](../../openspec/changes/read-conversation-windows/specs/conversation-reading/spec.md)。
- 相关主规范：[Conversation Runtime](../../openspec/specs/conversation-runtime/spec.md)、[多会话](../../openspec/specs/recoverable-multi-session/spec.md)。[本地核验摘要](../verification/CONVERSATION-READING.md)。
