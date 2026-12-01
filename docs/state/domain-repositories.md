# 领域独立仓库与显式宿主装配

Memo、RSI 和 MAS DevPack 在独立仓库维护实现、领域测试、文档及发行包。Pakka 提供 Agent Runtime、MAS 基本能力、公共协议、通用服务宿主和产品装配。领域仓库直接消费公共 exports；测试使用独立的确定性 Provider 与已打包 SDK，跨仓私有源码与 fixture 不属于消费路径。

## Runtime contribution

`@pakka/server/contributions` 定义显式宿主选择的模块描述、profile 工具与指令贡献、固定 profile 权限声明、保留成员的校验回调及释放回调。直接 server 与 private worker 使用同一装配契约。宿主仅接收有限 JSON options，限定最多 32 项、128 KiB、32 层嵌套；模块为已安装包或宿主明确选择的本机 file URL。模型、浏览器及 RPC 操作不提供模块选择入口。worker manager 固定并冻结启动配置，后续命令不能替换它。

插件工厂拥有领域配置解析和服务绑定。宿主核对 profile 属于启动批准集、工具名称不冲突；装配失败时释放已有贡献并关闭已取得的 Runtime writer。插件声明固定 profile 权限时，server 拒绝能绕过该绑定的远程 spawn/configure/fork grants。正常关闭、初始化失败与 worker 断连都释放贡献。

DevPack 的 `@pakka/mas-devpack/server` 提供 `masServerContribution()` 与 `createServerContribution()`。grants、Telegraph、原 owner 算法与祖先权限上限由插件维护。`BootstrapConfig.contributions` / `WorkerConfiguration.contributions` 替换专用 `devpack` 字段；旧字段明确拒绝，迁移只改变启动装配，不改原 Session、namespace、incarnation、profileHash 和回执身份。

## 独立能力与产品

MAS 核心无需 DevPack 就能完成成员登记、消息投递、回执和生命周期。Memo、RSI 和确定性程序直接消费 MAS API。DevPack 的 Agent-only 安装无需 WebUI、React 或 Astryx；Backend 资源与服务按需装配。

旧 Board 页面、team 命令、member sheet、组件和样式退出发行包。原 Backend/Conversation source 保持独立，继续承接原成员的授权导航、历史、输入、配置和原请求核对。UI 的退出不会退休成员、删除历史或重复派发。新图形界面属于独立后续设计。

产品清单固定实际选择的外部插件包及 hash；各领域独立版本化。当前领域契约和领域验证归各仓，Pakka 保留通用宿主与组合安装的验证。历史来源记录保留固定身份。

形成与验收：[迁移记录](../changes/domain-repositories.md)。
