## ADDED Requirements

### Requirement: Stable execution policy through a paired upgrade

An unchanged execution configuration SHALL retain the approved file target interpretation for both new and recovered calls. An authorized read may try alternate spellings. A write or edit SHALL use only its approved spelling. A missing optional probe SHALL NOT turn into permission to try another object.

#### Scenario: Tool call is durable before its intent

- **WHEN** an admitted call to edit `@memo.md` reopens under the same configuration and both `memo.md` and `@memo.md` exist
- **THEN** the edit still addresses `memo.md`, and an unsafe call already in execution is not repeated

#### Scenario: A partial driver supports the exact target

- **WHEN** edit requires an existence check and the driver omits `exists` but provides `fileInfo`
- **THEN** the same invocation may verify that exact name with `fileInfo`; an explicit refusal or indeterminate result stops the edit before any alternate write

#### Scenario: Successful nested mutation has an oversized subject

- **WHEN** a nested write or edit succeeds but the optional path subject exceeds its serialized limit
- **THEN** the result and its original execution count survive, the display reports an omitted path and the Conversation can accept the next authorized input

### Requirement: Model configuration retirement

The model configuration owner SHALL retire its native runtime on close and wait for already-started credential writes.

#### Scenario: Credential rotation is already in progress

- **WHEN** shutdown starts during a refresh that may have rotated a credential
- **THEN** concurrent close callers await persistence, the retired runtime rejects further authorization, and the old request does not regain permission
