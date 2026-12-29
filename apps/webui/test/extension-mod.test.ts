import { test } from "node:test";
import { randomUUID } from "node:crypto";
import { strict as assert } from "node:assert";
import { mkdir, writeFile } from "node:fs/promises";
import { join, dirname } from "node:path";
import { createAgentFacet, readStoredRuntimeMetadata } from "@pakka/agent";
import { fileURLToPath, pathToFileURL } from "node:url";
import { deferred } from "../../../packages/agent/test/fixture.ts";
import { runtimeFixture } from "../../../packages/agent/test/runtime-fixture.ts";
import { createExtensionClient } from "@pakka/client/extensions";
import { decodeManifest } from "@pakka/protocol/extensions";
import { decodeExtensionRequest } from "@pakka/protocol/extension-rpc";
import { fixture } from "./fixture.ts";
import { createPocketHttp } from "../src/http.ts";
import { createExtensionHost } from "../src/extension-host.ts";
import * as host from "../src/bootstrap.ts";

const empty = { type: "object", properties: {}, required: [] };
const actions = [
	{ id: "fetch", version: 1, permission: "read", effect: "read" },
	{ id: "save", version: 2, permission: "manage", effect: "write" },
].map((action) => ({
	...action,
	scope: "conversation",
	timeoutMs: 3000,
	input: empty,
	output: { type: "string", maxLength: 100 },
}));
const manifest = {
	api: 1,
	id: "notes",
	version: "1.0.0",
	title: "Notes",
	facets: { backend: "note.mjs" },
	commands: [],
	interfaces: [],
	actions,
};
const offer = { key: "notes/add", versions: [2] };
const contract = {
	api: 1,
	id: manifest.id,
	version: manifest.version,
	provides: [{ key: "notes/api", version: 1, facet: "backend" }],
	requires: [],
	state: { key: "notes/data", version: 1, read: [1], write: [1], resume: [] },
	actions: [
		{ action: "fetch", version: 1 },
		{ action: "save", version: 2, requires: offer },
	],
};
const code = `export const actions={
 fetch:async c=>(await c.state.get()).value?.text??"empty",
 save:async c=>{const s=await c.state.get();await c.state.compareAndSet(s.version,{text:c.requestId});return c.requestId;}
}`;
async function source(base: string) {
	const root = join(base, "notes");
	await mkdir(root);
	await writeFile(join(root, "manifest.json"), JSON.stringify(manifest));
	await writeFile(join(root, "mod.json"), JSON.stringify(contract));
	await writeFile(join(root, "note.mjs"), code);
	const lock = await host.lockMod({ root, facets: ["backend"] });
	return { root, lock };
}

test("A closed manifest coexists with bounded, separately negotiated offers", () => {
	decodeManifest(manifest);
	assert.throws(() => decodeManifest({ ...manifest, state: contract.state }));
	const target = { key: "k", sessionId: "s", conversationId: "c", incarnation: "i", profile: "default" };
	const read = (offers: unknown) =>
		decodeExtensionRequest({ version: 3, requestId: "check", command: { op: "admission", target, offers } });
	assert.doesNotThrow(() => read([offer]));
	for (const offers of [
		[offer, offer],
		[{ ...offer, versions: [0] }],
		[{ ...offer, versions: [2, 2] }],
		[{ ...offer, actorId: "bob" }],
	])
		assert.throws(() => read(offers));
});

