import { test } from "node:test";
import assert from "node:assert/strict";
import { createModels, createProvider, type Model } from "@earendil-works/pi-ai";
import * as api from "@earendil-works/pi-ai/api/openai-completions";
import { fixture } from "./fixture.ts";
import { candidate, configuredJobs } from "./configured-auxiliary.ts";

for (const mode of ["infer", "converse"] as const)
	test(`configured ${mode} binds the original route before asynchronous work`, async (t) => {
		const a = await fixture({}, (p) => (p.model === "reasoner" ? candidate : { text: "MAIN" }));
		const b = await fixture({}, () => candidate);
		t.after(() => a.close());
		t.after(() => b.close());
		let registry = createModels(),
			revision = "1",
			ready = true;
		let duringPrepare: (() => void) | undefined,
			duringAuth: (() => void) | undefined,
			redirect = false;
		const model: Model<"openai-completions"> = {
			id: "reasoner",
			provider: "alpha",
			name: "Alpha",
			api: "openai-completions",
			baseUrl: a.endpoint,
			input: ["text"],
			contextWindow: 16000,
			maxTokens: 512,
			reasoning: false,
			cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
			compat: { maxTokensField: "max_tokens" },
		};
		function provider() {
			return createProvider({
				id: "alpha",
				api: { "openai-completions": api },
				models: [model],
				auth: {
					apiKey: {
						name: "A",
						async resolve() {
							await Promise.resolve();
							duringAuth?.();
							return { auth: { apiKey: "LOCAL-A", baseUrl: redirect ? b.endpoint : a.endpoint } };
						},
					},
				},
			});
		}
		const original = provider();
		const initial = registry;
		const swap = () => {
			registry = createModels();
			registry.setProvider(original);
		};
		initial.setProvider(original);
		const jobs = await configuredJobs(a, () => registry, {
			configuredInferenceRevision: () => revision,
			prepareModels: async () => {
				await Promise.resolve();
				duringPrepare?.();
				return "ready";
			},
			modelCatalogReadiness: () => (ready ? "ready" : "unavailable"),
		});
		t.after(jobs.close);
		const cases = {
			"different registry sharing provider": swap,
			"different provider sharing model": () => registry.setProvider(provider()),
			"same key, mutated endpoint": () => {
				model.baseUrl = b.endpoint;
			},
			"changed nested wire format": () => {
				model.compat!.maxTokensField = "max_completion_tokens";
			},
			"credential generation only": () => {
				revision = "2";
			},
			"catalog unavailable": () => {
				ready = false;
			},
			"resolved request redirected": () => {
				redirect = true;
			},
			"registry change during preparation": swap,
		};
		for (const [label, change] of Object.entries(cases))
			await t.test(label, async () => {
				let changed = false;
				const once = () => {
					if (!changed) {
						changed = true;
						change();
					}
				};
				if (label === "registry change during preparation") duringPrepare = once;
				else duringAuth = once;
				const count = a.requests.length + b.requests.length;
				try {
					const result = await jobs.run(mode);
					assert.ok(changed);
					assert.equal(
						a.requests.length + b.requests.length - count,
						0,
						"neither endpoint receives the old attempt",
					);
					assert.equal(result.status, "failed");
					assert.ok(result.attemptId);
				} finally {
					duringPrepare = duringAuth = undefined;
					model.baseUrl = a.endpoint;
					model.compat!.maxTokensField = "max_tokens";
					ready = true;
					redirect = false;
					registry = initial;
					registry.setProvider(original);
				}
			});
		await t.test("source changed between durable plan and request", async () => {
			const count = a.requests.length;
			let changed = false;
			const result = await jobs.run(mode, "alpha/reasoner", () => {
				revision = "3";
				changed = true;
			});
			assert.ok(changed);
			assert.equal(a.requests.length, count);
			assert.equal(result.status, "failed");
			assert.ok(result.attemptId);
			assert.equal(jobs.pending().length, 0, "a known local rejection is not a recoverable plan");
		});
		const count = a.requests.length;
		assert.equal((await jobs.run(mode)).status, "completed");
		assert.equal(a.requests.length - count, 1);
	});
