## ADDED Requirements

### Requirement: Verify the readers of the actual product data

The product SHALL verify the original Session registrations and backup reader before shutdown and distinguish ordinary restore from rollback before transferring control to the returning program.

#### Scenario: Legacy bootstrap identity cannot be established

- **WHEN** one legacy registration is an alias with no independent root evidence
- **THEN** preflight distinguishes it from other usable registrations and refuses selection even with Profile approval

#### Scenario: A previous launcher cannot prove its backup capability

- **WHEN** the cold source includes a domain outside the formats common to the unverified executors
- **THEN** the candidate blocks before the gate and identifies the compatible maintenance entry to check

#### Scenario: Rollback follows an ordinary restore

- **WHEN** ordinary restoration of the upgrade backup already completed
- **THEN** a returning CLI cannot consume that new receipt as rollback success, and the rollback checks the actual held domains before handing back control

#### Scenario: Recheck a completed rollback

- **WHEN** the same completed rollback is confirmed again
- **THEN** it returns the prior result without replacing later work
