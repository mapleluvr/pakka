# Cross-version product recovery

## ADDED Requirements

### Requirement: Preserve storage format across rollback

The upgrade SHALL preserve the original cold data format and check the new writer on a consistent copy. Rollback SHALL prevent the returning program from receiving databases migrated by the wrong writer.

#### Scenario: A schema 2 product returns to its previous program

- **WHEN** the upgrade has already opened a schema 3 writer
- **THEN** the previous program can recover the verified schema 2 backup, revoke restored access and reopen the original Sessions after explicit review

#### Scenario: Attempt to roll back with an incompatible writer

- **WHEN** the rollback program would upgrade the backup while restoring it
- **THEN** it refuses before publishing data or changing program selection and directs the operator to the original compatible program
