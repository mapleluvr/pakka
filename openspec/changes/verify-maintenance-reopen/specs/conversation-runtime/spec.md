## ADDED Requirements

### Requirement: Check each persisted Conversation binding before migration

The offline planner SHALL use the live reopen conditions of the selected Profile for every saved Conversation and report the affected identity before confirming a migration.

#### Scenario: The model name survives but the fixed endpoint changes

- **WHEN** a fixed Provider no longer matches the saved Provider
- **THEN** the plan identifies the blocked Conversation and approval cannot silently rebind its model

#### Scenario: A separately selected workspace moves

- **WHEN** the directory becomes unavailable between preview and confirmation
- **THEN** confirmation refuses without substituting a default and a fresh inspection can verify the restored directory
