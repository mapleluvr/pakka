# Proposal: Clean Monorepo Boundaries and Reproducible Core Packaging

## Intent

Align `pakka` with its post-extraction core boundaries so that workspace dependencies, vendor archives, server bootstrap, consumer smoke scripts, and active OpenSpec/docs ledgers contain zero reverse references to extracted downstream domain repositories (`pakka-memo`, `pakka-rsi`, `pakka-mas-devpack`) or dedicated domain channels (`product-dynamite.ts`).

## Scope

1. **Retired artifacts & evidence cleanup**: Remove legacy `patches/pi-durable/1.4.0-pakka.4/` and its vendored tarballs, remove downstream vendor archives (`product/domain-packages.json` and `product/vendor/{mas-devpack,memo,rsi}.tgz`), remove tracked raw verification evidence bundles if any, and wire `check-boundaries.mjs` into `npm run check` without external sibling parser dependencies.
2. **Reproducible packaging & pure core dependencies**: Pin `pack-agent` production installation against the repository lockfile, prune obsolete `1.4.0-pakka.4` lockfile entries, move packed-tarball consumer scripts from `scripts/consumer-*` into a dedicated `consumer/` directory with zero downstream imports, and generalize `@pakka/server/contributions` lifecycle hooks (`install`, `beforeRuntimeClose`, `revokeMember`) so `apps/server/src/product-dynamite.ts` and `BootstrapConfig.dynamite` exit the core server.
3. **Documentation & OpenSpec ledger alignment**: Migrate `examples/workflow.mjs`, `MAS-WORKFLOWS.md`, and `mas-devpack` spec to `pakka-mas-devpack`; archive completed and downstream OpenSpec changes; retire downstream doc redirect stubs in favor of `docs/state/domain-repositories.md`; trim `docs/OVERVIEW.md` to current core state and active follow-ups.
