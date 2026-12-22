# Pi Durable 1.10.0-pakka.1

基线：官方 Pi `v1.10.0`，commit `23b38e60d3506a7fefc2b31db65e680f4d7a8350`。构建输入为 [baseline](baseline.json)、[source.patch](source.patch) 和 [build lock](build-lock.json)；[artifact](artifact.json) 分别固定补丁、锁与 vendor 包身份。Pakka 的生产选择以 [Agent 依赖](../../../packages/agent/package.json) 为准。

## 下游接口

- **Generation**：`beforeRequest` 的首个 `{ block }` 结束本轮；`{ messages, check }` 的同步 checks 在消息 hooks 完成后和最终 provider payload 回调之后执行。拒绝时不发送 HTTP，已放入本轮的原输入在同一事务结算为 `unanswered / blocked`，generation 返回 `{ blocked }`。恢复时为本次 attempt 重新建立检查；普通扩展错误仍按上游报告并继续。每次实际传输无法单独门禁时，宿主须把 provider 重试设为零。
- **EntryArchive**：按原分叉可见范围读取固定 Entry 与 commitSeq。以原 JSON 的 UTF-8 字节计 offset，单次最多 64 KiB；SQLite 的编码缓存为 32 MiB 加一条后端暂存。读取者负责每次调用的授权与来源检查。
- **SQLite Reader**：通过公开 `@earendil-works/pi-durable/storage/sqlite/node` 的 `openNodeSqliteReader` 打开已有库。每次 `snapshot` 都在同一 Chord 只读事务中选定 schema 与查询：2 用旧 JSON 字符串索引，3 用原始文本。`requiresWriterMigration` 指明配对 writer 打开该库是否需要迁移。未知版本拒绝，视图在回调结束时失效，`close` 等待已接纳读取。Reader 不执行迁移、任务或 checkpoint。
- **Writer**：上游独占 writer 负责把 schema 2 迁到 3。维护检查在一致副本上试写，冷备份保留原格式；真实重开需先核对原身份、Profile 批准及执行配置。旧程序回退需要原格式冷备份，见[维护步骤](../../../docs/guides/LOCAL-MAINTENANCE.md#固定版本升级与回退)。

## 复建

```powershell
npm run build:durable-patch -- <固定上游-checkout> 1.10.0-pakka.1
node scripts/verify-durable-patch.mjs 1.10.0-pakka.1
```

构建器只导出固定 commit 的 Durable、基础编译配置及上游的 SQLite 测试计数器。计数器仅在隔离测试目录中改接公开 Chord 入口；运行时使用同版本已发布 Chord。按构建锁安装并执行源码测试，另在仓库外通过打包后的 exports 执行声明、HTTP 门禁、档案和双版本读取测试。主项目以 `npm ci` 与 `npm run smoke:package` 验证实际分发组合。
