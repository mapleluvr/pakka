# 核心单仓清理整备与通用宿主装配收口

在 Memo、RSI、MAS DevPack 迁出独立仓库并完成 `integrations/` 退出后，进一步清理 `pakka` 核心仓内滞留的退役 Durable 1.4.0 补丁与归档、反向下游包依赖、`@pakka/server` 内的 Dynamite 专属通道、孤儿示例与脚本混放，以及已完成/下游 OpenSpec 与文档重定向桩。

- 变更目录：[`openspec/changes/clean-monorepo-boundaries/`](../../openspec/changes/clean-monorepo-boundaries/)
- 形成文件：[proposal](../../openspec/changes/clean-monorepo-boundaries/proposal.md)、[design](../../openspec/changes/clean-monorepo-boundaries/design.md)、[tasks](../../openspec/changes/clean-monorepo-boundaries/tasks.md)
- Delta spec：[product-assembly](../../openspec/changes/clean-monorepo-boundaries/specs/product-assembly/spec.md)
- 关联主契约：[领域独立仓库与显式宿主装配](../state/domain-repositories.md)、[产品声明](../state/product.md)、[仓库规范](../development/MONOREPO-CONVENTIONS.md)、[主 specs](../../openspec/specs/authenticated-mas-apps/spec.md)

## 主要收口

1. **退役补丁与下游 vendor 退出**：移除已由 `1.7.0-pakka.1` 替代的 `patches/pi-durable/1.4.0-pakka.4/` 与对应 `packages/agent/vendor/` 旧包；移除 `product/domain-packages.json` 及 `mas-devpack/memo/rsi` 反向归档，`product/vendor/` 仅保留当前前端、WebUI SDK 与默认 WebUI 扩展归档。
2. **可重现 `pack-agent` 与独立 `consumer/` 目录**：`scripts/pack-agent.mjs` 基于根 `package-lock.json` 执行 `npm ci --omit=dev --ignore-scripts` 固定传递依赖；20 个仓库外安装消费探针由 `scripts/consumer-*` 收拢至根 `consumer/`，切断对下游领域包的反向依赖；`scripts/check-boundaries.mjs` 直接使用仓库内 TypeScript Compiler API 并并入 `npm run check`。
3. **通用 `RuntimeContribution` 生命周期替代 `product-dynamite.ts`**：`@pakka/server/contributions` 补充通用的 `install(runtime, mas)`、`beforeRuntimeClose()` 与 `revokeMember(memberKey)` 钩子；移除 `apps/server/src/product-dynamite.ts`、`@pakka/server` 对 `@pakka/dynamite` 的反向 peer 声明及 `BootstrapConfig.dynamite` 专属分支。
4. **文档与 OpenSpec 账本归位**：`examples/workflow.mjs`、`MAS-WORKFLOWS.md` 与 `mas-devpack` spec 迁入 `pakka-mas-devpack`；31 项已完成或已迁出的 OpenSpec 变更归档至 `openspec/changes/archive/`；移除散落的下游文档重定向桩，统一由 `docs/state/domain-repositories.md` 索引外部仓库入口。
