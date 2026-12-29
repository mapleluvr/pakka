import assert from "node:assert/strict";
import { deferred } from "./fixture.ts";
import { test } from "node:test";
import { createRuntime, type ProjectionPreview } from "../src/index.ts";
import { runtimeFixture } from "./runtime-fixture.ts";
import { createModels, createProvider } from "@earendil-works/pi-ai";
import * as completions from "@earendil-works/pi-ai/api/openai-completions";
function source(endpoint: string, provider = "primary", onAuth = () => {}, api = completions) {
	const models = createModels();
	models.setProvider(
		createProvider({
			id: provider,
			api: { "openai-completions": api },
			auth: {
				apiKey: {
					name: provider,
					resolve: async () => {
						onAuth();
						return { auth: { apiKey: "fixture" } };
					},
				},
			},
			models: [
				{
					provider,
					id: "local-model",
					name: "local",
					api: "openai-completions",
					baseUrl: endpoint,
					input: ["text"],
					reasoning: false,
					cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
					contextWindow: 65536,
					maxTokens: 16384,
					compat: { maxTokensField: "max_tokens" },
				},
			],
		}),
	);
	return models;
}
const overflow = (input: number, output: number, limit: number, extra = 0) => ({
	error: 400,
	detail: {
		type: "invalid_request_error",
		code: "context_length_exceeded",
		message:
			"This model's maximum context length is " +
			limit +
			" tokens. However, you requested " +
			(input + output + extra) +
			" tokens (" +
			input +
			" in the messages, " +
			output +
			" in the completion).",
	},
});
for (const scenario of [
	"fit",
	"inconsistent",
	"rejected-twice",
	"one-short",
	"revoked",
	"queued",
	"budget",
	"stale-secret",
	"disconnect",
	"input",
]) {
	test("primary provider: " + scenario, async () => {
		let current = true,
			rev = "0",
			auths = 0;
		const m = await runtimeFixture(
			(endpoint) => ({
				models: source(endpoint, "primary", () => {
					if (++auths === 2 && scenario === "stale-secret") rev = "2";
				}),
				model: "primary/local-model",
				configuredInferenceRevision: () => rev,
				primaryCapacity: () => ({ encoding: "o200k_base" }),
				contextSources: [
					{
						id: "mount",
						profiles: ["default"],
						version: 1,
						render: () => ({
							text: "value",
							check: () => {
								if (!current) throw Error("revoked");
							},
						}),
					},
				],
			}),
			{ maxConversations: 3, maxAuxiliaryAttempts: 1, maxPrimaryAttempts: scenario === "budget" ? 1 : 6 },
			async (p, n) => {
				if (n === 1) {
					if (scenario === "disconnect") return { disconnect: true };
					if (scenario === "revoked") current = false;
					if (scenario === "queued")
						await m.runtime
							.root()
							.connect("q", ["input.submit"])
							.submit({ key: "q", mode: "followUp", text: "next" });
					if (scenario === "input")
						return {
							error: 422,
							detail: {
								type: "invalid_request_error",
								code: "context_length_exceeded",
								message: "Input length (301100) exceeds model's maximum context length (272000)",
							},
						};
					return overflow(
						5000,
						p.max_tokens!,
						scenario === "one-short" ? 9095 : 9096,
						scenario === "inconsistent" ? 1 : 0,
					);
				}
				return scenario === "rejected-twice" ? overflow(5000, p.max_tokens!, 8800) : { text: "ANSWER" };
			},
		);
		try {
			const target = m.runtime.view().conversations[0]!;
			const original = await m.runtime
				.root()
				.connect("p", ["input.submit"])
				.submit({ key: "one", text: "ORIGINAL" });
			await m.runtime.waitForIdle();
			const proof = await m.runtime.primaryWork(target, { receiptId: original.id }, allow);
			const count = scenario === "fit" || scenario === "rejected-twice" ? 2 : 1;
			assert.equal(m.f.requests.length, count);
			assert.ok(proof);
			const [first, second] = proof.attempts;
			if (scenario === "disconnect" || scenario === "inconsistent") {
				assert.equal(proof.unresolved, true);
				assert.equal(proof.eligibility.status, "denied");
				return;
			}
			assert.equal(first!.status, "provider-refusal");
			assert.equal(
				first!.providerLimit,
				scenario === "input" ? 272000 : scenario === "one-short" ? 9095 : 9096,
			);
			if (scenario === "input") {
				assert.equal(proof.eligibility.status, "cut");
				return;
			}
			if (scenario === "queued") {
				assert.equal(second, undefined);
				assert.equal(proof.eligibility.reason, "queue");
				assert.equal(proof.eligibility.status, "denied");
				return;
			}
			if (count === 2) {
				assert.deepEqual(m.f.requests[1], { ...m.f.requests[0], max_tokens: 4096 });
				assert.equal(second!.retryOf, first!.attemptId);
				assert.equal(second!.status, scenario === "fit" ? "response" : "provider-refusal");
				assert.equal(second!.outputTokens, 4096);
				assert.equal(proof.attempts.length, 2);
				assert.equal(m.runtime.view().budget.primaryAttempts, 2);
			}
		} finally {
			await m.close();
		}
	});
}
test("primary: error after provider entry without onPayload has no proof of local refusal", async () => {
	let entered = 0;
	const m = await runtimeFixture((endpoint) => ({
		model: "primary/local-model",
		models: source(endpoint, "primary", allow, {
			...completions,
			streamSimple: () => {
				entered++;
				throw Error("credentials unavailable");
			},
		}),
	}));
	try {
		const ref = m.runtime.view().conversations[0]!;
		const original = await m.runtime
			.root()
			.connect("user", ["input.submit"])
			.submit({ key: "one", text: "GO" });
		await m.runtime.waitForIdle();
		const work = await m.runtime.primaryWork(ref, { receiptId: original.id }, allow);
		assert.equal(entered, 1);
		assert.equal(m.f.requests.length, 0);
		assert.equal(work?.attempts[0]?.status, "unknown");
		assert.equal(work?.eligibility.reason, "unresolved");
	} finally {
		await m.close();
	}
});

