# 一次调用与原操作分开核对

修订前，取消输入清单读取可以收到失权错误，也可以收到迟到空页；同一人切换会话配置后还会失去先前的改名回执。现在由 Client 报告所见的阶段和取消来源，各通道保留自己的绑定与结果校验；会话元数据查账只在定位成员时使用稳定资源，历史指纹仍包含完整原引用。公开协议与持久化格式不变。

- [当前契约](../reference/WEBUI-SERVICES.md#核对原操作) · [WebUI state](../state/webui.md)
- [proposal](../../openspec/changes/preserve-rpc-evidence/proposal.md) · [design](../../openspec/changes/preserve-rpc-evidence/design.md) · [tasks](../../openspec/changes/preserve-rpc-evidence/tasks.md) · [增量规范](../../openspec/changes/preserve-rpc-evidence/specs/integrated-mas-product/spec.md)
- [产品主规范](../../openspec/specs/integrated-mas-product/spec.md) · [验证](../verification/RPC-EVIDENCE.md)
