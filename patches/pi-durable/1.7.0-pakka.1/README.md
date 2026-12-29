# Pi Durable 1.7.0-pakka.1

固定上游为 Pi `1.7.0` / `fb0fe823539f6d04850f6e34748c01f01f212e1f`。补丁提供 generation block/check/settlement、EntryArchive 与独立 SQLite reader。构建输入见 [baseline](baseline.json)、[source patch](source.patch)、[lock](build-lock.json)，归档身份见 [artifact](artifact.json)。

## 请求与结算

`beforeRequest` 可返回 `{ block }` 或 `{ messages, check }`。首个 block 终止其后的 hook；checks 在消息 hooks 完成后执行，并在 Pi AI 最终 payload 回调链完成后再次执行。1.7 的 `beforeProviderRequest` 与 payload hooks 仍使用原生链，普通 hook 异常沿原生 report-and-continue 处理。

明确拒绝以同一事务将已 placement 输入结算为 `unanswered / blocked`，generation 返回 `{ blocked }`；保留原生 `runFailure` 供观察与重开读取。后续获准输入可以开始新 run。拒绝不发送 HTTP 请求，checks 随每次恢复的 attempt 重建。

## 档案与 Reader

EntryArchive 保留固定 Entry/commitSeq、分叉可见范围与 UTF-8 JSON 编码范围读取；单段最多 64 KiB，SQLite 编码缓存上限 32 MiB，加单条后端暂存。存储写入遵循上游 group commit 批次及持久化确认顺序。

Reader 公开入口与 [1.4.0 reader 契约](../1.4.0-pakka.4/README.md#公开入口)一致：`openNodeSqliteReader` 只打开现存 schema 2 库，`snapshot` 提供短期一致读视图，结束后视图失效，`close` 等待已接纳读取完成。Reader 与 EntryArchive 的读取权限仍由可信下游核验。

Node Reader 直接使用 Chord 1.7 的公共只读连接、读事务及无 checkpoint 关闭；安装包依赖同 cohort Chord，已移除 SQLite companion。原生 `SqliteStorage.open` 仍负责 writer 初始化，`Harness.readOnly` 仍是 Harness 层语义；只读历史通过独立 Reader 消费。

## 构建与验证

```powershell
npm run build:durable-patch -- <固定上游-checkout> 1.7.0-pakka.1
node scripts/verify-durable-patch.mjs 1.7.0-pakka.1
```

构建按固定源码应用补丁并使用 lock 安装。源码测试仅将 Durable 解析到候选源码，其他依赖使用其发布入口；Windows staging 路径先解析为真实路径，使 Context 与异常类保持同一模块身份。安装消费者使用独立 npm 目录的 compiled dist，覆盖 HTTP 撤权、原结算、EntryArchive 和 WAL/Reader 生命周期，同时检查公开类型。

Pakka 的配对适配、旧 Session 升级和实际结果见 [升级变更](../../../docs/changes/durable-1-7-0.md)。升级前关闭 writer 并保留配套旧安装与完整数据；Generation、Tool 和 LiveDoc 各有版本迁移。回退使用升级前数据副本，不能让旧 Harness 接管已由新版推进的数据库。
