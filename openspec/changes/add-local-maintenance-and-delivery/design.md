# Maintenance design

The approved local-recovery and upgrade design is implemented as one trusted offline control plane. Runtime is a live controller of one durable Session; backup inventory includes the control Session, child Sessions and explicitly registered service/broker/Dynamite stores. Conversations are not independent backup domains.

## Offline storage access

Use public createSession over the owned SQLite adapter, never Harness.open. Require existing physical identity, original provenance and exclusive writer. Only approved coordinator namespaces are exposed as frozen snapshots and version-bound mutations. Authentication and its per-operation receipt commit together. Storage uncertainty retains the writer claim.

## Login and writer

Preview identifies the original owner and Session; mutation requires matching confirmation. Owner must remain active/global admin. A private prepared file owns the 10-minute token; durable receipt records only its hash. Repeating the operation reconciles receipt and exact prepared bytes, never reactivates a used token. Issuance revokes the owner's previous sessions; other people/grants remain. Writer recovery uses exact pid+nonce and known exited process only.

Classify launch failures by phase and known conditions. Use the original Session's validated storage metadata for writer diagnostics; never infer an exited writer from a general open failure. Keep provider exception bodies, credential material and claim nonces out of launch errors.

The writer preview exposes liveness and a SHA-256 confirmation over the Session ID, storage directory and original claim bytes. Assisted clients pass that digest via `--expect-claim` together with the confirmed Session ID. Preserve the existing local ID-only command; both paths require an existing database, private byte-verified preservation and a fresh check before the storage API verifies the exact writer. A bounded sibling scan supplies hints only: up to 256 entries and eight matching IDs, marking uncertainty or truncation. Each Session needs a separate decision.

## Backup, restore and release

Acquire product gate and every declared storage domain. Use SQLite backup with integrity/identity checks and bounded streaming file copying; validate all hashes before publishing the final backup directory. Exclude ephemeral locks; external cwd/model/auth dependencies are listed, not silently followed. Original-location restore first preserves current data, validates staging, journals publication and keeps normal startup gated across interruption. Restored authentication is revoked and execution remains held pending explicit review. Releases have fixed package identity and hash, are installed in a versioned directory, and become selected only after offline health and pre-upgrade backup; data downgrade uses a compatible release or explicit restore.

## Candidate-owned reopen preflight

An old installation passed storage health and selected a candidate that refused its first original Session. Reuse the managed Runtime's grant evaluator for the read-only migration plan. A declaration diff can be compatible. The product composes that result with the saved control bootstrap and each confirmed child registration, including fixed directory roots. The offline path must never run a user module.

Pin the staged release and hash the target, registration versions, bootstrap, ordered Session plans and approval digests. Check the candidate before taking product gates and revalidate under them. Check physical identity before a writer can change indexes. Backups read the original, trial writers use private consistent copies. Only the original upgrade parent and a verified backup may request the candidate's approval writes. Recheck all domains after writing. Multiple databases have no shared transaction: a partial result stays held for rollback.

## OOM follow-up

Persistent history size and model context are separate. Resource controls apply to resident observation data, open runtimes, in-flight work and actual storage/CPU. OOM work is scheduled in tasks with measurement before selecting limits; no lifetime interaction quota substitutes for memory governance.
