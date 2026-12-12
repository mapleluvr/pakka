import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { dirname } from "node:path";
import { createRuntime, migrateRuntimeProfiles } from "../src/index.ts";
import type { Runtime, RuntimeContextSource } from "../src/index.ts";
import { runtimeFixture } from "./runtime-fixture.ts";

test("source-only migration shows both profiles and invalidates confirmation after another approval", async () => {
	const src: RuntimeContextSource = {
		id: "local-resources",
		version: 1,
		profiles: ["default", "read-only"],
		render: () => ({ text: "resource", check() {} }),
	};
	const m = await runtimeFixture({ profiles: [{ id: "read-only" }], contextSources: [src] });
	let reopened: Runtime | undefined;
	try {
		const { sessionId, sessionFile } = m.runtime.view();
		await m.runtime.close();
		const upgraded: RuntimeContextSource = { ...src, placement: "durable-prefix", refresh: "explicit" };
		const runtime = { ...m.config, contextSources: [upgraded] };
		const options = { storageDir: dirname(sessionFile), expectedSessionId: sessionId, runtime };
		await assert.rejects(createRuntime({ ...runtime, reopenSessionFile: sessionFile }), /approval mismatch/);
		const plan = await migrateRuntimeProfiles(options);
		assert.deepEqual(plan.current, plan.target);
		assert.deepEqual(
			plan.changes.map((c) => c.profile),
			["default", "read-only"],
		);
		assert.equal(plan.currentApproval?.profiles.default?.contextSources[0]?.refresh, "per-request");
		assert.equal(plan.targetApproval.profiles.default?.contextSources[0]?.refresh, "explicit");
		assert.ok(Object.isFrozen(plan.targetApproval.profiles.default?.contextSources));
		const intermediate = {
			...options,
			runtime: { ...runtime, contextSources: [{ ...src, placement: "durable-prefix" as const }] },
		};
		const other = await migrateRuntimeProfiles(intermediate);
		await migrateRuntimeProfiles({ ...intermediate, confirmDigest: other.digest });
		await assert.rejects(
			migrateRuntimeProfiles({ ...options, confirmDigest: plan.digest }),
			/digest mismatch/,
		);
		const fresh = await migrateRuntimeProfiles(options);
		assert.notEqual(fresh.digest, plan.digest);
		assert.equal(
			(await migrateRuntimeProfiles({ ...options, confirmDigest: fresh.digest })).status,
			"migrated",
		);
		reopened = await createRuntime({ ...runtime, reopenSessionFile: sessionFile });
		assert.equal(reopened.view().sessionId, sessionId);
		assert.equal(m.f.requests.length, 0);
	} finally {
		await reopened?.close();
		await m.close();
	}
});

// Omitting profile selection, retaining old rendered text, or writing it into raw history must fail this case.
test(
	"Runtime context: actual provider payload follows the selected profile and current source without changing raw history",
	{ timeout: 15000 },
	async () => {
		let active = true;
		const seen: string[] = [];
		const source: RuntimeContextSource = {
			id: "approved-memory",
			version: 1,
			profiles: ["memory"],
			render: ({ target }) => {
				assert.equal(Object.isFrozen(target), true);
				seen.push(target.key);
				return { text: active ? "APPROVED-CONTEXT-ONLY-FOR-MEMORY" : null, check: () => {} };
			},
		};
		const m = await runtimeFixture({
			profiles: [{ id: "memory" }, { id: "plain" }],
			contextSources: [source],
		});
		try {
			const ref = await m.runtime.createConversation({ key: "project", profile: "memory" }),
				host = await m.runtime.conversation(ref);
			const plain = await m.runtime.conversation(
				await m.runtime.createConversation({ key: "plain", profile: "plain" }),
			);
			const client = host.connect("operator", ["input.submit"]);
			await client.submit({ key: "one", text: "FIRST-CONTEXT-WORK" });
			await host.waitForIdle();
			assert.equal(m.f.requests.length, 1);
			assert.ok(JSON.stringify(m.f.requests[0]).includes("APPROVED-CONTEXT-ONLY-FOR-MEMORY"));
			assert.ok(
				!JSON.stringify(await m.runtime.readConversation(ref, () => {})).includes(
					"APPROVED-CONTEXT-ONLY-FOR-MEMORY",
				),
			);
			assert.ok(
				!(await readFile(m.runtime.view().sessionFile, "utf8")).includes("APPROVED-CONTEXT-ONLY-FOR-MEMORY"),
			);
			active = false;
			await client.submit({ key: "two", text: "AFTER-EXPLICIT-OMISSION" });
			await host.waitForIdle();
			assert.equal(m.f.requests.length, 2);
			assert.ok(!JSON.stringify(m.f.requests[1]).includes("APPROVED-CONTEXT-ONLY-FOR-MEMORY"));
			active = true;
			await plain.connect("operator", ["input.submit"]).submit({ key: "plain", text: "PLAIN-WORK" });
			await plain.waitForIdle();
			assert.equal(m.f.requests.length, 3);
			assert.ok(!JSON.stringify(m.f.requests[2]).includes("APPROVED-CONTEXT-ONLY-FOR-MEMORY"));
			assert.deepEqual(seen, ["project", "project"]);
		} finally {
			await m.close();
		}
	},
);

test(
	"Runtime context: source failure blocks actual provider dispatch instead of keeping previously rendered text",
	{ timeout: 10000 },
	async () => {
		const m = await runtimeFixture({
			contextSources: [
				{
					id: "broken-source",
					version: 1,
					profiles: ["default"],
					render: () => {
						throw Error("CONTEXT-NOT-CONFIRMED");
					},
				},
			],
		});
		try {
			const host = m.runtime.root();
			await host
				.connect("operator", ["input.submit"])
				.submit({ key: "must-block", text: "NEVER-SEND-WITHOUT-CONTEXT" });
			await host.waitForIdle();
			assert.equal(m.f.requests.length, 0);
			assert.equal(host.view().phase, "ready");
			assert.equal(m.runtime.view().budget.primaryAttempts, 0);
		} finally {
			await m.close();
		}
	},
);

test(
	"Runtime context: reopen accepts a new declaration version but guards placement",
	{ timeout: 15000 },
	async () => {
		const source: RuntimeContextSource = {
			id: "versioned-context",
			version: 1,
			profiles: ["default"],
			render: () => ({ text: "VERSIONED-CONTEXT", check: () => {} }),
		};
		const m = await runtimeFixture({ contextSources: [source] });
		let reopened: Runtime | undefined;
		try {
			const file = m.runtime.view().sessionFile;
			await m.runtime.close();
			await assert.rejects(
				createRuntime({
					...m.config,
					reopenSessionFile: file,
					contextSources: [{ ...source, placement: "durable-prefix" }],
				}),
				/profile|bootstrap/i,
			);
			reopened = await createRuntime({
				...m.config,
				reopenSessionFile: file,
				contextSources: [
					{
						...source,
						version: 2,
						render: () => ({ text: "VERSIONED-CONTEXT-V2", check: () => {} }),
					},
				],
			});
			await reopened
				.root()
				.connect("operator", ["input.submit"])
				.submit({ key: "after-reopen", text: "AFTER-REOPEN-CONTEXT" });
			await reopened.waitForIdle();
			assert.equal(m.f.requests.length, 1);
			assert.ok(JSON.stringify(m.f.requests[0]).includes("VERSIONED-CONTEXT-V2"));
		} finally {
			await reopened?.close();
			await m.close();
		}
	},
);
