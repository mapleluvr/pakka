# Delta: Pure Core Monorepo Assembly and Generic Server Contributions

## ADDED Requirements

### Requirement: Core monorepo carries zero reverse dependencies on extracted domain packages

`pakka` workspace manifests, `product/vendor/`, `apps/server`, and `consumer/` SHALL NOT depend on `@pakka/memo`, `@pakka/rsi`, or `@pakka/mas-devpack`, and `apps/server` SHALL NOT expose a dedicated `dynamite` bootstrap channel. `product/vendor/` retains only the pinned WebUI frontend archive, WebUI SDK archive, and default WebUI extension archives declared in `product/extensions.json`.

#### Scenario: Boundary check and headless consumer enforce zero downstream leakage

- **WHEN** `npm run check` and `consumer/headless.mjs` run against the built workspace and packed release archives
- **THEN** AST, declaration, export, and module-resolution checks find zero references to extracted downstream domain packages, and `decodeBootstrap` rejects retired `devpack` and `dynamite` server fields

### Requirement: Generic server contribution lifecycle hooks

`@pakka/server/contributions` SHALL allow host-approved `RuntimeContribution` instances to register optional `install(runtime, mas)`, `beforeRuntimeClose()`, and `revokeMember(memberKey)` hooks with fail-closed initialization cleanup and reverse-order teardown.

#### Scenario: Contribution lifecycle executes in deterministic order and revokes member leases

- **WHEN** `bootstrapServer` loads an approved contribution defining `install`, `revokeMember`, `beforeRuntimeClose`, and `close`
- **THEN** `install` runs after Runtime and MAS activation while `runtime.view().phase === "ready"`, `revokeContributionMember` revokes active member leases once and rejects unknown or repeated revocations, `beforeRuntimeClose` runs before Runtime close, and `close` runs after Runtime close
