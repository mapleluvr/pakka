import assert from "node:assert/strict";
import { mkdirSync, readFileSync, renameSync } from "node:fs";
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
	type RuntimeOptions,
	type Runtime,
	type ToolInvocationScope,
} from "../src/index.ts";
import { validateAndNormalizeToolResult } from "../src/internal/tool-contract.ts";
import { fixture } from "./fixture.ts";
import { runtimeFixture } from "./runtime-fixture.ts";

test("offline reopen checks the saved provider and each actual Conversation cwd, including a late move", async () => {
	const m = await runtimeFixture({ model: "same/id" });
	try {
		const nested = join(m.f.cwd, "nested");
		mkdirSync(nested);
		const catalog = m.runtime.catalog({ namespace: "reopen.plan", maxPending: 2 });
		const [member] = await catalog.enroll([{ key: "worker", data: { phase: "active" } }], () => {});
		await catalog.configureAgent(member!.ref, { cwd: nested }, () => {});
		const { sessionId, sessionFile } = m.runtime.view();
		await m.runtime.close();
		const original = readFileSync(sessionFile);
		const input = { storageDir: dirname(sessionFile), expectedSessionId: sessionId, runtime: m.config };
		const before = await migrateRuntimeProfiles(input);
		assert.equal(before.reopen, "compatible");
		const moved = { ...input, runtime: { ...m.config, endpoint: m.config.endpoint + "/other" } };
		const plan = await migrateRuntimeProfiles(moved);
		assert.equal(plan.reopen, "blocked");
		assert.equal(plan.blockedConversations[0]?.reason, "model");
		await assert.rejects(migrateRuntimeProfiles({ ...moved, confirmDigest: plan.digest }), /approved source/);
		renameSync(nested, nested + "-away");
		await assert.rejects(
			migrateRuntimeProfiles({ ...input, confirmDigest: before.digest }),
			/digest|working directory/,
		);
		const missing = await migrateRuntimeProfiles(input);
		assert.equal(missing.reopen, "blocked");
		assert.deepEqual(
			missing.blockedConversations.map((b) => [b.conversationId, b.reason]),
			[[member!.ref.conversationId, "directory"]],
		);
		renameSync(nested + "-away", nested);
		assert.equal((await migrateRuntimeProfiles(input)).reopen, "compatible");
		assert.deepEqual(readFileSync(sessionFile), original);
		assert.equal(m.f.requests.length, 0);
	} finally {
		await m.close();
	}
});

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
		let executions = 0;
		function declarations(version: 1 | 2): Partial<RuntimeOptions> {
			const facet = createAgentFacet({
				id: "evo-facet",
				version: `1.${version - 1}.0`,
				profiles: ["default"],
				instructions: "Instructions V" + version,
				tools: [
					{
						name: "evo_tool",
						description: "Description V" + version,
						parameters: {
							type: "object",
							properties: { a: { type: "string" }, ...(version === 2 ? { b: { type: "number" } } : {}) },
						},
						execute: async () => {
							executions++;
							return "V" + version;
						},
					},
				],
			});
			return {
				systemPrompt: "Prompt V" + version,
				agentFacets: [facet],
				contextSources: [
					{
						id: "ctx-evo",
						version,
						profiles: ["default"],
						render: () => ({ text: "CTX-V" + version, check() {} }),
					},
				],
			};
		}
		const m = await runtimeFixture(declarations(1));
		let reopened: Runtime | undefined;
		try {
			const file = m.runtime.view().sessionFile;
			await m.runtime.close();
			reopened = await createRuntime({ ...m.config, ...declarations(2), reopenSessionFile: file });
			assert.equal(executions, 0);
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

			const reopen = (overrides: Partial<RuntimeOptions>) =>
				createRuntime({ ...m.config, ...overrides, reopenSessionFile: file });
			const helper = m.config.profiles![0]!;
			await assert.rejects(
				reopen({
					profiles: [
						{ ...helper, execution: { ...helper.execution!, powershellPrograms: ["pwsh", "powershell"] } },
					],
				}),
				/approval mismatch|migration/i,
			);
			await assert.rejects(
				reopen({
					contextSources: [{ ...m.config.contextSources![0]!, refresh: "explicit" }],
				}),
				/approval mismatch|migration/i,
			);

			// Check the new profile against the original cwd roots.
			const outsideDir = join(dirname(m.config.cwd), "outside-escape-dir");
			mkdirSync(outsideDir, { recursive: true });
			await assert.rejects(
				reopen({ profiles: [helper, { id: "escaped", cwd: outsideDir }] }),
				/escapes approved directory roots|approval mismatch/i,
			);

			// Zero bytes changed in SQLite across all rejected reopen attempts!
			assert.equal(Buffer.compare(bytesBefore, readFileSync(file)), 0);
		} finally {
			await m.close();
		}
	},
);

