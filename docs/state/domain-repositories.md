# 领域独立仓库与显式宿主装配

领域能力与独立前端在各自仓库维护源码、测试、文档与发行包；`pakka` 单仓维护受控 Agent Runtime、MAS 核心能力、公共协议/客户端、通用服务宿主与默认产品装配。所有下游仓库均单向消费 `pakka` 公开 exports，核心仓不反向依赖下游源码、测试 fixture 或领域专属配置分支。

## 独立仓库目录

| 仓库                                                                            | 包名                 | 职责与公开文档入口                                                                                                                                                                                                                                                                                                                                                                                                              |
| ------------------------------------------------------------------------------- | -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`mapleluvr/pakka-dynamite`](https://github.com/mapleluvr/pakka-dynamite)       | `@pakka/dynamite`    | 长上下文压缩、Historian / History Book、Conversation 用量与配置插件（[`docs/OVERVIEW.md`](https://github.com/mapleluvr/pakka-dynamite/blob/dev/docs/OVERVIEW.md)、[`docs/HISTORY-BOOK.md`](https://github.com/mapleluvr/pakka-dynamite/blob/dev/docs/HISTORY-BOOK.md)）                                                                                                                                                         |
| [`mapleluvr/pakka-mas-devpack`](https://github.com/mapleluvr/pakka-mas-devpack) | `@pakka/mas-devpack` | `mas_*` 模型工具、Telegraph、协作流程脚本、成员资源服务与可视化插件（[`docs/OVERVIEW.md`](https://github.com/mapleluvr/pakka-mas-devpack/blob/dev/docs/OVERVIEW.md)、[`docs/reference/MAS-DEVPack-API.md`](https://github.com/mapleluvr/pakka-mas-devpack/blob/dev/docs/reference/MAS-DEVPack-API.md)、[`docs/guides/MAS-WORKFLOWS.md`](https://github.com/mapleluvr/pakka-mas-devpack/blob/dev/docs/guides/MAS-WORKFLOWS.md)） |
| [`mapleluvr/pakka-memo`](https://github.com/mapleluvr/pakka-memo)               | `@pakka/memo`        | 独立 SQLite 知识库、Wiki 与来源版本、检索、持久 Patchouli 与 History Book 图书馆适配（[`docs/OVERVIEW.md`](https://github.com/mapleluvr/pakka-memo/blob/dev/docs/OVERVIEW.md)、[`docs/reference/MEMO-API.md`](https://github.com/mapleluvr/pakka-memo/blob/dev/docs/reference/MEMO-API.md)）                                                                                                                                    |
| [`mapleluvr/pakka-rsi`](https://github.com/mapleluvr/pakka-rsi)                 | `@pakka/rsi`         | 工单持久化、原工作贡献、独立修订报告、派发恢复与通知（[`docs/OVERVIEW.md`](https://github.com/mapleluvr/pakka-rsi/blob/dev/docs/OVERVIEW.md)、[`docs/reference/RSI-API.md`](https://github.com/mapleluvr/pakka-rsi/blob/dev/docs/reference/RSI-API.md)）                                                                                                                                                                        |
| [`mapleluvr/pakka-webui`](https://github.com/mapleluvr/pakka-webui)             | `@pakka/webui-sdk`   | React 19 / Astryx 浏览器工作台、通用插件宿主、驻留组件与浮层生命周期                                                                                                                                                                                                                                                                                                                                                            |

## 通用 RuntimeContribution 装配契约

`@pakka/server/contributions` 定义宿主显式选择的通用贡献接口，直接 `bootstrapServer` 与隔离 `worker` 共用同一契约：

- **输入边界**：宿主仅接收明确批准的模块名（已安装公开包出口或本机 `file://` 模块）与有限 JSON `options`（最多 32 个键、128 KiB、32 层嵌套）。模型、浏览器与远端 RPC 均不能选择或替换贡献模块。
- **能力与生命周期钩子**：插件工厂 `createServerContribution(options, context)` 返回冻结的 `RuntimeContribution`，可提供按批准 `profile` 映射的 `tools/instructions`、`fixedProfileAuthority`（阻止通过远程 `spawn/configure/fork` 绕过固定 profile 权限）、重开成员校验 `validateRetainedMembers(members, roots)`、启动后 `install(runtime, mas)`、成员撤权 `revokeMember(memberKey)`、Runtime 关闭前 `beforeRuntimeClose()` 与最终 `close()`。
- **失败闭合**：同步参数构造或异步初始化任一步骤抛错时，宿主按逆序释放已取得的贡献并关闭 Runtime writer。旧 `BootstrapConfig.devpack` 与 `BootstrapConfig.dynamite` 专属字段均已退役并由解码器明确拒绝；辅助模型推理预算继续通过通用的 `runtime.inference` 提供。

## 独立能力与产品装配

- `@pakka/mas` 无需 DevPack 即可完成成员登记、身份化投递、回执和生命周期管理；Memo、RSI 与确定性应用直接消费 `@pakka/mas` 公开接口。
- 旧 MAS Board 页面与 `team` 命令已退出；原成员 Conversation 的授权导航、历史、输入、目录配置与原请求回执继续通过公开资源服务保留。
- 默认 `pakka` 产品通过 [`product/`](../../product/README.md) 固定当前前端包、WebUI SDK 与默认内置 WebUI 扩展（Dynamite），不反向捆绑其他下游领域包。

形成与验收：[领域仓库拆迁](../changes/domain-repositories.md)、[单仓清理整备](../changes/monorepo-cleanup.md)。
