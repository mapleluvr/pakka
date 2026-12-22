## ADDED Requirements

### Requirement: Trusted primary route capacity

The local product SHALL bind the optional operator policy to the complete model route at startup. Project and browser settings SHALL NOT supply this policy.

#### Scenario: A catalog edit changes the endpoint

- **WHEN** the selected provider and model use a different API or base URL
- **THEN** only an exact provider, model, API and base URL match supplies an encoding and optional input ceiling from the startup snapshot

#### Scenario: No local ceiling

- **WHEN** the policy is absent, the route is unmatched or the matched route only declares an encoding
- **THEN** no local input ceiling is inferred from the model directory

#### Scenario: Invalid operator policy

- **WHEN** the file is unreadable, malformed or contains conflicting routes
- **THEN** the product reports a sanitized warning and refuses primary dispatch while preserving management and authorized reads
- **AND** the repaired file is loaded on the next product start
