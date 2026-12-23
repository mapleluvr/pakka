# Target Host Management

## ADDED Requirements

### Requirement: Running release observation
The host SHALL distinguish boot-time observed release identity from the release selected for a future launch, and SHALL report unknown when the running entry cannot be verified.

#### Scenario: Selection changes after boot
- **WHEN** the selected release changes while a Runtime remains alive
- **THEN** the running observation remains bound to that process entry and the future selection is reported separately

### Requirement: Unified login revocation
The target host SHALL invalidate a login's derived maintenance authority on logout, revocation or expiry, including while Runtime is stopped. Independent valid logins SHALL remain usable. Person revocation SHALL invalidate all associated channels. Business backup restoration SHALL NOT revive revoked authority.

#### Scenario: Revoke one login while Runtime is stopped
- **GIVEN** two independent valid logins for the same person and an enrolled OS host
- **WHEN** one login is revoked after stopping Runtime
- **THEN** its new start, stop and update requests are refused and the other login can still manage the host

#### Scenario: OS recovers owner login
- **WHEN** OS maintenance recovers login for an enrolled original Session
- **THEN** the shared authority retires old owner logins before business commit and publishes the new login only after a successful commit
- **AND** interruption fails closed and rechecking the original recovery ID neither extends expiry nor republishes authority

#### Scenario: OS restores an older business backup
- **WHEN** restore or upgrade rollback publishes an older backup
- **THEN** all current authority logins, including those issued after the backup, are retired before publication
- **AND** re-entry of that restore ID does not retire a subsequent explicit recovery login or replace the authority

### Requirement: Original operation outcomes
The host SHALL serialize authority checks with operation acceptance and preserve original operation identity and receipts across Runtime shutdown and interrupted responses. Revocation SHALL prevent new acceptance while accepted operations follow their safe completion protocol.

#### Scenario: Response lost after acceptance
- **WHEN** the response is lost after an update is accepted
- **THEN** the client retains unknown, queries the original operation and does not repeat the submission

### Requirement: Fixed target and release
The host SHALL require explicit OS enrollment and bind maintenance to the enrolled target and approved release. It SHALL verify the original Session, cold backup and offline health before selecting a new launch entry.

#### Scenario: Preview changes before confirmation execution
- **WHEN** the target or release differs from the approved preview
- **THEN** the operation is refused before the upgrade effect
