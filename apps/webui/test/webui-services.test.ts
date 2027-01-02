import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
	POCKET_VERSION,
	decodePocketResponse,
	type PocketCommand,
	type PocketResult,
} from "@pakka/protocol/pocket";
import {
	WEBUI_SERVICE_API,
	decodeWebUiResponse,
	resolveProfileConflict,
	setConversationProfileMode,
	type ConversationProfileState,
	type ProfileChange,
	type WebUiCommand,
	type WebUiResult,
} from "@pakka/protocol/webui";
import { startPocket } from "../src/bootstrap.ts";
import { openProductModels } from "../src/product-models.ts";
import { executeSessionBudget } from "../src/session-budget.ts";
import { executePeople } from "../src/people-service.ts";
import { executeConversationConfiguration } from "../src/conversation-configuration.ts";
import { WebUiServiceRefusal } from "../src/service-refusal.ts";
import { isolated, configuration } from "./product-model-fixture.ts";
import { runtimeLimits } from "../../../packages/agent/test/runtime-fixture.ts";

async function product(beforeReload?: () => Promise<void>) {
	const { f, agentDir } = await isolated();
	await configuration(agentDir, f.endpoint);
	const modelsPath = join(agentDir, "models.json");
	const native = JSON.parse(await readFile(modelsPath, "utf8"));
	native.providers.alpha.apiKey = "synthetic-kept-key";
	native.providers.alpha.headers = {
		"X-Test": "synthetic-kept-header",
		constructor: "synthetic-kept-private-constructor",
	};
	native.providers.alpha.futureSetting = { retained: true };
	native.providers.alpha.models[0].compat = {
		headers: {
			Authorization: "synthetic-catalog-hidden",
			constructor: "synthetic-catalog-hidden-constructor",
		},
		supportsStore: false,
	};
	await writeFile(modelsPath, "// preserve native comments\n" + JSON.stringify(native, null, 2) + "\n");
	let source = await openProductModels({ agentDir, cwd: f.cwd });
	let app: Awaited<ReturnType<typeof startPocket>>;
	const start = (reopenSessionFile?: string, port?: number) =>
		startPocket({
			runtime: {
				cwd: f.cwd,
				dataDir: f.dataDir,
				model: "alpha/reasoner",
				models: source.models,
				limits: runtimeLimits,
				reopenSessionFile,
			},
			modelConfiguration: !beforeReload
				? source
				: {
						...source,
						bind(authority) {
							const control = source.bind(authority);
							return {
								...control,
								async refresh() {
									await beforeReload();
									return control.refresh();
								},
							};
						},
					},
			owner: "Owner",
			initial: [{ name: "Existing work", profile: "default" }],
			transport: { port },
		});
	try {
		app = await start();
	} catch (error) {
		await source.close();
		await f.close();
		throw error;
	}
	const origin = app.http.origin;
	async function login(token: string) {
		const response = await fetch(origin + "/pakka-webui/exchange", {
			method: "POST",
			headers: { Origin: origin, "Content-Type": "application/json" },
			body: JSON.stringify({ kind: "session", token }),
		});
		assert.equal(response.status, 200);
		const cookie = response.headers
			.getSetCookie()
			.map((value) => value.split(";")[0])
			.join("; ");
		const csrf = /pakka_csrf=([^;]+)/.exec(cookie)![1]!;
		const actor = await app.people.authenticate(/pakka_pocket=([^;]+)/.exec(cookie)![1]!);
		const personId = app.people.current(actor).id;
		async function service(
			command: WebUiCommand,
			input: { csrf?: string; personId?: string; serverId?: string } = {},
		) {
			const requestId = crypto.randomUUID();
			const response = await fetch(origin + "/pakka-webui/services", {
				method: "POST",
				headers: {
					Origin: origin,
					Cookie: cookie,
					"Content-Type": "application/json",
					"X-Pakka-CSRF": input.csrf ?? csrf,
				},
				body: JSON.stringify({
					api: WEBUI_SERVICE_API,
					requestId,
					binding: { personId: input.personId ?? personId, serverId: input.serverId ?? app.http.serverId },
					command,
				}),
			});
			const value = decodeWebUiResponse(await response.json(), requestId);
			return { status: response.status, value };
		}
		async function workReply(command: PocketCommand) {
			const requestId = crypto.randomUUID();
			const response = await fetch(origin + "/pakka-webui/rpc", {
				method: "POST",
				headers: {
					Origin: origin,
					Cookie: cookie,
					"Content-Type": "application/json",
					"X-Pakka-CSRF": csrf,
					"X-Pakka-Person": personId,
					"X-Pakka-Server": app.http.serverId,
				},
				body: JSON.stringify({ version: POCKET_VERSION, requestId, command }),
			});
			return { status: response.status, value: decodePocketResponse(await response.json(), requestId) };
		}
		async function work(command: PocketCommand): Promise<PocketResult> {
			const { status, value } = await workReply(command);
			assert.equal(status, 200);
			assert.ok("result" in value);
			return value.result;
		}
		return { actor, personId, service, work, workReply };
	}
	assert.ok(app.initialOwner);
	const owner = await login(app.initialOwner.token);
	return {
		f,
		agentDir,
		modelsPath,
		get source() {
			return source;
		},
		get app() {
			return app;
		},
		async reopen() {
			const reopenSessionFile = app.runtime.view().sessionFile;
			await app.close();
			await source.close();
			source = await openProductModels({ agentDir, cwd: f.cwd });
			app = await start(reopenSessionFile, Number(new URL(origin).port));
		},
		owner,
		login,
		async close() {
			await app.close();
			await source.close();
			await f.close();
		},
	};
}
function result<K extends WebUiResult["kind"]>(
	reply: { status: number; value: ReturnType<typeof decodeWebUiResponse> },
	kind: K,
): Extract<WebUiResult, { kind: K }> {
	assert.equal(reply.status, 200);
	assert.ok("result" in reply.value);
	assert.equal(reply.value.result.kind, kind);
	// SAFETY: the production decoder checked the entire result and its discriminator is asserted above.
	return reply.value.result as Extract<WebUiResult, { kind: K }>;
}

