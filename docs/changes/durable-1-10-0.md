# Pi Durable 1.10 配对

Pi 1.10 提供原生 Astra 目录与增量 Prompt Section，writer 同时引入 SQLite schema 3。升级时先检查旧库获准重开的条件，再用副本试迁移。只读 Reader 在事务中选择索引编码，Pakka 只消费新旧 LiveDoc 共用的预览字段。原程序和对应的冷备份共同构成回退路径。

Pi 的应用目录还注册了 Google AI Ultra plan 订阅。通用提供商列表缺少这项注册，导致账号被标为自定义、目标覆盖绕过内置连接检查；[账户与运行目录](../state/model-reference.md#账户与运行目录)统一采用不含本机配置的应用目录。提供商原生归属与应用登录许可分别核实。

当前契约：[Durable patch](../state/durable-patch.md)、[本地维护](../state/local-maintenance.md)、[构建与接口](../../patches/pi-durable/1.10.0-pakka.1/README.md)。形成记录：[变更](../../openspec/changes/upgrade-durable-1-10-0/)、[proposal](../../openspec/changes/upgrade-durable-1-10-0/proposal.md)、[design](../../openspec/changes/upgrade-durable-1-10-0/design.md)、[tasks](../../openspec/changes/upgrade-durable-1-10-0/tasks.md)、[请求策略](../../openspec/changes/upgrade-durable-1-10-0/specs/durable-request-policy/spec.md)、[Reader](../../openspec/changes/upgrade-durable-1-10-0/specs/durable-storage-reader/spec.md)、[产品回退](../../openspec/changes/upgrade-durable-1-10-0/specs/product-delivery/spec.md)。关联[运行时主规格](../../openspec/specs/conversation-runtime/spec.md)、[旧版配对](durable-1-7-0.md)、[只读接口](../../openspec/changes/plan-independent-webui/specs/durable-storage-reader/spec.md)与[升级前置检查](../../openspec/changes/add-local-maintenance-and-delivery/specs/product-delivery/spec.md)。固定结论与适用范围见[兼容账本](../PI-DURABLE-COMPATIBILITY.md)和[验证记录](../verification/DURABLE-1.10.0.md)。
