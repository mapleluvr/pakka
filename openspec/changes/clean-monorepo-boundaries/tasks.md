# Tasks

- [x] Preserve retired patches, downstream vendor archives, retired scripts/docs, and 5 legacy worktrees in local `.backups/2026-12-01-pakka-mono-cleanup/`
- [x] Remove `patches/pi-durable/1.4.0-pakka.4/`, `packages/agent/vendor/*1.4.0-pakka.4*`, `product/domain-packages.json`, and downstream `product/vendor/{mas-devpack,memo,rsi}*.tgz`
- [x] Pin `scripts/pack-agent.mjs` against root `package-lock.json` via `npm ci --omit=dev --ignore-scripts` and prune stale 1.4.0 lock entries
- [x] Generalize `@pakka/server/contributions` lifecycle hooks (`install`, `beforeRuntimeClose`, `revokeMember`), remove `apps/server/src/product-dynamite.ts`, and add server lifecycle regressions
- [x] Move `scripts/consumer-*` into `consumer/` with zero downstream domain dependencies and wire `tsc -p consumer/tsconfig.json` + `scripts/check-boundaries.mjs` into `npm run check`
- [x] Migrate `examples/workflow.mjs`, `MAS-WORKFLOWS.md`, and `mas-devpack` spec to `pakka-mas-devpack`; archive 31 completed/downstream OpenSpec changes and retire downstream doc stubs
- [x] Run `npm run check`, `npm run build`, server/script regressions, and `npm run smoke:package`
