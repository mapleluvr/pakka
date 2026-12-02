# API 参考

这些文档面向装配代码、库消费者及扩展实现者。对外调用以包的 public exports 和对应声明为准，例子中的路径、资源标识和额度需要按实际宿主配置替换。

| 接口                                                       | 文档                                                                                          |
| ---------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| 独立 WebUI 协议/client、模型配置与固定前端资产             | [WebUI 公共消费接缝](WEBUI-SERVICES.md)                                                       |
| 多 Conversation runtime、受控 catalog、模型与目录配置      | [Runtime API](RUNTIME-API.md)                                                                 |
| 执行环境、原生文件/Shell 工具与 invocation 能力            | [执行环境 API 与用法](../guides/EXECUTION-ENVIRONMENT.md)                                     |
| 策略 binding、projection、artifacts 和辅助 inference       | [Strategy API](STRATEGY-API.md)                                                               |
| 同 Session MAS membership、A2A、寿命与回执                 | [MAS API](MAS-API.md)                                                                         |
| 跨 Session broker、受控 enrollment、worker 和恢复          | [Broker API](BROKER-API.md)                                                                   |
| Server/client/CLI 的应用层装配与通用 `RuntimeContribution` | [应用指南](../guides/MAS-APPLICATION-API.md)、[领域独立仓库](../state/domain-repositories.md) |

外部领域包（`@pakka/dynamite`、`@pakka/mas-devpack`、`@pakka/memo`、`@pakka/rsi`）的公开 API 在各自独立仓库维护，目录见[领域独立仓库](../state/domain-repositories.md)。

[架构](../development/ARCHITECTURE.md)说明身份、权限和失败边界；[Web 扩展开发](../development/WEBUI-DEVELOPMENT.md)说明公开 UI、Backend 与 Client 插槽。当前版本配对见[产品装配](../../product/README.md)，旧版本见[历史来源](../archive/integrations/README.md)；形成与固定结果由[变更记录](../changes/README.md)及[验证入口](../verification/README.md)承接。
