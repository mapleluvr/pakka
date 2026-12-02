# Durable 1.7 配对

## ADDED Requirements

### Requirement: Pi 1.7 capability and consumer pairing

The selected Durable release SHALL preserve explicit generation refusal and original input settlement, bounded EntryArchive reads and an independent SQLite reader. The reader SHALL use Chord's public read-only connection and transaction lifecycle. Pakka SHALL derive durable receipts from stored commits and activity from the native LiveDoc observer.

#### Scenario: Authorization changes in the final payload hook

- **WHEN** authority is revoked while an awaited provider payload hook completes
- **THEN** the request-local check prevents HTTP dispatch and the original placed input settles blocked

#### Scenario: Observe parked tools

- **WHEN** a native tool is sleeping or waiting
- **THEN** the public preview retains its identity and output as an in-progress call without triggering execution

#### Scenario: Upgrade original work

- **WHEN** the new paired installation opens a stopped old Session copy
- **THEN** it preserves the Session identity, settled history and original queued input identities, applies native task migrations and obeys unsafe-tool replay refusal

#### Scenario: Return to an old installation

- **WHEN** an operator rolls back the executable version
- **THEN** the old installation uses its matching pre-upgrade data copy
