import { test } from "node:test";
import assert from "node:assert/strict";
import { createModelReference } from "../src/model-reference.ts";

const catalog = {
	upstream: {
		sample: {
			id: "sample",
			provider: "upstream",
			api: "openai-responses",
			name: "Sample",
			reasoning: true,
			input: ["text"],
			contextWindow: 200000,
			maxTokens: 32000,
			cost: { input: 2, output: 8, tiers: [{ contextWindow: 100000, input: 4, output: 12 }] },
			baseUrl: "https://private.invalid",
			headers: { authorization: "PRIVATE" },
			thinkingLevelMap: { high: "custom-high" },
		},
	},
};
test("Model references: fixed compatible request, public projection, cached search and revision binding", async () => {
	let calls = 0;
	const service = createModelReference({
		piVersion: "1.7.0",
		fetcher: async (url, options) => {
			calls++;
			assert.equal(String(url), "https://pi.dev/api/models?pi-version=1.7.0");
			assert.equal(options?.credentials, "omit");
			assert.equal(options?.redirect, "error");
			return Response.json(catalog, { headers: { "x-pi-model-catalog-minimum-version": "1.5.3" } });
		},
	});
	try {
		const page = await service.read({ query: "sample" }, () => {});
		assert.equal(page.status, "ready");
		assert.equal(page.models.length, 1);
		assert.deepEqual(page.models[0]!.fields.thinkingLevelMap, { high: "custom-high" });
		assert.doesNotMatch(JSON.stringify(page), /PRIVATE|baseUrl|headers|private.invalid/);
		const again = await service.read({ provider: "upstream", revision: page.revision }, () => {});
		assert.equal(calls, 1);
		assert.equal(again.revision, page.revision);
		await assert.rejects(
			service.read({ revision: "different" }, () => {}),
			{ code: "CONFLICT" },
		);
	} finally {
		service.close();
	}
});
test("Model references: publication rechecks authorization after network wait", async () => {
	let allowed = true;
	const service = createModelReference({
		piVersion: "1.7.0",
		fetcher: async () => {
			allowed = false;
			return Response.json(catalog);
		},
	});
	await assert.rejects(
		service.read({}, () => {
			if (!allowed) throw Error("revoked");
		}),
		/revoked/,
	);
	service.close();
});
test("Model references: failed refresh retains labelled snapshot, incompatible minimum never publishes", async () => {
	let fail = false;
	const service = createModelReference({
		piVersion: "1.7.0",
		fetcher: async () => {
			if (fail) throw Error("network");
			return Response.json(catalog);
		},
	});
	const first = await service.read({}, () => {});
	fail = true;
	const cached = await service.read({ refresh: true }, () => {});
	assert.equal(cached.status, "stale");
	assert.equal(cached.revision, first.revision);
	service.close();
	const newer = createModelReference({
		piVersion: "1.7.0",
		fetcher: async () =>
			Response.json(catalog, { headers: { "x-pi-model-catalog-minimum-version": "9.0.0" } }),
	});
	assert.equal((await newer.read({}, () => {})).status, "unavailable");
	newer.close();
});
test("Model references: failed initial fetch is throttled until explicit retry", async () => {
	let calls = 0;
	const service = createModelReference({
		piVersion: "1.7.0",
		fetcher: async () => {
			calls++;
			throw Error("offline");
		},
	});
	assert.equal((await service.read({}, () => {})).status, "unavailable");
	await service.read({ query: "first" }, () => {});
	await service.read({ query: "second" }, () => {});
	assert.equal(calls, 1);
	await service.read({ refresh: true }, () => {});
	assert.equal(calls, 2);
	service.close();
});
test("Model references: abort, oversized replies and malformed rows are bounded", async () => {
	for (const response of [
		() => new Response("{}", { headers: { "content-length": "9000000" } }),
		() => Response.json({ upstream: { sample: { ...catalog.upstream.sample, contextWindow: -1 } } }),
		() =>
			Response.json({
				upstream: { sample: { ...catalog.upstream.sample, compat: { headers: { token: "PRIVATE" } } } },
			}),
	]) {
		const service = createModelReference({ piVersion: "1.7.0", fetcher: async () => response() });
		assert.equal((await service.read({}, () => {})).status, "unavailable");
		service.close();
	}
	const service = createModelReference({ piVersion: "1.7.0", fetcher: async () => Response.json(catalog) });
	const controller = new AbortController();
	controller.abort();
	await assert.rejects(service.read({}, () => {}, controller.signal));
	service.close();
});