for (const scenario of ["repair", "edit", "partial", "lost", "joint-auth", "joint-loss"]) {
	test("primary: after unsafe tool, credential failure and recovery / " + scenario, async () => {
		let effects = 0,
			credentials = 0,
			repaired = false;
		const joint = scenario.startsWith("joint-");
		const m = await runtimeFixture(
			(endpoint) => {
				const auth = () => {
					credentials++;
					if (
						!repaired &&
						effects &&
						(scenario === "repair" || scenario === "edit" || (scenario === "joint-auth" && credentials === 3))
					)
						throw Error("temporarily unavailable");
				};
				const models = source(endpoint, "primary", auth);
				models.setProvider(source(endpoint, "second").getProvider("second")!);
				return {
					...(joint
						? { models, model: "primary/local-model" }
						: {
								resolveApiKey: async () => {
									auth();
									return "fixture";
								},
							}),
					tools: [
						{
							name: "stamp",
							description: "stamp",
							parameters: { type: "object", properties: {} },
							replay: "unsafe",
							async execute() {
								effects++;
								return "ONCE-ONLY";
							},
						},
					],
				};
			},
			undefined,
			(p, n) => {
				if (n === 1) return { tool: "stamp" };
				if (joint && n === 2) return overflow(5000, p.max_tokens!, 9096);
				if (scenario === "partial") return { text: "PARTIAL", finishReason: "content_filter" };
				if (scenario === "lost" || scenario === "joint-loss") return { disconnect: true };
				return { text: "ANSWER" };
			},
		);
		let r = m.runtime;
		try {
			const namespace = { namespace: "repair", maxPending: 4 };
			const cat = r.catalog(namespace);
			let target = (await cat.enroll([{ key: "worker", data: { phase: "active" } }], allow))[0]!.ref;
			const input = {
				requestId: "original",
				text: "GO",
				principal: "p",
				mode: "prompt",
				target,
				source: null,
			} as const;
			const sent = await cat.deliver(input, allow);
			await r.waitForIdle();
			const receipt = await cat.lookupRequest(input, allow);
			assert.equal(receipt?.reason, "model_error");
			const file = r.view().sessionFile;
			const before = await r.primaryWork(target, { receiptId: sent.id }, allow);
			const attempts = joint ? 3 : 2;
			assert.equal(credentials, attempts);
			assert.equal(before?.attempts.length, attempts);
			assert.equal(before?.toolGroups[0]?.complete, true);
			assert.equal(before?.attempts.at(-1)?.reserved, true);
			assert.equal(effects, 1);
			const local = ["repair", "edit", "joint-auth"].includes(scenario);
			const http = attempts - Number(local);
			assert.equal(m.f.requests.length, http);
			await r.close();
			repaired = true;
			r = await createRuntime({ ...m.config, reopenSessionFile: file });
			const proof = await r.primaryWork(target, { receiptId: sent.id }, allow);
			assert.ok(proof);
			assert.deepEqual(proof.attempts, before!.attempts);
			assert.equal(credentials, attempts);
			assert.equal(m.f.requests.length, http);
			assert.equal(proof.unresolved, !local);
			const last = proof.attempts.at(-1)!;
			if (joint) {
				const prior = proof.attempts[1]!;
				assert.equal(prior.reason, "joint-limit");
				assert.equal(last.retryOf, prior.attemptId);
				assert.equal(last.outputTokens, 4096);
			}
			const action = {
				workId: proof.workId,
				revision: proof.revision,
				principal: "p",
				continuationId: "resume",
			};
			if (!local || joint) {
				assert.equal(proof.eligibility.status, "denied");
				assert.equal(proof.eligibility.reason, local ? "unavailable" : "unresolved");
				await assert.rejects(r.continuePrimary(target, action, allow));
				assert.equal(m.f.requests.length, http);
				if (!joint) return;
				target = (await r.catalog(namespace).configureAgent(target, { model: "second/local-model" }, allow))
					.ref;
				const changed = await r.primaryWork(target, { workId: proof.workId }, allow);
				if (!local) {
					assert.equal(changed?.eligibility.reason, "unresolved");
					await assert.rejects(r.continuePrimary(target, { ...action, revision: changed!.revision }, allow));
					assert.equal(m.f.requests.length, http);
					return;
				}
				assert.equal(changed?.eligibility.reason, "route-changed");
				action.revision = changed!.revision;
			} else {
				assert.equal(proof.eligibility.status, "continue");
				if (scenario === "edit") {
					const owner = (await r.conversation(target)).connect("owner", ["real_context.write"]);
					owner.activateStrategy({ id: "edit", hooks: ["real_context.write"] });
					assert.equal(
						(
							await owner.commit(owner.capture(), {
								type: "edit",
								targetId: receipt!.entryId!,
								text: "changed",
							})
						).status,
						"committed",
					);
					const changed = await r.primaryWork(target, { workId: proof.workId }, allow);
					assert.equal(changed?.eligibility.reason, "stale");
					await assert.rejects(r.continuePrimary(target, action, allow));
					await assert.rejects(r.continuePrimary(target, { ...action, revision: changed!.revision }, allow));
					assert.equal(m.f.requests.length, http);
					return;
				}
			}
			assert.equal(last.status, "local-refusal");
			assert.equal(last.reason, "unavailable");
			await r.continuePrimary(target, action, allow);
			await r.waitForIdle();
			assert.equal(m.f.requests.length, http + 1);
			assert.equal(effects, 1);
			assert.equal(r.view().budget.primaryAttempts, attempts + 1);
			const messages = m.f.requests.at(-1)!.messages;
			assert.deepEqual(messages.slice(0, -2), m.f.requests[0]!.messages);
			assert.deepEqual(
				messages.slice(-2).map((m) => m.role),
				["assistant", "tool"],
			);
			assert.equal(messages.at(-1)?.content, "ONCE-ONLY");
			assert.equal(messages.at(-1)?.tool_call_id, "call-1");
			const done = await r.primaryWork(target, { continuationId: "resume" }, allow);
			assert.equal(done?.eligibility.reason, "settled");
			assert.equal(done?.attempts.at(-1)?.provider, joint ? "second" : last.provider);
			if (!joint) assert.deepEqual(await r.catalog(namespace).lookupRequest(input, allow), receipt);
		} finally {
			await r.close();
			await m.close();
		}
	});
}
for (const mode of ["absent", "untrusted", "damaged"]) {
	test("primary capacity configuration: " + mode, async () => {
		const m = await runtimeFixture({
			primaryCapacity: () => {
				if (mode === "damaged") throw Error("invalid configuration");
				return mode === "untrusted" ? { hardInputTokens: 9000 } : undefined;
			},
		});
		try {
			const root = m.runtime.root();
			const target = m.runtime.view().conversations[0]!;
			const receipt = await root.connect("p", ["input.submit"]).submit({ key: "one", text: "hello" });
			await m.runtime.waitForIdle();
			const proof = await m.runtime.primaryWork(target, { receiptId: receipt.id }, allow);
			assert.equal(m.f.requests.length, mode === "absent" ? 1 : 0);
			assert.equal(root.view().phase, "ready");
			if (mode === "damaged") {
				assert.equal(proof?.attempts[0]!.model, "local-model");
				assert.equal(proof?.attempts[0]!.api, "openai-completions");
				assert.equal(proof?.attempts[0]!.reason, "unavailable");
				assert.equal(proof?.eligibility.reason, "unavailable");
			}
			assert.equal(proof?.attempts[0]!.status, mode === "absent" ? "response" : "local-refusal");
		} finally {
			await m.close();
		}
	});
}