test("WebUI model references: management authority, query correlation and zero inference over HTTP", async () => {
	const nativeFetch = globalThis.fetch;
	const manifest = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));
	const pinned = manifest.dependencies["@earendil-works/pi-coding-agent"];
	const requests: string[] = [];
	globalThis.fetch = async (url, init) => {
		if (String(url).startsWith("https://pi.dev/api/models?")) {
			requests.push(String(url));
			return Response.json({
				upstream: {
					reference: {
						id: "reference",
						provider: "upstream",
						api: "openai-responses",
						name: "Reference",
						reasoning: true,
						input: ["text"],
						contextWindow: 200000,
						maxTokens: 32000,
						cost: { input: 2, output: 8 },
						headers: { Authorization: "remote-private" },
						baseUrl: "https://private.invalid",
					},
				},
			});
		}
		return nativeFetch(url, init);
	};
	let p: Awaited<ReturnType<typeof product>> | undefined;
	try {
		p = await product();
		const caps = result(await p.owner.service({ op: "capabilities" }), "capabilities");
		assert.ok(caps.capabilities.features.includes("model-reference"));
		const before = await readFile(p.modelsPath, "utf8");
		const page = result(
			await p.owner.service({ op: "model-reference.read", query: { query: "reference" } }),
			"model-reference",
		).page;
		assert.deepEqual(requests, ["https://pi.dev/api/models?pi-version=" + pinned]);
		assert.equal(page.piVersion, pinned);
		assert.equal(page.total, 1);
		assert.equal(page.query, "reference");
		assert.doesNotMatch(JSON.stringify(page), /remote-private|baseUrl|headers|synthetic-kept/);
		const invite = await p.app.people.invite(p.owner.actor, {
			requestId: "reference-viewer",
			role: "viewer",
			resources: "*",
			ttlMs: 60000,
		});
		const guest = await p.app.people.redeem(invite.token!, "Reference viewer");
		const viewer = await p.login(guest.token);
		const denied = await viewer.service({ op: "model-reference.read", query: {} });
		assert.ok("error" in denied.value);
		assert.equal(requests.length, 1);
		const invalid = await p.owner.service({ op: "model-reference.read", query: { revision: "wrong" } });
		assert.ok("error" in invalid.value && invalid.value.error.code === "CONFLICT");
		assert.equal(await readFile(p.modelsPath, "utf8"), before);
		assert.equal(p.f.requests.length, 0);
	} finally {
		await p?.close();
		globalThis.fetch = nativeFetch;
	}
});

// Necessary new boundary: removing admission binding, redaction or original-operation lookup
// must fail against the real HTTP service, native models.json and durable records, not UI layout.
test("WebUI services: native configuration is identity-bound, private and recoverable by the original request", async () => {
	const p = await product();
	try {
		const caps = result(await p.owner.service({ op: "capabilities" }), "capabilities");
		assert.ok(caps.capabilities.features.includes("model-connections"));
		assert.equal(
			(
				await fetch(p.app.http.origin + "/pakka-webui/models/rpc", {
					method: "POST",
					headers: { Origin: p.app.http.origin },
				})
			).status,
			404,
		);
		const before = result(
			await p.owner.service({ op: "model-connections.read" }),
			"model-configuration",
		).configuration;
		assert.doesNotMatch(
			JSON.stringify(before),
			/synthetic-kept-(?:key|header|private-constructor)|synthetic-catalog-hidden/,
		);
		// Native validation retains this unknown nested metadata; a catalog is still a public projection.
		assert.equal(
			JSON.stringify(p.source.models().getModel("alpha", "reasoner")?.compat).includes(
				"synthetic-catalog-hidden",
			),
			true,
		);
		const catalog = result(
			await p.owner.service({ op: "model-catalog.read", query: { provider: "alpha", type: "chat" } }),
			"model-catalog",
		).page;
		assert.equal(catalog.status, "ready");
		assert.doesNotMatch(
			JSON.stringify(catalog),
			/synthetic-kept-(?:key|header|private-constructor)|synthetic-catalog-hidden/,
		);
		assert.deepEqual(catalog.models[0]?.parameters.compat, { supportsStore: false });
		const change = {
			requestId: "native-edit",
			expectedVersion: before.version,
			edits: [{ path: ["providers", "alpha", "models", 0, "maxTokens"], value: 4096 }],
		};
		for (const input of [{ csrf: "wrong" }, { personId: "wrong-person" }, { serverId: "wrong-server" }]) {
			const refused = await p.owner.service({ op: "model-connections.write", change }, input);
			assert.equal(refused.status, 403);
			assert.ok("error" in refused.value);
			assert.equal(refused.value.error.outcome, "denied");
		}
		assert.equal(
			result(
				await p.owner.service({ op: "model-connections.lookup", original: change }),
				"model-configuration-operation",
			).receipt,
			null,
		);
		const auth = await readFile(join(p.agentDir, "auth.json"), "utf8");
		assert.equal(
			result(await p.owner.service({ op: "model-connections.validate", change }), "model-validation").valid,
			true,
		);
		const saved = result(
			await p.owner.service({ op: "model-connections.write", change }),
			"model-configuration-receipt",
		).receipt;
		assert.equal(saved.state, "saved");
		assert.equal(saved.reload, "ready");
		assert.deepEqual(
			result(
				await p.owner.service({ op: "model-connections.lookup", original: change }),
				"model-configuration-operation",
			).receipt,
			saved,
		);
		assert.deepEqual(
			result(await p.owner.service({ op: "model-connections.write", change }), "model-configuration-receipt")
				.receipt,
			saved,
		);
		assert.equal(
			(await p.owner.service({ op: "model-connections.write", change: { ...change, requestId: "stale" } }))
				.status,
			409,
		);
		assert.equal(
			(
				await p.owner.service({
					op: "model-connections.lookup",
					original: { ...change, edits: [{ ...change.edits[0]!, value: 2048 }] },
				})
			).status,
			409,
		);
		assert.equal(p.source.models().getModel("alpha", "reasoner")?.maxTokens, 4096);
		const persisted = await readFile(p.modelsPath, "utf8");
		assert.match(persisted, /^\/\/ preserve native comments/);
		assert.match(persisted, /synthetic-kept-key/);
		assert.match(persisted, /synthetic-kept-header/);
		assert.match(persisted, /synthetic-catalog-hidden/);
		assert.match(persisted, /synthetic-kept-private-constructor/);
		assert.match(persisted, /synthetic-catalog-hidden-constructor/);
		assert.equal(await readFile(join(p.agentDir, "auth.json"), "utf8"), auth);
		const after = result(
			await p.owner.service({ op: "model-connections.read" }),
			"model-configuration",
		).configuration;
		assert.equal(after.version, saved.version);
		assert.equal(
			(
				await p.owner.service({
					op: "model-connections.write",
					change: {
						requestId: "replace-secret",
						expectedVersion: after.version,
						edits: [{ path: ["providers", "alpha", "apiKey"], value: "browser-key" }],
					},
				})
			).status,
			403,
		);
		assert.equal(p.f.requests.length, 0);
	} finally {
		await p.close();
	}
});

