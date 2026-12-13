## ADDED Requirements

### Requirement: Trusted product chat catalog supplement

The product SHALL provide the reviewed `openai/gpt-6.3-astra` chat definition when its built-in OpenAI Responses catalog lacks it, preserving Pi transport, authentication, submitted configuration and host route checks.

#### Scenario: No online model list

- **WHEN** the configured OpenAI account cannot list model IDs
- **THEN** the host catalog still exposes the chat definition independently of discovery
- **AND** catalog membership alone neither authorizes inference nor changes the selected connection

#### Scenario: Local limits and invalid routes

- **WHEN** the operator overrides a supported limit on a trusted connection
- **THEN** the effective model uses the override and the reference default retains the shipped value
- **AND** an untrusted connection remains unavailable and a malformed configuration retains its diagnostic

#### Scenario: Native catalog catches up

- **WHEN** the built-in chat catalog contains the same model on that provider
- **THEN** the supplement neither duplicates nor replaces the native definition
