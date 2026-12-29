## ADDED Requirements

### Requirement: Paired Pi 1.12 run settlement

The product SHALL distribute the reproducible 1.12.0 cohort with its pinned downstream Durable build. A policy refusal SHALL settle the placed input through the native run-end transaction and remain distinguishable from a failed extension or a lost response.

#### Scenario: A placed input is refused

- **WHEN** an attempt is blocked or loses authority while preparing its payload
- **THEN** the run ends unanswered with reason blocked before dispatch and the native observer can read that outcome without a second execution

#### Scenario: A later input is allowed

- **WHEN** the same Conversation admits a separate allowed input
- **THEN** that input may be answered, the blocked submission keeps its original outcome and no duplicate request is sent
