# OpenAI 聊天目录验证

2026-12-13，Windows x64，Node.js 24.15.0，npm 11.12.1。基线 `ce56fd5`，加入本记录前的 Git tree 为 `a6de952de1a4fffc22e80b44331d76205503d4ae`。范围见[固定主机目录](../../openspec/changes/supply-openai-chat-definition/tasks.md)。

- 使用无凭据的公开目录对照：Pi 1.7.0 的内置 OpenAI 聊天模型为 41 个，刷新请求 HTTP 200 后仍缺 Astra。1.10.0 内置 42 个，包含 Astra。候选在 1.7.0 上加载 42 个，其余 41 个定义逐项一致。
- `npm run build`、`npm run check`（含 1,412 条包边界）、7 个文件 38 项定向测试、改动 TS 格式及 OpenSpec strict 通过。隔离 OAuth 与本地 fetch 验证请求 ID、原生 Responses 路由和认证，覆盖自定义限额、无效配置和连接隔离。旧源码基线 `c3775e2` 加同一目录改动，另跑 2 个文件 16 项通过。
- 独立兼容包以已安装 0.2.0 发行归档为底，6 个包字节一致；WebUI 的 1 个变更文件和 2 个新增文件与两套源码构建逐字节相同。隔离 CLI 离线升级到 0.2.0，发行 ID `5058d68e75b77a0b2b8d99c499775a3a1d2fefee8771e37043f5b99e6dc279c5`。冷备份、离线健康检查及同 ID 重开通过，Astra 从 0 项变为 1 项，配置和凭据文件字节保持一致。npm 安装重解出 17 项间接依赖版本差异，Pi 版本相同。
- Native alpha17 使用隔离升级后的主机，在模拟列表返回 403 时仍可选择 Astra。未访问用户账号、确认真实列表失败原因或验证推理权益；未升级真实主机。未运行全仓 release 回归。

本机联合证据包 `openai-catalog-field-search.zip`（2,191,765 字节），SHA-256：`3F332E4D62F0AF1EE8AC730152606F95729D10D3D88CC89128BCCAC80C1FBDA9`。
