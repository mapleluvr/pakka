import assert from "node:assert/strict";
import test from "node:test";
import { deferred } from "./fixture.ts";
import { runtimeFixture } from "./runtime-fixture.ts";
import { inferencePolicy } from "./strategy-fixture.ts";
import { createAgentFacet, type ContextFrame, type ProjectedEntryDTO } from "../src/index.ts";
import { ContextSlots } from "../src/internal/context-slots.ts";
import { applyProjection } from "../src/strategy-projection.ts";

const check = () => {};

test(
	"tool_search discloses refresh on the next request and only its current Conversation can refresh",
	{ timeout: 15000 },
	async () => {
		let n = 0;
		let refresh!: (scope: import("../src/index.ts").ToolInvocationScope) => Promise<string>;
		const m = await runtimeFixture(
			{
				contextSources: [
					{
						id: "files",
						profiles: ["default"],
						version: 1,
						refresh: "explicit",
						placement: "durable-prefix",
						render: () => ({ text: "slot-v" + ++n, check }),
					},
				],
				tools: [
					{
						name: "reload",
						description: "Reload workspace resources",
						deferred: true,
						parameters: { type: "object", properties: {} },
						execute: async (_args, _signal, scope) => refresh(scope),
					},
				],
			},
			undefined,
			(_request, i) => {
				if (i === 1) return { tool: "tool_search", args: { query: "workspace" } };
				return i === 2 ? { tool: "reload" } : { text: "done" };
			},
		);
		try {
			const ref = m.runtime.view().conversations[0]!;
			const foreign = await m.runtime.createConversation({ key: "other" });
			refresh = async (scope) => {
				await assert.rejects(m.runtime.refreshContextSources(ref, { check }));
				await assert.rejects(m.runtime.refreshContextSources(foreign, { check, scope }));
				const result = await m.runtime.refreshContextSources(ref, { check, scope, eager: true });
				return result.status;
			};
			await m.runtime.root().connect("operator", ["input.submit"]).submit({ key: "run", text: "RUN" });
			await m.runtime.waitForIdle();
			assert.equal(m.f.requests.length, 3);
			const [first, disclosed, refreshed] = m.f.requests;
			assert.match(JSON.stringify(first!.tools), /"tool_search"/);
			assert.doesNotMatch(JSON.stringify(first!.tools), /"reload"/);
			assert.match(JSON.stringify(disclosed!.tools), /"reload"/);
			for (const request of [first, disclosed]) assert.match(JSON.stringify(request!.messages), /slot-v1/);
			assert.match(JSON.stringify(refreshed!.messages), /refreshed/);
			assert.match(JSON.stringify(refreshed!.messages), /slot-v2/);
			assert.doesNotMatch(JSON.stringify(refreshed!.messages), /slot-v1/);
			assert.equal(n, 2);
		} finally {
			await m.close();
		}
	},
);
test("a later lazy refresh supersedes eager preparation even with selected Skills", async () => {
	let renders = 0;
	const m = await runtimeFixture({
		contextSources: [
			{
				id: "skills",
				profiles: ["default"],
				version: 1,
				refresh: "explicit",
				skillIds: async () => ["one"],
				render: () => ({ text: "version-" + ++renders, check }),
			},
		],
	});
	try {
		const ref = m.runtime.view().conversations[0]!;
		const pending = m.runtime.refreshContextSources(ref, { check, eager: true });
		await m.runtime.refreshContextSources(ref, { check });
		assert.equal((await pending).status, "failed");
		assert.equal(renders, 0);
	} finally {
		await m.close();
	}
});

test("cancelling a waiter leaves the fill intact and no Skills differs from all Skills", async () => {
	const slots = new ContextSlots();
	const release = deferred();
	let calls = 0;
	const sources = [
		{
			id: "files",
			profiles: ["default"],
			version: 1,
			refresh: "explicit" as const,
			async render({ skills }: { skills?: readonly string[] | null }) {
				calls++;
				await release.promise;
				return { text: skills ? "none" : "all", check };
			},
		},
	];
	const input = {
		target: { key: "root", sessionId: "s", conversationId: "c", incarnation: "i", profile: "default" },
		cwd: "workspace",
		signal: undefined,
	};
	const owner = slots.mount(sources, input, check);
	const waiter = new AbortController();
	const pending = slots.mount(sources, { ...input, signal: waiter.signal }, check);
	waiter.abort();
	await assert.rejects(pending, /aborted/);
	release.resolve();
	const original = await owner;
	assert.equal(original.tail["pakka.context.files"], "all");
	assert.equal(calls, 1);
	assert.equal(
		(await slots.mount(sources, { ...input, skills: [] }, check)).tail["pakka.context.files"],
		"none",
	);
	assert.equal(calls, 2);
	assert.throws(original.check);
});