test("An installed strict action admits one device, preserves reads and atomically registers the original result", async () => {
	const m = await fixture();
	let extensions: Awaited<ReturnType<typeof createExtensionHost>> | undefined,
		http: Awaited<ReturnType<typeof createPocketHttp>> | undefined;
	try {
		const src = await source(m.f.root);
		extensions = await createExtensionHost({
			runtime: m.runtime,
			people: m.people,
			workspace: m.workspace,
			sources: [],
			modpack: { sources: [src] },
		});
		http = await createPocketHttp({
			runtime: m.runtime,
			people: m.people,
			workspace: m.workspace,
			extensions,
		});
		const serverId = http.serverId,
			endpoint = http.origin + "/pakka-webui/extensions/rpc";
		const admin = /pakka_pocket=([^;]+)/.exec(m.admin.cookies)![1]!;
		const invitation = await m.people.invite(m.actor, {
			requestId: "pair",
			personId: m.actor.person.id,
			role: "admin",
			resources: "*",
			ttlMs: 60000,
		});
		const other = await m.people.redeem(invitation.token!);
		assert.equal(other.person.id, m.actor.person.id);
		const make = (bearerToken: string) =>
			createExtensionClient({
				endpoint,
				bearerToken,
				personId: () => m.actor.person.id,
				serverId: () => serverId,
			});
		const a = make(admin),
			b = make(other.token);
		const target = m.ref;
		const generation = (await a.list(target)).find((r) => r.manifest.id === "notes")!.generation;
		const call = { extension: "notes", generation, target, requestId: "original", input: {}, action: "save" };
		const read = { ...call, requestId: "lookup", action: "fetch" };
		const query = { extension: "notes", requestId: call.requestId, target };
		await assert.rejects(a.call(call));
		assert.equal((await b.call(read)).value, "empty");
		const report = await a.admission!(target, [offer]);
		assert.equal(report.actions.find((a) => a.action === "save")?.allowed, true);
		assert.deepEqual(report.session.requirements, []);
		assert.equal(
			(await b.admission!(target, [])).actions.find((a) => a.action === "save")?.reason,
			"protocol",
		);
		await assert.rejects(b.call(call));
		const saved = await a.call(call);
		assert.equal(saved.state, "done");
		assert.equal(saved.value, saved.id);
		assert.deepEqual(await a.call(call), saved);
		assert.deepEqual(await b.operationByRequest(query), saved);
		assert.equal((await b.call(read)).value, saved.id);
		const req = (await b.admission!(target, [])).session.requirements;
		assert.equal(req.length, 1);
		assert.equal(req[0]?.key, "notes/data");
		const metadata = await readStoredRuntimeMetadata({
			storageDir: dirname(m.runtime.view().sessionFile),
			expectedSessionId: target.sessionId,
			stores: [{ namespace: "pocket.mod-state", maxBytes: 4194304 }],
		});
		const snapshot = metadata.stores["pocket.mod-state"]!;
		assert.equal(snapshot.version, 1);
		assert.match(JSON.stringify(snapshot.data), /notes\/data/);
		assert.ok(JSON.stringify(snapshot.data).includes(saved.id));
		await a.admission!(target, []);
		await assert.rejects(a.call({ ...call, requestId: "new" }));
		assert.equal((await a.call(read)).value, saved.id);
		const actorB = await m.people.authenticate(other.token);
		const { proof } = await extensions.admission!(m.actor, target, [offer], serverId);
		assert.ok(proof);
		const stale = { ...call, requestId: "stale" };
		await assert.rejects(extensions.call(actorB, stale, undefined, { proof, serverId }));
		await assert.rejects(extensions.call(m.actor, stale, undefined, { proof, serverId: "previous" }));
		const another = await m.workspace
			.bind(m.actor)
			.create({ requestId: "separate", name: "Separate", profile: "default" });
		await assert.rejects(
			extensions.call(m.actor, { ...stale, target: another }, undefined, { proof, serverId }),
		);
		await a.admission!(target, [offer]);
		await a.control({
			extension: "notes",
			facet: "backend",
			expectedGeneration: generation,
			action: "disable",
			requestId: "off",
		});
		assert.deepEqual(await b.operationByRequest(query), saved);
		await assert.rejects(a.call(stale));
		const disabled = (await a.list(target))[0]!;
		await a.control({
			extension: "notes",
			facet: "backend",
			expectedGeneration: disabled.generation,
			action: "enable",
			requestId: "on",
		});
		const updated = (await a.list(target))[0]!.generation;
		await assert.rejects(
			extensions.call(m.actor, { ...stale, generation: updated }, undefined, { serverId, proof }),
		);
		await b.admission!(target, [offer]);
		await m.people.logout(actorB);
		await assert.rejects(b.call({ ...stale, generation: updated }));
		await assert.rejects(b.operationByRequest(query));
		assert.deepEqual(await a.operationByRequest(query), saved);
		assert.equal((await a.admission!(target, [])).session.requirements.length, 1);
		assert.equal(
			(await m.runtime.store({ namespace: "pocket.mod-state", maxBytes: 4194304 }).snapshot()).version,
			1,
		);
		assert.equal(m.f.requests.length, 0);
	} finally {
		await http?.close();
		await extensions?.close();
		await m.close();
	}
});

