import assert from "node:assert/strict";
import { test } from "node:test";
import { createLocalExecutionEnvironment, executionFor } from "../src/index.ts";
import { classifyDurableReport } from "../src/internal/report-routing.ts";
import { JournalIntegrityError, isClassifiedTransientReadError } from "../src/internal/refresh-fault.ts";
import { fixture, text } from "./fixture.ts";
import { runtimeFixture } from "./runtime-fixture.ts";

test(
	"Fault-Domain Probe: pre-reservation context source error blocks with zero attempts and Host stays ready for recovery",
	{ timeout: 10000 },
	async () => {
		let shouldFail = true;
		const m = await runtimeFixture({
			contextSources: [
				{
					id: "flaky-source",
					version: 1,
					profiles: ["default"],
					render: () => {
						if (shouldFail) throw new Error("TRANSIENT-PRIVATE-ERROR");
						return { text: "RECOVERED-CONTEXT", check: () => {} };
					},
				},
			],
		});
		try {
			const host = m.runtime.root();
			const user = host.connect("operator", ["input.submit"]);
			await user.submit({ key: "fail-1", text: "FIRST" });
			await host.waitForIdle();
			assert.equal(m.f.requests.length, 0);
			assert.equal(m.runtime.view().budget.primaryAttempts, 0);
			assert.equal(host.view().phase, "ready");

			shouldFail = false;
			await user.submit({ key: "ok-2", text: "SECOND" });
			await host.waitForIdle();
			assert.equal(m.f.requests.length, 1);
			assert.equal(m.runtime.view().budget.primaryAttempts, 1);
			assert.ok(text(m.f.requests[0]!).includes("RECOVERED-CONTEXT"));
			assert.equal(host.view().phase, "ready");
		} finally {
			await m.close();
		}
	},
);

test(
	"Fault-Domain Probe: catalog deliver and lookupRequest accept inputs longer than 65536 characters",
	{ timeout: 10000 },
	async () => {
		const m = await runtimeFixture();
		try {
			const catalog = m.runtime.catalog({ namespace: "long.text", maxDeliveries: 8, maxPending: 4 });
			const [member] = await catalog.enroll(
				[{ key: "worker", profile: "default", data: { phase: "active" } }],
				() => {},
			);
			const longText = "LONG-INPUT-" + "A".repeat(70000);
			const spec = {
				requestId: "long-req-1",
				principal: "operator",
				source: null,
				target: member!.ref,
				text: longText,
				mode: "prompt" as const,
			};
			const delivered = await catalog.deliver(spec, () => {});
			assert.equal(delivered.requestId, "long-req-1");
			await m.runtime.waitForIdle();
			assert.equal(m.f.requests.length, 1);
			assert.ok(text(m.f.requests[0]!).includes("LONG-INPUT-"));
			const lookedUp = await catalog.lookupRequest(spec, () => {});
			assert.equal(lookedUp?.requestId, "long-req-1");
		} finally {
			await m.close();
		}
	},
);

test(
	"Fault-Domain Probe: execution pure read-only errors and single-step effectState:none refusals keep Host ready, while unproved mutations fail closed",
	{ timeout: 15000 },
	async () => {
		let readResultOk: boolean | undefined;
		let renameResultOk: boolean | undefined;
		let renameEffectState: string | undefined;
		const f = await fixture(
			{
				execution: {
					id: "fault-domain-exec-v1",
					open: (target) => createLocalExecutionEnvironment({ cwd: target.cwd }),
				},
				tools: [
					{
						name: "probe_recoverable_exec",
						description: "Probe read-only and single-step pre-effect refusals",
						parameters: { type: "object", properties: {} },
						execute: async (_args, _signal, scope) => {
							const env = await executionFor(scope);
							const missingRead = await env.readTextFile("does-not-exist.txt");
							readResultOk = missingRead.ok;
							const missingRename = await env.renameFile("no-such-src.txt", "dst.txt");
							renameResultOk = missingRename.ok;
							if (!missingRename.ok) renameEffectState = missingRename.error.effectState;
							return "RECOVERABLE-OK";
						},
					},
				],
			},
			(_body, n) => (n === 1 ? { tool: "probe_recoverable_exec" } : { text: "DONE" }),
		);
		try {
			const host = await f.start();
			await host.connect("operator", ["input.submit"]).submit({ key: "exec-ok", text: "Probe" });
			await host.waitForIdle();
			assert.equal(readResultOk, false);
			assert.equal(renameResultOk, false);
			assert.equal(renameEffectState, "none");
			assert.equal(host.view().phase, "ready");
			assert.equal(f.requests.length, 2);
		} finally {
			await f.close();
		}

		// Multi-step writeFile failure without effectState:"none" MUST still fail closed.
		const fMut = await fixture(
			{
				execution: {
					id: "fault-domain-mut-v1",
					open: (target) => {
						const local = createLocalExecutionEnvironment({ cwd: target.cwd });
						return {
							...local,
							writeFile: async () => ({
								ok: false as const,
								error: { code: "permission_denied" as const, message: "Write failed mid-flight" },
							}),
						};
					},
				},
				tools: [
					{
						name: "probe_unproved_write",
						description: "Unproved mutation failure",
						parameters: { type: "object", properties: {} },
						execute: async (_args, _signal, scope) => {
							const env = await executionFor(scope);
							await env.writeFile("blocked.txt", "DATA").catch(() => {});
							return "IGNORED";
						},
					},
				],
			},
			(_body, n) => (n === 1 ? { tool: "probe_unproved_write" } : { text: "MUST-NOT-RUN" }),
		);
		try {
			const host = await fMut.start();
			await host.connect("operator", ["input.submit"]).submit({ key: "exec-mut", text: "Write" });
			await host.waitForIdle();
			assert.equal(host.view().phase, "failed");
			assert.equal(fMut.requests.length, 1);
		} finally {
			await fMut.close();
		}
	},
);