test("primary: two tool steps and a steer survive the pause; revoke after admission, preserve original receipts", async () => {
	const started = deferred(),
		release = deferred(),
		resolving = deferred(),
		send = deferred();
	let paused = true,
		effects = 0,
		valid = true;
	const m = await runtimeFixture(
		{
			primaryCapacity: () => ({ encoding: "o200k_base", hardInputTokens: paused ? 1400 : 10000 }),
			resolveApiKey: async () => {
				if (!paused && valid) {
					resolving.resolve();
					await send.promise;
				}
				return "fixture";
			},
			tools: [
				{
					name: "stamp",
					description: "stamp",
					parameters: { type: "object", properties: {} },
					replay: "unsafe",
					async execute() {
						if (!effects++) {
							started.resolve();
							await release.promise;
							return "result1";
						}
						return stamp;
					},
				},
			],
		},
		undefined,
		(_p, n) => (n <= 2 ? { tool: "stamp" } : { text: "OK" }),
	);
	try {
		const cat = m.runtime.catalog({ namespace: "steer", maxPending: 4 });
		const [member, other] = await cat.enroll(
			[
				{ key: "first", data: { phase: "active" } },
				{ key: "other", data: { phase: "active" } },
			],
			allow,
		);
		const target = member!.ref;
		const spec = {
			principal: "sender",
			target,
			source: null,
			text: "GO",
			mode: "prompt" as const,
			requestId: "input",
		};
		const first = await cat.deliver(spec, allow);
		await started.promise;
		const correction = await cat.deliver(
			{ ...spec, text: "CHANGE", mode: "steer", requestId: "correction" },
			allow,
		);
		release.resolve();
		await m.runtime.waitForIdle();
		const work = await m.runtime.primaryWork(target, { receiptId: first.id }, allow);
		assert.equal(work?.eligibility.status, "continue");
		assert.equal(effects, 2);
		assert.equal(work!.toolGroups.length, 2);
		assert.deepEqual(
			work!.inputs.map((i) => i.receiptId),
			[first.id, correction.id],
		);
		assert.deepEqual(await m.runtime.primaryWork(target, { receiptId: correction.id }, allow), work);
		assert.equal(await m.runtime.primaryWork(other!.ref, { workId: work!.workId }, allow), null);
		let calls = 0;
		await assert.rejects(
			m.runtime.primaryWork(target, {}, () => {
				if (calls++) throw Error("revoked");
			}),
		);
		await assert.rejects(m.runtime.primaryWork(target, {}, async () => {}));
		paused = false;
		const { workId, revision } = (await m.runtime.primaryWork(target, {}, allow))!;
		assert.notEqual(revision, work!.revision);
		await assert.rejects(
			m.runtime.continuePrimary(
				target,
				{ workId, revision: work!.revision, continuationId: "stale-settings", principal: "sender" },
				allow,
			),
		);
		const action = { workId, revision, continuationId: "continue1", principal: "sender" };
		await m.runtime.continuePrimary(target, action, () => {
			if (!valid) throw Error("revoked");
		});
		await resolving.promise;
		valid = false;
		send.resolve();
		await m.runtime.waitForIdle();
		const denied = await m.runtime.primaryWork(target, { continuationId: "continue1" }, allow);
		assert.equal(denied?.continuations[0]!.status, "unanswered");
		assert.equal(denied?.attempts.at(-1)?.status, "local-refusal");
		assert.equal(m.f.requests.length, 2);
		assert.equal(denied?.eligibility.status, "continue");
		await assert.rejects(m.runtime.continuePrimary(target, { ...action, continuationId: "stale" }, allow));
		await assert.rejects(m.runtime.continuePrimary(target, { ...action, principal: "other" }, allow));
		assert.equal((await m.runtime.continuePrimary(target, action, allow)).revision, denied!.revision);
		await m.runtime.continuePrimary(
			target,
			{ ...action, continuationId: "continue2", revision: denied!.revision },
			allow,
		);
		await m.runtime.waitForIdle();
		assert.equal(effects, 2);
		assert.equal(m.f.requests.length, 3);
		const last = m.f.requests.at(-1)!.messages;
		assert.deepEqual(
			last.filter((m) => m.role === "user").map((m) => m.content),
			["GO", "CHANGE"],
		);
		assert.deepEqual(
			last.filter((m) => m.role === "tool").map((m) => m.content),
			["result1", stamp],
		);
		assert.equal((await cat.lookupRequest(spec, allow))?.reason, "blocked");
	} finally {
		release.resolve();
		send.resolve();
		await m.close();
	}
});