test("A graph resolves before evaluating dependent code and reports actual provider availability", async (t) => {
	const m = await fixture();
	t.after(() => m.close());
	const local = async (id: string, provides: string, need?: string, optional = false, broken = false) => {
		const root = join(m.f.root, id);
		await mkdir(root);
		const binding = {
			...contract,
			id,
			provides: [{ key: provides, version: 1, facet: "backend" }],
			requires: need ? [{ key: need, versions: [1], facet: "backend", optional }] : [],
		};
		await writeFile(join(root, "manifest.json"), JSON.stringify({ ...manifest, id }));
		await writeFile(join(root, "mod.json"), JSON.stringify(binding));
		await writeFile(join(root, "note.mjs"), broken ? "throw Error('activation refused')" : code);
		return { root, lock: await host.lockMod({ root }) };
	};
	const p = "area/read",
		n = "needs/data";
	const candidates = await Promise.all([
		local("first", p),
		local("second", p),
		local("dependent", n, p),
		local("option", "option/read", "gone/read", true),
		local("absent", "absent/read", "gone/read"),
		local("left", "left/read", "right/read"),
		local("right", "right/read", "left/read"),
		local("broken", "broken/read", undefined, false, true),
		local("dependent-broken", "broken/more", "broken/read"),
		local("modified", "bad/read"),
	]);
	await writeFile(join(m.f.root, "modified", "note.mjs"), "throw Error('modified')");
	const open = (select?: Record<string, string>) =>
		createExtensionHost({
			runtime: m.runtime,
			people: m.people,
			workspace: m.workspace,
			sources: [],
			modpack: {
				sources: candidates,
				select,
				requirements: [
					{ key: n, versions: [1] },
					{ key: "broken/read", versions: [1] },
				],
			},
		});
	const first = await open();
	try {
		const report = first.assembly!();
		for (const reason of ["artifact", "missing", "cycle", "ambiguous", "unavailable"])
			assert.ok(
				report.issues.some((r) => r.reason === reason),
				reason,
			);
		for (const id of ["left", "right", "modified", "absent", "dependent"])
			assert.equal(
				report.facets.some((f) => f.extension === id),
				false,
				id,
			);
		assert.ok(report.facets.some((f) => f.extension === "option" && f.phase === "ready"));
		assert.ok(report.issues.some((r) => r.extension === "option" && r.optional));
		assert.equal(report.facets.find((f) => f.extension === "dependent-broken")?.phase, "unknown");
		assert.ok(
			report.issues.some(
				(r) => r.extension === "modpack" && r.key === "broken/read" && r.reason === "unavailable",
			),
		);
	} finally {
		await first.close();
	}
	const second = await open({ [p]: "second" });
	try {
		const report = second.assembly!();
		assert.equal(report.facets.find((f) => f.extension === "dependent")?.phase, "ready");
		assert.ok(
			report.selections.some(
				(s) => s.key === p && s.provider === "second" && s.consumer === "dependent" && s.ready,
			),
		);
		assert.equal(m.f.requests.length, 0);
	} finally {
		await second.close();
	}
});
test("A trusted, read-only Agent contribution can be withdrawn independently of a Conversation Mod", async (t) => {
	const root = fileURLToPath(new URL("../examples/paper-guide/", import.meta.url));
	const { definition } = await import(new URL("agent.mjs", pathToFileURL(root)).href);
	const agent = createAgentFacet(definition);
	const f = await runtimeFixture({}, undefined, (_payload, index) =>
		index === 1 ? { tool: "paper_measurements" } : { text: "done" },
	);
	t.after(() => f.close());
	await f.runtime.close();
	const src = await source(f.f.root);
	const lock = await host.lockMod({ root, agent, facets: ["agent"] });
	const app = await host.startPocket({
		runtime: { ...f.config, agentFacets: [agent], dataDir: join(f.f.root, "tool-owner") },
		owner: "Owner",
		modpack: { sources: [{ root, lock, agent }, src] },
	});
	try {
		const actor = await app.people.authenticate(app.initialOwner!.token),
			workspace = app.workspace.bind(actor);
		const target = await workspace.create({ name: "Page", requestId: "create", profile: "default" });
		const get = () => app.assembly().facets.find((f) => f.extension === "paper-guide")!;
		assert.equal(get().phase, "ready");
		const submit = async (requestId: string) => {
			await workspace.submit(target, { requestId, text: "paper", mode: "prompt" });
			await (await app.runtime.conversation(target)).waitForIdle();
		};
		await submit("first");
		assert.equal(f.f.requests.length, 2);
		assert.match(JSON.stringify(f.f.requests[1]?.messages), /210 x 297 mm/);
		await app.extensions.control(actor, {
			extension: "paper-guide",
			facet: "agent",
			action: "disable",
			expectedGeneration: get().generation,
			requestId: "off",
		});
		assert.equal(agent.status().phase, "disabled");
		assert.equal(f.f.requests.length, 2);
		await submit("second");
		assert.equal(f.f.requests.length, 3);
		assert.doesNotMatch(JSON.stringify(f.f.requests[2]?.tools ?? []), /paper_measurements/);
		const entry = app.assembly().facets.find((e) => e.extension === "notes")!;
		const { proof } = await app.extensions.admission!(actor, target, [offer], app.http.serverId);
		const op = await app.extensions.call(
			actor,
			{
				extension: "notes",
				target,
				action: "save",
				generation: entry.generation,
				requestId: "after",
				input: {},
			},
			undefined,
			{ proof, serverId: app.http.serverId },
		);
		assert.equal(op.state, "done");
		await app.extensions.control(actor, {
			extension: "paper-guide",
			facet: "agent",
			action: "enable",
			expectedGeneration: get().generation,
			requestId: "on",
		});
		assert.equal(agent.status().phase, "ready");
		assert.equal(f.f.requests.length, 3);
	} finally {
		await app.close();
	}
});

