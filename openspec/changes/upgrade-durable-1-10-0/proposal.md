# Pair Pakka with Pi 1.10.0

## Why

The pinned 1.7 catalog omits Astra. Pi 1.10 supplies the native definitions and incremental prompt sections, but its writer upgrades SQLite indexes before an ordinary open returns. A direct dependency bump would make unopened history unreadable or make an old installation unable to take back a restored Session.

## What Changes

- Select the 1.10 public cohort and a reproducible Durable downstream patch retaining generation policy, EntryArchive and a read-only SQLite Reader.
- Resolve saved indexes per snapshot and support the old LiveDoc preview independently of writer migration.
- Apply the original-Session preflight to the new writer, preserve rollback data and verify both installed and source paths.

## Impact

Affects the Agent, product model catalog, offline maintenance, package distribution and recovery. Reuses the release-bound preflight in [local maintenance](../add-local-maintenance-and-delivery/design.md). No automatic host switch, account entitlement inference or remote maintenance.
