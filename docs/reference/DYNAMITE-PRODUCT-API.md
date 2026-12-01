# Optional Dynamite product configuration

> This page describes the bounded headless server contribution. Current archives are selected in [product](../../product/README.md); the original M6 environment remains in [core-m6-pairing.json](../archive/integrations/dynamite/core-m6-pairing.json). Programmatic SQLite work and recovery follow the [persistence contract](../state/dynamite-persistence.md).

The installation target is the packaged `@pakka/server` bootstrap with an explicit optional Dynamite peer. The linked M6 record describes `@pakka/dynamite@0.2.1 × @pakka/agent@0.5.0`; current product inputs are selected in [product](../../product/README.md). Omitting `dynamite` keeps native context and imports no strategy. Explicit selection without the peer refuses before opening storage. See [application setup](../guides/MAS-APPLICATION-API.md) for the existing server, connection-file and CLI startup path; authentication and resource references do not change.

## Host-owned selection

Add this optional field to the trusted `pakka.server.v1` configuration:

```json
{
	"dynamite": {
		"members": [
			{
				"key": "A",
				"config": {
					"autoCompress": false,
					"protectedTail": { "steps": 10, "tokens": 20000 },
					"queueThresholdTokens": 30000
				}
			}
		]
	}
}
```

`A` must be one unambiguous initial persistent member in `members`. Each selected Conversation gets its own controlled strategy binding, artifact namespace and lease. Same-profile membership does not grant a strategy: an unselected peer may see an advertised tool but its real native invocation is refused. An explicitly unselected profile does not advertise `ctx_reduce`.

The configuration accepts only the member key and the bounded strategy options below. It cannot name an import path, extension, new owner, credential, provider endpoint or arbitrary tool. Dynamite remains an independent optional package, not an agent/MAS dependency. RPC `spawn`, `configure` and `fork` grants are refused before storage in this contribution mode; model-created members do not inherit a strategy service.

## Queueing and automatic work

`ctx_reduce` queues selected source ordinals; a queued result is not an adoption receipt. Actual omission occurs on an allowed trigger. Queue cost is based on billed usage differentials, not the number of queued strings. `threshold` can explicitly select a positive integer token limit or a finite percentage greater than 0 and at most 80. The default remains the library's occupancy policy.

Allowed options are `autoCompress`, `threshold`, `protectedTail`, `queueThresholdTokens`, `compressionWindowTokens`, `compressionMaxWindowTokens`, `compressionMaxOutputTokens`, `compressionContextSteps`, `compressionAttemptsPerModel` and `compressionModel`. The protected tail requires at least two steps and positive tokens. Window/queue/attempt values must be positive safe integers; context steps and output cap may be zero. Zero strategy output cap means the host cap applies, not unlimited provider authority.

Automatic compression is **off by default**. Enabling it also requires the trusted `runtime.inference` model registry and a finite policy for `default-context-strategy`, with the chosen `compressionModel` allowlisted. The existing host owns credentials, endpoints, model identity, Session budget, per-job budget, timeout and real provider output cap. Neither tools nor RPC can supply or expand these fields. A ready summary is only a candidate until an allowed trigger adopts it; inspect actual next HTTP rather than treating a ready notification as successful compression.

A governed attempt without an exact returned inference receipt cannot produce artifact adoption. This does not prove zero cost or rollback. Known reservations and unknown outcomes remain under host control; no budget is refunded. Failed calls with valid attempt IDs retain the existing audit/adoption path. Native source history is not rewritten to perform reduction or compression.

## Revoke, disable and reopen

Programmatic `bootstrapServer()` returns a frozen trusted `revokeDynamite(key)` command only when this feature is selected. It revokes the current lease and disposes that member's strategy; it is not an HTTP/model command and cannot re-grant or configure a service. Revoking A must not affect B's next request.

Lease revocation is not a durable permission-registry deletion. Explicit re-bootstrap uses the operator's approved configuration to create fresh authority. To keep A disabled across restart, remove A from `dynamite.members`; omit `dynamite` entirely to return all members to native context. Retained raw history and artifact records are not erased. Normal closed reopen uses the same storage, Conversation refs and persisted admissions, with fresh leases and the previously consumed strategy+Session quota. It neither creates replacement storage after an unknown nor restores old capability objects. The product regression observes no added auxiliary HTTP after more inputs/reopen; it does not positively distinguish a refused later plan from a plan never generated. Positive budget state is checked separately in the real host/library regression; do not claim a new RPC refusal observer.

Shutdown cancels and drains owned strategy work before closing the runtime, including failure cleanup. Forced exits and unknown writer claims retain the core's existing fail-closed limitations.

## Composition and checks

Acceptance requires the compiled executable and CLI/client, exact archives, native tool call/result IDs, real HTTP, terminal receipts and original storage—not only library/service calls. The current product gate is `npm run smoke:package`: it installs the fixed product archive and checks the missing-peer path and five executable/CLI composition cases. The former M6 command and exact historical environment are retained at the [fixed source revision](https://github.com/mapleluvr/pakka/tree/7f4bd2e0557d0277aa0cedc5ad88af20ebc01acc/integrations/dynamite); its recorded results retain that version's scope.

The server contribution applies to the configured initial persistent members. Private-worker and dynamic-child strategies require their own explicit host service; model selection or profile inheritance does not install one. The transport is the configured OpenAI-completions interface; summary quality is evaluated on the actual task.
