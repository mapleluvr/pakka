import { test } from "node:test";
import { createHash } from "node:crypto";
import { controlFacet } from "./fixtures/extension-control.ts";
import { strict as assert } from "node:assert";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { runtimeFixture } from "../../../packages/agent/test/runtime-fixture.ts";
import { deferred } from "../../../packages/agent/test/fixture.ts";
import { createRuntime } from "@pakka/agent";
import { createPocketPeople, createPocketWorkspace } from "@pakka/server/pocket";
import { createExtensionHost } from "../src/extension-host.ts";
import { createInferenceAccess } from "../src/inference-access.ts";
import { decodeManifest } from "@pakka/protocol/extensions";

const empty = { type: "object", properties: {}, required: [] };
const text = { type: "object", properties: { text: { type: "string", maxLength: 128 } }, required: ["text"] };
const policy = {
	version: 1,
	scope: "conversation",
	permission: "send",
	effect: "write",
	timeoutMs: 1000,
	input: empty,
	output: text,
};
const definition = {
	api: 1,
	id: "settings-example",
	version: "1.0.0",
	title: "Settings example",
	facets: { backend: "backend.mjs", webui: { entry: "index.js", publicDir: "web" } },
	services: ["gate"],
	actions: [
		{ ...policy, id: "set", input: text },
		{ ...policy, id: "read", effect: "read", permission: "read" },
		{ ...policy, id: "card" },
		{ ...policy, id: "uncertain", effect: "model" },
		{ ...policy, id: "delayed" },
	],
	commands: [{ id: "status", title: "Read setting", slash: "settings-status", action: "read" }],
	interfaces: [
		{
			id: "settings",
			title: "Settings",
			slot: "settings",
			scope: "conversation",
			export: "Settings",
			navigation: true,
		},
	],
};
async function fixture() {
	const m = await runtimeFixture(),
		root = join(m.f.root, "plugin"),
		entered = deferred(),
		release = deferred();
	await mkdir(join(root, "web"), { recursive: true });
	await writeFile(join(root, "manifest.json"), JSON.stringify(definition));
	await writeFile(join(root, "web/index.js"), 'export function Settings(){ return "Example settings"; }');
	await writeFile(
		join(root, "backend.mjs"),
		`export const actions = {
		set: async (ctx, input) => { const old = await ctx.settings.get("label"); await ctx.settings.compareAndSet("label", old.version, input); return input; },
		read: async ctx => { const old = await ctx.settings.get("label"); return old.value ?? {text:"empty"}; },
		card: async ctx => { await ctx.display("card", "SHARED-PLUGIN-CARD"); return {text:"card saved"}; },
		uncertain: async ctx => { await ctx.submit({text:"EXPLICIT-PLUGIN-WORK",mode:"prompt"}); throw new Error("result lost after native effect"); },
		delayed: async ctx => { await ctx.service("gate").wait(); await ctx.display("card", "LATE-UNAUTHORIZED-CARD"); return {text:"late"}; }
	};`,
	);
	const people = await createPocketPeople({ runtime: m.runtime, namespace: "ext.people" });
	const session = await people.initializeOwner("Owner"),
		actor = await people.authenticate(session.token);
	const workspace = createPocketWorkspace({
		runtime: m.runtime,
		people,
		catalog: { namespace: "ext.workspace", maxDeliveries: 32, maxPending: 8 },
		profileCeiling: () => ["default"],
	});
	const target = await workspace.bind(actor).create({ requestId: "one", name: "Work", profile: "default" });
	const services = {
		gate: {
			permission: "read" as const,
			bind: () =>
				Object.freeze({
					wait: async () => {
						entered.resolve();
						await release.promise;
					},
				}),
		},
	};
	const host = await createExtensionHost({
		runtime: m.runtime,
		people,
		workspace,
		sources: [{ root }],
		services,
	});
	const registration = host.list(actor, target)[0]!;
	return {
		...m,
		root,
		entered,
		release,
		services,
		people,
		actor,
		session,
		workspace,
		target,
		host,
		registration,
		call: (action: string, requestId: string, input = {}) =>
			host.call(actor, {
				extension: registration.manifest.id,
				generation: registration.generation,
				action,
				requestId,
				input,
				target,
			}),
	};
}

