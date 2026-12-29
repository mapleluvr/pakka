# Pi Durable 1.10 pairing

## ADDED Requirements

### Requirement: Reproducible Pi 1.10 request boundary

The shipped Agent SHALL bundle the pinned Durable patch and pair public Pi and Chord dependencies at 1.10.0. It SHALL retain the original blocked-input transaction, authorization at the final payload boundary, bounded archive access and original queued input identities.

#### Scenario: Permission changes while preparing the request

- **WHEN** a payload hook finishes after revocation
- **THEN** no HTTP request is made, the placed input is settled as blocked and later permitted work can continue

#### Scenario: Interrupted tool and queued submission

- **WHEN** a supported original Session is reopened with an interrupted unsafe tool and a queued follow-up
- **THEN** recovery preserves original submission identities and does not replay the unsafe tool effect
