# 领域仓库迁出

2026-12-01 用户授权在 `mapleluvr` 初始化 private 仓库，完成迁移、验证及 monorepo 清理后公开。Memo、RSI、MAS DevPack 分别维护完整领域能力；Dynamite 沿用已有独立仓库。

当前契约：[领域与宿主边界](../state/domain-repositories.md)。形成材料：[proposal](../../openspec/changes/extract-domain-repositories/proposal.md)、[design](../../openspec/changes/extract-domain-repositories/design.md)、[tasks](../../openspec/changes/extract-domain-repositories/tasks.md)、[delta spec](../../openspec/changes/extract-domain-repositories/specs/domain-repositories/spec.md)。MAS 原能力：[MAS application API](../guides/MAS-APPLICATION-API.md)；旧插件来源：[MAS DevPack spec](../../openspec/changes/archive/2026-12-01-retire-downstream-specs/specs/mas-devpack/spec.md)。

基线 Pakka `cb6756395062f2ed095f75297757146f9f1f4814`、Dynamite `e3cd9a85a2ee1a1e7bb5513023a82433dcde8c61`。当前工作在 PR #27 来源分支继续，不自动合并现有 dev/main。新仓初始化分支 `pakka/extract-domain`，各仓 PR #1 面向 dev；宿主与 Dynamite 分别更新 #27/#3。[固定验证](../verification/DOMAIN-REPOSITORIES.md)保留首轮失败与定向复验，原始证据保留本机。Dynamite 的旧 Git 历史仍含原始证据与测试存储，公开需先完成独立的历史清理；本轮只准备本地预览。
