# Pi 1.10 pairing decisions

## Preserve only the missing public capabilities

Stock provider hooks can report an extension exception and still dispatch, and the public storage writer owns initialization. The patch preserves explicit blocked settlement, bounded raw entry ranges and a separate reader. Chord supplies read transactions and read-only closure. The build stages the upstream SQLite compile-count helper against that public dependency only for tests. Upstream owns writer migration and execution.

## Read old storage before approving any write

SQLite schema and document versions are independent. Rechecking schema inside each read transaction lets the same reader outlive another process's migration. Only the old index representation changes the document lookup; returned identities and entry bytes remain native. LiveDoc v4 adds the start of a retry delay. The saved preview needs none of that field and may read v3 without manufacturing a retry or running a migration. Other unknown versions are refused.

## Upgrade and rollback

Use the candidate's normal grant evaluator before maintenance. Back up the original format and exercise the candidate writer on a consistent copy. Confirming a required grant may open the first real writer before activation; a compatible Session may stay at schema 2 until the next real open. A partial approval keeps the product held. Rollback must preserve the cold backup's format through access revocation and restore, since the old program will take over that data. Keep the original CLI and data together.

A rollback that restored the cold data with the new writer returned a successful hold but left the previous program unable to open the data. The backup producer can itself be the new CLI, so its package version alone cannot tell us the backup's storage format. The Reader exposes a per-snapshot migration flag and the Agent checks the corresponding Session identity. The rollback caller checks every domain in the backup, revalidates the manifest, and forbids schema upgrades on the staging writer. The same in-place guard applies to login recovery.
