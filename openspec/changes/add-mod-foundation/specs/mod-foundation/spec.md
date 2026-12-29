## ADDED Requirements

### Requirement: Local verified composition
The host SHALL verify explicitly selected artifacts and required capabilities before activating each affected facet.

#### Scenario: Missing optional implementation
- **WHEN** an optional capability is absent
- **THEN** independent facets remain available and the affected selection reports its status

#### Scenario: Mandatory provider is being disabled during activation
- **WHEN** a consumer is activating and a control targets its required provider
- **THEN** publication and provider changes are coordinated against the same generations
- **AND** unrelated and optional contributions can continue

#### Scenario: Replacement after an unconfirmed initialization
- **WHEN** an authorized operator starts with a changed verified facet after uncertain initialization
- **THEN** the host retains the unresolved state until explicit recovery for the current generation
- **AND** stale controls or unchanged implementations cannot restart the attempt

### Requirement: Original storage ownership
The product SHALL commit a stateful action's data, dependency and original result in one authorized Session transaction.

#### Scenario: The caller loses the result
- **WHEN** the same actor queries the original target and request after an upgrade
- **THEN** the authorized result is returned without invoking the handler

#### Scenario: Two conversations update one version
- **WHEN** one action loses the expected-version check before publication
- **THEN** the host reconciles an exact duplicate with its original receipt or denies this attempt on confirmed conflict without a matching operation
- **AND** a lost reply or a standalone lookup miss does not constitute such a denial

### Requirement: Managed continuation
A trusted managed opener SHALL preserve an exact exited claim before recovery and validate the original binding again under exclusive ownership before recovery writes.

#### Scenario: A competing writer wins
- **WHEN** a new owner replaces the observed claim
- **THEN** the contender leaves the new owner in place

#### Scenario: The original registration is unchanged but approval is missing
- **WHEN** a managed opener observes the identical exited owner and the candidate changes an approved endpoint
- **THEN** the opener reports the approval requirement without changing the claim or invoking recovery

#### Scenario: Native work and local extension work
- **WHEN** native work remains uncertain under a retained claim
- **THEN** the opener preserves the original work and reports this separate gate
- **AND** if only an extension record is pending, a compatible reader can still inspect it without resuming it

#### Scenario: Explicit recovery and normal startup
- **WHEN** recovery mode encounters an existing main or child writer claim
- **THEN** it leaves each claim in place and preserves access to independently available members
- **AND** normal managed startup reports a confirmed approval or outstanding-work gate before any writer release advice

### Requirement: Scoped online participation
The server SHALL restrict a declared action to a compatible choice for the current login, authority, target and implementation.

#### Scenario: A second client lacks the required protocol
- **WHEN** a read-only participant directly submits a restricted action
- **THEN** the server rejects the effect while preserving authorized reads and original receipts

#### Scenario: Two pages share a login
- **WHEN** clients refresh independently or idle proofs expire under bounded capacity
- **THEN** active operations retain separate live authority and unrelated logins keep their own proofs
- **AND** a client can re-negotiate for future work without replaying any effect
- **AND** actual revocation still prevents uncommitted publication
