# 本机启动诊断与原占用恢复验证

Windows x64，Node.js 24.15.0，基于 `dev` 的 `ff878ee`。加入本记录前的 Git tree：`75c9a694ebdd4b8ad2f01f823c1f8658ea3de558`。

- `npm run build`、`npm run check`、`npm run check:boundaries`、变更 TypeScript 格式和 OpenSpec strict 通过。维护范围 `npm run test:affected -- --scope maintenance` 36 个文件、156 项通过，0 失败、0 跳过。仓库外 `npm run smoke:package` 通过，含启动、原 Session 重开、备份、升级、回退与恢复。未运行完整 release 套件。
- 用独立目录、真实 CLI 进程和 SQLite 检查端口冲突、配置缺失或损坏、批准不匹配、存储缺失、原进程存活与异常退出。预览后替换占用、破坏格式或移走原库，均保留占用；确认后原字节副本相符。两份 Session 指向同一已退出进程时，处理一份后另一份仍保留，分别恢复后原实例可重开。
- 旧固定发行另做隔离对照：首次复制的测试目录多嵌套一层，入口缺失时停止。修正隔离目录后，取消保留两份占用；核对备份、逐份释放后两个原 Session 均得到同一新进程的写入占用。真实用户目录仅做只读核对。

本地证据包 `pakka-launcher-diagnostics.zip`（79380 字节），SHA-256：`8c63d55d11b7fd34d9d0bf7cce3bedab5a5241ec4c7b010261837377f4723759`。
