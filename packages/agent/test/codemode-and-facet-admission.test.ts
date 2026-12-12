import assert from "node:assert/strict";
import { test } from "node:test";
import { createAgentFacet, type ObservationEvent } from "../src/index.ts";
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
			const admit = (admitted: boolean) =>
				m.runtime.admitFacet(rootRef, { facetId: "optin-analytics", admitted }, () => {});
			await assert.rejects(admit(true), /not published by host/i);
			const client = m.runtime.root().connect("op", ["input.submit"]);
			const offered = async (key: string) => {
				const index = m.f.requests.length;
				await client.submit({ key, text: key });
				await m.runtime.waitForIdle();
				assert.equal(m.f.requests.length, index + 1);
				return JSON.stringify(m.f.requests[index]!.tools ?? []).includes("analytics_query");
			};
			optInFacet.setEnabled(true);
			assert.equal(await offered("before"), false);
			assert.equal((await admit(true)).incarnation, rootRef.incarnation);
			assert.equal(await offered("admitted"), true);
			assert.equal((await admit(false)).incarnation, rootRef.incarnation);
			assert.equal(await offered("revoked"), false);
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

	const cas = (currentEpoch: number, generation: string) =>
		validateDeferredToolAdmissionCas({
			capturedEpoch: 2,
			currentEpoch,
			currentAdmittedFacets: new Set([candidate.facetId]),
			candidates: [candidate],
			liveHostFacetStatus: () => ({ phase: "ready", generation }),
		});
	assert.equal(cas(2, "gen-1").ok, true);
	const session = cas(4, "gen-1");
	assert.equal(session.ok, false);
	assert.match(session.reason, /facetAdmissionEpoch/i);
	const host = cas(2, "gen-3");
	assert.equal(host.ok, false);
	assert.match(host.reason, /host publication generation/i);
});

test(
	"Codemode Closed-Inference Probe: nested progress, final text, slow reader isolation, revocation and idle cancellation",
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
		const abort = new AbortController();
		try {
			const ref = m.runtime.view().conversations[0]!;
			const signal = abort.signal;
			const check = () => {};
			assert.throws(() =>
				m.runtime.observeConversation({ ...ref, incarnation: "foreign" }, { signal, check }),
			);
			const slow = m.runtime.observeConversation(ref, { signal, check, capacity: 1 });
			let allow = true;
			const revoked = m.runtime.observeConversation(ref, {
				signal,
				check() {
					if (!allow) throw Error("closed");
				},
			});
			const active = m.runtime.observeConversation(ref, { signal, check });
			const events: ObservationEvent[] = [];
			const consumer = (async () => {
				for await (const event of active) {
					assert.ok(Object.isFrozen(event));
					events.push(event);
				}
			})();
			await m.runtime.root().connect("op", ["input.submit"]).submit({ key: "cm1", text: "RUN-CM" });
			await m.runtime.waitForIdle();
			const toolsJson = JSON.stringify(m.f.requests[0]?.tools ?? []);
			assert.equal(toolsJson.includes('"codemode"'), true);
			// Zero pi.codemode.models.* tools may be exposed!
			assert.equal(toolsJson.includes("pi.codemode.models."), false);
			// tools-only tool is NOT offered directly to the model, only callable from codemode.
			assert.equal(toolsJson.includes('"cm_echo"'), false);
			const resync = await slow.next();
			assert.equal(resync.value?.kind, "resyncRequired");
			assert.equal(resync.value?.observationRevision, m.runtime.observationRevision(ref, check));
			allow = false;
			assert.equal((await revoked.next()).done, true);
			const waiting = slow.next();
			abort.abort();
			assert.equal((await waiting).done, true);
			await consumer;

			const tools = events.filter((event) => event.kind === "tool");
			const parent = tools.find((event) => event.name === "codemode");
			const child = tools.find((event) => event.name === "cm_echo");
			assert.ok(parent?.callId && child?.callId);
			assert.equal(child.parentCallId, parent.callId);
			assert.equal(events.map((e) => (e.kind === "text" ? e.delta : "")).join(""), "CM-DONE");
			assert.equal(m.f.requests.length, 2);
			assert.equal(nestedCalls, 1);
			assert.match(JSON.stringify(m.f.requests[1]?.messages ?? []), /ECHO:HELLO-CM/);
		} finally {
			abort.abort();
			await m.close();
		}
	},
);
