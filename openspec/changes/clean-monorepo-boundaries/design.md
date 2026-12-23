# Design: Generic Server Contributions, Lock-Pinned Agent Packing, and Ledger Hygiene

## 1. Generic Runtime Contribution Lifecycle

`@pakka/server/contributions` already supports explicit host-selected contribution modules (`createServerContribution(options, context)`), profile tool/instruction packs, `fixedProfileAuthority`, and `validateRetainedMembers`. Adding three optional generic lifecycle hooks completes post-bootstrap domain service wiring without domain-specific server fields:

- `install?(runtime, mas)`: runs once after `createRuntime` and `mas.bootstrap/activate`, before HTTP/RPC traffic is accepted; failure closes any acquired contributions and disposes the Runtime writer.
- `beforeRuntimeClose?()`: runs in reverse load order before `runtime.close()` so contributions that flush or detach against an open Runtime complete cleanly before `close?()` runs post-Runtime.
- `revokeMember?(memberKey)`: revokes member-scoped contribution leases via `StartedServer.revokeContributionMember(memberKey)`.

`BootstrapConfig` retains `runtime.inference` (`models` and bounded `policies`) as a pure `@pakka/agent` auxiliary inference capability and rejects the retired `dynamite` field.

## 2. Deterministic `pack-agent` Staging

`scripts/pack-agent.mjs` stages `packages/agent/package.json` with root `package-lock.json` (workspace entries stripped, dependency graph and integrity hashes preserved) and runs `npm ci --omit=dev --ignore-scripts` so transitive dependencies cannot drift across machines or dates.

## 3. Consumer Directory & Boundary Enforcement

External tarball consumer probes live in `consumer/` (`smoke.mjs`, `runtime.mjs`, `execution.mjs`, `mas.mjs`, `broker.mjs`, `apps.mjs`, `launcher.mjs`, `maintenance.mjs`, `product.mjs`, `headless.mjs`, `pocket-*.mjs`, `types.ts`, `browser.ts`). `scripts/check-boundaries.mjs` uses the workspace TypeScript compiler API directly and runs inside `npm run check`, verifying that core source, declarations, exports, dynamic loaders, and `consumer/` carry zero reverse references to downstream domain packages.