test("A-1: two hosts cannot execute one request twice", { timeout: 15000 }, async () => {
	const m = await fixture();
	const arrived = deferred(),
		release = deferred();
	let n = 0,
		calls = 0;
	try {
		const runtime = {
			...m.runtime,
			records: (options: Parameters<typeof m.runtime.records>[0]) => {
				const native = m.runtime.records(options);
				return {
					...native,
					commit: async (...args: Parameters<typeof native.commit>) => {
						if (
							options.namespace === "pocket.extension-operations" &&
							args[0].writes.some((w) => w.data.state === "pending")
						) {
							if (++n === 2) arrived.resolve();
							await release.promise;
						}
						return native.commit(...args);
					},
				};
			},
		};
		const access = createInferenceAccess();
		const observed: (string | undefined)[] = [];
		const services = {
			gate: {
				permission: "read" as const,
				bind: () => ({
					wait: async () => {
						calls++;
						observed.push(access.revision("changed"), access.revision("sibling"));
					},
				}),
			},
		};
		const options = {
			runtime,
			captureInference: access.capture,
			people: m.people,
			workspace: m.workspace,
			sources: [{ root: m.root }],
			services,
		};
		const a = await createExtensionHost(options),
			b = await createExtensionHost(options);
		const reg = a.list(m.actor, m.target)[0]!;
		const input = {
			extension: reg.manifest.id,
			generation: reg.generation,
			action: "delayed",
			requestId: "same",
			input: {},
			target: m.target,
		};
		const bInput = { ...input, generation: b.list(m.actor, m.target)[0]!.generation };
		const running = Promise.allSettled([a.call(m.actor, input), b.call(m.actor, bInput)]);
		let deadline: ReturnType<typeof setTimeout> | undefined;
		try {
			await Promise.race([
				arrived.promise,
				new Promise<never>((_, reject) => {
					deadline = setTimeout(() => reject(Error("Both claims did not reach the race barrier")), 5000);
				}),
			]);
		} finally {
			if (deadline) clearTimeout(deadline);
		}
		// Both callers are already admitted, neither has won the right to run yet.
		access.changing("changed")();
		release.resolve();
		const results = await running;
		assert.ok(results.every((result) => result.status === "fulfilled"));
		assert.equal(calls, 1);
		assert.equal((await a.call(m.actor, input)).state, "done");
		assert.equal(calls, 1);
		assert.deepEqual(observed, [undefined, access.revision("sibling")]);
		assert.equal((await a.call(m.actor, { ...input, requestId: "fresh" })).state, "done");
		assert.equal(calls, 2);
		assert.equal(observed[2], access.revision("changed"));
		assert.ok(observed[2]);
	} finally {
		release.resolve();
		m.release.resolve();
		await m.close();
	}
});

test(
	"Extension receipts grow past 512 without replaying the first mutation",
	{ timeout: 60000 },
	async () => {
		const m = await fixture();
		try {
			const first = await m.call("set", "first", { text: "original" });
			for (let i = 0; i < 520; i++)
				assert.equal((await m.call("set", "later-" + i, { text: String(i) })).state, "done");
			assert.deepEqual(await m.call("set", "first", { text: "original" }), first);
			assert.deepEqual((await m.call("read", "now")).value, { text: "519" });
			assert.deepEqual(
				await m.host.operationByRequest(m.actor, {
					extension: m.registration.manifest.id,
					requestId: "first",
					target: m.target,
				}),
				first,
			);
			assert.equal(m.f.requests.length, 0);
		} finally {
			await m.close();
		}
	},
);

