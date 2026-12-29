# Conversation Profile

## ADDED Requirements

### Requirement: Versioned Agent Presets

A Pakka node SHALL support authorized catalog writes against expected revisions and lookup by original request. Persisted template versions SHALL be independent of startup profile identity.

#### Scenario: Edit a shared source

- **WHEN** a manager saves a new version of an Agent Preset
- **THEN** compatible append Conversations inherit non-overlapping fields and preserve overlapping Conversation values for review
- **AND** Forks keep their saved snapshot

#### Scenario: Remove a shared source

- **WHEN** a manager deletes a referenced Agent Preset
- **THEN** the Conversation retains its chosen configuration as an independent Fork on reconciliation

### Requirement: Durable Conversation configuration

An authorized Profile write SHALL validate the effective execution configuration and save the configuration and original request receipt in the same Runtime transaction. The operation SHALL preserve the Session and Conversation identities.

#### Scenario: Reopen an existing Session

- **WHEN** the same Session is opened after saving a Conversation Profile
- **THEN** the Conversation uses its saved instructions and approved capabilities, and its original request receipt remains queryable

#### Scenario: A capability is unavailable

- **WHEN** an optional plugin or Skill is unavailable
- **THEN** retain the choice and report the effective subset
- **AND** a blocking model, Thinking or directory incompatibility leaves the last effective configuration in place