test(
	"revocation during eager rendering prevents publication and the next request renders afresh",
	{ timeout: 10000 },
	async () => {
		const started = deferred(),
			release = deferred();
		let allow = true,
			renders = 0;
		const m = await runtimeFixture({
			contextSources: [
				{
					id: "scope",
					profiles: ["default"],
					version: 1,
					refresh: "explicit",
					async render() {
						const text = "render-" + ++renders;
						started.resolve();
						await release.promise;
						return { text, check };
					},
				},
			],
		});
		try {
			const ref = m.runtime.view().conversations[0]!;
			const attempt = m.runtime.refreshContextSources(ref, {
				eager: true,
				check() {
					if (!allow) throw Error("revoked");
				},
			});
			await started.promise;
			allow = false;
			release.resolve();
			assert.deepEqual(await attempt, { status: "failed", reason: "unavailable" });
			await m.runtime.root().connect("user", ["input.submit"]).submit({ key: "fresh", text: "NEW" });
			await m.runtime.waitForIdle();
			assert.equal(renders, 2);
			assert.match(JSON.stringify(m.f.requests[0]), /render-2/);
			assert.doesNotMatch(JSON.stringify(m.f.requests[0]), /render-1/);
		} finally {
			release.resolve();
			await m.close();
		}
	},
);

test("Pi baseline leads the projector; slot summaries precede projection and stay outside history", async () => {
	const m = await runtimeFixture({
		contextSources: [
			{
				id: "scope",
				version: 1,
				profiles: ["default"],
				placement: "durable-prefix",
				render: () => ({ text: "scope-𠮷", check }),
			},
		],
	});
	try {
		const owner = m.runtime.root().connect("owner", ["real_context.write", "input.submit"]);
		owner.activateStrategy({ id: "view", hooks: ["real_context.write"] });
		const frames: ContextFrame[] = [];
		owner.bindStrategy("view").installProjector((frame) => {
			frames.push(frame);
			return { status: "disabled", basis: frame.basis };
		});
		await owner.submit({ key: "one", text: "BASELINE" });
		await m.runtime.waitForIdle();
		const frame = frames[0]!;
		assert.equal(frame.projection.flatMap((e) => e.messages)[0]?.role, "system");
		assert.equal(frame.contextSlots![0]!.utf16Length, 8);
		assert.ok(Object.isFrozen(frame.contextSlots![0]));
		assert.doesNotMatch(JSON.stringify(frame.entries), /scope-𠮷/);
		assert.match(JSON.stringify(m.f.requests[0]!.messages[0]), /scope-𠮷/);
	} finally {
		await m.close();
	}
});