for (const mode of ["cut", "switch", "switch-back", "switch-rejected", "missing-adoption"]) {
	test("primary: confirmed provider input refusal + " + mode, async () => {
		let offline = false;
		const m = await runtimeFixture(
			{
				profiles: [{ id: "other", model: "next" }],
				primaryCapacity: () => ({ encoding: "o200k_base" }),
				resolveApiKey: async () => {
					if (offline) throw Error("offline");
					return "fixture";
				},
			},
			undefined,
			(p, n) =>
				mode === "switch-rejected" && n === 3
					? overflow(5000, p.max_tokens!, 6000)
					: n === 2
						? {
								error: 400,
								detail: {
									code: "context_length_exceeded",
									type: "invalid_request_error",
									message: "Input length (5800) exceeds model's maximum context length (4800)",
								},
							}
						: { text: "ok" },
		);
		try {
			const cat = m.runtime.catalog({ namespace: "input-limit", maxPending: 3 });
			const [member] = await cat.enroll([{ key: "worker", data: { phase: "active" } }], allow);
			let target = member!.ref;
			let authorized = 0;
			const host = await m.runtime.conversation(target);
			const client = host.connect("owner", ["real_context.write", "context_artifacts.write"]);
			const install = () => {
				client.activateStrategy({ id: "context", hooks: ["real_context.write", "context_artifacts.write"] });
				return client.bindStrategy("context").installProjector(async (frame, _, preview) => {
					const plan = { status: "apply" as const, basis: frame.basis };
					const base = await preview!(plan);
					if (!base.cutTarget) return plan;
					authorized++;
					const entries = frame.projection.filter((e) =>
						e.messages.some((m) => m.role === "user" || m.role === "assistant"),
					);
					const selected = entries.slice(0, 2).map((e) => e.sourceEntryId);
					assert.ok(!selected.some((id) => base.protectedEntryIds.includes(id)));
					const cut = { ...plan, replacements: [{ sourceEntryIds: selected, summary: "reference" }] };
					const result = await preview!(cut);
					assert.ok(result.inputTokens! <= base.cutTarget);
					return {
						...cut,
						fingerprint: result.fingerprint,
						...(mode !== "missing-adoption"
							? { adoption: { transactionId: "authorized", records: [{ selected }] } }
							: {}),
					};
				});
			};
			const unplug = install();
			const submit = { principal: "actor", mode: "prompt" as const, target, source: null };
			await cat.deliver({ ...submit, text: stamp, requestId: "past" }, allow);
			await m.runtime.waitForIdle();
			const r = await cat.deliver({ ...submit, text: "task", requestId: "work" }, allow);
			await m.runtime.waitForIdle();
			const stop = await m.runtime.primaryWork(target, { receiptId: r.id }, allow);
			assert.equal(stop?.eligibility.status, "cut");
			const action = {
				principal: "actor",
				continuationId: "cont",
				workId: stop!.workId,
				revision: stop!.revision,
			};
			await assert.rejects(m.runtime.continuePrimary(target, action, allow));
			if (mode.startsWith("switch")) {
				unplug();
				offline = mode === "switch-back";
				target = (await cat.configureAgent(target, { model: "next" }, allow)).ref;
				await assert.rejects(m.runtime.primaryWork(submit.target, {}, allow));
				const route = await m.runtime.primaryWork(target, { workId: stop!.workId }, allow);
				assert.equal(route?.eligibility.reason, "route-changed");
				await assert.rejects(m.runtime.continuePrimary(target, action, allow));
				await m.runtime.continuePrimary(target, { ...action, revision: route!.revision }, allow);
				if (mode !== "switch") {
					await m.runtime.waitForIdle();
					assert.equal(m.f.requests.length, offline ? 2 : 3);
					if (!offline) {
						const second = await m.runtime.primaryWork(target, { workId: action.workId }, allow);
						assert.equal(second?.attempts.at(-1)?.reason, "joint-limit");
						assert.equal(second?.eligibility.status, "denied");
					}
					offline = false;
					target = (await cat.configureAgent(target, { model: "local-model" }, allow)).ref;
					install();
					const back = await m.runtime.primaryWork(target, { workId: stop!.workId }, allow);
					assert.equal(back?.eligibility.status, "cut");
					await m.runtime.continuePrimary(
						target,
						{ ...action, revision: back!.revision, continuationId: "back", cut: true },
						allow,
					);
				}
			} else await m.runtime.continuePrimary(target, { ...action, cut: true }, allow);
			await m.runtime.waitForIdle();
			const after = await m.runtime.primaryWork(target, { continuationId: "cont" }, allow);
			assert.equal(authorized, mode === "switch" ? 0 : 1);
			assert.equal(m.f.requests.length, mode === "missing-adoption" ? 2 : mode === "switch-rejected" ? 4 : 3);
			assert.equal(
				after!.attempts.at(-1)?.adoptionId,
				authorized && mode !== "missing-adoption" ? "authorized" : null,
			);
			assert.equal(after!.continuations.at(-1)?.cut, mode !== "switch");
			if (mode === "missing-adoption") assert.equal(after?.eligibility.status, "cut");
			else {
				assert.equal(after?.eligibility.reason, "settled");
				assert.equal(m.f.requests.at(-1)!.model, mode === "switch" ? "next" : "local-model");
				assert.equal(
					m.f.requests.at(-1)!.messages.some((v) => v.content === stamp),
					mode === "switch",
				);
			}
		} finally {
			await m.close();
		}
	});
}

