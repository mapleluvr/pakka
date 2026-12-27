# 1.12 adaptation

## Decisions
- Use the upstream 1.12.0 commit as the single patch input. Supply the smallest downstream extensions for policy, original bytes and read-only snapshots. Install published dependencies through the lock, with no edits to installed modules.
- The generation's transaction settles the placed inputs and records the run end. A policy block has no answer. The RunEnd hook observes the published outcome; it neither determines the denial nor authorizes a new attempt.
- Abort can name inputs withdrawn in its transaction. A queued input, a placed input and a possibly sent request still require their own durable evidence. Do not release an admission on the basis of the abort request.
- Re-opening a writer is separate from inspection. The reader selects the address encoding per snapshot and rejects unknown storage. A migration runs on a disposable copy before real adoption can be considered. Rollback keeps a matching writer and its cold data together.

## Limits
Transport retries that cannot check each send remain off. Unknown outcomes keep the original request identity. A blocked or unsupported path leaves authorized reads available. Candidate assembly, deployment, adoption and rollback are independent decisions.