test(
	"Extension backend: actual scoped CAS setting and display-only card are reconciled; private user setting never becomes model input",
	{ timeout: 15000 },
	async () => {
		const m = await fixture();
		try {
			assert.doesNotThrow(
				() => decodeManifest(m.registration.manifest),
				"a discovered declaration must remain usable through the public contract",
			);
			const result = await m.call("set", "setting", { text: "PRIVATE-SETTING-CANARY" });
			assert.equal(result.state, "done");
			assert.deepEqual((await m.call("read", "read")).value, { text: "PRIVATE-SETTING-CANARY" });
			assert.deepEqual(await m.call("set", "setting", { text: "PRIVATE-SETTING-CANARY" }), result);
			await assert.rejects(m.call("set", "setting", { text: "changed" }), /conflict/i);
			await m.call("card", "card");
			await m.call("card", "card");
			const client = m.workspace.bind(m.actor);
			assert.equal(
				(await client.read(m.target)).entries.filter((e) => e.display?.text === "SHARED-PLUGIN-CARD").length,
				1,
			);
			const sent = await client.submit(m.target, { requestId: "after", text: "AFTER-CARD", mode: "prompt" });
			assert.equal((await client.wait(sent.id)).status, "done");
			assert.equal(JSON.stringify(m.f.requests).includes("PRIVATE-SETTING-CANARY"), false);
			assert.equal(JSON.stringify(m.f.requests).includes("SHARED-PLUGIN-CARD"), false);
			assert.equal(m.f.requests.length, 1);
		} finally {
			await m.close();
		}
	},
);

test(
	"Extension backend: a real native effect then failure remains unknown and identical retry never re-enters the handler",
	{ timeout: 15000 },
	async () => {
		const m = await fixture();
		try {
			const unknown = await m.call("uncertain", "same");
			assert.equal(unknown.state, "unknown");
			await m.runtime.waitForIdle();
			assert.deepEqual(await m.call("uncertain", "same"), unknown);
			assert.deepEqual(await m.host.operation(m.actor, unknown.id), unknown);
			assert.equal(m.f.requests.length, 1);
			await controlFacet(m.host, m.actor, m.registration.manifest.id, "backend", "disable");
			await assert.rejects(m.call("uncertain", "late"));
			assert.equal(m.f.requests.length, 1);
		} finally {
			await m.close();
		}
	},
);

test(
	"Extension backend: viewer cannot mutate; UI snapshots retain exact bytes and reject another facet generation",
	{ timeout: 15000 },
	async () => {
		const m = await fixture();
		try {
			const invite = await m.people.invite(m.actor, {
				requestId: "viewer",
				role: "viewer",
				resources: [m.target.conversationId],
				ttlMs: 60000,
			});
			assert.ok(invite.token);
			const viewer = await m.people.authenticate((await m.people.redeem(invite.token, "Viewer")).token);
			await assert.rejects(
				m.host.call(viewer, {
					extension: m.registration.manifest.id,
					generation: m.registration.generation,
					action: "set",
					requestId: "no",
					input: { text: "no" },
					target: m.target,
				}),
			);
			const ui = m.host.list(viewer, m.target).find((row) => row.facet === "webui")!;
			const asset = await m.host.asset(
				viewer,
				m.registration.manifest.id,
				"webui",
				ui.generation,
				"index.js",
				m.target,
			);
			assert.match(new TextDecoder().decode(asset.body), /Example settings/);
			await assert.rejects(
				m.host.asset(
					viewer,
					m.registration.manifest.id,
					"webui",
					m.registration.generation,
					"index.js",
					m.target,
				),
			);
			await writeFile(join(m.root, "web/index.js"), "throw new Error('new unaccepted bytes')");
			assert.deepEqual(
				(await m.host.asset(viewer, m.registration.manifest.id, "webui", ui.generation, "index.js", m.target))
					.body,
				asset.body,
			);
			await writeFile(join(m.root, "manifest.json"), '{"api":99}');
			await assert.rejects(controlFacet(m.host, m.actor, m.registration.manifest.id, "webui", "reload"));
			assert.deepEqual(
				(await m.host.asset(viewer, m.registration.manifest.id, "webui", ui.generation, "index.js", m.target))
					.body,
				asset.body,
			);
			assert.equal(m.f.requests.length, 0);
		} finally {
			await m.close();
		}
	},
);

