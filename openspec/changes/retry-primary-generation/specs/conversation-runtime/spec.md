## ADDED Requirements

### Requirement: Resume an eligible failed primary generation
The host SHALL retain retry provenance for the original authorized work and SHALL NOT repeat a submitted input or completed tool result as a retry.

#### Scenario: Races at a pending retry
- **WHEN** a scheduled dispatch and a manual action race on the same decision
- **THEN** only one replacement may start and each started replacement is counted once

#### Scenario: Unconfirmed result
- **WHEN** a retry response is lost
- **THEN** looking up the same operation does not dispatch another generation

#### Scenario: In-stream failure or disconnect before headers
- **WHEN** the exact dispatched generation settles with an error after at most reasoning, with no outstanding actions or explicit refusal
- **THEN** the original retry policy and remaining budget apply even without a failing HTTP status, subject to the original dispatch guards and retry delay

#### Scenario: Output seen before a terminal error
- **WHEN** the stream has emitted answer text or a tool call fragment that the terminal error omits
- **THEN** the host MUST NOT replace that generation automatically
