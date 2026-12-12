# Agent Runtime Batch 4 验证

2026-12-12，基于 `ebefcdf`。以下候选 ID 为验证时的 Git tree，之后仅更新验证记录和任务状态。

- Windows 10.0.26300、Node 24.15.0、npm 11.12.1，短路径独立副本，使用本地 HTTP 模型。锁文件同步后的 `39af6ac7` 通过干净安装、构建、`npm run check`、core（106/106）和 `test:release`（271 个文件，907 通过、0 失败、2 项 POSIX 浏览器用例在 Windows 跳过）。
- `9066cd6e` 仅追加文档与资源加载器注释。通过 `smoke:package`（7 个 workspace，1,402 条依赖边）、Dynamite 三轮投影联调、刷新工具示例类型检查及回环调用、OpenSpec 严格校验与本批 TS/MJS 格式检查。
- 早期候选 `260f5009` 两轮完整回归分别在导航和策略测试发生 Windows 子进程异常退出（`0xC0000409`）。导航单跑 10 次、两文件合跑 5 次及干净安装完整回归通过，异常原因仍未确定。全仓 `format:check` 报 63 个文件，其中 14 个涉及前几批，均在 Batch 4 增量之外。

Windows 长临时路径可使 CLI 恢复测试发生 SQLite 打开失败；上述发布回归采用短路径，未覆盖长路径修复。

本地证据包 `pakka-batch4-39af6ac7.zip`，913150 字节，SHA-256：`dc1583f56187130b1bc83abfb347eb1fa92e77f86a97d3730c3d5bc9e0c385dd`。
