## ADDED Requirements

### Requirement: Client observations keep evidence scoped to the original operation
The product SHALL separate cancellation, transport and checked server evidence from eligibility to adopt a read result. Diagnostics MUST exclude identifiers, addresses, content and raw errors.

#### Scenario: A caller abandons a read
- **WHEN** cancellation precedes submission or a transport returns a late successful read
- **THEN** the client reports local cancellation without inferring server denial and does not adopt a fresh result

#### Scenario: The exact write already settled
- **WHEN** cancellation races a fully validated write receipt or a later conversation incarnation supersedes a recorded title change
- **THEN** the authorized caller can retain or check the original receipt by the original intent without authorizing another effect