test("Provider credentials: create, validate, correlate without re-sending values, rotate and remove", async () => {
	const p = await product();
	try {
		const { service } = p.owner;
		const read = async () =>
			result(await service({ op: "model-connections.read", credentials: true }), "model-configuration")
				.configuration;
		const before = await read();
		assert.ok(
			result(await service({ op: "capabilities" }), "capabilities").capabilities.features.includes(
				"model-connections.credentials",
			),
		);
		assert.equal(before.credentials?.find((row) => row.provider === "alpha")?.headersEditable, false);
		assert.doesNotMatch(JSON.stringify(before), /synthetic-kept|constructor/);
		const authFile = join(p.agentDir, "auth.json");
		const auth = await readFile(authFile, "utf8");
		const provider = "test-local";
		const set = (value: string) => ({ action: "set" as const, value });
		const base = { api: "openai-completions", baseUrl: p.f.endpoint, models: [{ id: "test-model" }] };
		const change = {
			requestId: "create-provider",
			expectedVersion: before.version,
			edits: [{ path: ["providers", provider], value: base }],
			credentials: {
				provider,
				apiKey: set("TEST-private-1"),
				headers: [{ name: "X-Client", edit: set("TEST-private-2") }],
			},
		};
		const validate = result(await service({ op: "model-connections.validate", change }), "model-validation");
		assert.ok(validate.valid && validate.lookupProof);
		assert.equal((await read()).version, before.version);
		const original = { requestId: change.requestId, lookupProof: validate.lookupProof };
		const save = result(
			await service({ op: "model-connections.write", change }),
			"model-configuration-receipt",
		).receipt;
		assert.equal(save.state, "saved");
		assert.equal(save.reload, "ready");
		const lookup = async () =>
			result(await service({ op: "model-connections.lookup", original }), "model-configuration-operation")
				.receipt;
		assert.deepEqual(await lookup(), save);
		assert.deepEqual(
			result(await service({ op: "model-connections.write", change }), "model-configuration-receipt").receipt,
			save,
		);
		assert.equal(
			(
				await service({
					op: "model-connections.lookup",
					original: { ...original, lookupProof: "0".repeat(64) },
				})
			).status,
			409,
		);
		assert.equal(
			(
				await service({
					op: "model-connections.write",
					change: { ...change, credentials: { provider, apiKey: set("OTHER") } },
				})
			).status,
			409,
		);
		assert.equal((await service({ op: "model-connections.lookup", original: change })).status, 400);
		const after = await read();
		assert.deepEqual(
			after.credentials?.find((row) => row.provider === provider),
			{ provider, apiKey: true, headerNames: ["X-Client"], headersEditable: true },
		);
		assert.doesNotMatch(JSON.stringify([validate, save, after, await lookup()]), /TEST-private/);
		const resolve = async () => (await p.source.models().getAuth(provider))?.auth;
		assert.equal((await resolve())?.apiKey, "TEST-private-1");
		assert.equal((await resolve())?.headers?.["X-Client"], "TEST-private-2");
		const rotate = {
			requestId: "rotate",
			expectedVersion: after.version,
			edits: [],
			credentials: {
				provider,
				apiKey: set("TEST-private-3"),
				headers: [
					{ name: "x-client", edit: set("TEST-private-4") },
					{ name: "X-Other", edit: set("TEST-private-5") },
				],
			},
		};
		const rotated = result(
			await service({ op: "model-connections.write", change: rotate }),
			"model-configuration-receipt",
		).receipt;
		assert.equal((await resolve())?.apiKey, "TEST-private-3");
		assert.equal((await resolve())?.headers?.["X-Client"], "TEST-private-4");
		assert.doesNotMatch(await readFile(p.modelsPath, "utf8"), /TEST-private-[12]/);
		const remove = { action: "remove" as const };
		result(
			await service({
				op: "model-connections.write",
				change: {
					requestId: "remove",
					expectedVersion: rotated.version,
					edits: [],
					credentials: {
						provider,
						apiKey: remove,
						headers: [
							{ name: "x-client", edit: remove },
							{ name: "X-Other", edit: remove },
						],
					},
				},
			}),
			"model-configuration-receipt",
		);
		assert.doesNotMatch(await readFile(p.modelsPath, "utf8"), /TEST-private/);
		assert.deepEqual(await lookup(), save);
		assert.equal(await readFile(authFile, "utf8"), auth);
		assert.equal(p.f.requests.length, 0);
	} finally {
		await p.close();
	}
});

test("Provider credentials: reject executable values, ambiguous headers, reroutes and non-admin writes", async () => {
	const p = await product();
	try {
		const { service } = p.owner;
		const before = result(
			await service({ op: "model-connections.read" }),
			"model-configuration",
		).configuration;
		assert.equal(before.credentials, undefined);
		const base = { requestId: "check", expectedVersion: before.version, edits: [] };
		const set = (value: string) => ({ action: "set" as const, value });
		const valid = { ...base, credentials: { provider: "beta", apiKey: set("TEST-private-key") } };
		const file = await readFile(p.modelsPath, "utf8");
		for (const credentials of [
			...["", "!forbidden", "$PATH", "Bearer ${PATH}", "a\r\nb", "\tbad", " secret", "end "].map((value) => ({
				provider: "beta",
				apiKey: set(value),
			})),
			...[["Host"], ["X-A", "x-a"], ["X\r\n"], ["constructor"], ["Content-Length"]].map((names) => ({
				provider: "beta",
				headers: names.map((name) => ({ name, edit: set("TEST-private-header") })),
			})),
		]) {
			const response = await service({ op: "model-connections.validate", change: { ...base, credentials } });
			assert.equal(response.status, 400);
			assert.doesNotMatch(JSON.stringify(response), /TEST-private|forbidden|PATH/);
		}
		for (const path of [
			["providers", "alpha", "baseUrl"],
			["providers", "alpha", "models", 0, "baseUrl"],
			["providers", "beta", "baseUrl"],
		]) {
			const change = { ...base, edits: [{ path, value: "https://example.invalid/" }] };
			assert.equal((await service({ op: "model-connections.write", change })).status, 403);
		}
		const invitation = await p.app.people.invite(p.owner.actor, {
			requestId: "cred-driver",
			role: "driver",
			resources: "*",
			ttlMs: 60000,
		});
		const peer = await p.login((await p.app.people.redeem(invitation.token!, "Driver")).token);
		assert.equal((await peer.service({ op: "model-connections.read", credentials: true })).status, 403);
		assert.equal((await peer.service({ op: "model-connections.write", change: valid })).status, 403);
		assert.equal(await readFile(p.modelsPath, "utf8"), file);
		assert.equal(p.f.requests.length, 0);
	} finally {
		await p.close();
	}
});

