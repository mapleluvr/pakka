import assert from "node:assert/strict";
import { test } from "node:test";
import { createAgentFacet } from "../src/index.ts";
import { validateDeferredToolAdmissionCas } from "../src/internal/facet-admission.ts";
import { runtimeFixture } from "./runtime-fixture.ts";

test(
	"Opt-in AgentFacet: host publication is a precondition, default assembly excludes opt-in, and session admission preserves incarnation",
	{ timeout: 15000 },
	async () => {
		const optInFacet = createAgentFacet({
			id: "optin-analytics",
			version: "1.0.0",
			profiles: ["default"],
			defaultAdmission: "opt-in",
			namespace: "analytics",
			tools: [
				{
					name: "analytics_query",
					description: "Run analytics query",
					parameters: { type: "object", properties: {} },
					execute: async () => "ANALYTICS-OK",
				},
			],
		});
		const m = await runtimeFixture({ agentFacets: [optInFacet] }, undefined, () => ({ text: "ACK" }));
		try {
			const rootRef = m.runtime.view().conversations[0]!;
			// 1. Host has NOT published the facet yet -> session admission MUST be refused.
			await assert.rejects(
				m.runtime.admitFacet(rootRef, { facetId: "optin-analytics", admitted: true }, () => {}),
				/not published by host/i,
			);

			const client = m.runtime.root().connect("op", ["input.submit"]);
			// 2. Host publishes the opt-in facet -> still NOT offered by default before session admission.
			optInFacet.setEnabled(true);
			await client.submit({ key: "t1", text: "BEFORE-ADMIT" });
			await m.runtime.waitForIdle();
			assert.equal(JSON.stringify(m.f.requests[0]?.tools ?? []).includes("analytics_query"), false);

			// 3. Session explicitly admits the opt-in facet -> incarnation MUST remain stable!
			const afterAdmit = await m.runtime.admitFacet(
				rootRef,
				{ facetId: "optin-analytics", admitted: true },
				() => {},
			);
			assert.equal(afterAdmit.incarnation, rootRef.incarnation);

			await client.submit({ key: "t2", text: "AFTER-ADMIT" });
			await m.runtime.waitForIdle();
			assert.equal(JSON.stringify(m.f.requests[1]?.tools ?? []).includes("analytics_query"), true);

			// 4. Session revokes admission -> incarnation still stable and tool disappears on next request.
			const afterRevoke = await m.runtime.admitFacet(
				rootRef,
				{ facetId: "optin-analytics", admitted: false },
				() => {},
			);
			assert.equal(afterRevoke.incarnation, rootRef.incarnation);

			await client.submit({ key: "t3", text: "AFTER-REVOKE" });
			await m.runtime.waitForIdle();
			assert.equal(JSON.stringify(m.f.requests[2]?.tools ?? []).includes("analytics_query"), false);
		} finally {
			await m.close();
		}
	},
);

test("Dual-layer ABA CAS rejects both session epoch ABA and host publication generation ABA", () => {
	const candidate = {
		name: "deferred_secret",
		description: "Deferred tool",
		facetId: "optin-sec",
		isOptInFacet: true,
		capturedHostGeneration: "gen-1",
	};

	// 1. Happy path: epoch matches, facet admitted, host generation matches.
	const ok = validateDeferredToolAdmissionCas({
		capturedEpoch: 2,
		currentEpoch: 2,
		currentAdmittedFacets: new Set(["optin-sec"]),
		candidates: [candidate],
		liveHostFacetStatus: () => ({ phase: "ready", generation: "gen-1" }),
	});
	assert.equal(ok.ok, true);

	// 2. Session-level ABA (disable -> re-enable): facet is back in admittedFacets, but epoch advanced from 2 to 4!
	const sessionAba = validateDeferredToolAdmissionCas({
		capturedEpoch: 2,
		currentEpoch: 4,
		currentAdmittedFacets: new Set(["optin-sec"]),
		candidates: [candidate],
		liveHostFacetStatus: () => ({ phase: "ready", generation: "gen-1" }),
	});
	assert.equal(sessionAba.ok, false);
	if (!sessionAba.ok) assert.match(sessionAba.reason, /facetAdmissionEpoch/i);

	// 3. Host-level ABA (setEnabled(false) -> setEnabled(true)): phase is back to "ready", but generation rotated!
	const hostAba = validateDeferredToolAdmissionCas({
		capturedEpoch: 2,
		currentEpoch: 2,
		currentAdmittedFacets: new Set(["optin-sec"]),
		candidates: [candidate],
		liveHostFacetStatus: () => ({ phase: "ready", generation: "gen-3" }),
	});
	assert.equal(hostAba.ok, false);
	if (!hostAba.ok) assert.match(hostAba.reason, /host publication generation/i);
});