test("A failed result publishes no record; pending work keeps its original format across upgrades", async (t) => {
	const m = await fixture();
	t.after(() => m.close());
	const { root } = await source(m.f.root);
	const target = m.ref;
	const journal = m.runtime.store({ namespace: "pocket.mod-state", maxBytes: 4194304 });
	const submit = async (step: "invalid" | "initial" | "blocked" | "resume" | "read") => {
		const update = step === "blocked" || step === "resume" || step === "read";
		const state = update
			? { ...contract.state, version: 2, read: [1, 2], write: [1, 2], resume: step === "blocked" ? [] : [1] }
			: contract.state;
		await writeFile(join(root, "mod.json"), JSON.stringify({ ...contract, state }));
		await writeFile(
			join(root, "note.mjs"),
			`export const actions={
 fetch:async c=>JSON.stringify((await c.state.get()).format),
 save:async c=>{const s=await c.state.get();await c.state.compareAndSet(s.version,{text:"data"},{pending:${step === "initial"}});return ${step === "invalid" ? "123" : "JSON.stringify(s.format)"};}
 }`,
		);
		const lock = await host.lockMod({ root });
		const ext = await createExtensionHost({
			runtime: m.runtime,
			people: m.people,
			workspace: m.workspace,
			sources: [],
			modpack: { sources: [{ root, lock }] },
		});
		try {
			const { report, proof } = await ext.admission!(m.actor, target, [offer], "session");
			const generation = ext.list(m.actor, target)[0]!.generation;
			const call = ext.call(
				m.actor,
				{
					extension: "notes",
					target,
					requestId: step,
					generation,
					action: step === "read" ? "fetch" : "save",
					input: {},
				},
				undefined,
				{ proof, serverId: "session" },
			);
			if (step === "blocked") {
				await assert.rejects(call);
				assert.equal(report.actions.find((a) => a.action === "save")?.reason, "pending");
				assert.equal((await journal.snapshot()).version, 1);
			} else if (step === "invalid") {
				assert.equal((await call).state, "unknown");
				assert.equal((await journal.snapshot()).version, 0);
				await assert.rejects(
					ext.operationByRequest(m.actor, { target, requestId: step, extension: "notes" }),
				);
			} else {
				const result = await call;
				assert.equal(result.state, "done");
				assert.deepEqual(JSON.parse(String(result.value)), { key: "notes/data", version: 1 });
				assert.equal((await journal.snapshot()).version, step === "initial" ? 1 : 2);
			}
		} finally {
			await ext.close();
		}
	};
	for (const stage of ["invalid", "initial", "blocked", "resume", "read"] as const) await submit(stage);
	assert.equal(m.f.requests.length, 0);
});

