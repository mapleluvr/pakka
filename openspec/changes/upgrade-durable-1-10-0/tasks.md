## 1. Source and distribution

- [x] 1.1 Pin upstream, public dependency cohort, reproducible build inputs and archive. Compare the package selected by the Agent with an independent rebuild.
- [x] 1.2 Exercise blocked settlement, actual HTTP refusal, bounded original bytes and per-snapshot schema lookup against the staged source and installed public exports.
- [x] 1.3 Confirm native Astra definitions, local overrides and existing authentication selection with isolated accounts and intercepted transport.

- [x] 1.4 Check app-registered subscriptions against the native account and connection policy. On Pi 1.10, the generic provider list omitted Google AI Ultra. Reuse an offline, credential-free ModelRuntime baseline for account classification and destination checks. Cover the authenticated account directory over HTTP and isolate an externally changed destination through reload in the existing heavy product-model-http / product-models files (webui, release). No new test worker or external sign-in.

## 2. Original Session lifecycle

- [x] 2.1 Read old LiveDoc previews without migration. Refuse unsupported storage and revisions.
- [x] 2.2 Verify old storage identity before recovery; exercise schema upgrade on a consistent copy, preserving the source format for backup.
- [x] 2.3 Confirm the rebind decision, explicitly approved legacy upgrade, original request receipts, interrupted unsafe tool and queued work. Exercise a separate Compresser.
- [x] 2.4 Detect writer migration on every cold domain before rollback and recheck under exclusive access. Cover a mixed backup where only the child needs migration.
- [x] 2.5 Verify the original installer with the previous program and its original cold data through rollback and resumption.

## 3. Integration evidence

- [x] 3.1 Check the release selection and external package installation. Record actual outcomes, failures and scope in the append-only ledger and verification summary.
- [x] 3.2 Validate the change and check the full PR against dev. Leave activation of a real host to its operator.

## Test selection and coverage

- Keep the real two-domain rollback case in `maintenance-release.test.ts` (maintenance / webui / runtime / release, heavy). Checking just the control database missed the incompatible child; an isolated preflight and a confirmed rollback must both refuse before any hold.
- Reuse the existing saved-history fixture for LiveDoc v3 and unknown versions, and the existing HTTP service fixture for the model directory's pinned version (webui / runtime / release, heavy). These exercise different public surfaces from the Reader's per-snapshot address test. Existing selection covers all three files; no new default workers.
- Use the native patch suite and installed exports for the read transaction and request semantics. Run the full release selection, package smoke, and isolated cross-version upgrade/recovery probes for the shared dependency change. [Results and limitations](../../../docs/verification/DURABLE-1.10.0.md) · [Compatibility ledger](../../../docs/PI-DURABLE-COMPATIBILITY.md).
