# 默认 Dynamite 上下文

2026-11-07 用户选择普通 Pakka 产品默认启用 pakka-dynamite。采用范围是 `pakka` 产品装配；独立 SDK/headless 的宿主选择及旧固定配对保持各自契约。初始提案时默认配置接入尚未实现。

2026-12-22：以 [产品固定输入](../../product/extensions.json) 同时保留日用检查入口与原工作核对、紧急裁切和显式继续。包名和版本相同的旧归档不能替代 SHA-256 匹配的交付。服务范围、原 Session 迁移与程序回退分别核对。

2026-12-23：对话内常驻入口遮挡输入区操作。更新 [Dynamite 固定包](../../product/extensions.json)，由插件提供可移动入口及插件页的「如何使用」说明，保留原 Conversation 的检查器、服务与策略。

2026-12-28：宿主先合入本人输入工作核对与 Pi 1.12。扩展按宿主提交 `50807d248986ab215198a4b60f88fcfc85f4182c` 的七包验配；产品再选定来自 Dynamite `c44b8319fbd554f2ff91731c1f1eb103dfa9b6db` 的 [0.5.0 归档](../../product/extensions.json)。两次 WebUI 宿主分发按内嵌扩展区分，独立前端和 UI SDK 保持原选择。见[验配与恢复](../../product/README.md#宿主与扩展互相验配)。

- 完整记录：[change](../../openspec/changes/adopt-default-dynamite-context/)、[proposal](../../openspec/changes/adopt-default-dynamite-context/proposal.md)、[design](../../openspec/changes/adopt-default-dynamite-context/design.md)、[tasks](../../openspec/changes/adopt-default-dynamite-context/tasks.md)。
- 全部 delta：[default-product-context](../../openspec/changes/adopt-default-dynamite-context/specs/default-product-context/spec.md)。该 capability 尚无已归档主 spec。
- 相关主规范：[dynamite-persistence](../../openspec/specs/dynamite-persistence/spec.md)、[conversation-runtime](../../openspec/specs/conversation-runtime/spec.md)、[optional-dynamite-product](../../openspec/changes/archive/2026-12-01-retire-downstream-specs/specs/optional-dynamite-product/spec.md)。旧 headless 可选贡献的固定支持范围没有由本 change 扩大。
- 当前声明：[产品](../state/product.md)、[Compresser](../state/compressor-session.md)、[Dynamite 持久化](../state/dynamite-persistence.md)。

同轮还追溯了 512 投递与 32 在途 HTTP 的来源；历史依据和候选要求保存在 design，未将其候选改造作为已采用产品规格。