// A deterministic rendezvous inside the trusted fixture (never published to a real extension).
function barrier() {
	const event = "hold-" + randomUUID();
	const entered = deferred(),
		gate = deferred();
	process.once(event, (resume: () => void) => {
		entered.resolve();
		void gate.promise.then(resume);
	});
	return {
		pause: "await new Promise(resolve=>{if(!process.emit(" + JSON.stringify(event) + ",resolve))resolve()});",
		entered: entered.promise,
		release: gate.resolve,
	};
}
async function lockedBackend(
	m: Awaited<ReturnType<typeof fixture>>,
	id: string,
	body: string,
	provider?: string,
	optional = false,
) {
	const root = join(m.f.root, id);
	await mkdir(root, { recursive: true });
	const descriptor = {
		...contract,
		id,
		provides: [{ key: id + "/api", version: 1, facet: "backend" }],
		requires: provider ? [{ key: provider + "/api", versions: [1], facet: "backend", optional }] : [],
	};
	await writeFile(join(root, "manifest.json"), JSON.stringify({ ...manifest, id }));
	await writeFile(join(root, "mod.json"), JSON.stringify(descriptor));
	await writeFile(join(root, "note.mjs"), body);
	return { root, lock: await host.lockMod({ root }) };
}
type ModFixture = Awaited<ReturnType<typeof fixture>>;
const openLocked = (m: ModFixture, ...sources: Awaited<ReturnType<typeof lockedBackend>>[]) =>
	createExtensionHost({
		runtime: m.runtime,
		people: m.people,
		workspace: m.workspace,
		sources: [],
		modpack: { sources },
	});
const controlled = async (m: ModFixture, body: string) => {
	const ext = await openLocked(m, await lockedBackend(m, "notes", body));
	const http = await createPocketHttp({
		runtime: m.runtime,
		people: m.people,
		workspace: m.workspace,
		extensions: ext,
	});
	const token = /pakka_pocket=([^;]+)/.exec(m.admin.cookies)![1]!;
	const client = () =>
		createExtensionClient({
			endpoint: http.origin + "/pakka-webui/extensions/rpc",
			bearerToken: token,
			personId: () => m.actor.person.id,
			serverId: () => http.serverId,
		});
	const generation = ext.list(m.actor, m.ref)[0]!.generation;
	const save = (requestId: string, target = m.ref) => ({
		target,
		requestId,
		generation,
		extension: "notes",
		action: "save",
		input: {},
	});
	return {
		client,
		save,
		ext,
		close: async () => {
			await http.close();
			await ext.close();
			await m.close();
		},
	};
};
async function materialFixture(t: import("node:test").TestContext) {
	const m = await fixture();
	t.after(() => m.close());
	const root = join(m.f.root, "swatches");
	await mkdir(join(root, "web"), { recursive: true });
	await writeFile(join(root, "web", "index.js"), "export const Main = () => null;");
	const manifest = {
		api: 1,
		id: "swatches",
		version: "1.0.0",
		title: "Swatches",
		metadata: {
			description: "Swatches",
			publisher: "Example",
			source: "Local",
			interaction: "Select",
			capabilities: "Share",
		},
		commands: [],
		actions: [],
		interfaces: [],
		facets: { webui: { api: 2, runtime: "react19-astryx0.7.15", publicDir: "web", entry: "index.js" } },
	};
	await writeFile(join(root, "manifest.json"), JSON.stringify(manifest));
	await writeFile(
		join(root, "mod.json"),
		JSON.stringify({
			api: 1,
			id: manifest.id,
			version: manifest.version,
			provides: [],
			requires: [],
			actions: [],
		}),
	);
	const ext = await openLocked(m, { root, lock: await host.lockMod({ root }) });
	const http = await createPocketHttp({
		runtime: m.runtime,
		people: m.people,
		workspace: m.workspace,
		extensions: ext,
	});
	t.after(async () => {
		await http.close();
		await ext.close();
	});
	const token = /pakka_pocket=([^;]+)/.exec(m.admin.cookies)![1]!;
	const client = (bearerToken = token, transport: typeof fetch = fetch) =>
		createExtensionClient({
			endpoint: http.origin + "/pakka-webui/extensions/rpc",
			bearerToken,
			personId: () => m.actor.person.id,
			serverId: () => http.serverId,
			fetch: transport,
		});
	const target = m.ref,
		ui = (await client().list(target)).find((row) => row.facet === "webui");
	assert.equal(ui?.phase, "ready");
	const source = {
		extension: manifest.id,
		generation: ui!.generation,
		resource: "warm",
		revision: "edition-1",
	};
	const input = {
		target,
		source,
		mode: "reference" as const,
		mediaType: "text/plain" as const,
		note: "选区",
		requestId: "share-1",
		bytes: new TextEncoder().encode("留白。".repeat(8000)),
	};
	const materials = client().materials;
	assert.ok(materials, "public material operations");
	return { m, input, client, materials, ext, token };
}