test(
	"Extension backend: normal writer reopen reconciles done/unknown records and user settings without re-executing native effects",
	{ timeout: 15000 },
	async () => {
		const m = await fixture();
		let reopened: Awaited<ReturnType<typeof createRuntime>> | undefined;
		try {
			const saved = await m.call("set", "setting", { text: "PERSISTED-SETTING" }),
				uncertain = await m.call("uncertain", "uncertain");
			await m.runtime.waitForIdle();
			const file = m.runtime.view().sessionFile;
			await m.runtime.close();
			reopened = await createRuntime({ ...m.config, reopenSessionFile: file });
			const people = await createPocketPeople({ runtime: reopened, namespace: "ext.people" }),
				actor = await people.authenticate(m.session.token);
			const workspace = createPocketWorkspace({
				runtime: reopened,
				people,
				catalog: { namespace: "ext.workspace", maxDeliveries: 32, maxPending: 8 },
				profileCeiling: () => ["default"],
			});
			const host = await createExtensionHost({
					runtime: reopened,
					people,
					workspace,
					sources: [{ root: m.root }],
					services: m.services,
				}),
				generation = host.list(actor, m.target)[0]!.generation;
			const call = (action: string, requestId: string, input = {}) =>
				host.call(actor, {
					extension: "settings-example",
					generation,
					action,
					requestId,
					input,
					target: m.target,
				});
			assert.deepEqual(await call("set", "setting", { text: "PERSISTED-SETTING" }), saved);
			assert.deepEqual(await call("uncertain", "uncertain"), uncertain);
			assert.deepEqual((await call("read", "new-read")).value, { text: "PERSISTED-SETTING" });
			assert.equal(m.f.requests.length, 1);
			await assert.rejects(m.call("read", "old-binding"));
		} finally {
			await reopened?.close();
			await m.close();
		}
	},
);

test(
	"Extension backend: revocation while a declared service awaits prevents the later controlled display effect",
	{ timeout: 15000 },
	async () => {
		const m = await fixture();
		try {
			const invitation = await m.people.invite(m.actor, {
				requestId: "sender",
				role: "sender",
				resources: [m.target.conversationId],
				ttlMs: 60000,
			});
			assert.ok(invitation.token);
			const guest = await m.people.authenticate((await m.people.redeem(invitation.token, "Guest")).token);
			const running = m.host.call(guest, {
				extension: "settings-example",
				generation: m.registration.generation,
				action: "delayed",
				requestId: "delay",
				input: {},
				target: m.target,
			});
			await m.entered.promise;
			await m.people.revokePerson(m.actor, guest.person.id);
			m.release.resolve();
			assert.equal((await running).state, "unknown");
			assert.equal(
				(await m.workspace.bind(m.actor).read(m.target)).entries.some(
					(entry) => entry.display?.text === "LATE-UNAUTHORIZED-CARD",
				),
				false,
			);
			assert.equal(m.f.requests.length, 0);
		} finally {
			m.release.resolve();
			await m.close();
		}
	},
);

test(
	"Extension backend: user settings and operation receipts cannot be read using another authorized person's session",
	{ timeout: 15000 },
	async () => {
		const m = await fixture();
		try {
			const saved = await m.call("set", "private", { text: "PRIVATE-OWNER-SETTING" });
			const invitation = await m.people.invite(m.actor, {
				requestId: "viewer",
				role: "viewer",
				resources: [m.target.conversationId],
				ttlMs: 60000,
			});
			assert.ok(invitation.token);
			const guest = await m.people.authenticate((await m.people.redeem(invitation.token, "Viewer")).token);
			const read = await m.host.call(guest, {
				extension: "settings-example",
				generation: m.registration.generation,
				action: "read",
				requestId: "private",
				input: {},
				target: m.target,
			});
			assert.deepEqual(read.value, { text: "empty" });
			await assert.rejects(m.host.operation(guest, saved.id));
			assert.equal(m.f.requests.length, 0);
		} finally {
			await m.close();
		}
	},
);

