# 设计

采用[预期状态](../../../docs/state/domain-repositories.md)定义的上游公开能力、下游适配与显式产品装配。各领域一个仓库、多 exports，保留 headless 与可选 UI 的独立消费。独立测试不得读取其他 checkout 的源码或内部 fixture；固定 SDK 归档与 lock 支持干净安装。

宿主以 bounded JSON 描述批准模块，统一加载与关闭；领域工厂处理各自配置。MAS DevPack 固定 Agent profile 授权并核验原 owner 链，拒绝经远程 profile 变更取得额外权限。原 Session 身份与持久布局不迁写。

测试按责任迁移：领域行为归新仓；宿主贡献加载、writer 关闭、消息协议和 generation 保留 Pakka；固定插件组合的打包、安装、升级由产品验证。AST 检查含 type-only、re-export、动态加载和声明出口；仓外消费确认真实 Node/TypeScript 解析。