test(
	"Deferred tool_search loads matching deferred tools atomically for the next model request",
	{ timeout: 15000 },
	async () => {
		const m = await runtimeFixture(
			{
				tools: [
					{
						name: "hidden_calculator",
						description: "Compute exact financial sums",
						parameters: { type: "object", properties: {} },
						deferred: true,
						execute: async () => "42",
					},
				],
			},
			undefined,
			(_payload, n) =>
				n === 1 ? { tool: "tool_search", args: { query: "calculator" } } : { text: "LOADED" },
		);
		try {
			await m.runtime.root().connect("op", ["input.submit"]).submit({ key: "ts1", text: "FIND-CALC" });
			await m.runtime.waitForIdle();
			// First request has tool_search but NOT hidden_calculator.
			assert.equal(JSON.stringify(m.f.requests[0]?.tools ?? []).includes("tool_search"), true);
			assert.equal(JSON.stringify(m.f.requests[0]?.tools ?? []).includes("hidden_calculator"), false);
			// Second request (after tool_search atomic commit) offers hidden_calculator!
			assert.equal(JSON.stringify(m.f.requests[1]?.tools ?? []).includes("hidden_calculator"), true);
		} finally {
			await m.close();
		}
	},
);

test(
	"Codemode Closed-Inference Probe: models:false exposes zero pi.codemode.models.* tools, executes nested tools, and closes worker cleanly",
	{ timeout: 25000 },
	async () => {
		let nestedCalls = 0;
		const m = await runtimeFixture(
			{
				codemode: { enabled: true },
				tools: [
					{
						name: "cm_echo",
						description: "Echo input inside codemode",
						parameters: {
							type: "object",
							properties: { value: { type: "string" } },
							required: ["value"],
						},
						callers: ["tools"],
						execute: async (args) => {
							nestedCalls++;
							return `ECHO:${String(args.value)}`;
						},
					},
				],
			},
			undefined,
			(_payload, n) =>
				n === 1
					? {
							tool: "codemode",
							args: {
								code: `const res = await tools.cm_echo({ value: "HELLO-CM" }); return res;`,
							},
						}
					: { text: "CM-DONE" },
		);
		try {
			const stop = new AbortController();
			const stream = m.runtime.observeConversation(m.runtime.view().conversations[0]!, {
				check: () => {},
				signal: stop.signal,
			});
			const nested = (async () => {
				for await (const event of stream)
					if (event.kind === "tool" && event.name === "cm_echo") return event.parentCallId;
			})();
			await m.runtime.root().connect("op", ["input.submit"]).submit({ key: "cm1", text: "RUN-CM" });
			await m.runtime.waitForIdle();
			const toolsJson = JSON.stringify(m.f.requests[0]?.tools ?? []);
			assert.equal(toolsJson.includes('"codemode"'), true);
			// Zero pi.codemode.models.* tools may be exposed!
			assert.equal(toolsJson.includes("pi.codemode.models."), false);
			// tools-only tool is NOT offered directly to the model, only callable from codemode.
			assert.equal(toolsJson.includes('"cm_echo"'), false);
			stop.abort();
			assert.ok(await nested, "nested progress carries its parent codemode invocation");
			assert.equal(nestedCalls, 1);
			assert.match(JSON.stringify(m.f.requests[1]?.messages ?? []), /ECHO:HELLO-CM/);
		} finally {
			await m.close();
		}
	},
);