test(
	"Fault-Domain Probe: exec observer callback_error after child/spill settlement returns ok:false and keeps Host ready",
	{ timeout: 15000 },
	async () => {
		let observedCode: string | undefined;
		const f = await fixture(
			{
				execution: {
					id: "exec-callback-v1",
					open: (target) => createLocalExecutionEnvironment({ cwd: target.cwd }),
				},
				tools: [
					{
						name: "probe_exec_callback",
						description: "Throw inside onOutput observer",
						parameters: { type: "object", properties: {} },
						execute: async (_args, _signal, scope) => {
							const env = await executionFor(scope);
							const res = await env.exec(
								[process.execPath, "-e", "process.stdout.write('HELLO-FROM-CHILD')"],
								{
									onOutput: () => {
										throw new Error("CALLER-OBSERVER-BUG");
									},
								},
							);
							if (!res.ok) observedCode = res.error.code;
							return "CALLBACK-CONFINED";
						},
					},
				],
			},
			(_body, n) => (n === 1 ? { tool: "probe_exec_callback" } : { text: "DONE" }),
		);
		try {
			const host = await f.start();
			await host.connect("operator", ["input.submit"]).submit({ key: "cb-ok", text: "Run" });
			await host.waitForIdle();
			assert.equal(observedCode, "callback_error");
			assert.equal(host.view().phase, "ready");
			assert.equal(f.requests.length, 2);
		} finally {
			await f.close();
		}
	},
);

test(
	"Fault-Domain Probe: prepareModels unavailable settles pre-persistence start without sealing Host",
	{ timeout: 10000 },
	async () => {
		let ready = false;
		const m = await runtimeFixture({
			prepareModels: async () => (ready ? "ready" : "unavailable"),
			modelCatalogReadiness: () => (ready ? "ready" : "unavailable"),
		});
		try {
			const host = m.runtime.root();
			const user = host.connect("operator", ["input.submit"]);
			await user.submit({ key: "unavail-1", text: "WAIT" });
			await host.waitForIdle();
			assert.equal(m.f.requests.length, 0);
			assert.equal(host.view().phase, "ready");

			ready = true;
			await user.submit({ key: "avail-2", text: "GO" });
			await host.waitForIdle();
			assert.equal(m.f.requests.length, 1);
			assert.equal(host.view().phase, "ready");
		} finally {
			await m.close();
		}
	},
);

test(
	"Fault-Domain Probe: 429 response does not bypass authority or budget via ungated pi-ai transport retries",
	{ timeout: 10000 },
	async () => {
		const m = await runtimeFixture(
			{ limits: { maxConversations: 8, maxPrimaryAttempts: 1, maxAuxiliaryAttempts: 4 } },
			undefined,
			() => ({ error: 429 }),
		);
		try {
			const host = m.runtime.root();
			await host.connect("operator", ["input.submit"]).submit({ key: "rl-1", text: "RATE-LIMITED" });
			await host.waitForIdle();
			assert.equal(m.f.requests.length, 1);
			assert.equal(m.runtime.view().budget.primaryAttempts, 1);
			assert.equal(host.view().phase, "ready");
		} finally {
			await m.close();
		}
	},
);

test("Fault-Domain Probe: onReport whitelist isolation and refresh integrity classification", () => {
	// Session-level fail-closed cases
	assert.equal(classifyDurableReport({ kind: "storage_failed", error: new Error("disk") }).scope, "session");
	assert.equal(classifyDurableReport({ kind: "listener_error", error: new Error("listener") }).scope, "session");
	assert.equal(classifyDurableReport({ kind: "host_error", callback: "env", error: new Error("env") }).scope, "session");
	// Missing conversationId on extension_error MUST seal session
	assert.equal(
		classifyDurableReport({ kind: "extension_error", extension: "pakka.profile.default", error: new Error("boom") }).scope,
		"session",
	);
	// Unclassified/foreign extension MUST seal session even with conversationId
	assert.equal(
		classifyDurableReport({ kind: "extension_error", conversationId: 1, extension: "unknown-ext", error: new Error("boom") }).scope,
		"session",
	);
	// Verified single-Conversation local extension isolates to conversation
	const isolated = classifyDurableReport({
		kind: "extension_error",
		conversationId: 7,
		extension: "pakka.profile.default",
		error: new Error("local hook"),
	});
	assert.equal(isolated.scope, "conversation");
	if (isolated.scope === "conversation") assert.equal(isolated.conversationId, "7");

	// Journal integrity errors MUST NEVER be classified as transient read errors
	assert.equal(isClassifiedTransientReadError(new JournalIntegrityError("Native journal head integrity failure")), false);
	assert.equal(isClassifiedTransientReadError(new Error("Missing/invalid native journal batch")), false);
	const busy = Object.assign(new Error("SQLITE_BUSY: database is locked"), { code: "SQLITE_BUSY" });
	assert.equal(isClassifiedTransientReadError(busy), true);
});
