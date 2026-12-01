# Tasks

- [x] 核对远端、工作树和基线，保留已有改动，初始化三个 private 仓库。
- [x] 将 Memo/RSI/DevPack 源码、测试、示例和当前文档迁入独立仓库并记录来源。
- [x] Memo 独立构建/类型/57 项回归、headless/Patchouli/History Book 仓外消费。
- [x] RSI 独立构建/类型/50 项回归。
- [x] DevPack 原 25 项领域回归与独立构建。
- [x] 以 3 项聚焦测试实现通用 contribution 的批准模块、profile 与失败释放契约。
- [x] 迁移并验证真实 worker/server 领域行为、权限、恢复和配置迁移。
- [x] 退出旧 Board 并保持 Backend/Conversation source；核验跨 Session 授权、未知回执和停用行为。
- [x] RSI、DevPack 仓外 headless/服务/安装消费。
- [x] Pakka 切换固定外部包；删除原目录、专有配置和 runner，更新依赖锁、产品装配与文档。
- [x] AST/声明/安装边界检查；核心回归、产品安装和升级；Dynamite 配对检查。结果见 [verification](../../../docs/verification/DOMAIN-REPOSITORIES.md)。
- [x] 固定本地证据并仅提交关键 verification；完整公开内容检查；提交推送/PR。
- [x] Memo、RSI、MAS DevPack 置 public，回读远端可见性与提交身份；三仓 PR #1 均待审。
- [ ] Dynamite 旧历史中的原始证据清理后公开。完整本地备份与清理预览已生成；远端改写尚未授权，仓库保持 private。

新宿主测试归 affected/release，资源级 heavy 直到验证其实际成本。迁出的现有领域测试保持 distinct failure detection；不以迁仓为由跳过权限、持久化、回执或恢复断言。
