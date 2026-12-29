## ADDED Requirements

### Requirement: Reconcile a proven refusal without repeating the update

A registered executor SHALL inspect a running target before stopping it for an update and distinguish evidence of non-activation from a missing or ambiguous result.

#### Scenario: The target requires local approval

- **WHEN** the pinned release preflight requires local approval or reports a blocked binding
- **THEN** the original service remains running and a query of the original request returns the refusal and next step without grant details

#### Scenario: A stopped target refuses activation

- **WHEN** confirmation returns a verified refusal for the requested Session and release
- **THEN** a currently authorized login can request a separate start without replaying the update

#### Scenario: No attributable outcome

- **WHEN** only an exit code, missing journal or unchanged prior activation is available
- **THEN** the request remains unresolved and lookup performs no update
