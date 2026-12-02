# WebUI 管理

## ADDED Requirements

### Requirement: Native provider account management

The host SHALL isolate native provider account interactions to an authorized login and serve model defaults separately from local overrides.

#### Scenario: A second device opens settings during login

- **WHEN** another device for the same Person asks to read or answer the original flow
- **THEN** the host refuses and preserves the originating device’s flow.

#### Scenario: Local provider model settings change

- **WHEN** a manager saves a model parameter and later refreshes the native catalog
- **THEN** local overrides remain separate, and neither operation initiates model inference.
