import { test } from "node:test";
import assert from "node:assert/strict";
import { stat, readFile } from "node:fs/promises";
import { join } from "node:path";
import { createRuntime } from "../src/index.ts";
import type { RuntimeContextSource } from "../src/index.ts";
import { deferred, text } from "./fixture.ts";
import { runtimeFixture } from "./runtime-fixture.ts";

test(
	"Runtime context authority: state changed during real credential resolution blocks HTTP and retains the prepared attempt",
	{ timeout: 10000 },
	async (t) => {
		const release = deferred();
		let resolving = false,
			valid = true;
		const m = await runtimeFixture({
			resolveApiKey: async () => {
				resolving = true;
				await release.promise;
				return "SYNTHETIC-CONTEXT-KEY";
			},
			contextSources: [
				{
					id: "live-memory",
					version: 1,
					profiles: ["default"],
					render: () => ({
						text: "STALE-MEMORY-MUST-NOT-LEAVE",
						check: () => {
							if (!valid) throw Error("Memory state changed");
						},
					}),
				},
			],
		});
		try {
			const host = m.runtime.root();
			await host
				.connect("operator", ["input.submit"])
				.submit({ key: "delayed", text: "WAIT-FOR-CREDENTIAL" });
			await t.waitFor(() => assert.equal(resolving, true), { timeout: 2000 });
			assert.equal(m.runtime.view().budget.primaryAttempts, 1);
			valid = false;
			release.resolve();
			await host.waitForIdle();
			assert.equal(m.f.requests.length, 0);
			assert.equal(m.runtime.view().budget.primaryAttempts, 1);
		} finally {
			release.resolve();
			await m.close();
		}
	},
);

// TS allows async functions in void slots. Malformed results also exercise the runtime decoder.
for (const [label, result] of [
	["asynchronous check", { text: "CONTEXT", check: async () => {} }],
	["extra output authority", { text: "CONTEXT", check: () => {}, endpoint: "https://unapproved.invalid" }],
	["missing current text", { check: () => {} }],
] as const) {
	test("Runtime context rejects " + label + " before reservation", { timeout: 10000 }, async () => {
		const m = await runtimeFixture({
			contextSources: [
				{
					id: "bounded-context",
					version: 1,
					profiles: ["default"],
					render: () => result as ReturnType<RuntimeContextSource["render"]>,
				},
			],
		});
		try {
			const host = m.runtime.root();
			await host.connect("operator", ["input.submit"]).submit({ key: "malformed", text: "DO-NOT-SEND" });
			await host.waitForIdle();
			assert.equal(m.f.requests.length, 0);
			assert.equal(m.runtime.view().budget.primaryAttempts, 0);
			assert.equal(host.view().phase, "ready");
		} finally {
			await m.close();
		}
	});
}

for (const [label, contributions] of [
	["single", ["LIMIT-OK" + "😀".repeat(32764) + "x"]],
	["aggregate", ["a".repeat(32768), "b".repeat(32769)]],
] as const) {
	test("Runtime context delivers all 65537 UTF-16 units: " + label, { timeout: 10000 }, async () => {
		const m = await runtimeFixture({
			contextSources: contributions.map((value, index) => ({
				id: "aggregate-source-" + index,
				version: 1,
				profiles: ["default"],
				render: () => ({ text: value, check: () => {} }),
			})),
		});
		try {
			const host = m.runtime.root();
			await host.connect("operator", ["input.submit"]).submit({ key: label, text: "TEST-AGGREGATE" });
			await host.waitForIdle();
			assert.equal(contributions.join("").length, 65537);
			assert.equal(m.f.requests.length, 1);
			const payload = text(m.f.requests[0]!);
			for (const value of contributions) assert.ok(payload.includes(value));
			assert.equal(host.view().phase, "ready");
		} finally {
			await m.close();
		}
	});
}

