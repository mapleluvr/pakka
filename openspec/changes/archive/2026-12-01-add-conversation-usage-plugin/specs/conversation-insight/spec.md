## ADDED Requirements

### Requirement: Bounded Conversation call reports

The host SHALL expose optional original model call reports through bounded Conversation history and current read authorization.

#### Scenario: Legacy usage is unavailable

- **WHEN** a stored response lacks a reliable provider report
- **THEN** the UI displays unknown usage without inventing zero counts or historical prices

### Requirement: Prepared plugin Conversations

The host SHALL prepare trusted plugin services before accepting input for new and reopened Conversations and SHALL release resources on failure or close.

#### Scenario: Original Session reopened

- **WHEN** an original Session reopens with saved plugin settings
- **THEN** the plugin restores those settings without issuing model requests during setup

### Requirement: Explicit configuration effects

Configuration reads and receipt queries SHALL remain free of compression and history effects, and saves SHALL preserve original request identity and version conditions.

#### Scenario: Older save receipt queried

- **WHEN** a newer configuration exists and a caller queries an older receipt
- **THEN** the current runtime configuration remains unchanged
