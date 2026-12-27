# Pi Durable 1.12.0-pakka.1

官方 `v1.12.0`，commit `145f6b3a1f9239e82e587ad60a17290227ae1b55`。[基线](baseline.json)固定来源、公共依赖版本和回归选择；[源补丁](source.patch)、[构建锁](build-lock.json)与 [vendor 身份](artifact.json)共同定义实际分发版本。生产选择见 [Agent](../../../packages/agent/package.json)。

## 请求与恢复

`beforeRequest` 可替换本次消息、附加同步 `check` 或返回 `{ block }`。拒绝从首次 block 生效。checks 在 hooks 结束后、既有异步 provider payload 链结束后检查当时授权。原生的普通扩展错误仍报告后继续。逐次重发无法重新授权的传输须禁用内层重试。

策略拒绝通过原生 `endRun` 在同一事务结算已放入本轮的输入、更新 `runFailure` 并完成 generation。输入为 `unanswered / blocked`，终态结果为 `{ blocked: reason }`。发布该提交的进程通知 `onRunEnd`，后续查看以已持久化的原回执为依据。恢复时重新构造当次请求的门禁。取消返回的 `withdrawn` 描述本次撤回的排队项，已放入本轮的输入和未知发送结果仍须按原请求核对。

## 读取

Storage 的 `entryArchive` 提供按原分叉可见范围的 header、scan 和连续 UTF-8 JSON 字节读取，保持原 Entry 和 commitSeq。单次读取最多 64 KiB；SQLite 编码缓存最多 32 MiB 加单条临时行。调用方每次核对授权及来源。

通过公开的 `@earendil-works/pi-durable/storage/sqlite/node` 调用 `openNodeSqliteReader`。快照在同一只读事务选择 schema 2 的 JSON 字符串索引或 schema 3 的原始文本索引，`requiresWriterMigration` 表明配对 writer 打开该库是否需要迁移。未知 schema 拒绝；视图随快照失效，close 等待已接纳的读取。Reader 不取得 writer、不执行任务、不迁移或 checkpoint。恢复以已知兼容的原程序和完整冷备为一组。

## 重建

在 Pakka 根目录运行：

```powershell
npm run build:durable-patch -- <固定上游-checkout> 1.12.0-pakka.1
node scripts/verify-durable-patch.mjs 1.12.0-pakka.1
```

构建器从该 commit 导出 Durable、编译配置、上游共享 Vitest 环境和 Chord 测试计数器，在独立目录应用补丁、按锁安装，测试计数器接到同版 Chord 的公开入口。测试先验证补丁源码，再经过外部 npm 安装核验 exports、类型和三组运行行为。生产组合另用 `npm run smoke:package`。开发约束及移除条件见[兼容性账本](../../../docs/PI-DURABLE-COMPATIBILITY.md)。