test("The original publish survives rotation as a receipt only; old and mixed ranges cannot deliver", async (t) => {
	const { input, materials, client } = await materialFixture(t);
	const { target, source } = input;
	const previous = await materials.head({ target, source });
	const a = await materials.publish({ ...input, previous });
	assert.deepEqual(await client().materials!.read(a), input.bytes);
	const first = await materials.chunk(a, { offset: 0, length: 32000 });
	assert.equal(first.nextOffset, 32000);
	const next = {
		...input,
		source: { ...source, revision: "edition-2" },
		bytes: new TextEncoder().encode("改版"),
		requestId: "share-2",
	};
	const b = await materials.publish({ ...next, previous: await materials.head(next) });
	await assert.rejects(materials.chunk(a, { offset: 32000, length: 32000 }));
	await assert.rejects(materials.publish({ ...input, previous, requestId: "late" }));
	assert.deepEqual(await materials.publish({ ...input, previous }), a);
	assert.deepEqual(await materials.lookup({ target, requestId: input.requestId }), a);
	await assert.rejects(materials.check(a));
	await assert.rejects(materials.publish({ ...next, previous, requestId: input.requestId }));
	await assert.rejects(materials.read({ ...b, note: "modified" }));
	await assert.rejects(materials.read({ ...b, target: { ...target, incarnation: "new" } }));
	assert.deepEqual(await materials.read(b), next.bytes);
	await client().materials!.revoke({ target, id: b.id });
	await assert.rejects(materials.read(b));
	assert.deepEqual(await materials.lookup({ target, requestId: next.requestId }), b);
});

test("Expired material stays queryable only under the original login and current disclosure rights", async (t) => {
	const { m, input, client, materials } = await materialFixture(t);
	const invite = await m.people.invite(m.actor, {
		requestId: "second-login",
		personId: m.actor.person.id,
		role: "admin",
		resources: "*",
		ttlMs: 60000,
	});
	const other = client((await m.people.redeem(invite.token!)).token).materials!;
	const { target, requestId } = input;
	const handle = await materials.publish({ ...input, previous: await materials.head(input) });
	const original = { target, requestId };
	// Move Date.now across the read deadline; People captured its real clock before this mock.
	let now = handle.expiresAt - 1;
	t.mock.method(Date, "now", () => now);
	const first = await materials.chunk(handle, { offset: 0, length: 32768 });
	assert.equal(first.nextOffset, 32768);
	now = handle.expiresAt;
	const sameLogin = client().materials!;
	assert.deepEqual(await sameLogin.lookup(original), handle);
	await assert.rejects(sameLogin.chunk(handle, { offset: 32768, length: 32768 }), { code: "FORBIDDEN" });
	await assert.rejects(sameLogin.read(handle), { code: "FORBIDDEN" });
	await assert.rejects(other.lookup(original), { code: "FORBIDDEN" });
	await assert.rejects(materials.lookup({ ...original, target: { ...target, incarnation: "new" } }), {
		code: "FORBIDDEN",
	});
	now += 20 * 60 * 1000 - 1;
	assert.deepEqual(await materials.lookup(original), handle);
	now++;
	await assert.rejects(materials.lookup(original), { code: "FORBIDDEN" });
});

test("Material publication checks fresh authority and content; abort and revoke never publish partial bytes", async (t) => {
	const { input, materials, m, client, token } = await materialFixture(t);
	const { source, target } = input;
	const previous = await materials.head({ target, source });
	for (const bytes of [new Uint8Array([255]), new Uint8Array(), new Uint8Array(196609)])
		await assert.rejects(materials.publish({ ...input, bytes, previous }));
	await assert.rejects(materials.publish({ ...input, source: { ...source, generation: "wrong" }, previous }));
	await assert.rejects(
		materials.publish({
			...input,
			source: { ...source, region: { x: 1, y: 0, width: 1, height: 1 } },
			mediaType: "image/png",
			previous,
		}),
	);
	const a = await materials.publish({ ...input, previous });
	const cancel = new AbortController();
	cancel.abort();
	await assert.rejects(materials.read(a, { signal: cancel.signal }));
	await assert.rejects(materials.chunk(a, { offset: 0, length: 32769 }));
	let count = 0;
	const interrupted = client(token, async (...args) => {
		const r = await fetch(...args);
		if (++count === 1) await materials.revoke({ target, id: a.id });
		return r;
	});
	await assert.rejects(interrupted.materials!.read(a));
	assert.ok(count >= 1);
	const b = await materials.publish({
		...input,
		source: { ...source, revision: "v2" },
		requestId: "renew",
		previous: await materials.head({ target, source }),
	});
	await m.people.logout(m.actor);
	await assert.rejects(materials.check(b));
	await assert.rejects(materials.lookup({ target, requestId: "renew" }));
});

