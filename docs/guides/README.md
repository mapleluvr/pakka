# 使用与装配指南

| 使用场景                                                           | 文档                                       |
| ------------------------------------------------------------------ | ------------------------------------------ |
| 浏览器里的 Conversation、模型、工作目录与常用面板                  | [WebUI 使用与启动](WEBUI-GUIDE.md)         |
| 本机登录恢复、异常占用、冷备份、原位置恢复与固定归档升级           | [本机维护指南](LOCAL-MAINTENANCE.md)       |
| 原生文件/命令工具、合作插件与可替换执行驱动                        | [执行环境](EXECUTION-ENVIRONMENT.md)       |
| 显式 server 配置、通用 `contributions`、Node/browser client 和 CLI | [MAS 应用配置](MAS-APPLICATION-API.md)     |
| Headless MAS 的产品范围、权限和正常重开                            | [MAS 产品支持边界](MAS-PRODUCT-SUPPORT.md) |
| 受控 Webhook 的认证、投递及去重                                    | [Webhooks](WEBHOOKS.md)                    |

外部领域的协作流程编程（`pakka-mas-devpack`）、History Book（`pakka-dynamite`）、Patchouli 与图书馆（`pakka-memo`）及工单报告（`pakka-rsi`）指南在各自独立仓库维护，入口见[领域独立仓库](../state/domain-repositories.md)。

Web 工作台与 headless server 各有启动与网络边界。模型工具、插件 facets 和策略由宿主分别装配；一个界面入口的存在不授予模型或用户额外能力。公开类型与接口见 [API 参考](../reference/README.md)。