test("primary: lazy historical frame can be opened before any model catalog or execution preparation", async () => {
	let preparations = 0;
	const m = await runtimeFixture({
		observation: "lazy",
		prepareModels: async () => {
			preparations++;
			return "ready";
		},
	});
	let next: Awaited<ReturnType<typeof createRuntime>> | undefined;
	try {
		const target = m.runtime.view().conversations[0]!;
		const c = m.runtime.root().connect("owner", ["input.submit"]);
		await c.submit({ key: "one", text: "FIXED-INPUT" });
		await m.runtime.waitForIdle();
		const reopenSessionFile = m.runtime.view().sessionFile;
		await m.runtime.close();
		next = await createRuntime({ ...m.config, reopenSessionFile });
		preparations = 0;
		const cold = next.root().connect("owner", ["real_context.write", "context_artifacts.write"]);
		cold.activateStrategy({ id: "read", hooks: ["real_context.write", "context_artifacts.write"] });
		const b = cold.bindStrategy("read");
		assert.equal(next.root().view().historyLoaded, false);
		const proof = await next.primaryWork(target, {}, allow);
		assert.equal(proof?.attempts.at(-1)?.status, "response");
		assert.equal(next.root().view().historyLoaded, false);
		await assert.rejects(
			next.prepareHistory(target, () => {
				throw Error("denied");
			}),
		);
		assert.equal(next.root().view().historyLoaded, false);
		await next.prepareHistory(target, allow);
		assert.ok(JSON.stringify(b.readFrame().projection).includes("FIXED-INPUT"));
		assert.equal(preparations, 0);
		assert.equal(m.f.requests.length, 1);
	} finally {
		await next?.close();
		await m.close();
	}
});

