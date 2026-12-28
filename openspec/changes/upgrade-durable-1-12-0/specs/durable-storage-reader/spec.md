## ADDED Requirements

### Requirement: Paired storage continuity on Pi 1.12

The upgraded Reader SHALL preserve read-only snapshot access to supported previous formats. The paired writer SHALL retain original admitted input identities across compatible upgrades.

#### Scenario: Inspect before writing

- **WHEN** the Reader opens an old-format database before its writer migrates it
- **THEN** it uses the snapshot's encoding without migrating, running work or checkpointing and rejects unsupported schemas

#### Scenario: Recover an interrupted tool

- **WHEN** the upgraded writer reopens a compatible Session with an interrupted non-replayable tool and queued work
- **THEN** it preserves original submission identities, avoids repeating the external tool effect and handles queued work according to the committed source
