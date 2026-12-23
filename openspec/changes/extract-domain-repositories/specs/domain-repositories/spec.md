# 领域仓库边界

## ADDED Requirements

### Requirement: Independent domain consumption

Memo、RSI 与 MAS DevPack SHALL 通过公开 SDK 和独立发行包运行，领域源码及领域专用配置解析 SHALL 由相应独立仓库维护。MAS 基本能力 SHALL 保持可不安装 DevPack 的独立消费。

### Requirement: Explicit host contributions

宿主 SHALL 只装载明确批准的模块与有限配置，核对 profile 和工具冲突，初始化失败 SHALL 关闭已取得的资源与 writer。模型及远程 RPC SHALL NOT 选择贡献模块或改变其装配。

### Requirement: Preserved identities and operation reconciliation

迁移 SHALL 保留 Session、namespace、成员、原请求身份和 unknown 效果语义。退出旧 Board SHALL 保持 Backend Conversation source 与原操作查询可用，SHALL NOT 触发成员删除或模型重放。

### Requirement: Verified public delivery

独立仓库 SHALL 在迁移、独立安装验证和 monorepo 清理完成后公开。验证 SHALL 覆盖 AST 与声明依赖、真实打包消费和适用的回归路径。
