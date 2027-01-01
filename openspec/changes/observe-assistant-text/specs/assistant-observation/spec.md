## ADDED Requirements

### Requirement: Observe ordered assistant text

An authorized observer SHALL be able to request a bounded, contiguous range of a single current assistant text part. Reading SHALL NOT advance a turn or perform a submission.

#### Scenario: The preview omits the middle
- **WHEN** a response exceeds the inline preview budget
- **THEN** the client can continue by the issued source and offset without splicing a tail onto the prefix

#### Scenario: Same wording after a tool
- **WHEN** two generations use identical text around a tool call
- **THEN** each observed source resolves only to its own proven stored entry or becomes unavailable

#### Scenario: Permission withdrawn
- **WHEN** a reader loses the grant before requesting more text
- **THEN** a prior source grants no access to either text or its commit mapping
