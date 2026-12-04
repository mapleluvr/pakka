# cwd 目录创建验证

日期：2026-12-04。候选：`pakka/cwd-create-folder`，基于 `40af01ec32419f5690b5843d5a7ef138c744c26c`；GUI 配对候选基于 `3642ae89`。Windows 11、Node 24.15.0。

- build、check、check:boundaries 通过。
- 定向 runner 6 个文件、11/11 测试通过，无跳过：共享目录创建、Pocket 目录权限、Session 创建 HTTP 接线、客户端与协议配置、测试分类 runner。
- 覆盖单层目录创建、中文名、同名冲突、路径穿越、越界 Junction、写入前撤权不落盘和写入后发布失败保留目录。
- GUI 的真实隔离 Runtime 验收完成创建、进入和显式回填；重复名称保留输入并提示冲突，390px 与 320px 滚动后底部操作可达。
- 固定发行 `7d1136448979ee14e64e11b90aa3066651b51b0bdca9f3e1d770a8a2aeb2308f` 已通过原生升级路径在本机采用。升级前正常停机、冷备份、离线健康检查通过，pendingTasks/queuedInputs 均为 0；原 Session 重开，回环端点 `127.0.0.1:7940`。
- 正式安装的 Windows GUI 经 cu 实屏完成临时目录创建和 cwd 回填；最终包复验展开表单与滚动到「选择此目录」。未在真实实例创建业务 Session 或调用模型。

原始日志、TAP 与截图仅本地保全于 `cwd-creation-evidence.zip`，整体 SHA-256：`66ee86e38a238123fc8bf7dd3b8e6c1f3ce9f1be94f4a83e864951c54a68d5d6`。本轮未运行全仓 release suite；GUI 验证细目由 GUI 仓库记录。
