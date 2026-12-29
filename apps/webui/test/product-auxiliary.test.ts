import { test } from "node:test";
import { AsyncResource } from "node:async_hooks";
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createProvider } from "@earendil-works/pi-ai";
import * as api from "@earendil-works/pi-ai/api/openai-completions";
import { ModelRuntime } from "@earendil-works/pi-coding-agent";
import { candidate, configuredJobs } from "../../../packages/agent/test/configured-auxiliary.ts";
import { createLocalProduct } from "../dist/product-runtime.js";
import { isolated, configuration } from "./product-model-fixture.ts";

for (const overlay of [false, true])
	test(`product auxiliary reads unchanged ${overlay ? "native model with same URL override" : "models.json model"}`, async (t) => {
		const { f, agentDir } = await isolated((p) => (p.model === "reasoner" ? candidate : { text: "MAIN" }));
		t.after(() => f.close());
		await configuration(agentDir, f.endpoint);
		if (overlay)
			await writeFile(
				join(agentDir, "models.json"),
				JSON.stringify({ providers: { alpha: { baseUrl: f.endpoint } } }),
			);
		const { modelConfiguration, runtime } = await createLocalProduct({
			cwd: f.cwd,
			dataDir: f.dataDir,
			agentDir,
		});
		t.after(() => modelConfiguration!.close());
		const source = runtime.inference!.configured!.models;
		assert.equal(typeof source, "function");
		const registry = typeof source === "function" ? source() : source;
		assert.ok(registry instanceof ModelRuntime);
		let duringAuth: (() => Promise<void>) | undefined;
		const native = (id: string) =>
			registry.registerNativeProvider(
				createProvider({
					id,
					name: "Alpha",
					baseUrl: f.endpoint,
					auth: {
						apiKey: {
							name: "Local",
							async resolve() {
								const run = duringAuth;
								duringAuth = undefined;
								await run?.();
								return { auth: { apiKey: "LOCAL-OVERLAY" } };
							},
						},
					},
					api: { "openai-completions": api },
					models: [
						{
							provider: id,
							id: "reasoner",
							name: "Alpha Reasoner",
							api: "openai-completions",
							baseUrl: f.endpoint,
							input: ["text"],
							contextWindow: 16000,
							maxTokens: 512,
							reasoning: false,
							cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
						},
					],
				}),
			);
		if (overlay) native("alpha");
		else native("gamma");
		const jobs = await configuredJobs(f, source, {
			prepareModels: runtime.prepareModels,
			modelCatalogReadiness: runtime.modelCatalogReadiness,
			configuredInferenceRevision: runtime.configuredInferenceRevision,
		});
		t.after(jobs.close);
		for (const mode of ["infer", "converse"] as const)
			await t.test(mode, async () => {
				const before = f.requests.length;
				const result = await jobs.run(mode);
				assert.equal(f.requests.length - before, 1, "one HTTP request from this auxiliary call");
				assert.equal(f.requests.at(-1)?.model, "reasoner");
				assert.equal(result.status, "completed", result.reason ?? "complete candidate required");
				assert.equal(result.toolCall?.arguments.text, "COMPLETE");
			});
		if (overlay) return;
		// A non-overlaid native provider retains its object and model across a real logout or refresh.
		const control = modelConfiguration!.bind({
			id: "owner",
			check: () => {},
			signal: new AbortController().signal,
		});
		await t.test(
			"admission covers catalog lookup; fresh operations and independent resources stay usable",
			async () => {
				const capture = modelConfiguration!.captureInference!;
				const signal = new AbortController().signal;
				const before = f.requests.length;
				const old = capture();
				let resource: AsyncResource | undefined;
				await old(signal, async () => {
					resource = new AsyncResource("long-lived-service");
					await control.refresh();
					assert.equal((await jobs.run("converse")).status, "failed");
					assert.equal(f.requests.length, before);
					await capture()(signal, async () => {
						await control.auth.logout("gamma");
						assert.equal((await jobs.run("infer")).status, "completed");
					});
					assert.equal((await jobs.run("infer")).status, "failed");
					assert.equal(f.requests.length, before + 1);
				});
				assert.equal((await resource!.runInAsyncScope(() => jobs.run("converse"))).status, "completed");
				resource!.emitDestroy();
				assert.equal(f.requests.length, before + 2);
			},
		);
		for (const mode of ["infer", "converse"] as const)
			for (const change of ["logout", "refresh", "catalog"] as const)
				await t.test(mode + " rejects " + change, async () => {
					const before = f.requests.length;
					let changed = false;
					duringAuth = async () => {
						if (change === "logout") await control.auth.logout("gamma");
						else if (change === "catalog")
							await modelConfiguration!.refreshCatalog!({ providers: ["gamma"], allowNetwork: false });
						else await control.refresh();
						changed = true;
					};
					const result = await jobs.run(mode, "gamma/reasoner");
					assert.ok(changed);
					assert.equal(f.requests.length, before);
					assert.notEqual(result.status, "completed");
					assert.equal((await jobs.run(mode, "gamma/reasoner")).status, "completed");
					assert.equal(f.requests.length - before, 1);
				});
	});