test(
	"Schema Evolution Probe: single-Host reopen allows legacy bootstrap fields and refuses new extended permission surfaces",
	{ timeout: 15000 },
	async () => {
		const tool = {
			name: "legacy_tool",
			description: "Legacy single host tool",
			parameters: { type: "object", properties: {} },
			execute: async () => "OK",
		};
		const f = await fixture({ tools: [tool] });
		try {
			const host = await f.start();
			const file = host.view().sessionFile;
			await host.dispose();

			// Extended permission surface (replay: "safe") MUST be rejected on single-Host reopen.
			await assert.rejects(
				f.start({ reopenSessionFile: file, tools: [{ ...tool, replay: "safe" }] }),
				/Single-Host reopen cannot enable replay/i,
			);

			// Legacy reopen succeeds without creating a RuntimeDoc.
			const reopenedHost = await f.start({ reopenSessionFile: file });
			assert.equal(reopenedHost.view().phase, "ready");
			await reopenedHost.dispose();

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
			const options = { storageDir, expectedSessionId: sessionId };
			const blocked = { ...options, runtime: { ...m.config, profiles: [] } };
			const blockedPreview = await migrateRuntimeProfiles(blocked);
			assert.equal(blockedPreview.status, "preview");
			assert.equal(blockedPreview.blockedConversations.length, 1);
			assert.equal(blockedPreview.blockedConversations[0]?.conversationId, worker!.ref.conversationId);
			// Strictly read-only preview: zero bytes modified on SQLite!
			assert.equal(Buffer.compare(bytesBeforePreview, readFileSync(file)), 0);

			// Confirming a blocked migration MUST fail.
			await assert.rejects(
				migrateRuntimeProfiles({ ...blocked, confirmDigest: blockedPreview.digest }),
				/no remaining approved source/i,
			);

			// Now preview & confirm a valid security-boundary upgrade (keeping alt-model-profile, adding replay:"safe" tool).
			const upgradedRuntime = {
				...m.config,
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
			const upgrade = { ...options, runtime: upgradedRuntime };
			const validPreview = await migrateRuntimeProfiles(upgrade);
			assert.equal(validPreview.status, "preview");
			assert.equal(validPreview.blockedConversations.length, 0);

			const migrated = await migrateRuntimeProfiles({ ...upgrade, confirmDigest: validPreview.digest });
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
	const limits = TOOL_OUTPUT_LIMITS_V1;
	function boundary(
		label: string,
		exact: unknown,
		over: unknown,
		options: Parameters<typeof validateAndNormalizeToolResult>[1] = {},
	) {
		assert.equal(validateAndNormalizeToolResult(exact, options).isError, undefined, label + " accepted");
		assert.equal(validateAndNormalizeToolResult(over, options).isError, true, label + " rejected");
	}
	const utf16 = "a".repeat(limits.textMaxUtf16);
	const utf8 = "中".repeat(43690) + "ab";
	assert.equal(Buffer.byteLength(utf8), limits.textMaxUtf8Bytes);
	assert.ok(utf8.length < limits.textMaxUtf16);
	boundary("UTF-16", utf16, utf16 + "a");
	boundary("UTF-8", utf8, utf8 + "c");

	const image = (bytes: number) => ({
		type: "image",
		mimeType: "image/png",
		data: Buffer.alloc(bytes, 0x61).toString("base64"),
	});
	const block = image(limits.mediaBlockMaxBytes);
	assert.equal(2 * limits.mediaBlockMaxBytes, limits.mediaTotalMaxBytes);
	boundary("single image", { content: [block] }, { content: [image(limits.mediaBlockMaxBytes + 1)] });
	boundary("all media", { content: [block, block] }, { content: [block, block, image(1)] });

	const schema = { type: "object", required: ["ok"], properties: { ok: { type: "boolean" } } };
	boundary(
		"schema",
		{ content: "ok", structuredOutput: { ok: true } },
		{ content: "bad", structuredOutput: { ok: "not-bool" } },
		{ structuredOutputSchema: schema },
	);
	for (const field of ["structuredOutput", "details"] as const) {
		const options = field === "structuredOutput" ? { structuredOutputSchema: { type: "object" } } : {};
		const envelope = (data: unknown) => ({ content: "ok", [field]: data });
		const depth = limits[`${field}MaxDepth`];
		boundary(
			field + " depth",
			envelope(buildNestedObject(depth)),
			envelope(buildNestedObject(depth + 1)),
			options,
		);
		const bytes = limits[`${field}MaxUtf8Bytes`];
		const value = "x".repeat(bytes - Buffer.byteLength(JSON.stringify({ value: "" })));
		boundary(field + " bytes", envelope({ value }), envelope({ value: value + "x" }), options);
	}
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
						return {
							content: "ATTRIBUTED:" + info.conversationId,
							structuredOutput: { conversationId: info.conversationId },
							details: { callId: info.callId },
						};
					},
				},
			],
		});
		const m = await runtimeFixture({ agentFacets: [sharedFacet] }, undefined, (payload) =>
			payload.messages.some((message) => message.role === "tool")
				? { text: "DONE" }
				: { tool: "attrib_probe" },
		);
		try {
			sharedFacet.setEnabled(true);
			const catalog = m.runtime.catalog({ namespace: "attrib.test", maxDeliveries: 8, maxPending: 4 });
			const members = await catalog.enroll(
				["alpha", "beta"].map((key) => ({ key, profile: "default", data: { phase: "active" } })),
				() => {},
			);
			assert.equal(members.length, 2);
			await Promise.all(
				members.map(({ ref }, i) =>
					catalog.deliver(
						{
							requestId: "r-" + i,
							principal: "operator",
							source: null,
							target: ref,
							text: "GO-" + i,
							mode: "prompt",
						},
						() => {},
					),
				),
			);
			await m.runtime.waitForIdle();
			assert.deepEqual(
				captured.map((c) => c.conversationId).sort(),
				members.map((m) => m.ref.conversationId).sort(),
			);
			assert.ok(captured.every((c) => Object.isFrozen(c) && Object.isFrozen(c.target)));
			assert.ok(captured.every((c) => c.sessionId === m.runtime.view().sessionId && c.callId.length > 0));
			// Scope MUST expire immediately after tool return.
			assert.ok(leakedScope);
			assert.throws(() => invocationFor(leakedScope!), /not active/i);
		} finally {
			await m.close();
		}
	},
);