test("Provider credentials: personal mode, built-in protection, account precedence and cold lookup", async () => {
	const p = await product();
	try {
		const { service } = p.owner;
		const change = {
			requestId: "personal",
			action: {
				op: "mode.set" as const,
				mode: "personal" as const,
				expectedVersion: (await p.app.people.settings(p.owner.actor)).version,
			},
		};
		result(await service({ op: "people.write", change }), "people-receipt");
		const read = async () =>
			result(await service({ op: "model-connections.read", credentials: true }), "model-configuration")
				.configuration;
		const before = await read();
		const provider = "openai";
		assert.deepEqual(
			before.credentials?.find((row) => row.provider === provider),
			{ provider, apiKey: false, headerNames: [], headersEditable: false },
		);
		const key = { action: "set" as const, value: "TEST-built-in-opaque" };
		const input = {
			requestId: "builtin",
			edits: [],
			expectedVersion: before.version,
			credentials: { provider, apiKey: key },
		};
		const headers = [{ name: "X-Note", edit: key }];
		assert.equal(
			(
				await service({
					op: "model-connections.write",
					change: { ...input, credentials: { provider, headers } },
				})
			).status,
			403,
		);
		const { lookupProof } = result(
			await service({ op: "model-connections.validate", change: input }),
			"model-validation",
		);
		assert.ok(lookupProof);
		const original = { requestId: input.requestId, lookupProof };
		const receipt = result(
			await service({ op: "model-connections.write", change: input }),
			"model-configuration-receipt",
		).receipt;
		assert.equal(receipt.state, "saved");
		await p.reopen();
		const after = await read();
		assert.equal(after.credentials?.find((row) => row.provider === provider)?.apiKey, true);
		assert.equal(after.version, receipt.version);
		assert.deepEqual(
			result(await service({ op: "model-connections.lookup", original }), "model-configuration-operation")
				.receipt,
			receipt,
		);
		assert.doesNotMatch(JSON.stringify(after), /TEST-built-in/);
		assert.equal((await readFile(p.app.runtime.view().sessionFile)).includes("TEST-built-in-opaque"), false);
		const remove = {
			...input,
			requestId: "restore-builtin",
			expectedVersion: receipt.version,
			credentials: { provider, apiKey: { action: "remove" as const } },
		};
		const saved = result(
			await service({ op: "model-connections.write", change: remove }),
			"model-configuration-receipt",
		).receipt;
		assert.equal(saved.reload, "ready");
		assert.equal((await read()).credentials?.find((row) => row.provider === provider)?.apiKey, false);
		const beta = {
			...input,
			requestId: "account-precedence",
			expectedVersion: saved.version,
			credentials: { provider: "beta", apiKey: key },
		};
		result(await service({ op: "model-connections.write", change: beta }), "model-configuration-receipt");
		assert.equal((await p.source.models().getAuth("beta"))?.auth.apiKey, "local-beta-secret");
		assert.equal(p.f.requests.length, 0);
	} finally {
		await p.close();
	}
});

test("Provider credentials: a proof grants no authority across actors or a role change", async () => {
	const p = await product();
	try {
		const invitation = await p.app.people.invite(p.owner.actor, {
			requestId: "cred-admin",
			role: "admin",
			resources: "*",
			ttlMs: 60000,
		});
		const editor = await p.login((await p.app.people.redeem(invitation.token!, "Editor")).token);
		const before = result(
			await editor.service({ op: "model-connections.read", credentials: true }),
			"model-configuration",
		).configuration;
		const change = {
			requestId: "same-identity",
			expectedVersion: before.version,
			edits: [],
			credentials: {
				provider: "beta",
				apiKey: { action: "set" as const, value: "TEST-readable-only-in-native-file" },
			},
		};
		const validate = { op: "model-connections.validate" as const, change };
		const ownerProof = result(await p.owner.service(validate), "model-validation").lookupProof;
		const proof = result(await editor.service(validate), "model-validation").lookupProof;
		assert.ok(ownerProof && proof && proof !== ownerProof);
		const original = { requestId: change.requestId, lookupProof: proof };
		const demote = {
			requestId: "admin-to-driver",
			action: {
				op: "person.set" as const,
				personId: editor.personId,
				role: "driver" as const,
				resources: "*" as const,
			},
		};
		result(await p.owner.service({ op: "people.write", change: demote }), "people-receipt");
		// A role change retires the old login itself; an authenticated driver is separately denied above.
		for (const reply of [
			await editor.service({ op: "model-connections.write", change }),
			await editor.service({ op: "model-connections.lookup", original }),
		]) {
			assert.equal(reply.status, 401);
			assert.ok(
				"error" in reply.value &&
					reply.value.error.code === "UNAUTHORIZED" &&
					reply.value.error.outcome === "denied",
			);
		}
		assert.doesNotMatch(await readFile(p.modelsPath, "utf8"), /TEST-readable-only/);
		result(await p.owner.service({ op: "model-connections.write", change }), "model-configuration-receipt");
		assert.equal((await p.owner.service({ op: "model-connections.lookup", original })).status, 409);
	} finally {
		await p.close();
	}
});

test("Provider credentials: revocation after publication leaves an unknown receipt, a second device only checks", async () => {
	let revoke: () => Promise<void>;
	let reloads = 0;
	const p = await product(async () => {
		reloads++;
		await revoke();
	});
	try {
		revoke = () => p.app.people.logout(p.owner.actor);
		const link = await p.app.people.invite(p.owner.actor, {
			requestId: "another-device",
			personId: p.owner.personId,
			role: "admin",
			resources: "*",
			ttlMs: 60000,
		});
		const paired = await p.login((await p.app.people.redeem(link.token!)).token);
		const before = result(
			await p.owner.service({ op: "model-connections.read", credentials: true }),
			"model-configuration",
		).configuration;
		const change = {
			requestId: "revoke-after-rename",
			expectedVersion: before.version,
			edits: [],
			credentials: { provider: "beta", apiKey: { action: "set" as const, value: "TEST-post-publish" } },
		};
		const { lookupProof } = result(
			await p.owner.service({ op: "model-connections.validate", change }),
			"model-validation",
		);
		assert.ok(lookupProof);
		const original = { requestId: change.requestId, lookupProof };
		const reply = await p.owner.service({ op: "model-connections.write", change });
		assert.ok("error" in reply.value && reply.value.error.outcome === "unknown");
		assert.match(await readFile(p.modelsPath, "utf8"), /TEST-post-publish/);
		await p.reopen();
		const receipt = result(
			await paired.service({ op: "model-connections.lookup", original }),
			"model-configuration-operation",
		).receipt;
		assert.equal(receipt?.state, "unknown");
		assert.equal(receipt?.reload, "not-confirmed");
		assert.doesNotMatch(JSON.stringify([reply, receipt]), /TEST-post-publish/);
		assert.equal(reloads, 1);
		assert.equal(p.f.requests.length, 0);
	} finally {
		await p.close();
	}
});

test("Provider credentials: an existing model header cannot follow an edit to a sibling's route", async () => {
	const p = await product();
	try {
		const native = JSON.parse((await readFile(p.modelsPath, "utf8")).replace(/^\/\/.*\n/, ""));
		native.providers.branch = {
			api: "openai-completions",
			baseUrl: p.f.endpoint,
			models: [
				{ id: "branch-a", baseUrl: "https://other.invalid/v1", headers: { "X-Old": "TEST-local-model" } },
				{ id: "branch-b" },
			],
		};
		await writeFile(p.modelsPath, JSON.stringify(native));
		const { service } = p.owner;
		const { version: expectedVersion } = result(
			await service({ op: "model-connections.read" }),
			"model-configuration",
		).configuration;
		const change = {
			requestId: "no-silent-move",
			expectedVersion,
			edits: [{ path: ["providers", "branch", "models", 0, "baseUrl"], remove: true as const }],
		};
		assert.equal((await service({ op: "model-connections.validate", change })).status, 403);
		assert.equal((await service({ op: "model-connections.write", change })).status, 403);
		assert.equal(p.f.requests.length, 0);
	} finally {
		await p.close();
	}
});