for (const failureAt of ["render", "check"] as const) {
	test(
		"Runtime context privacy: opaque " +
			failureAt +
			" errors block the request without publishing private source content",
		{ timeout: 10000 },
		async () => {
			const secret = "PRIVATE-CONTEXT-ERROR-CANARY-" + failureAt;
			const m = await runtimeFixture({
				contextSources: [
					{
						id: "private-source",
						version: 1,
						profiles: ["default"],
						render: () => {
							if (failureAt === "render") throw Error(secret);
							return {
								text: "APPROVED-CONTEXT",
								check: () => {
									throw Error(secret);
								},
							};
						},
					},
				],
			});
			try {
				const host = m.runtime.root();
				await host
					.connect("operator", ["input.submit"])
					.submit({ key: "opaque", text: "DO-NOT-PUBLISH-SOURCE-ERROR" });
				await host.waitForIdle();
				assert.equal(m.f.requests.length, 0);
				assert.ok(!JSON.stringify(host.view()).includes(secret));
				assert.ok(!(await readFile(m.runtime.view().sessionFile, "utf8")).includes(secret));
			} finally {
				await m.close();
			}
		},
	);
}

test(
	"Runtime context registry: mutable startup arrays cannot expand profile scope or replace the approved renderer",
	{ timeout: 10000 },
	async () => {
		const allowed = ["memory"],
			sources: RuntimeContextSource[] = [
				{
					id: "fixed-source",
					version: 1,
					profiles: allowed,
					render: () => ({ text: "ORIGINALLY-APPROVED-CONTEXT", check: () => {} }),
				},
			];
		const m = await runtimeFixture({
			profiles: [{ id: "memory" }, { id: "plain" }],
			contextSources: sources,
		});
		try {
			allowed.push("plain");
			sources[0]!.render = () => ({ text: "MUTATED-RENDERER", check: () => {} });
			sources.push({
				id: "added-after-startup",
				version: 1,
				profiles: ["plain"],
				render: () => ({ text: "LATE-EXPANSION", check: () => {} }),
			});
			const plain = await m.runtime.conversation(
				await m.runtime.createConversation({ key: "plain", profile: "plain" }),
			);
			await plain.connect("operator", ["input.submit"]).submit({ key: "plain", text: "PLAIN" });
			await plain.waitForIdle();
			assert.equal(m.f.requests.length, 1);
			assert.ok(!JSON.stringify(m.f.requests[0]).includes("CONTEXT"));
			assert.ok(!JSON.stringify(m.f.requests[0]).includes("LATE-EXPANSION"));
			const memory = await m.runtime.conversation(
				await m.runtime.createConversation({ key: "memory", profile: "memory" }),
			);
			await memory.connect("operator", ["input.submit"]).submit({ key: "memory", text: "MEMORY" });
			await memory.waitForIdle();
			assert.equal(m.f.requests.length, 2);
			assert.ok(JSON.stringify(m.f.requests[1]).includes("ORIGINALLY-APPROVED-CONTEXT"));
			assert.ok(!JSON.stringify(m.f.requests[1]).includes("MUTATED-RENDERER"));
		} finally {
			await m.close();
		}
	},
);

test(
	"Runtime context bootstrap: unknown profiles and duplicate sources fail before opening native storage",
	{ timeout: 10000 },
	async () => {
		const m = await runtimeFixture();
		try {
			for (const [name, sources] of [
				[
					"unapproved",
					[
						{
							id: "wrong-profile",
							version: 1,
							profiles: ["outside"],
							render: () => ({ text: null, check: () => {} }),
						},
					],
				],
				[
					"duplicate",
					[
						...Array.from({ length: 2 }, () => ({
							id: "duplicate",
							version: 1,
							profiles: ["default"],
							render: () => ({ text: null, check: () => {} }),
						})),
					],
				],
			] as const) {
				const dataDir = join(m.f.root, "bad-context-" + name);
				await assert.rejects(
					createRuntime({ ...m.config, dataDir, contextSources: sources }),
					/context source/i,
				);
				await assert.rejects(stat(dataDir), { code: "ENOENT" });
			}
			assert.equal(m.f.requests.length, 0);
		} finally {
			await m.close();
		}
	},
);