test("primary: stale preview fingerprint and untrusted adjustment cannot commit or dispatch", async () => {
	const m = await runtimeFixture({ primaryCapacity: () => ({ encoding: "o200k_base" }) });
	try {
		const target = m.runtime.view().conversations[0]!;
		const client = m.runtime
			.root()
			.connect("owner", ["input.submit", "real_context.write", "context_artifacts.write"]);
		client.activateStrategy({ id: "strategy", hooks: ["real_context.write", "context_artifacts.write"] });
		const binding = client.bindStrategy("strategy");
		let late: (() => Promise<unknown>) | undefined;
		binding.installProjector(async (frame, _, preview) => {
			const plan = { status: "apply" as const, basis: frame.basis };
			late = () => preview!(plan);
			const proof = await preview!(plan);
			const input = frame.projection.find((e) => e.messages.some((m) => m.role === "user"))!;
			return {
				...plan,
				patches: [{ sourceEntryId: input.sourceEntryId, messageIndex: 0, content: "not previewed" }],
				fingerprint: proof.fingerprint,
				adoption: { transactionId: "forged", records: [{ forged: true }] },
			};
		});
		await client.submit({ key: "original", text: "ORIGINAL" });
		await m.runtime.waitForIdle();
		await assert.rejects(late!());
		const proof = await m.runtime.primaryWork(target, {}, allow);
		assert.equal(proof!.attempts[0]!.status, "local-refusal");
		assert.equal(proof!.attempts[0]!.reason, "projection");
		assert.equal(proof!.attempts[0]!.adoptionId, null);
		assert.equal(binding.readFrame().artifacts.version, 0);
		assert.equal(m.f.requests.length, 0);
	} finally {
		await m.close();
	}
});

test("primary: authority lost while previewing a candidate only blocks this request", async () => {
	let permitted = true;
	const m = await runtimeFixture({
		primaryCapacity: () => ({ encoding: "o200k_base", hardInputTokens: 1800 }),
		contextSources: [
			{
				id: "source",
				version: 1,
				profiles: ["default"],
				render: () => ({
					text: "mounted",
					check: () => {
						if (!permitted) throw Error("revoked");
					},
				}),
			},
		],
	});
	try {
		const target = m.runtime.view().conversations[0]!;
		const owner = m.runtime.root().connect("owner", ["real_context.write", "input.submit"]);
		owner.activateStrategy({ id: "project", hooks: ["real_context.write"] });
		owner.bindStrategy("project").installProjector(async (frame, _, preview) => {
			const plan = { status: "apply" as const, basis: frame.basis };
			const check = preview!(plan);
			permitted = false;
			await check;
			return plan;
		});
		await owner.submit({ key: "before-revoke", text: "ORIGINAL" });
		await m.runtime.waitForIdle();
		assert.equal(m.f.requests.length, 0);
		assert.equal(m.runtime.view().budget.primaryAttempts, 0);
		assert.equal(m.runtime.root().view().phase, "ready");
		const proof = await m.runtime.primaryWork(target, {}, allow);
		assert.equal(proof?.attempts.at(-1)?.status, "local-refusal");
		assert.equal(proof?.eligibility.status, "continue");
	} finally {
		await m.close();
	}
});