// This transport must preserve native budget accounting and actor/Session identity;
// the old private model endpoint does not cover this public service boundary.
test("WebUI services: Session budgets use native receipts, exact original intent and current authority", async () => {
	const p = await product();
	try {
		await p.app.runtime
			.root()
			.connect("budget-service-fixture", ["input.submit"])
			.submit({ key: "spent-once", text: "LOCAL BUDGET CHECK" });
		await p.app.runtime.waitForIdle();
		const sessionId = p.app.runtime.view().sessionId;
		const initial = result(
			await p.owner.service({ op: "session-budget.read", sessionId }),
			"session-budget",
		).policy;
		const child = await p.app.sessions.create(p.owner.actor, {
			requestId: "budget-child",
			name: "Budget child",
			cwd: p.f.cwd,
		});
		const change = {
			requestId: "budget-original",
			expectedVersion: initial.version,
			limits: { maxPrimaryAttempts: 0, maxAuxiliaryAttempts: 0, maxConversations: 0 },
			reason: "Capacity review",
		};
		assert.equal(
			result(
				await p.owner.service({ op: "session-budget.lookup", sessionId, original: change }),
				"session-budget-operation",
			).receipt,
			null,
		);
		for (const input of [{ csrf: "wrong" }, { personId: "wrong" }, { serverId: "wrong" }])
			assert.equal(
				(await p.owner.service({ op: "session-budget.write", sessionId, change }, input)).status,
				403,
			);
		const receipt = result(
			await p.owner.service({ op: "session-budget.write", sessionId, change }),
			"session-budget-receipt",
		).receipt;
		assert.equal(receipt.actorId, p.owner.personId);
		assert.deepEqual(receipt.budget, initial.budget);
		assert.deepEqual(
			result(
				await p.owner.service({ op: "session-budget.lookup", sessionId, original: change }),
				"session-budget-operation",
			).receipt,
			receipt,
		);
		assert.deepEqual(
			result(
				await p.owner.service({ op: "session-budget.write", sessionId, change }),
				"session-budget-receipt",
			).receipt,
			receipt,
		);
		for (const original of [
			{ ...change, reason: "Changed intent" },
			{ ...change, expectedVersion: change.expectedVersion + 1 },
			{ ...change, limits: initial.limits },
		])
			assert.equal((await p.owner.service({ op: "session-budget.lookup", sessionId, original })).status, 409);
		assert.equal(
			(
				await p.owner.service({
					op: "session-budget.write",
					sessionId,
					change: { ...change, requestId: "stale-budget" },
				})
			).status,
			409,
		);
		assert.equal(
			result(
				await p.owner.service({ op: "session-budget.lookup", sessionId: child.id, original: change }),
				"session-budget-operation",
			).receipt,
			null,
		);
		assert.deepEqual(
			result(await p.owner.service({ op: "session-budget.read", sessionId: child.id }), "session-budget")
				.policy.limits,
			initial.limits,
		);
		const latest = result(
			await p.owner.service({ op: "session-budget.history", sessionId, limit: 1 }),
			"session-budget-history",
		);
		assert.deepEqual(latest.page.items, [receipt]);
		assert.equal(initial.budget.primaryAttempts, 1);
		assert.deepEqual(
			result(
				await p.owner.service({ op: "session-budget.history", sessionId, beforeVersion: receipt.version }),
				"session-budget-history",
			).page.items,
			[],
		);
		const invitation = await p.app.people.invite(p.owner.actor, {
			requestId: "budget-admin",
			role: "admin",
			resources: "*",
			ttlMs: 60000,
		});
		assert.ok(invitation.token);
		const login = await p.app.people.redeem(invitation.token, "Budget admin");
		const other = await p.login(login.token);
		assert.equal(
			result(
				await other.service({ op: "session-budget.lookup", sessionId, original: change }),
				"session-budget-operation",
			).receipt,
			null,
		);
		await p.app.people.setPerson(p.owner.actor, other.personId, { role: "viewer", resources: "*" });
		assert.equal((await other.service({ op: "session-budget.read", sessionId })).status, 401);
		const viewerInvite = await p.app.people.invite(p.owner.actor, {
			requestId: "budget-viewer",
			personId: other.personId,
			role: "viewer",
			resources: "*",
			ttlMs: 60000,
		});
		assert.ok(viewerInvite.token);
		const viewerSession = await p.app.people.redeem(viewerInvite.token, "Budget viewer");
		const viewer = await p.login(viewerSession.token);
		assert.equal((await viewer.service({ op: "session-budget.read", sessionId })).status, 403);
		assert.equal((await viewer.service({ op: "session-budget.write", sessionId, change })).status, 403);
		assert.equal(p.f.requests.length, 1);
	} finally {
		await p.close();
	}
});

// A final authority failure follows a real native commit; it must not release the UI's original request.
test("WebUI budget publication: post-commit check failure retains an unknown effect", async () => {
	const p = await product();
	try {
		const runtime = p.app.runtime,
			sessionId = runtime.view().sessionId;
		const initial = await runtime.budgetPolicy(() => {});
		const change = {
			requestId: "budget-publication",
			expectedVersion: initial.version,
			limits: { ...initial.limits, maxPrimaryAttempts: initial.limits.maxPrimaryAttempts + 1 },
			reason: "Publication check",
		};
		let checks = 0;
		await executeSessionBudget(
			{
				people: p.app.people,
				actor: p.owner.actor,
				runtimeFor: () => runtime,
				check: () => {
					checks++;
				},
			},
			{ op: "session-budget.write", sessionId, change },
		);
		let observed = 0;
		const original = {
			...change,
			requestId: "budget-unconfirmed",
			expectedVersion: change.expectedVersion + 1,
		};
		await assert.rejects(
			executeSessionBudget(
				{
					people: p.app.people,
					actor: p.owner.actor,
					runtimeFor: () => runtime,
					check: () => {
						if (++observed === checks) throw new WebUiServiceRefusal("FORBIDDEN");
					},
				},
				{ op: "session-budget.write", sessionId, change: original },
			),
			{ code: "UNKNOWN", confirmedNoEffect: false },
		);
		const receipt = result(
			await p.owner.service({ op: "session-budget.lookup", sessionId, original }),
			"session-budget-operation",
		).receipt;
		assert.equal(receipt?.version, original.expectedVersion + 1);
		assert.equal(p.f.requests.length, 0);
	} finally {
		await p.close();
	}
});