test("SourceJob and projector preserve a real facet system delta inside the same summary", async () => {
	const facet = createAgentFacet({
		id: "test-delta",
		version: "1.0.0",
		profiles: ["default"],
		instructions: "DELTA-ANCHOR",
		tools: [],
	});
	const m = await runtimeFixture((endpoint) => ({ ...inferencePolicy(endpoint), agentFacets: [facet] }));
	try {
		const host = m.runtime.root();
		const owner = host.connect("owner", ["input.submit", "real_context.write", "model.infer"]);
		const send = async (key: string) => {
			await owner.submit({ key, text: key });
			await host.waitForIdle();
		};
		await send("OLD-FIRST");
		facet.setEnabled(true);
		await send("OLD-SECOND");
		owner.activateStrategy({ id: "strategy", hooks: ["real_context.write"] });
		const binding = owner.bindStrategy("strategy");
		const frame = binding.readFrame();
		const rows = frame.projection.filter((e) => e.messages.length);
		assert.ok(rows.findIndex((e) => e.systemDelta) > 1);
		const targets = rows.filter((e) => !e.boundary).map((e) => e.sourceEntryId);
		assert.throws(() =>
			binding.createJob(frame.basis, {
				planId: "bad",
				targetEntryIds: rows.slice(1).map((e) => e.sourceEntryId),
				maxCalls: 1,
			}),
		);
		const job = binding.createJob(frame.basis, { planId: "cross", targetEntryIds: targets, maxCalls: 1 });
		binding.installProjector(({ basis }) => ({
			status: "apply",
			basis,
			replacements: [{ sourceEntryIds: targets, summary: "JOINED", jobScope: job.scope }],
		}));
		await send("CURRENT");
		const actual = JSON.stringify(m.f.requests[2]?.messages);
		assert.match(actual, /JOINED/);
		assert.match(actual, /DELTA-ANCHOR/);
		assert.match(actual, /CURRENT/);
		assert.doesNotMatch(actual, /OLD-FIRST|OLD-SECOND/);
	} finally {
		await m.close();
	}
});

test("summary ranges cross only unedited system deltas and preserve their order", () => {
	const entry = (id: string, system = false): ProjectedEntryDTO => ({
		sourceEntryId: id,
		messages: [{ role: system ? "system" : "user", content: id }],
		excluded: false,
		fingerprint: id,
		boundary: system ? "system" : null,
		...(system ? { systemDelta: true } : {}),
	});
	const project = (middle: ProjectedEntryDTO, ids = ["a", "b"]) =>
		applyProjection(
			{ projection: [entry("a"), middle, entry("d2", true), entry("b")] } as unknown as ContextFrame,
			{ status: "apply", basis: {}, replacements: [{ sourceEntryIds: ids, summary: "joined" }] },
		);
	const delta = entry("d1", true);
	assert.deepEqual(
		project(delta)
			.slice(1)
			.map((m) => m.content),
		["d1", "d2"],
	);
	assert.throws(() => project(delta, ["a", "d1", "b"]));
	assert.throws(() => project({ ...delta, systemDelta: false }));
	assert.throws(() => project({ ...delta, systemDelta: false, messages: [] }));
	assert.throws(() => project({ ...entry("h"), boundary: "host-summary" }));
});

test(
	"eager refresh joins a generation and an older fill cannot overwrite or clear it",
	{ timeout: 15000 },
	async () => {
		const started = [deferred(), deferred()],
			release = [deferred(), deferred()];
		const preparing = deferred();
		let fills = 0;
		const m = await runtimeFixture({
			contextSources: [
				{
					id: "barrier",
					version: 1,
					profiles: ["default"],
					render() {
						preparing.resolve();
						return { text: null, check };
					},
				},
				{
					id: "workspace",
					version: 1,
					profiles: ["default"],
					refresh: "explicit",
					async render() {
						const i = fills++;
						started[i]?.resolve();
						await release[i]?.promise;
						return { text: "fill-" + i, check };
					},
				},
			],
		});
		try {
			const ref = m.runtime.view().conversations[0]!;
			const refresh = () => m.runtime.refreshContextSources(ref, { check, eager: true });
			await assert.rejects(m.runtime.refreshContextSources(ref, { check, sourceIds: ["barrier"] }));
			const old = refresh();
			await started[0]!.promise;
			const next = refresh();
			await started[1]!.promise;
			const client = m.runtime.root().connect("user", ["input.submit"]);
			await client.submit({ key: "first", text: "FIRST" });
			await preparing.promise;
			release[1]!.resolve();
			assert.equal((await next).status, "refreshed");
			release[0]!.resolve();
			assert.equal((await old).status, "failed");
			await m.runtime.waitForIdle();
			assert.match(JSON.stringify(m.f.requests[0]), /fill-1/);
			await client.submit({ key: "again", text: "AGAIN" });
			await m.runtime.waitForIdle();
			assert.equal(fills, 2);
			await m.runtime.refreshContextSources(ref, { check });
			assert.equal(fills, 2);
			await client.submit({ key: "lazy", text: "LAZY" });
			await m.runtime.waitForIdle();
			assert.equal(fills, 3);
		} finally {
			for (const d of release) d.resolve();
			await m.close();
		}
	},
);
