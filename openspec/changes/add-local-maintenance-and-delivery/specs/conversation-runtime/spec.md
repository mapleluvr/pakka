# conversation-runtime maintenance delta

## ADDED Requirements

### Requirement: Trusted offline maintenance

The runtime SHALL expose a trusted, identity-bound offline storage port using public Durable Session APIs without constructing a Harness or registering execution definitions. It SHALL provide bounded inspection, approved coordinator CAS and consistent SQLite snapshots without exposing mutable Pi objects.

#### Scenario: Existing unfinished work remains unexecuted

- **WHEN** maintenance inspects and backs up an original Session containing a persisted unfinished task
- **THEN** task and submission identities and state SHALL remain unchanged and no model, tool, job handler or extension SHALL execute

#### Scenario: Validate a candidate with a newer storage writer

- **WHEN** maintenance inspects an existing database
- **THEN** it SHALL check the expected original identity before any writable open and run an isolated inspection on a consistent copy
- **AND** inspection SHALL refuse coordinator mutations and preserve the original format for backup

#### Scenario: Conflicting storage ownership

- **WHEN** a live writer, foreign identity or unknown physical commit prevents maintenance
- **THEN** the operation SHALL refuse and retain uncertain ownership rather than replacing storage

### Requirement: Product maintenance fencing

Ordinary runtime opens SHALL respect product maintenance and restored-execution holds, including publication windows where a data root is temporarily absent. Writer recovery SHALL require an exact original claim and known exited process.

#### Scenario: A failed reopen has a specific next step

- **WHEN** startup or shutdown fails
- **THEN** the product SHALL identify the failed phase and direct the operator to the applicable check, distinguishing known port, configuration, storage, approval and writer failures without publishing arbitrary underlying exceptions or clearing ownership
- **AND** an unresolved case SHALL preserve the original Session and direct the operator to review its current state

#### Scenario: Another program uses the recorded process number

- **WHEN** the recorded PID is in use but the original service is unavailable
- **THEN** the product SHALL retain the claim, explain possible PID reuse, and direct the operator to recheck after normal exit without treating the PID as proof of service identity

#### Scenario: One exited process left more than one writer

- **WHEN** the operator previews an exited writer
- **THEN** the product SHALL report liveness, a digest bound to the original Session, storage directory and exact claim bytes, and bounded hints for other matching process numbers with an incomplete indicator
- **AND** a client assisting recovery SHALL obtain separate confirmation for each target and supply its original digest
- **AND** a changed digest, a missing original database, unconfirmed liveness or failed private preservation SHALL prevent the requested release
- **AND** a successful release SHALL preserve the original bytes and leave other Sessions and interrupted work untouched

#### Scenario: Interrupted publication

- **WHEN** restore stops between parking the original directory and publishing its verified replacement
- **THEN** ordinary startup SHALL remain fenced and the original restore operation SHALL reconcile publication without creating a replacement Session