// The original request is raw caller intent: changing Person defaults must not make
// an already-created Conversation disappear from lookup or silently create another one.
test("WebUI services: Person defaults apply only on first human creation and preserve cross-Session identities", async () => {
	const p = await product();
	try {
		const old = await p.owner.work({ op: "list" });
		assert.equal(old.kind, "list");
		assert.ok(old.kind === "list" && old.conversations[0]);
		const existing = old.conversations[0];
		const choice = {
			requestId: "my-default",
			expectedVersion: 0,
			model: { provider: "beta", id: "model-001" },
			thinkingLevel: "high" as const,
		};
		const saved = result(
			await p.owner.service({ op: "model-defaults.write", change: choice }),
			"model-defaults-receipt",
		).receipt;
		assert.deepEqual(
			result(
				await p.owner.service({ op: "model-defaults.lookup", original: choice }),
				"model-defaults-operation",
			).receipt,
			saved,
		);
		const original = {
			op: "create" as const,
			requestId: "first-create",
			name: "My default",
			profile: "default",
		};
		const created = await p.owner.work(original);
		assert.equal(created.kind, "reference");
		assert.ok(created.kind === "reference");
		assert.equal((await p.app.runtime.configuration(created.ref)).model, "beta/model-001");
		assert.equal((await p.app.runtime.configuration(existing)).model, "alpha/reasoner");
		assert.equal(p.source.defaults().model, "alpha/reasoner");
		const next = {
			...choice,
			requestId: "changed-default",
			expectedVersion: saved.defaults.version,
			model: { provider: "alpha", id: "reasoner" },
		};
		result(await p.owner.service({ op: "model-defaults.write", change: next }), "model-defaults-receipt");
		const found = await p.owner.work({ op: "conversation.lookup", original });
		assert.equal(found.kind, "conversation.operation");
		assert.ok(found.kind === "conversation.operation");
		assert.deepEqual(found.result, created.ref);
		assert.deepEqual(await p.owner.work(original), created);
		assert.equal((await p.app.runtime.configuration(created.ref)).model, "beta/model-001");
		const invited = await p.app.people.invite(p.owner.actor, {
			requestId: "other-person",
			role: "admin",
			resources: "*",
			ttlMs: 60000,
		});
		assert.ok(invited.token);
		const otherLogin = await p.app.people.redeem(invited.token, "Other");
		const other = await p.login(otherLogin.token);
		assert.equal(
			result(await other.service({ op: "model-defaults.read" }), "model-defaults").defaults.version,
			0,
		);
		assert.equal(
			result(
				await other.service({ op: "model-defaults.lookup", original: choice }),
				"model-defaults-operation",
			).receipt,
			null,
		);
		const child = await p.app.sessions.create(p.owner.actor, {
			requestId: "child-session",
			name: "Original child",
			cwd: p.f.cwd,
		});
		const childWork = await p.owner.work({
			op: "create",
			requestId: "child-work",
			name: "Child work",
			profile: "default",
			sessionId: child.id,
		});
		assert.ok(childWork.kind === "reference");
		const resolution = result(
			await p.owner.service({
				op: "resource.resolve",
				reference: {
					kind: "conversation",
					sessionId: child.id,
					conversationId: childWork.ref.conversationId,
				},
			}),
			"resource",
		).resolution;
		assert.equal(resolution.status, "loaded");
		assert.ok(resolution.status === "loaded");
		assert.deepEqual(resolution.target, childWork.ref);
		assert.notEqual(resolution.target.sessionId, existing.sessionId);
		const list = await p.owner.work({ op: "list" });
		assert.ok(list.kind === "list");
		assert.equal(new Set(list.conversations.map((ref) => ref.sessionId)).size, 2);
		assert.equal(p.f.requests.length, 0);
	} finally {
		await p.close();
	}
});

test("WebUI metadata: exact receipt after rebinding survives reopen; current authority and new effects stay separate", async () => {
	const p = await product();
	try {
		const invitation = await p.app.people.invite(p.owner.actor, {
			requestId: "metadata-admin",
			role: "admin",
			resources: "*",
			ttlMs: 60000,
		});
		assert.ok(invitation.token);
		const admin = await p.login((await p.app.people.redeem(invitation.token, "Metadata admin")).token);
		const rows = await admin.work({ op: "list" });
		assert.ok(rows.kind === "list");
		const target = rows.conversations[0]!;
		const original = {
			op: "conversation.set" as const,
			target,
			input: { name: "First title", expectedVersion: 0, archived: false, requestId: "original-title" },
		};
		const saved = await admin.work(original);
		assert.ok(saved.kind === "metadata");
		const query = { op: "conversation.lookup" as const, original };
		const inspect = async () => {
			const found = await admin.work(query);
			assert.ok(found.kind === "conversation.operation");
			assert.deepEqual(found.result, saved.metadata);
		};
		await inspect();
		const rotated = result(
			await p.owner.service({
				op: "conversation-configuration.write",
				change: { requestId: "rotate", target, selection: { kind: "profile", profile: "default" } },
			}),
			"conversation-configuration-receipt",
		).receipt.ref;
		assert.notEqual(rotated.incarnation, target.incarnation);
		assert.equal(rotated.profile, target.profile);
		await inspect();
		await p.reopen();
		await inspect();
		const hidden = await p.owner.work(query);
		assert.ok(hidden.kind === "conversation.operation");
		assert.equal(hidden.result, null);
		for (const mismatch of [
			{ ...original, target: rotated },
			{ ...original, target: { ...target, profile: "different" } },
			{ ...original, input: { ...original.input, name: "Changed" } },
		]) {
			const wrong = await admin.workReply({ ...query, original: mismatch });
			assert.equal(wrong.status, 409);
			assert.ok("error" in wrong.value && wrong.value.error.code === "CONFLICT");
		}
		const next = {
			...original,
			input: { ...original.input, name: "New title", expectedVersion: 1, requestId: "new-title" },
		};
		const refused = await admin.workReply(next);
		assert.ok("error" in refused.value);
		const current = await admin.work({ ...next, target: rotated });
		assert.ok(current.kind === "metadata" && current.metadata.version === 2);
		await inspect();
		await p.owner.work({ op: "person.set", personId: admin.personId, role: "viewer", resources: "*" });
		const denied = await admin.workReply(query);
		assert.ok("error" in denied.value);
		assert.equal(p.f.requests.length, 0);
	} finally {
		await p.close();
	}
});

