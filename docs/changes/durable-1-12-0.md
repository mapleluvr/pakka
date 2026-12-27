# Pi Durable 1.12 配对

Pi 1.12 把结束一轮工作与通知观察者接在同一提交上。策略拒绝沿原生路径结算，保留原输入身份；重开直接核对已存回执。取消可以列出撤回的排队输入，仍须单独核对已开始的请求与工具。SQLite Reader 继续按快照选择地址格式，配对 writer 的迁移要求由预检确认。

同一 execution 身份继续选择原文件；读候选与写授权分开，部分驱动可用同一目标的文件信息完成编辑。嵌套调用的长路径只影响摘要。模型宿主等待已开始的凭据轮换落盘，再完成关闭。见[文件工具](../state/execution-environment.md#原生文件工具的目标)、[账户与运行目录](../state/model-reference.md#账户与运行目录)和[运行时增量](../../openspec/changes/upgrade-durable-1-12-0/specs/conversation-runtime/spec.md)。

当前接口：[下游契约](../state/durable-patch.md)、[构建与分发](../../patches/pi-durable/1.12.0-pakka.1/README.md)。形成记录：[变更](../../openspec/changes/upgrade-durable-1-12-0/)、[proposal](../../openspec/changes/upgrade-durable-1-12-0/proposal.md)、[design](../../openspec/changes/upgrade-durable-1-12-0/design.md)、[tasks](../../openspec/changes/upgrade-durable-1-12-0/tasks.md)、[请求策略](../../openspec/changes/upgrade-durable-1-12-0/specs/durable-request-policy/spec.md)、[Reader](../../openspec/changes/upgrade-durable-1-12-0/specs/durable-storage-reader/spec.md)。关联[主规格](../../openspec/specs/conversation-runtime/spec.md)、[旧版配对](durable-1-10-0.md)与[只读接口](../../openspec/changes/plan-independent-webui/specs/durable-storage-reader/spec.md)。固定结论见[兼容性账本](../PI-DURABLE-COMPATIBILITY.md)。
