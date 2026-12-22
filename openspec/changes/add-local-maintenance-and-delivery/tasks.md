# Tasks

- [x] Adopt offline P0-1 and P1-2 design; inspect original writer, people and launcher boundaries.
- [x] Restricted Session-kernel maintenance with identity and atomic stores, no execution engine.
- [x] Original-owner recovery with private staged delivery, operation reconciliation and single-use expiry.
- [x] CLI target preview/confirmation and exact dead-writer recovery.
- [x] Complete storage inventory, private streaming backup and manifest checks; external services require trusted declarations.
- [x] Original-location staged restore, durable publication journal, auth invalidation and execution hold/review. Includes damaged/missing source, real exited original claim and interrupted publication.
- [x] Pinned release upgrade, pre-upgrade backup, no-effect health and data-aware rollback. Installed consumer confirms activation, original Session reopen and receipt-only repeated rollback after new work.
- [x] Scoped + installed regressions; final build/types/full regression; durable evidence. 838 total / 836 pass / 0 fail / 2 original platform skips; 8 archives and 34 independent installed steps passed.
- [x] State, guides, original recovery tasks and PR #4 updated; remote SHA checked. Implementation `3a1d08816d3cc3723c1e6c6db613e30649c13b1e` was originally pushed to PR #4. It is now closed and replaced by [clean PR #8](https://github.com/mapleluvr/pakka/pull/8); the superseded remote branch is removed, original local ref/worktree retained, and no dev/main merge performed.

## Current verification

Frozen candidate source SHA-256: `0a962daae2e8600d809a5d1b5ad8217892f0bdbb5f26d8486c2614b585e85f68` (20 changed TS/MJS files over `83246ba`), identical before/after and preservation. Build/types, 838 total / 836 pass / 0 fail / 2 original skips, and all 34 installed steps with 8 archives passed. Final 17-path active probe confirmed 16 without diagnostics and one oversized adapter; complete TypeScript checking covers the latter. Original auxiliary-rule/cache evidence is retained rather than called entirely clean. [Fixed verification and limits](../../../docs/verification/LOCAL-MAINTENANCE-DELIVERY.md) preserve failed experiments and actual identities. Windows ACL and long paths were exercised; POSIX, arbitrary-version migration and entire-HOME reconstruction remain unclaimed.

## Startup diagnosis and assisted writer recovery

- [x] Separate launch, publication, runtime and shutdown outcomes. Distinguish a live or exited writer, a missing original database, port conflicts, absent or malformed configuration and incompatible approvals; preserve original state on uncertainty.
- [x] Bind the assisted confirmation to the exact claim. Verify private preservation, changed and malformed claims, and two original Sessions with the same exited PID. Only the target can be released. Reuse the maintenance fixture with the unrelated test runner's PID: launch and confirmation explain reuse and retain the claim.
- [x] Keep `apps/cli/test/launcher.test.ts` and `maintenance.test.ts` in the existing maintenance affected and release selections, heavy. Reuse real child processes and SQLite fixtures: launch stage reporting and exclusivity/preservation have distinct failure modes. No selector expansion. Windows maintenance run: 36 files, 156 passed, including 13 launcher and 10 maintenance cases. [Verification](../../../docs/verification/LAUNCHER-DIAGNOSTICS.md).

## Original-Session upgrade preflight

- [x] Share grant evaluation with managed reopen; separate preview differences from approval and blocked bindings.
- [x] Inspect control and registered children, including physical identity before writes and candidate checks on isolated snapshots.
- [x] Bind approval to pinned release and saved product, verify the original backup, then recheck before selection.
- [x] Test classification: storage-maintenance stays heavy/core for real SQLite grants, metadata and isolated commits; CLI and maintenance-release remain heavy/maintenance for child inventory, module refusal and pinned protocol. Installed consumer exercises live inspection, busy refusal, activation and rollback. No selector change.

## Near-term resource pressure

- [ ] Measure WebUI/Runtime RSS and heap against active Conversations, retained history bytes and subscriptions; preserve a reproducible load fixture.
- [ ] Bound observation by bytes and isolate long streams from control requests; preserve stop/recovery responsiveness under slow clients/reconnects.
- [ ] Define active Runtime budget and idle unload/reopen using original durable identity; large history does not mandate resident copies.
- [ ] Evaluate worker memory limits/process isolation and contained OOM recovery based on these measurements.