// The native binding changes on configuration; HTTP recovery must use the old intent and current authority.
test("WebUI services: Conversation configuration receipts survive later changes and failed post-commit checks", async () => {
	const p = await product();
	try {
		const rows = await p.owner.work({ op: "list" });
		assert.ok(rows.kind === "list");
		const target = rows.conversations[0]!;
		const view = result(
			await p.owner.service({ op: "conversation-configuration.read", target }),
			"conversation-configuration",
		).view;
		assert.equal(view.supportsRequests, true);
		assert.deepEqual(
			view.presets.map((row) => row.id),
			["default"],
		);
		const change = {
			requestId: "original-config",
			target,
			selection: {
				kind: "agent" as const,
				change: { model: "beta/model-001", thinkingLevel: "low" as const },
			},
		};
		const query = { op: "conversation-configuration.lookup" as const, original: change };
		assert.equal(result(await p.owner.service(query), "conversation-configuration-operation").receipt, null);
		const saved = result(
			await p.owner.service({ op: "conversation-configuration.write", change }),
			"conversation-configuration-receipt",
		).receipt;
		assert.notEqual(saved.ref.incarnation, target.incarnation);
		assert.equal((await p.app.runtime.configuration(saved.ref)).model, "beta/model-001");
		const profile = {
			requestId: "preset-config",
			target: saved.ref,
			selection: { kind: "profile" as const, profile: "default" },
		};
		const preset = result(
			await p.owner.service({ op: "conversation-configuration.write", change: profile }),
			"conversation-configuration-receipt",
		).receipt;
		assert.equal((await p.app.runtime.configuration(preset.ref)).model, "alpha/reasoner");
		assert.deepEqual(
			result(await p.owner.service(query), "conversation-configuration-operation").receipt,
			saved,
		);
		assert.ok(
			"error" in
				(
					await p.owner.service({
						...query,
						original: { ...change, selection: { kind: "agent", change: { cwd: p.f.cwd } } },
					})
				).value,
		);
		const child = await p.app.sessions.create(p.owner.actor, {
			requestId: "config-child",
			name: "Config child",
			cwd: p.f.cwd,
		});
		assert.ok(
			"error" in
				(
					await p.owner.service({
						...query,
						original: { ...change, target: { ...target, sessionId: child.id } },
					})
				).value,
		);
		const invitation = await p.app.people.invite(p.owner.actor, {
			requestId: "config-other",
			role: "admin",
			resources: "*",
			ttlMs: 60000,
		});
		assert.ok(invitation.token);
		const session = await p.app.people.redeem(invitation.token, "Other config admin"),
			other = await p.login(session.token);
		assert.equal(result(await other.service(query), "conversation-configuration-operation").receipt, null);
		const lost = {
			requestId: "config-publication",
			target: preset.ref,
			selection: { kind: "agent" as const, change: { model: "beta/model-001" } },
		};
		await assert.rejects(
			executeConversationConfiguration(
				{
					people: p.app.people,
					actor: p.owner.actor,
					workspace: p.app.workspace,
					check: () => {
						if (
							p.app.runtime
								.view()
								.conversations.some(
									(ref) => ref.key === preset.ref.key && ref.incarnation !== preset.ref.incarnation,
								)
						)
							throw Error("publication ended");
					},
				},
				{ op: "conversation-configuration.write", change: lost },
			),
			{ code: "UNKNOWN", confirmedNoEffect: false },
		);
		const recovered = result(
			await p.owner.service({ op: "conversation-configuration.lookup", original: lost }),
			"conversation-configuration-operation",
		).receipt;
		assert.ok(recovered);
		assert.equal((await p.app.runtime.configuration(recovered.ref)).model, "beta/model-001");
		await p.app.people.setPerson(p.owner.actor, other.personId, { role: "viewer", resources: "*" });
		assert.equal((await other.service(query)).status, 401);
		const readerInvitation = await p.app.people.invite(p.owner.actor, {
			requestId: "config-reader",
			role: "viewer",
			resources: "*",
			ttlMs: 60000,
		});
		assert.ok(readerInvitation.token);
		const readerSession = await p.app.people.redeem(readerInvitation.token, "Reader"),
			reader = await p.login(readerSession.token);
		assert.equal((await reader.service(query)).status, 403);
		assert.equal(
			(
				await reader.service({
					op: "conversation-configuration.write",
					change: { ...lost, requestId: "reader-denied", target: recovered.ref },
				})
			).status,
			403,
		);
		assert.equal(p.f.requests.length, 0);
	} finally {
		await p.close();
	}
});

// Invitation recovery must be an authorized observation, never a second mint or secret replay.
test("Profile service applies compatible source revisions and preserves local choices through Fork and promotion", async () => {
	const p = await product();
	try {
		const service = p.owner.service;
		const [target] = await p.app.workspace.bind(p.owner.actor).list();
		assert.ok(target);
		const currentRef = async () => {
			const ref = (await p.app.workspace.bind(p.owner.actor).list()).find(({ key }) => key === target.key);
			assert.ok(ref);
			return ref;
		};
		const read = async () =>
			result(
				await service({ op: "conversation-profile.read", target: await currentRef() }),
				"conversation-profile",
			).view;
		const initial = await read();
		const values = { ...initial.profile.desired, instructions: "Standard instructions" };
		const preset = { id: "release", name: "Release", description: "", values };
		const first = { requestId: "create-release", edits: [{ kind: "create" as const, ...preset }] };
		result(await service({ op: "agent-presets.write", change: first }), "agent-presets-receipt");
		assert.equal(
			result(await service({ op: "agent-presets.lookup", original: first }), "agent-presets-operation")
				.committed,
			true,
		);
		const source = { id: preset.id, revision: 1, values };
		const applied: ConversationProfileState = {
			mode: "append",
			source,
			desired: { ...values, instructions: "Local instructions", plugins: ["missing-facet"] },
			conflicts: [],
		};
		const apply: ProfileChange = { target, requestId: "apply-release", profile: applied };
		const saved = result(
			await service({ op: "conversation-profile.write", change: apply }),
			"conversation-profile-receipt",
		).receipt;
		const update = async (
			expectedRevision: number,
			instructions: string,
			thinkingLevel: "low" | "medium",
		) => {
			const change = {
				requestId: `source-edit-${expectedRevision}`,
				edits: [
					{
						kind: "update" as const,
						...preset,
						expectedRevision,
						values: { ...values, instructions, thinkingLevel },
					},
				],
			};
			result(await service({ op: "agent-presets.write", change }), "agent-presets-receipt");
		};
		await update(1, "New source instructions", "low");
		const snapshot = await p.app.runtime.composedProfile(await currentRef(), () => {});
		assert.equal(snapshot.effective.thinkingLevel, "low");
		const inherited = await read();
		assert.equal(inherited.profile.source.revision, 2);
		assert.equal(inherited.profile.desired.instructions, "Local instructions");
		assert.equal(inherited.effective.thinkingLevel, "low");
		assert.deepEqual(inherited.profile.conflicts, [{ field: "instructions", fromRevision: 1 }]);
		assert.deepEqual(inherited.effective.plugins, []);
		assert.ok(inherited.issues.some((issue) => issue.code === "unavailable-plugin" && !issue.blocking));
		assert.deepEqual(
			result(
				await service({ op: "conversation-profile.lookup", original: apply }),
				"conversation-profile-operation",
			).receipt,
			saved,
		);
		const reviewed = resolveProfileConflict(inherited.profile, "instructions", "local");
		const fork = setConversationProfileMode(reviewed, "fork", inherited.profile.source);
		const forked = result(
			await service({
				op: "conversation-profile.write",
				change: { target: inherited.target, requestId: "fork-release", profile: fork },
			}),
			"conversation-profile-receipt",
		).receipt;
		await update(2, "Revised source instructions", "medium");
		const independent = await read();
		assert.equal(independent.profile.source.revision, 2);
		assert.equal(independent.latestSource?.revision, 3);
		assert.equal(independent.effective.thinkingLevel, "low");
		const promotion = {
			requestId: "promote-release",
			edits: [
				{
					kind: "promote" as const,
					id: "fork-copy",
					name: "Local Release",
					description: "",
					target: forked.ref,
				},
			],
		};
		result(await service({ op: "agent-presets.write", change: promotion }), "agent-presets-receipt");
		const catalog = result(await service({ op: "agent-presets.read" }), "agent-presets").catalog;
		assert.deepEqual(catalog.presets.find((row) => row.id === "fork-copy")?.values, fork.desired);
		assert.ok(independent.latestSource);
		const restored = setConversationProfileMode(independent.profile, "append", independent.latestSource);
		assert.deepEqual(restored.desired, independent.profile.desired);
		const appendChange = { target: independent.target, requestId: "append-release", profile: restored };
		const appended = result(
			await service({ op: "conversation-profile.write", change: appendChange }),
			"conversation-profile-receipt",
		).receipt;
		const blocked = await service({
			op: "conversation-profile.write",
			change: {
				target: appended.ref,
				requestId: "invalid-model",
				profile: { ...restored, desired: { ...restored.desired, model: "unavailable/model" } },
			},
		});
		assert.equal(blocked.status, 400);
		assert.equal((await read()).effective.model, restored.desired.model);
		const deletion = {
			requestId: "delete-release",
			edits: [{ kind: "delete" as const, id: preset.id, expectedRevision: 3 }],
		};
		result(await service({ op: "agent-presets.write", change: deletion }), "agent-presets-receipt");
		const detached = await read();
		assert.equal(detached.profile.mode, "fork");
		assert.equal(detached.sourceDeleted, true);
		assert.deepEqual(detached.profile.desired, restored.desired);
		assert.equal(p.f.requests.length, 0);
	} finally {
		await p.close();
	}
});

