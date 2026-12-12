import assert from "node:assert/strict";
import { mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import {
	createAgentFacet,
	createLocalExecutionEnvironment,
	createRuntime,
	invocationFor,
	migrateRuntimeProfiles,
	TOOL_OUTPUT_LIMITS_V1,
	type FrozenToolInvocation,
	type Host,
	type Runtime,
	type ToolInvocationScope,
} from "../src/index.ts";
import { validateAndNormalizeToolResult } from "../src/internal/tool-contract.ts";
import { fixture } from "./fixture.ts";
import { runtimeFixture } from "./runtime-fixture.ts";

function buildNestedObject(depth: number): Record<string, unknown> {
	let current: Record<string, unknown> = { leaf: 1 };
	// Leaf primitive sits at depth 1 inside { leaf: 1 }; wrap (depth - 1) additional levels so max depth === depth.
	for (let i = 1; i < depth; i++) {
		current = { child: current };
	}
	return current;
}

test(
	"Schema Evolution Probe: compatible declaration updates reopen with zero model calls and zero tool execution",
	{ timeout: 15000 },
	async () => {
		const facetV1 = createAgentFacet({
			id: "evo-facet",
			version: "1.0.0",
			profiles: ["default"],
			instructions: "Initial instructions",
			tools: [
				{
					name: "evo_tool",
					description: "Original description",
					parameters: { type: "object", properties: { a: { type: "string" } } },
					execute: async () => "V1",
				},
			],
		});
		const m = await runtimeFixture({
			systemPrompt: "Prompt V1",
			agentFacets: [facetV1],
			contextSources: [
				{
					id: "ctx-evo",
					version: 1,
					profiles: ["default"],
					render: () => ({ text: "CTX-V1", check: () => {} }),
				},
			],
		});
		let reopened: Runtime | undefined;
		try {
			const file = m.runtime.view().sessionFile;
			await m.runtime.close();

			const facetV2 = createAgentFacet({
				id: "evo-facet",
				version: "1.1.0",
				profiles: ["default"],
				instructions: "Evolved instructions",
				tools: [
					{
						name: "evo_tool",
						description: "Evolved description",
						parameters: {
							type: "object",
							properties: { a: { type: "string" }, b: { type: "number" } },
						},
						execute: async () => "V2",
					},
				],
			});
			reopened = await createRuntime({
				...m.config,
				systemPrompt: "Prompt V2",
				agentFacets: [facetV2],
				contextSources: [
					{
						id: "ctx-evo",
						version: 2,
						profiles: ["default"],
						render: () => ({ text: "CTX-V2", check: () => {} }),
					},
				],
				reopenSessionFile: file,
			});
			assert.equal(reopened.view().phase, "ready");
			assert.equal(m.f.requests.length, 0);
		} finally {
			await reopened?.close();
			await m.close();
		}
	},
);

test(
	"Schema Evolution Probe: security boundary drift on retained unreferenced profile or extended fields is rejected before any SQLite write",
	{ timeout: 15000 },
	async () => {
		const m = await runtimeFixture({
			profiles: [
				{
					id: "unused-helper",
					execution: {
						id: "helper-exec-v1",
						tools: ["powershell"],
						powershellPrograms: ["pwsh"],
						open: (target) => createLocalExecutionEnvironment({ cwd: target.cwd }),
					},
				},
			],
			contextSources: [
				{
					id: "ctx-boundary",
					version: 1,
					profiles: ["default"],
					placement: "ephemeral-tail",
					refresh: "per-request",
					render: () => ({ text: "OK", check: () => {} }),
				},
			],
		});
		try {
			const file = m.runtime.view().sessionFile;
			await m.runtime.close();
			const bytesBefore = readFileSync(file);

			// 1. Retained unreferenced profile powershellPrograms drift MUST be rejected.
			await assert.rejects(
				createRuntime({
					...m.config,
					reopenSessionFile: file,
					profiles: [
						{
							id: "unused-helper",
							execution: {
								id: "helper-exec-v1",
								tools: ["powershell"],
								powershellPrograms: ["pwsh", "powershell"],
								open: (target) => createLocalExecutionEnvironment({ cwd: target.cwd }),
							},
						},
					],
				}),
				/approval mismatch|migration/i,
			);

			// 2. Context source refresh-only drift MUST be rejected.
			await assert.rejects(
				createRuntime({
					...m.config,
					reopenSessionFile: file,
					contextSources: [
						{
							id: "ctx-boundary",
							version: 1,
							profiles: ["default"],
							placement: "ephemeral-tail",
							refresh: "explicit",
							render: () => ({ text: "OK", check: () => {} }),
						},
					],
				}),
				/approval mismatch|migration/i,
			);

			// 3. Added profile escaping effective cwdRoots MUST be rejected.
			const outsideDir = join(dirname(m.config.cwd), "outside-escape-dir");
			mkdirSync(outsideDir, { recursive: true });
			await assert.rejects(
				createRuntime({
					...m.config,
					reopenSessionFile: file,
					profiles: [
						...(m.config.profiles ?? []),
						{ id: "escaped", cwd: outsideDir },
					],
				}),
				/escapes approved directory roots|approval mismatch/i,
			);

			// Zero bytes changed in SQLite across all rejected reopen attempts!
			const bytesAfter = readFileSync(file);
			assert.equal(Buffer.compare(bytesBefore, bytesAfter), 0);
		} finally {
			await m.close();
		}
	},
);

test(
	"Schema Evolution Probe: single-Host reopen allows legacy bootstrap fields and refuses new extended permission surfaces",
	{ timeout: 15000 },
	async () => {
		const f = await fixture({
			tools: [
				{
					name: "legacy_tool",
					description: "Legacy single host tool",
					parameters: { type: "object", properties: {} },
					execute: async () => "OK",
				},
			],
		});
		let reopenedHost: Host | undefined;
		try {
			const host = await f.start();
			const file = host.view().sessionFile;
			await host.dispose();

			// Extended permission surface (replay: "safe") MUST be rejected on single-Host reopen.
			await assert.rejects(
				f.start({
					reopenSessionFile: file,
					tools: [
						{
							name: "legacy_tool",
							description: "Legacy single host tool",
							parameters: { type: "object", properties: {} },
							replay: "safe",
							execute: async () => "OK",
						},
					],
				}),
				/Single-Host reopen cannot enable replay/i,
			);

			// Legacy reopen succeeds without creating a RuntimeDoc.
			reopenedHost = await f.start({ reopenSessionFile: file });
			assert.equal(reopenedHost.view().phase, "ready");
			await reopenedHost.dispose();
			reopenedHost = undefined;

			// Single-Host storage refuses offline profile migration.
			await assert.rejects(
				migrateRuntimeProfiles({
					storageDir: dirname(file),
					expectedSessionId: host.view().sessionId,
					runtime: {
						cwd: f.cwd,
						dataDir: f.dataDir,
						endpoint: f.endpoint,
						model: "local-model",
						apiKey: "local-only",
					},
				}),
				/Single-Host storage does not support offline profile migration/i,
			);
		} finally {
			await reopenedHost?.dispose();
			await f.close();
		}
	},
);

test(
	"Schema Evolution Probe: migrateRuntimeProfiles preview is strictly read-only, blocks un-rebindable Conversation models, and confirms under exclusive writer",
	{ timeout: 15000 },
	async () => {
		const m = await runtimeFixture({
			model: "primary-model",
			profiles: [{ id: "alt-model-profile", model: "alt-model" }],
		});
		let reopened: Runtime | undefined;
		try {
			const sessionId = m.runtime.view().sessionId;
			const file = m.runtime.view().sessionFile;
			const storageDir = dirname(file);

			// Enroll a worker on default profile whose initial model is alt-model (whose sole approved source is alt-model-profile).
			const catalog = m.runtime.catalog({ namespace: "mig.rebind", maxDeliveries: 4, maxPending: 2 });
			const [worker] = await catalog.enroll(
				[{ key: "w1", profile: "default", configuration: { model: "alt-model" }, data: { phase: "active" } }],
				() => {},
			);
			await m.runtime.close();

			const bytesBeforePreview = readFileSync(file);
			// Preview removing unreferenced alt-model-profile while w1 still uses alt-model.
			const blockedPreview = await migrateRuntimeProfiles({
				storageDir,
				expectedSessionId: sessionId,
				runtime: { ...m.config, model: "primary-model", profiles: [] },
			});
			assert.equal(blockedPreview.status, "preview");
			assert.equal(blockedPreview.blockedConversations.length, 1);
			assert.equal(blockedPreview.blockedConversations[0]?.conversationId, worker!.ref.conversationId);
			// Strictly read-only preview: zero bytes modified on SQLite!
			assert.equal(Buffer.compare(bytesBeforePreview, readFileSync(file)), 0);

			// Confirming a blocked migration MUST fail.
			await assert.rejects(
				migrateRuntimeProfiles({
					storageDir,
					expectedSessionId: sessionId,
					runtime: { ...m.config, model: "primary-model", profiles: [] },
					confirmDigest: blockedPreview.digest,
				}),
				/no remaining approved source/i,
			);

			// Now preview & confirm a valid security-boundary upgrade (keeping alt-model-profile, adding replay:"safe" tool).
			const upgradedRuntime = {
				...m.config,
				model: "primary-model",
				profiles: [{ id: "alt-model-profile", model: "alt-model" }],
				tools: [
					{
						name: "migrated_safe_tool",
						description: "Safe tool",
						parameters: { type: "object", properties: {} },
						replay: "safe" as const,
						execute: async () => "SAFE",
					},
				],
			};
			const validPreview = await migrateRuntimeProfiles({
				storageDir,
				expectedSessionId: sessionId,
				runtime: upgradedRuntime,
			});
			assert.equal(validPreview.status, "preview");
			assert.equal(validPreview.blockedConversations.length, 0);

			const migrated = await migrateRuntimeProfiles({
				storageDir,
				expectedSessionId: sessionId,
				runtime: upgradedRuntime,
				confirmDigest: validPreview.digest,
			});
			assert.equal(migrated.status, "migrated");

			// Reopen with the migrated configuration now succeeds!
			reopened = await createRuntime({ ...upgradedRuntime, reopenSessionFile: file });
			assert.equal(reopened.view().phase, "ready");
		} finally {
			await reopened?.close();
			await m.close();
		}
	},
);

test(
	"Schema Evolution Probe: legacy single-hash managed DB without explicit @cwdRoots rejects normal reopen and flags legacyUnprovable in read-only preview",
	{ timeout: 15000 },
	async () => {
		const m = await runtimeFixture();
		try {
			const sessionId = m.runtime.view().sessionId;
			const file = m.runtime.view().sessionFile;
			const storageDir = dirname(file);
			await m.runtime.close();

			// Strip approvalDescriptor from stored RuntimeDoc revision to simulate a legacy pre-Batch-2 database without @cwdRoots.
			const db = new DatabaseSync(file);
			try {
				const rows = db
					.prepare(
						"SELECT document_id, seq, content FROM document_revisions WHERE content LIKE '%approvalDescriptor%' ORDER BY seq DESC",
					)
					.all() as { document_id: number; seq: number; content: string }[];
				assert.ok(rows.length > 0, "expected pakka.runtime revision row");
				for (const row of rows) {
					const parsed = JSON.parse(row.content) as Record<string, unknown>;
					delete parsed.approvalDescriptor;
					delete parsed.declarationDigest;
					delete parsed.evolutionAudit;
					db.prepare("UPDATE document_revisions SET content = ? WHERE document_id = ? AND seq = ?").run(
						JSON.stringify(parsed),
						row.document_id,
						row.seq,
					);
				}
			} finally {
				db.close();
			}

			// Normal reopen MUST refuse because @cwdRoots is not persisted/provable.
			await assert.rejects(
				createRuntime({ ...m.config, reopenSessionFile: file }),
				/provable explicit @cwdRoots|migration required/i,
			);

			// Offline read-only preview MUST report legacyUnprovable: true.
			const preview = await migrateRuntimeProfiles({
				storageDir,
				expectedSessionId: sessionId,
				runtime: { ...m.config },
			});
			assert.equal(preview.legacyUnprovable, true);
			assert.equal(preview.status, "preview");
		} finally {
			await m.close();
		}
	},
);

test("Rich Tool Contract: tool-output-limits-v1 four-dimensional exact boundary checks", () => {
	// 1. Text UTF-16 code units: exact 65536 passes, 65537 fails.
	assert.equal(
		validateAndNormalizeToolResult("a".repeat(TOOL_OUTPUT_LIMITS_V1.textMaxUtf16), {}).isError,
		undefined,
	);
	assert.equal(
		validateAndNormalizeToolResult("a".repeat(TOOL_OUTPUT_LIMITS_V1.textMaxUtf16 + 1), {}).isError,
		true,
	);

	// 2. Text UTF-8 bytes independent of UTF-16 (3-byte CJK chars): 43690 * 3 + 2 = 131072 passes; +1 byte fails.
	const exactUtf8 = "中".repeat(43690) + "ab";
	assert.equal(Buffer.byteLength(exactUtf8, "utf8"), TOOL_OUTPUT_LIMITS_V1.textMaxUtf8Bytes);
	assert.ok(exactUtf8.length < TOOL_OUTPUT_LIMITS_V1.textMaxUtf16);
	assert.equal(validateAndNormalizeToolResult(exactUtf8, {}).isError, undefined);
	assert.equal(validateAndNormalizeToolResult(exactUtf8 + "c", {}).isError, true);

	// 3. Media raw bytes: exact 5 MiB passes, 5 MiB + 1 fails; total 10 MiB passes, 10 MiB + 1 fails.
	const block5MiB = Buffer.alloc(TOOL_OUTPUT_LIMITS_V1.mediaBlockMaxBytes, 0x61).toString("base64");
	const block5MiBPlus1 = Buffer.alloc(TOOL_OUTPUT_LIMITS_V1.mediaBlockMaxBytes + 1, 0x61).toString("base64");
	assert.equal(
		validateAndNormalizeToolResult(
			{ content: [{ type: "image", mimeType: "image/png", data: block5MiB }] },
			{},
		).isError,
		undefined,
	);
	assert.equal(
		validateAndNormalizeToolResult(
			{ content: [{ type: "image", mimeType: "image/png", data: block5MiBPlus1 }] },
			{},
		).isError,
		true,
	);
	assert.equal(
		validateAndNormalizeToolResult(
			{
				content: [
					{ type: "image", mimeType: "image/png", data: block5MiB },
					{ type: "image", mimeType: "image/png", data: block5MiB },
				],
			},
			{},
		).isError,
		undefined,
	);
	assert.equal(
		validateAndNormalizeToolResult(
			{
				content: [
					{ type: "image", mimeType: "image/png", data: block5MiB },
					{ type: "image", mimeType: "image/png", data: block5MiB },
					{ type: "image", mimeType: "image/png", data: Buffer.from([1]).toString("base64") },
				],
			},
			{},
		).isError,
		true,
	);

	// 4. structuredOutput: UTF-8 bytes & depth (root = 0, max = 32) & schema validation.
	const schema = { type: "object", required: ["ok"], properties: { ok: { type: "boolean" } } };
	assert.equal(
		validateAndNormalizeToolResult(
			{ content: "ok", structuredOutput: { ok: true } },
			{ structuredOutputSchema: schema },
		).isError,
		undefined,
	);
	assert.equal(
		validateAndNormalizeToolResult(
			{ content: "bad", structuredOutput: { ok: "not-bool" } },
			{ structuredOutputSchema: schema },
		).isError,
		true,
	);
	const anySchema = { type: "object" };
	assert.equal(
		validateAndNormalizeToolResult(
			{ content: "depth-ok", structuredOutput: buildNestedObject(TOOL_OUTPUT_LIMITS_V1.structuredOutputMaxDepth) },
			{ structuredOutputSchema: anySchema },
		).isError,
		undefined,
	);
	assert.equal(
		validateAndNormalizeToolResult(
			{
				content: "depth-over",
				structuredOutput: buildNestedObject(TOOL_OUTPUT_LIMITS_V1.structuredOutputMaxDepth + 1),
			},
			{ structuredOutputSchema: anySchema },
		).isError,
		true,
	);

	// 5. details: depth 16 passes, depth 17 fails.
	assert.equal(
		validateAndNormalizeToolResult(
			{ content: "det-ok", details: buildNestedObject(TOOL_OUTPUT_LIMITS_V1.detailsMaxDepth) },
			{},
		).isError,
		undefined,
	);
	assert.equal(
		validateAndNormalizeToolResult(
			{ content: "det-over", details: buildNestedObject(TOOL_OUTPUT_LIMITS_V1.detailsMaxDepth + 1) },
			{},
		).isError,
		true,
	);
});

test(
	"Rich Tool Contract: invocationFor(scope) attributes concurrent Conversations accurately and expires immediately on return",
	{ timeout: 15000 },
	async () => {
		const captured: FrozenToolInvocation[] = [];
		let leakedScope: ToolInvocationScope | undefined;
		const sharedFacet = createAgentFacet({
			id: "shared-attrib",
			version: "1.0.0",
			profiles: ["default"],
			tools: [
				{
					name: "attrib_probe",
					description: "Inspect caller attribution",
					parameters: { type: "object", properties: {} },
					replay: "safe",
					structuredOutputSchema: {
						type: "object",
						required: ["conversationId"],
						properties: { conversationId: { type: "string" } },
					},
					execute: async (_args, _signal, scope) => {
						const info = invocationFor(scope);
						captured.push(info);
						leakedScope = scope;
						assert.equal(Object.isFrozen(info), true);
						assert.equal(Object.isFrozen(info.target), true);
						return {
							content: "ATTRIBUTED:" + info.conversationId,
							structuredOutput: { conversationId: info.conversationId },
							details: { callId: info.callId },
						};
					},
				},
			],
		});
		let callCount = 0;
		const m = await runtimeFixture({ agentFacets: [sharedFacet] }, undefined, () => {
			callCount++;
			return callCount <= 2 ? { tool: "attrib_probe" } : { text: "DONE" };
		});
		try {
			sharedFacet.setEnabled(true);
			const catalog = m.runtime.catalog({ namespace: "attrib.test", maxDeliveries: 8, maxPending: 4 });
			const [c1, c2] = await catalog.enroll(
				[
					{ key: "alpha", profile: "default", data: { phase: "active" } },
					{ key: "beta", profile: "default", data: { phase: "active" } },
				],
				() => {},
			);
			await Promise.all([
				catalog.deliver(
					{
						requestId: "r-alpha",
						principal: "operator",
						source: null,
						target: c1!.ref,
						text: "GO-A",
						mode: "prompt",
					},
					() => {},
				),
				catalog.deliver(
					{
						requestId: "r-beta",
						principal: "operator",
						source: null,
						target: c2!.ref,
						text: "GO-B",
						mode: "prompt",
					},
					() => {},
				),
			]);
			await m.runtime.waitForIdle();

			assert.equal(captured.length, 2);
			const convIds = new Set(captured.map((c) => c.conversationId));
			assert.equal(convIds.has(c1!.ref.conversationId), true);
			assert.equal(convIds.has(c2!.ref.conversationId), true);
			assert.ok(captured.every((c) => c.sessionId === m.runtime.view().sessionId && c.callId.length > 0));
			// Scope MUST expire immediately after tool return.
			assert.ok(leakedScope);
			assert.throws(() => invocationFor(leakedScope!), /not active/i);
		} finally {
			await m.close();
		}
	},
);