test(
	"Extension backend: original requests include Session identity and preserve earlier done/unknown records",
	{ timeout: 15000 },
	async () => {
		const first = await runtimeFixture(),
			second = await runtimeFixture();
		try {
			const roots = [];
			for (const fixture of [first, second]) {
				const people = await createPocketPeople({
					runtime: fixture.runtime,
					namespace: "scope.people",
					resources: () => [first, second].flatMap((item) => item.runtime.view().conversations),
				});
				const session = await people.initializeOwner("Owner"),
					actor = await people.authenticate(session.token);
				const workspace = createPocketWorkspace({
					runtime: fixture.runtime,
					people,
					catalog: { namespace: "scope.workspace", maxDeliveries: 8, maxPending: 2 },
					profileCeiling: () => ["default"],
				});
				const target = await workspace
					.bind(actor)
					.create({ requestId: "one", name: "Work", profile: "default" });
				roots.push({ people, actor, workspace, target });
			}
			const a = roots[0]!,
				b = roots[1]!;
			assert.equal(a.target.conversationId, b.target.conversationId);
			assert.notEqual(a.target.sessionId, b.target.sessionId);
			const root = join(first.f.root, "scope-plugin");
			await mkdir(root);
			const action = { ...policy, id: "save", input: text };
			await writeFile(
				join(root, "manifest.json"),
				JSON.stringify({
					api: 1,
					id: "scope-check",
					version: "1.0.0",
					title: "Scope check",
					facets: { backend: "backend.mjs" },
					actions: [action],
					commands: [],
					interfaces: [],
				}),
			);
			await writeFile(
				join(root, "backend.mjs"),
				'export const actions={save:async(c,input)=>{const old=await c.settings.get("saved","resource");await c.settings.compareAndSet("saved",old.version,input,"resource");return {text:String(old.version+1)};}};',
			);
			const host = await createExtensionHost({
				runtime: first.runtime,
				runtimeFor: (target) =>
					target.sessionId === first.runtime.view().sessionId ? first.runtime : second.runtime,
				people: a.people,
				workspace: a.workspace,
				sources: [{ root }],
			});
			try {
				const row = host.list(a.actor, a.target).find((row) => row.facet === "backend")!;
				const base = {
					extension: row.manifest.id,
					generation: row.generation,
					action: "save",
					requestId: "same-request",
					input: { text: "VALUE" },
				};
				const firstCall = { ...base, target: a.target },
					secondCall = { ...base, target: b.target };
				const saved = await host.call(a.actor, firstCall),
					other = await host.call(a.actor, secondCall);
				assert.notEqual(saved.id, other.id);
				assert.deepEqual(saved.value, { text: "1" });
				assert.deepEqual(other.value, { text: "1" });
				assert.deepEqual(await host.call(a.actor, firstCall), saved);
				assert.deepEqual(await host.call(a.actor, secondCall), other);
				for (const [target, expected] of [
					[a.target, saved],
					[b.target, other],
				] as const)
					assert.deepEqual(
						await host.operationByRequest(a.actor, {
							extension: base.extension,
							requestId: base.requestId,
							target,
						}),
						expected,
					);
				const hash = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
				const records = first.runtime.records({ namespace: "pocket.extension-operations" });
				// Stored-format upgrade fixtures preserve the historical identity supplied to the handler.
				for (const state of ["done", "unknown"] as const) {
					const requestId = "legacy-" + state,
						id =
							"operation-" +
							hash([base.extension, a.actor.person.id, a.target.conversationId, requestId]).slice(0, 48);
					const data = {
						id,
						extension: base.extension,
						action: "save",
						actorId: a.actor.person.id,
						requestId,
						fingerprint: hash([
							row.manifest.version,
							row.manifest.actions.find((item) => item.id === "save"),
							base.input,
							a.target,
						]),
						permission: "send",
						target: { ...a.target },
						state,
						...(state === "done" ? { value: { text: "legacy-record" } } : {}),
					};
					await records.commit(
						{
							requestId: "fixture-" + state,
							reads: [{ key: id, version: 0 }],
							writes: [{ key: id, data }],
							append: [],
							work: [{ key: id, state: state === "done" ? null : state }],
						},
						() => {},
					);
					const original = await host.operationByRequest(a.actor, {
						extension: base.extension,
						requestId,
						target: a.target,
					});
					assert.equal(original.id, id);
					assert.equal(original.state, state);
					assert.deepEqual(await host.call(a.actor, { ...firstCall, requestId }), original);
					await assert.rejects(host.call(a.actor, { ...firstCall, requestId, input: { text: "CONFLICT" } }));
					await assert.rejects(
						host.operationByRequest(a.actor, { extension: base.extension, requestId, target: b.target }),
					);
					const separate = await host.call(a.actor, { ...secondCall, requestId });
					assert.notEqual(separate.id, id);
					assert.equal(separate.state, "done");
				}
				assert.deepEqual(
					(await host.call(a.actor, { ...firstCall, requestId: "next" })).value,
					{ text: "2" },
					"legacy originals never execute their handlers again",
				);
				assert.equal(first.f.requests.length + second.f.requests.length, 0);
			} finally {
				await host.close();
			}
		} finally {
			await second.close();
			await first.close();
		}
	},
);
