# Pi Durable 1.7.0

采用 Pi `1.7.0` 与 `1.7.0-pakka.1`，迁移 generation block/check/settlement、EntryArchive、独立 SQLite reader；Chord 已有公开只读连接与事务能力，因此移除旧 SQLite companion。

评估实测表明普通 `beforeProviderRequest` 异常会报告后继续发送，`SqliteStorage.open` 仍执行 writer 初始化，三项 Durable 能力继续保留。Pakka 以 `observeCommits` 读取持久回执，以 `observeDoc` 读取活动，适配 Schema、任务初始化和维护关闭终态。

当前契约见 [Durable patch](../state/durable-patch.md)、[观察](../state/conversation-observation.md)；输入与用法见 [补丁说明](../../patches/pi-durable/1.7.0-pakka.1/README.md)。形成记录为 [proposal](../../openspec/changes/archive/2026-12-01-upgrade-durable-1-7-0/proposal.md)、[design](../../openspec/changes/archive/2026-12-01-upgrade-durable-1-7-0/design.md)、[tasks](../../openspec/changes/archive/2026-12-01-upgrade-durable-1-7-0/tasks.md)、[delta spec](../../openspec/changes/archive/2026-12-01-upgrade-durable-1-7-0/specs/durable-request-policy/spec.md)，关联 [原请求策略](../../openspec/changes/archive/2026-12-01-prepare-durable-1-4-0-patch/specs/durable-request-policy/spec.md)与 [Reader 契约](../../openspec/changes/plan-independent-webui/specs/durable-storage-reader/spec.md)。固定版本结果见 [验证记录](../verification/DURABLE-1.7.0.md)，版本与行为变化追加至 [兼容账本](../PI-DURABLE-COMPATIBILITY.md)。