const allow = () => {};
const stamp = "unrepeatable:" + "green ".repeat(4000);

test("primary: exact candidate re-encoding, commit on matching wire, no admission for previews", async () => {
	let effects = 0;
	const seen: ProjectionPreview[] = [];
	const m = await runtimeFixture(
		{
			primaryCapacity: () => ({ hardInputTokens: 1800, encoding: "o200k_base" }),
			tools: [
				{
					name: "stamp",
					description: "stamp",
					parameters: { type: "object", properties: {} },
					async execute() {
						effects++;
						return stamp;
					},
				},
			],
			contextSources: [
				{
					id: "mounted",
					version: 1,
					profiles: ["default"],
					render: () => ({ text: "from-source", check: allow }),
				},
			],
		},
		undefined,
		(_p, n) => (n === 1 ? { tool: "stamp" } : { text: "ok" }),
	);
	try {
		const target = m.runtime.view().conversations[0]!;
		const host = await m.runtime.conversation(target);
		const owner = host.connect("owner", ["real_context.write", "context_artifacts.write", "input.submit"]);
		owner.activateStrategy({ id: "guard", hooks: ["real_context.write", "context_artifacts.write"] });
		const b = owner.bindStrategy("guard");
		b.installProjector(async (frame, _signal, preview) => {
			const plan = { status: "apply" as const, basis: frame.basis };
			if (!preview) return plan;
			const base = await preview(plan);
			seen.push(base);
			assert.deepEqual(base, await preview(plan));
			if (!effects || frame.artifacts.version) return { ...plan, fingerprint: base.fingerprint };
			const row = frame.projection.find((e) => e.messages.some((m) => m.role === "toolResult"))!;
			const candidate = {
				...plan,
				patches: [
					{ sourceEntryId: row.sourceEntryId, messageIndex: 0, content: [{ type: "text", text: "kept" }] },
				],
			};
			const next = await preview(candidate);
			seen.push(next);
			assert.equal(m.f.requests.length, 1);
			assert.equal(m.runtime.view().budget.primaryAttempts, 1);
			return {
				...candidate,
				fingerprint: next.fingerprint,
				adoption: { transactionId: "checked", records: [{ adopted: true }] },
			};
		});
		await owner.submit({ key: "first", text: "hello" });
		await m.runtime.waitForIdle();
		assert.equal(effects, 1);
		assert.equal(seen.length, 3);
		assert.ok(seen.every((p) => p.managed && p.trusted && p.protocolComplete && p.hardInputTokens === 1800));
		assert.ok(seen[1]!.lowerBound! > 1800 && seen[2]!.inputTokens! < 1800);
		assert.notEqual(seen[1]!.fingerprint, seen[2]!.fingerprint);
		assert.equal(seen[1]!.lowerBound, seen[1]!.inputTokens);
		assert.equal(m.f.requests.length, 2);
		assert.equal(m.f.requests[1]!.messages.find((e) => e.role === "tool")?.content, "kept");
		assert.ok(JSON.stringify(m.f.requests[1]).includes("from-source"));
		assert.equal(b.readFrame().artifacts.version, 1);
	} finally {
		await m.close();
	}
});

