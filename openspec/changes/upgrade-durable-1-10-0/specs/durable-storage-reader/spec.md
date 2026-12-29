# Reading a mixed-version installation

## ADDED Requirements

### Requirement: Per-snapshot index and document compatibility

The read-only SQLite Reader SHALL choose schema 2 or 3 lookup semantics inside each snapshot. Each view SHALL report whether the paired writer would migrate this source. Saved previews SHALL support LiveDoc revisions 3 and 4 and reject unknown revisions without opening a writer.

#### Scenario: Migration between two reads

- **WHEN** an owning writer upgrades schema 2 between snapshots on one open reader
- **THEN** the next read finds the same keyed and unkeyed documents in schema 3 without changing the prior committed sequence or creating a second writer, and the observed migration requirement changes from true to false

#### Scenario: Browse a stopped Session before migration

- **WHEN** a caller with current access reads the saved progress and archived tool result from an old Session
- **THEN** the preview preserves the stored activity and bounded content, without task recovery, model calls or source migration
