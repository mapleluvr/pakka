## ADDED Requirements

### Requirement: Conditional publication

The host SHALL accept bounded material only for the current signed-in identity, authorized original Conversation, selected source generation, and original publication condition. A material operation SHALL NOT create a native conversation input.

#### Scenario: A newer revision wins
- **WHEN** two editions publish from one observed resource head
- **THEN** at most one replaces the head and rechecking the original request never publishes the other edition

### Requirement: Authorized consumption

The service SHALL check the exact live handle and current permissions for each range. The client SHALL verify the combined content before delivery. Only the original login with current disclosure rights on the exact target MAY retrieve the retained receipt. A receipt SHALL NOT grant read access. Withdrawal SHALL stop new source reads while preserving authorized conversation history.

#### Scenario: The read grant expires before its receipt
- **WHEN** the original read grant expires and the original login still has read permission for the same target
- **THEN** the retained publication remains queryable without restoring byte access, and a different login cannot use its request ID to obtain the receipt

#### Scenario: A previously delivered image remains in history
- **WHEN** authorized history is projected again within the same conversation and purpose after source withdrawal
- **THEN** existing context rules apply without a new source grant and a fresh read from the withdrawn source is denied

#### Scenario: Withdrawal mid-read
- **WHEN** a grant is revoked after the first range
- **THEN** subsequent reads fail and the combined result is withheld while already accepted independent copies remain subject to recipient authority