test("WebUI services: original invitation lookup is issuer-bound, read-only and secret-free", async () => {
	const p = await product();
	try {
		const original = {
			requestId: "lost-invitation",
			role: "viewer" as const,
			resources: "*" as const,
			ttlMs: 60000,
		};
		const query = { op: "people.invite.lookup" as const, original };
		const before = await p.app.people.list(p.owner.actor);
		assert.equal(result(await p.owner.service(query), "people-invitation").invite, null);
		assert.deepEqual(await p.app.people.list(p.owner.actor), before);
		const created = await p.owner.work({ op: "invite", ...original });
		assert.ok(created.kind === "invite" && created.token);
		const recovered = result(await p.owner.service(query), "people-invitation");
		assert.equal(recovered.issuerId, p.owner.personId);
		assert.equal(recovered.requestId, original.requestId);
		assert.deepEqual(recovered.invite, created.invite);
		assert.equal(JSON.stringify(recovered).includes(created.token), false);
		assert.deepEqual(Object.keys(recovered).sort(), ["invite", "issuerId", "kind", "requestId"]);
		const altered = await p.owner.service({ ...query, original: { ...original, ttlMs: 60001 } });
		assert.ok("error" in altered.value);
		const adminLink = await p.app.people.invite(p.owner.actor, {
			requestId: "lookup-other-admin",
			role: "admin",
			resources: "*",
			ttlMs: 60000,
		});
		assert.ok(adminLink.token);
		const otherSession = await p.app.people.redeem(adminLink.token, "Other admin");
		const other = await p.login(otherSession.token);
		assert.equal(result(await other.service(query), "people-invitation").invite, null);
		const otherInvite = await other.work({ op: "invite", ...original });
		assert.ok(otherInvite.kind === "invite");
		assert.notEqual(otherInvite.invite.id, created.invite.id);
		assert.equal(result(await other.service(query), "people-invitation").invite?.id, otherInvite.invite.id);
		const viewerSession = await p.app.people.redeem(created.token, "Reader");
		const viewer = await p.login(viewerSession.token);
		assert.equal((await viewer.service(query)).status, 403);
		const change = {
			requestId: "role-change",
			action: {
				op: "person.set" as const,
				personId: viewer.personId,
				role: "sender" as const,
				resources: "*" as const,
			},
		};
		assert.equal((await viewer.service({ op: "people.write", change })).status, 403);
		assert.equal(
			result(await p.owner.service({ op: "people.lookup", original: change }), "people-operation").receipt,
			null,
		);
		const receipt = result(await p.owner.service({ op: "people.write", change }), "people-receipt").receipt;
		assert.deepEqual(
			result(await p.owner.service({ op: "people.lookup", original: change }), "people-operation").receipt,
			receipt,
		);
		assert.equal(
			result(await other.service({ op: "people.lookup", original: change }), "people-operation").receipt,
			null,
		);
		assert.equal(
			(
				await p.owner.service({
					op: "people.lookup",
					original: { ...change, action: { ...change.action, role: "driver" } },
				})
			).status,
			409,
		);
		assert.equal((await viewer.service(query)).status, 401);
		let checks = 0;
		const cancellation = {
			requestId: "known-invite-revoke",
			action: { op: "invite.revoke" as const, id: created.invite.id },
		};
		await executePeople(
			{
				people: p.app.people,
				actor: p.owner.actor,
				check: () => {
					checks++;
				},
			},
			{ op: "people.write", change: cancellation },
		);
		let observed = 0;
		const lost = {
			requestId: "lost-invite-revoke",
			action: { op: "invite.revoke" as const, id: otherInvite.invite.id },
		};
		await assert.rejects(
			executePeople(
				{
					people: p.app.people,
					actor: p.owner.actor,
					check: () => {
						if (++observed === checks) throw new WebUiServiceRefusal("FORBIDDEN");
					},
				},
				{ op: "people.write", change: lost },
			),
			{ code: "UNKNOWN", confirmedNoEffect: false },
		);
		assert.equal(
			result(await p.owner.service({ op: "people.lookup", original: lost }), "people-operation").receipt
				?.requestId,
			lost.requestId,
		);
		assert.equal(
			(await p.app.people.list(p.owner.actor)).invites.find((invite) => invite.id === otherInvite.invite.id)
				?.status,
			"revoked",
		);
		await p.app.people.revokePerson(p.owner.actor, other.personId);
		assert.equal((await other.service(query)).status, 401);
		assert.equal(result(await p.owner.service(query), "people-invitation").invite?.status, "redeemed");
		assert.equal((await p.app.people.list(p.owner.actor)).invites.length, before.invites.length + 3);
		assert.equal(p.f.requests.length, 0);
	} finally {
		await p.close();
	}
});
