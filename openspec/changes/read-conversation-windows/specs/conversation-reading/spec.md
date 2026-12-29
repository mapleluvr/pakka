## ADDED Requirements

### Requirement: Read committed history by anchor

The service SHALL return bounded authorized windows around a known committed entry and on either side of it, with original message time where available.

#### Scenario: An entry is appended
- **WHEN** a reader requests a previous view after a concurrent append
- **THEN** a pinned read reports change while an unpinned read may continue from the same stable anchor

### Requirement: Find projected text without a full download

The service SHALL search only authorized transcript fields with bounded work and explicit coverage, without executing tasks. A content hit SHALL identify a source-encoded offset.

#### Scenario: An escaped prefix precedes the term
- **WHEN** a search finds text beyond the inline preview
- **THEN** the returned content reference and offset read the original term

#### Scenario: The original grant is lost
- **WHEN** a reader loses access during a search
- **THEN** the service refuses disclosure, including any accumulated snippets

#### Scenario: Partial coverage is distinguishable from zero matches
- **WHEN** a scan passes an oversized record or has unchecked older entries
- **THEN** coverage remains partial and the service offers forward progress when more entries remain

#### Scenario: A previous search was interrupted
- **WHEN** a cursor is expired, used by another login or addresses a different query
- **THEN** the service withholds its previous hits and reports a changed view to an otherwise authorized reader

#### Scenario: Old client and new service
- **WHEN** either endpoint cannot use a new reading operation
- **THEN** the existing authorized page and content operations remain available
