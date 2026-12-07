# Tasks

- [x] Preserve maintenance/identity checks while deferring heavyweight configuration and provider loading; coordinate private-file ACL work in a bounded helper lifetime.
- [x] Expose catalog readiness/preparation and sanitized failure; check authority around preparation and route model-dependent configuration through that boundary.
- [x] Integrate Profile/provider discovery, repair async provider-route checking and cold composed Profile admission.
- [x] Run build/check and 14 focused Runtime, HTTP, CLI maintenance, Profile and protocol files (72 tests). The new readiness HTTP test remains heavy in affected WebUI and release; Profile execution/reopen stays heavy in affected WebUI/runtime and release. Protocol Preset tests retain their light classification. Existing test-selection mappings cover these paths.
- [x] Complete five-sample paired measurements on the fixed combined build, plus real native host start/pair/stop/reopen smoke; record exact boundaries in docs/verification/STARTUP-READINESS.md.
- [x] Preserve local evidence, inspect the full delivery diff and save the candidate in local commits. Push, PR publication, merge and deployment are separate actions.
