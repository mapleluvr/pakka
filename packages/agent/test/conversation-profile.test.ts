import assert from "node:assert/strict";
import { test } from "node:test";
import {
	createAgentFacet,
	createRuntime,
	ModelCatalogUnavailableError,
	type ModelCatalogReadiness,
} from "../src/index.ts";
import { runtimeFixture } from "./runtime-fixture.ts";

test("a composed Profile changes actual instructions, facets and Skills, retaining its receipt across reopen", async () => {
	const facet = createAgentFacet({
		id: "memo",
		version: "1.0.0",
		profiles: ["default"],
		instructions: "MEMO-INSTRUCTIONS",
		tools: [],
	});
	facet.setEnabled(true);
	const m = await runtimeFixture({
		agentFacets: [facet],
		contextSources: [
			{
				id: "local.skills",
				version: 1,
				profiles: ["default"],
				skillIds: async () => ["release", "review"],
				render: ({ skills }) => ({ text: (skills ?? ["release", "review"]).join(","), check() {} }),
			},
		],
	});
	let runtime = m.runtime;
	try {
		const allow = () => {};
		const options = { namespace: "profile-tests", maxPending: 4 };
		let catalog = runtime.catalog(options);
		const [member] = await catalog.enroll(
			[{ key: "worker", profile: "default", data: { phase: "active" } }],
			allow,
		);
		const target = member!.ref;
		const initial = await runtime.composedProfile(target, allow);
		assert.deepEqual(initial.effective.plugins, ["memo"]);
		const change = {
			values: {
				...initial.effective,
				instructions: "CURRENT-CONVERSATION-INSTRUCTIONS",
				plugins: ["unavailable"],
				skills: ["review"],
			},
			metadata: { presetId: "team", revision: 3 },
		};
		const request = { principal: "operator", requestId: "profile-change" };
		const original = { ...request, target, selection: { kind: "composed-profile" as const, change } };
		const next = await catalog.configureProfile(target, change, allow, request);
		assert.deepEqual((await runtime.composedProfile(next.ref, allow)).saved, change);
		assert.deepEqual((await runtime.composedProfile(next.ref, allow)).effective.plugins, []);
		const receipt = await catalog.configurationReceipt(original, allow);
		assert.deepEqual(receipt?.ref, next.ref);
		await assert.rejects(
			catalog.configurationReceipt(
				{ ...original, selection: { ...original.selection, change: { ...change, metadata: {} } } },
				allow,
			),
			/conflict/,
		);
		const sessionFile = runtime.view().sessionFile;
		await runtime.close();
		runtime = await createRuntime({ ...m.config, reopenSessionFile: sessionFile });
		catalog = runtime.catalog(options);
		assert.deepEqual(await catalog.configurationReceipt(original, allow), receipt);
		const restored = await runtime.conversation(next.ref);
		await restored.connect("operator", ["input.submit"]).submit({ key: "verify", text: "CHECK-PROFILE" });
		await restored.waitForIdle();
		const payload = JSON.stringify(m.f.requests[0]?.messages);
		assert.match(payload, /CURRENT-CONVERSATION-INSTRUCTIONS/);
		assert.match(payload, /review/);
		assert.doesNotMatch(payload, /MEMO-INSTRUCTIONS|release/);
	} finally {
		await runtime.close();
		await m.f.close();
	}
});

test("composed Profile admission prepares a cold catalog, refuses unavailable models and preserves receipt identity", async () => {
	let readiness: ModelCatalogReadiness = "ready";
	let prepared = 0;
	let available = false;
	const m = await runtimeFixture({
		modelCatalogReadiness: () => readiness,
		prepareModels: async () => {
			prepared++;
			readiness = available ? "ready" : "unavailable";
			return readiness;
		},
	});
	try {
		const allow = () => {};
		const catalog = m.runtime.catalog({ namespace: "cold-profile", maxPending: 4 });
		const [member] = await catalog.enroll(
			[{ key: "worker", profile: "default", data: { phase: "active" } }],
			allow,
		);
		const target = member!.ref;
		const initial = await m.runtime.composedProfile(target, allow);
		const change = { values: { ...initial.effective, instructions: "COLD-PROFILE" }, metadata: {} };
		const request = { principal: "operator", requestId: "cold-profile-write" };
		const original = { ...request, target, selection: { kind: "composed-profile" as const, change } };
		readiness = "preparing";
		prepared = 0;
		await assert.rejects(
			catalog.configureProfile(target, change, allow, request),
			ModelCatalogUnavailableError,
		);
		assert.equal(prepared, 1);
		assert.equal(await catalog.configurationReceipt(original, allow), null);
		available = true;
		readiness = "preparing";
		const next = await catalog.configureProfile(target, change, allow, request);
		assert.equal(prepared, 2);
		assert.deepEqual((await catalog.configurationReceipt(original, allow))?.ref, next.ref);
		assert.equal(m.f.requests.length, 0);
	} finally {
		await m.close();
	}
});
