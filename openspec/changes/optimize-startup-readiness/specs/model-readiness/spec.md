# 模型目录就绪

## ADDED Requirements

### Requirement: Explicit model readiness

Runtime SHALL expose catalog readiness separately from synchronous catalog membership. A model-dependent operation SHALL prepare its catalog and recheck current authority after asynchronous preparation, preserving Session identity and original operation receipts.

#### Scenario: Cold management entry

- **WHEN** the management endpoint is ready while model preparation has not completed
- **THEN** non-model management remains available
- **AND** model-dependent admission awaits preparation without treating an uninitialized catalog as an authorization denial

#### Scenario: Preparation failure

- **WHEN** model preparation fails
- **THEN** publish a sanitized unavailable result and do not commit a configuration receipt
- **AND** distinguish this outcome from a missing model in a ready catalog and from denied authority

#### Scenario: Authority changes while preparing

- **WHEN** the caller loses authority while awaiting model preparation
- **THEN** reject the operation before committing configuration or sending model work

#### Scenario: Cold Profile save

- **WHEN** an authorized consumer saves a composed Profile against a cold catalog
- **THEN** use the same preparation boundary as other model configuration paths
- **AND** a successful write retains its original request identity and lookup behavior
