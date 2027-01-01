## ADDED Requirements

### Requirement: Resume an eligible failed primary generation
The host SHALL retain retry provenance for the original authorized work and SHALL NOT repeat a submitted input or completed tool result as a retry.

#### Scenario: Races at a pending retry
- **WHEN** a scheduled dispatch and a manual action race on the same decision
- **THEN** only one replacement may start and each started replacement is counted once

#### Scenario: Unconfirmed result
- **WHEN** a retry response is lost
- **THEN** looking up the same operation does not dispatch another generation