test("Same-login windows can refresh independently while a staged save retains only live authority", async (t) => {
	const m = await fixture(),
		wait = barrier();
	const { client, save, close } = await controlled(
		m,
		code.replace("return c.requestId;", wait.pause + "return c.requestId;"),
	);
	t.after(close);
	const left = client(),
		right = client(),
		old = client();
	await left.admission!(m.ref, [offer]);
	await right.admission!(m.ref, [offer]);
	await assert.rejects(old.call(save("not-admitted")));
	const first = left.call(save("left"));
	try {
		assert.equal(await Promise.race([wait.entered, first]), undefined);
		await left.admission!(m.ref, []);
		await left.admission!(m.ref, [offer]);
		await right.admission!(m.ref, []);
		await assert.rejects(right.call(save("withdrawn")));
	} finally {
		wait.release();
	}
	assert.equal((await first).state, "done");
	await right.admission!(m.ref, [offer]);
	assert.equal((await left.call(save("second"))).state, "done");
	assert.equal((await right.call(save("third"))).state, "done");
	await m.people.logout(m.actor);
	await assert.rejects(left.call(save("revoked")));
	await assert.rejects(right.call(save("revoked")));
	assert.equal(
		(await m.runtime.store({ namespace: "pocket.mod-state", maxBytes: 4194304 }).snapshot()).version,
		3,
	);
});
test("Reopening independent pages retires idle proofs, never the active authorization or another login", async (t) => {
	const m = await fixture(),
		wait = barrier();
	const { client, save, ext, close } = await controlled(
		m,
		code.replace("return c.requestId;", wait.pause + "return c.requestId;"),
	);
	t.after(close);
	const invite = await m.people.invite(m.actor, {
		requestId: "peer",
		personId: m.actor.person.id,
		role: "admin",
		resources: "*",
		ttlMs: 60000,
	});
	const peer = await m.people.authenticate((await m.people.redeem(invite.token!)).token);
	const { proof } = await ext.admission!(peer, m.ref, [offer], "peer-server");
	const initial = client();
	await initial.admission!(m.ref, [offer]);
	const running = initial.call(save("writing"));
	const recent = [client(), client()];
	try {
		assert.equal(await Promise.race([wait.entered, running]), undefined);
		// No disposal RPC: a window may close or disappear without notice.
		for (let i = 0; i < 8; i++) await client().admission!(m.ref, [offer]);
		for (const page of recent) await page.admission!(m.ref, [offer]);
	} finally {
		wait.release();
	}
	const saved = await running;
	assert.equal(saved.state, "done");
	await assert.rejects(initial.call(save("expired")), { outcome: "denied" });
	assert.deepEqual(await initial.operation(saved.id), saved);
	for (const page of recent) assert.equal((await page.call(save(randomUUID()))).state, "done");
	assert.equal(
		(await ext.call(peer, save("independent"), undefined, { serverId: "peer-server", proof })).state,
		"done",
	);
	await initial.admission!(m.ref, [offer]);
	assert.equal((await initial.call(save("after-recheck"))).state, "done");
	assert.equal(
		(await m.runtime.store({ namespace: "pocket.mod-state", maxBytes: 4194304 }).snapshot()).version,
		5,
	);
});
test("A losing Session CAS is a denied direct call; missing lookup during execution is inconclusive", async (t) => {
	const m = await fixture(),
		wait = barrier();
	const { client, save, close } = await controlled(
		m,
		code.replace("return c.requestId;", wait.pause + "return c.requestId;"),
	);
	t.after(close);
	const a = client(),
		b = client(),
		other = await m.workspace.bind(m.actor).create({ name: "Second", profile: "default", requestId: "two" });
	await a.admission!(m.ref, [offer]);
	await b.admission!(other, [offer]);
	const original = save("race"),
		lookup = { extension: "notes", target: m.ref, requestId: original.requestId };
	const losing = a.call(original);
	try {
		await wait.entered;
		await assert.rejects(a.operationByRequest(lookup));
		assert.equal((await b.call(save("race", other))).state, "done");
	} finally {
		wait.release();
	}
	await assert.rejects(losing, { code: "CONFLICT", outcome: "denied" });
	await assert.rejects(a.operationByRequest(lookup));
	const fresh = await a.call(save("confirmed"));
	assert.equal(fresh.state, "done");
	assert.deepEqual(await a.operationByRequest({ ...lookup, requestId: "confirmed" }), fresh);
	assert.equal(
		(await m.runtime.store({ namespace: "pocket.mod-state", maxBytes: 4194304 }).snapshot()).version,
		2,
	);
});
test("A concurrent duplicate can lose the CAS but still owns the original confirmed result", async (t) => {
	const m = await fixture(),
		wait = barrier();
	const { client, save, close } = await controlled(
		m,
		code.replace("return c.requestId;", wait.pause + "return c.requestId;"),
	);
	t.after(close);
	const a = client();
	await a.admission!(m.ref, [offer]);
	const call = save("duplicate");
	const first = a.call(call);
	const winner = await (async () => {
		try {
			assert.equal(await Promise.race([wait.entered, first]), undefined);
			return await a.call(call);
		} finally {
			wait.release();
		}
	})();
	assert.equal(winner.state, "done");
	assert.deepEqual(await first, winner);
	assert.equal(
		(await m.runtime.store({ namespace: "pocket.mod-state", maxBytes: 4194304 }).snapshot()).version,
		1,
	);
});
test("Required provider and waiting activation are coordinated, independent and optional controls keep moving", async (t) => {
	const m = await fixture();
	t.after(() => m.close());
	const p = await lockedBackend(m, "provider", code),
		c = await lockedBackend(m, "consumer", code, "provider");
	let ext = await openLocked(m, p, c);
	t.after(() => ext.close());
	const view = (id: string) => ext.list(m.actor, m.ref).find((r) => r.manifest.id === id)!;
	const control = (id: string, action: "disable" | "enable") =>
		ext.control(m.actor, {
			extension: id,
			facet: "backend",
			action,
			requestId: randomUUID(),
			expectedGeneration: view(id).generation,
		});
	await control("consumer", "disable");
	await ext.close();
	const wait = barrier();
	ext = await openLocked(
		m,
		p,
		await lockedBackend(m, "consumer", wait.pause + code, "provider"),
		await lockedBackend(m, "free", code, "provider", true),
	);
	const enable = control("consumer", "enable");
	await wait.entered;
	const off = control("provider", "disable").then(
		(r) => r.state,
		(error: unknown) => (error as { code: string }).code,
	);
	try {
		assert.equal((await control("free", "disable")).state, "done");
	} finally {
		wait.release();
	}
	assert.equal((await enable).state, "done");
	assert.equal(await off, "CONFLICT");
	assert.equal(view("provider").phase, "ready");
	assert.equal(view("consumer").phase, "ready");
	await control("consumer", "disable");
	await control("provider", "disable");
	await assert.rejects(control("consumer", "enable"));
	assert.equal((await control("free", "enable")).state, "done");
});
test("Unconfirmed locked initialization requires an administrator and a changed verified artifact; old operations survive", async (t) => {
	const m = await fixture();
	t.after(() => m.close());
	let ext = await openLocked(m, await lockedBackend(m, "notes", code));
	t.after(() => ext.close());
	const view = () => ext.list(m.actor, m.ref)[0]!;
	const { proof } = await ext.admission!(m.actor, m.ref, [offer], "node");
	const original = { extension: "notes", requestId: "one", target: m.ref };
	const saved = await ext.call(
		m.actor,
		{ ...original, generation: view().generation, input: {}, action: "save" },
		undefined,
		{ proof, serverId: "node" },
	);
	const change = () => ({
		extension: "notes",
		facet: "backend" as const,
		expectedGeneration: view().generation,
		requestId: randomUUID(),
		action: "reload" as const,
	});
	const reopen = async (body: string) => {
		await ext.close();
		ext = await openLocked(m, await lockedBackend(m, "notes", body));
	};
	await assert.rejects(ext.control(m.actor, change()));
	const bad = "throw Error('activation interrupted')";
	await reopen(bad);
	const stale = change();
	assert.equal(view().phase, "unknown");
	await assert.rejects(ext.control(m.actor, stale));
	const fixed = code + "\n// verified release B";
	await reopen(fixed);
	await reopen(fixed);
	assert.equal(view().phase, "unknown");
	await assert.rejects(ext.control(m.actor, stale));
	assert.deepEqual(await ext.operationByRequest(m.actor, original), saved);
	const replace = change();
	const accepted = await ext.control(m.actor, replace);
	assert.equal(accepted.state, "done");
	assert.equal(view().phase, "ready");
	assert.notEqual(view().generation, replace.expectedGeneration);
	assert.deepEqual(await ext.control(m.actor, replace), accepted);
	await assert.rejects(ext.control(m.actor, change()));
	assert.deepEqual(await ext.operationByRequest(m.actor, original), saved);
});