test("primary: losing the catalog after a tool preserves the result and allows continuation after repair", async () => {
	let ready = true,
		effects = 0,
		preparations = 0;
	const m = await runtimeFixture(
		{
			prepareModels: async () => {
				preparations++;
				return ready ? "ready" : "unavailable";
			},
			modelCatalogReadiness: () => (ready ? "ready" : "unavailable"),
			tools: [
				{
					name: "stamp",
					description: "stamp",
					parameters: { type: "object", properties: {} },
					async execute() {
						effects++;
						ready = false;
						return "ORIGINAL-TOOL-RESULT";
					},
				},
			],
		},
		undefined,
		(_, n) => (n === 1 ? { tool: "stamp" } : { text: "OK" }),
	);
	try {
		const target = m.runtime.view().conversations[0]!;
		const original = await m.runtime
			.root()
			.connect("p", ["input.submit"])
			.submit({ key: "first", text: "GO" });
		await m.runtime.waitForIdle();
		const baseline = preparations;
		const paused = await m.runtime.primaryWork(target, { receiptId: original.id }, allow);
		assert.equal(paused?.attempts[1]?.status, "local-refusal");
		assert.equal(paused?.attempts[1]?.reserved, false);
		assert.equal(paused?.toolGroups[0]?.complete, true);
		assert.equal(paused?.toolGroups[0]?.resultEntryIds.length, 1);
		assert.equal(paused?.eligibility.reason, "unavailable");
		ready = true;
		const recovered = await m.runtime.primaryWork(target, { workId: paused!.workId }, allow);
		assert.equal(recovered?.eligibility.status, "continue");
		assert.equal(preparations, baseline);
		assert.equal(m.f.requests.length, 1);
		await m.runtime.continuePrimary(
			target,
			{ workId: paused!.workId, revision: recovered!.revision, principal: "p", continuationId: "repair" },
			allow,
		);
		await m.runtime.waitForIdle();
		assert.equal(m.f.requests.length, 2);
		assert.equal(effects, 1);
		assert.equal(
			m.f.requests[1]!.messages.find((row) => row.role === "tool")?.content,
			"ORIGINAL-TOOL-RESULT",
		);
	} finally {
		await m.close();
	}
});

test("primary: hard input limit, read-only reopen, single continuation with no repeated tool", async () => {
	let effects = 0,
		limit = 1800;
	const m = await runtimeFixture(
		{
			primaryCapacity: () => ({ hardInputTokens: limit, encoding: "o200k_base" }),
			tools: [
				{
					name: "stamp",
					description: "stamp",
					parameters: { type: "object", properties: {} },
					async execute() {
						effects++;
						return stamp;
					},
				},
			],
		},
		undefined,
		(p, n) =>
			n === 1
				? { tool: "stamp" }
				: { text: p.messages.some((r) => r.content === stamp) ? "original" : "wrong" },
	);
	let reopened: Awaited<ReturnType<typeof createRuntime>> | undefined;
	try {
		const cat = m.runtime.catalog({ namespace: "primary", maxPending: 4 });
		const [member] = await cat.enroll([{ key: "worker", data: { phase: "active" } }], allow);
		const ref = member!.ref,
			spec = {
				requestId: "run",
				principal: "operator",
				source: null,
				target: ref,
				text: "hello",
				mode: "prompt" as const,
			};
		const sent = await cat.deliver(spec, allow);
		await m.runtime.waitForIdle();
		assert.equal(m.f.requests.length, 1);
		const work = await m.runtime.primaryWork(ref, { receiptId: sent.id }, allow);
		assert.equal(work?.eligibility.status, "continue");
		assert.equal(work!.attempts[1]!.status, "local-refusal");
		assert.equal(work!.attempts[1]!.reason, "capacity");
		assert.equal(work!.attempts[1]!.reserved, false);
		const file = m.runtime.view().sessionFile;
		await m.runtime.close();
		limit = work!.attempts[1]!.inputTokens!;
		reopened = await createRuntime({ ...m.config, reopenSessionFile: file });
		const r = reopened;
		await r.conversation(ref);
		const current = await r.primaryWork(ref, {}, allow);
		assert.equal(current!.workId, work!.workId);
		assert.equal(m.f.requests.length, 1);
		const attempts = await Promise.allSettled(
			["a", "b"].map((continuationId) =>
				r.continuePrimary(
					ref,
					{ workId: current!.workId, revision: current!.revision, continuationId, principal: "operator" },
					allow,
				),
			),
		);
		assert.equal(attempts.filter((x) => x.status === "fulfilled").length, 1);
		await r.waitForIdle();
		const after = await r.primaryWork(ref, { workId: work!.workId }, allow);
		assert.deepEqual(
			after!.attempts.map((a) => a.status),
			["response", "local-refusal", "response"],
		);
		assert.equal(after!.continuations[0]!.status, "done");
		assert.equal(after!.inputs.length, 1);
		assert.equal(after!.toolGroups.length, 1);
		assert.equal(m.f.requests.length, 2);
		assert.equal(effects, 1);
		assert.equal(m.f.requests[1]!.messages.filter((row) => row.role === "user").length, 1);
		assert.equal(m.f.requests[1]!.messages.find((row) => row.role === "tool")?.content, stamp);
		assert.equal(
			(await r.catalog({ namespace: "primary", maxPending: 4 }).lookupRequest(spec, allow))?.reason,
			"blocked",
		);
	} finally {
		await reopened?.close();
		await m.close();
	}
});
