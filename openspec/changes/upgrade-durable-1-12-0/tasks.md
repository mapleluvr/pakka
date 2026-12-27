## 1. Paired implementation
- [x] 1.1 Pin public inputs and identify upstream changes; exercise the old policy requirements and run-end observation against the unpatched baseline.
- [x] 1.2 Port the source patch and tests. Rebuild independently and compare installed public exports, payload refusal, bounded original bytes and snapshot compatibility.

## 2. Existing Sessions and product
- [x] 2.1 Check the paired writer on the prior version’s synthetic Sessions and the reader across supported and unsupported schemas. Verify admission, disconnection, recovery, tool effects and actual call counts.
- [x] 2.2 Switch the production dependency lock and vendor selection. Check model loading and supported provider behavior.
- [x] 2.3 Verify distribution, test classification and release coverage. Record outcomes in the compatibility ledger and [verification summary](../../../docs/verification/DURABLE-1.12.0.md); review the full change before publication.

- Test selection: the pinned Vitest list exercises native generation, recovery, abort, run-end, tool hooks, compaction, receipt snapshots, SQLite, byte ranges and observers. The installed tests separately cover public declarations and real HTTP/reader/archive behavior. Extra upstream input-entry tests check the new abort return value. Keep these in the patch build and specialized checks. Existing Pakka recovery, admission, profile, provider and authority tests require real heavyweight workers. No new release files or runner classification changes.
- Fixed input and patch checks: [ledger entries 20–21](../../../docs/PI-DURABLE-COMPATIBILITY.md) and [artifact](../../../patches/pi-durable/1.12.0-pakka.1/artifact.json). Old and paired writer checks use isolated synthetic histories and controlled local HTTP.
- Release selection: dependency/vendor changes require broad coverage. The initial smoke location under the checkout let the headless resolver find ancestor dependencies; preserve that failed run and use an independent temporary directory for delivery. Model retirement uses the same synthetic OAuth test to hold a real rotation across concurrent close calls.

## 3. Review follow-up
- [x] 3.1 Reproduce the old admitted-call mismatch in separate writer processes. Preserve the original dialect at the execution boundary and check pending, already-executing and ordinary file calls.
- [x] 3.2 Retain exact edits with a partial driver and fail closed on explicit refusals. Check oversized nested subjects after a successful write, including effect count, receipt and the next input.
- [x] 3.3 Wait for native credential retirement and deny subsequent use of the retired runtime.
- Test classification: extend the existing heavy execution-runtime file for spelling/authorization, partial capability and nested result settlement. These exercise distinct native dispatch paths. Keep cross-writer interruption as a specialized isolated rehearsal with pinned old and new installations. No worker reclassification. The paired check passed 87 tests in 19 heavy files.
- Separate follow-up: the new native shell exit detail during a timeout is outside the previous product contract. Preserve current effect uncertainty until this evidence has its own mapping and tests.
