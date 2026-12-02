import { test } from "node:test";
import { strict as assert } from "node:assert";
import { createHash } from "node:crypto";
import { mkdir, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { POCKET_VERSION } from "@pakka/protocol/pocket";
import { fixture } from "./fixture.ts";
import { createPocketHttp } from "../src/http.ts";
import { createExtensionHost } from "../src/extension-host.ts";
import { createExtensionClient, bindExtensionService } from "@pakka/client/extensions";
import { decodeExtensionResponse } from "@pakka/protocol/extension-rpc";

const empty = { type: "object", properties: {}, required: [] };
const manifest = {
	api: 1,
	id: "http-example",
	version: "1.0.0",
	title: "HTTP example",
	facets: { backend: "backend.mjs", webui: { publicDir: "web", entry: "index.js" } },
	actions: [
		{
			id: "card",
			version: 1,
			scope: "conversation",
			permission: "send",
			effect: "write",
			timeoutMs: 1000,
			input: empty,
			output: { type: "string", maxLength: 80 },
		},
		{
			id: "work",
			version: 1,
			scope: "conversation",
			permission: "send",
			effect: "model",
			timeoutMs: 1000,
			input: empty,
			output: { type: "null" },
		},
	],
	commands: [{ id: "card", title: "Save card", slash: "example-card", action: "card" }],
	interfaces: [
		{ id: "home", title: "Example", scope: "app", slot: "page", export: "Home", navigation: true },
	],
};
async function setup() {
	const m = await fixture(),
		root = join(m.f.root, "http-plugin");
	await mkdir(join(root, "web"), { recursive: true });
	await writeFile(join(root, "manifest.json"), JSON.stringify(manifest));
	await writeFile(join(root, "web/index.js"), 'export function Home(){return "PUBLIC-PLUGIN-CONTENT";}');
	await writeFile(join(root, "private.txt"), "PRIVATE-SERVER-FILE");
	await writeFile(
		join(root, "backend.mjs"),
		`export const actions={card:async c=>{await c.display("card","HTTP-PLUGIN-CARD");return "saved";},work:async c=>{await c.submit({text:"EXPLICIT-EXTENSION-WORK",mode:"prompt"});throw new Error("effect result lost");}};`,
	);
	const extensions = await createExtensionHost({
		runtime: m.runtime,
		people: m.people,
		workspace: m.workspace,
		sources: [{ root }],
	});
	const http = await createPocketHttp({
		runtime: m.runtime,
		people: m.people,
		workspace: m.workspace,
		extensions,
	});
	async function rpc(command: object, auth = m.admin, extra: Record<string, string> = {}) {
		const requestId = crypto.randomUUID(),
			response = await fetch(http.origin + "/pocket/extensions/rpc", {
				method: "POST",
				headers: {
					"Content-Type": "application/json",
					Origin: http.origin,
					Cookie: auth.cookies,
					"X-Pakka-CSRF": auth.csrf,
					...extra,
				},
				body: JSON.stringify({ version: 3, requestId, command }),
			});
		return { response, decoded: decodeExtensionResponse(await response.json(), requestId) };
	}
	return {
		...m,
		root,
		extensions,
		pluginHttp: http,
		extensionRpc: rpc,
		close: async () => {
			await http.close();
			await m.close();
		},
	};
}

test("GUI device binding covers aliases, streams, manifest and assets", async () => {
	const m = await setup();
	try {
		const authorization = "Bearer " + /pakka_pocket=([^;]+)/.exec(m.admin.cookies)![1];
		const bound = {
			Authorization: authorization,
			"X-Pakka-Person": m.actor.person.id,
			"X-Pakka-Server": m.pluginHttp.serverId,
		};
		for (const prefix of ["/pocket", "/pakka-webui"]) {
			for (const [route, command, version] of [
				["/rpc", { op: "list" }, POCKET_VERSION],
				["/extensions/rpc", { op: "list" }, 3],
			] as const) {
				for (const key of ["X-Pakka-Person", "X-Pakka-Server"]) {
					const r = await fetch(m.pluginHttp.origin + prefix + route, {
						method: "POST",
						headers: { ...bound, [key]: "stale", "Content-Type": "application/json" },
						body: JSON.stringify({ version, requestId: "bound", command }),
					});
					assert.equal(r.status, 403, prefix + route + " " + key);
				}
			}
		}
		const stream = "/events?conversationId=" + m.ref.conversationId;
		for (const route of [
			"/pakka-webui/modpack",
			"/pakka-webui/ext-assets/http-example/1.0.0/index.js",
			"/pocket" + stream,
			"/pakka-webui" + stream,
		]) {
			for (const key of ["X-Pakka-Person", "X-Pakka-Server"]) {
				for (const value of [null, "stale"]) {
					const headers = new Headers(bound);
					if (value) headers.set(key, value);
					else headers.delete(key);
					const r = await fetch(m.pluginHttp.origin + route, { headers });
					await r.body?.cancel();
					assert.equal(r.status, 403, route + " " + key);
				}
			}
		}
		const sse =
			m.pluginHttp.origin +
			"/pakka-webui" +
			stream +
			"&expectedPersonId=" +
			m.actor.person.id +
			"&expectedServerId=" +
			m.pluginHttp.serverId;
		for (const headers of [{ Authorization: authorization }, bound]) {
			const r = await fetch(sse, { headers });
			await r.body?.cancel();
			assert.equal(r.status, 200);
		}
		const headersOnly = await fetch(m.pluginHttp.origin + "/pakka-webui" + stream, { headers: bound });
		await headersOnly.body?.cancel();
		assert.equal(headersOnly.status, 200);
		const conflict = await fetch(sse, { headers: { ...bound, "X-Pakka-Person": "stale" } });
		await conflict.body?.cancel();
		assert.equal(conflict.status, 403);
	} finally {
		await m.close();
	}
});

test("GUI versioned assets validate immutable pins and serve only the admitted snapshot", async () => {
	const m = await setup();
	try {
		const base = m.pluginHttp.origin;
		const headers = { Cookie: m.admin.cookies };
		const versionPath = "/pakka-webui/ext-assets/http-example/1.0.0/index.js";
		const response = await fetch(base + versionPath, { headers });
		assert.equal(response.status, 200);
		const bytes = Buffer.from(await response.arrayBuffer());
		const hash = createHash("sha256").update(bytes).digest("hex");
		const etag = '"sha256-' + hash + '"';
		assert.equal(response.headers.get("etag"), etag);
		assert.equal(response.headers.get("cache-control"), "private, no-cache");
		const manifest = await (await fetch(base + "/pakka-webui/modpack", { headers })).json();
		const [asset] = manifest.extensions[0].facets.webui.assets;
		assert.equal(asset.url, versionPath + "?sha256=" + hash);
		const pinned = await fetch(base + asset.url, { headers });
		assert.equal(pinned.status, 200);
		assert.equal(pinned.headers.get("etag"), etag);
		assert.equal(pinned.headers.get("cache-control"), "private, max-age=31536000, immutable");
		assert.deepEqual(Buffer.from(await pinned.arrayBuffer()), bytes);
		assert.equal(
			(await fetch(base + versionPath, { headers: { ...headers, "If-None-Match": etag } })).status,
			304,
		);
		// Republish the same version. The old pin may never return the replacement bytes or a 304.
		const facet = m.extensions.list(m.actor).find((row) => row.facet === "webui")!;
		await writeFile(join(m.root, "web/index.js"), "export const replacement = true;");
		const control = async (action: "reload" | "disable") => {
			const result = await m.extensionRpc({
				op: "control",
				change: {
					extension: facet.manifest.id,
					facet: "webui",
					action,
					requestId: crypto.randomUUID(),
					expectedGeneration: m.extensions.list(m.actor).find((row) => row.facet === "webui")!.generation,
				},
			});
			assert.equal(result.response.status, 200);
		};
		await control("reload");
		const changed = await fetch(base + versionPath, { headers: { ...headers, "If-None-Match": etag } });
		assert.equal(changed.status, 200);
		assert.notEqual(changed.headers.get("etag"), etag);
		assert.equal(await changed.text(), "export const replacement = true;");
		assert.equal(
			(await fetch(base + asset.url, { headers: { ...headers, "If-None-Match": etag } })).status,
			404,
		);
		await symlink(m.root, join(m.root, "web", "escape"), process.platform === "win32" ? "junction" : "dir");
		for (const path of [
			versionPath + "?sha256=" + "0".repeat(64),
			versionPath.replace("index.js", "escape/private.txt"),
			versionPath.replace("1.0.0", "2.0.0"),
		]) {
			const denied = await fetch(base + path, { headers: { ...headers, "If-None-Match": etag } });
			assert.equal(denied.status, 404);
			assert.equal(denied.headers.get("cache-control"), "no-store");
		}
		await control("disable");
		assert.equal((await fetch(base + versionPath, { headers })).status, 404);
		const disabled = await (await fetch(base + "/pakka-webui/modpack", { headers })).json();
		assert.deepEqual(disabled.extensions[0].facets.webui.assets, []);
	} finally {
		await m.close();
	}
});

test(
	"Extension HTTP: current person/resource/CSRF bind calls and accepted assets; viewer and private paths have no effect",
	{ timeout: 15000 },
	async () => {
		const m = await setup();
		try {
			const listed = await m.extensionRpc({ op: "list", target: m.ref });
			assert.equal(listed.response.status, 200);
			assert.ok("result" in listed.decoded && listed.decoded.result.kind === "registrations");
			const token = /pakka_pocket=([^;]+)/.exec(m.admin.cookies)![1];
			const remoteHeaders = {
				Authorization: "Bearer " + token,
				Origin: "https://gui.example",
				"X-Pakka-Person": m.actor.person.id,
				"X-Pakka-Server": m.pluginHttp.serverId,
			};
			const modpack = await fetch(m.pluginHttp.origin + "/pakka-webui/modpack", { headers: remoteHeaders });
			assert.equal(modpack.status, 200);
			const [entry] = (await modpack.json()).extensions;
			const facet = entry.facets.webui;
			const [assetRow] = facet.assets;
			assert.equal(entry.facets.backend, true);
			assert.equal(entry.facets.agent, false);
			assert.equal(facet.entryAsset, "index.js");
			assert.equal(
				facet.bundleSha256,
				createHash("sha256")
					.update(JSON.stringify([facet.entryAsset, facet.styleAssets, facet.assets]))
					.digest("hex"),
			);
			const downloaded = await fetch(
				m.pluginHttp.origin +
					"/pakka-webui/extensions/assets/http-example/webui/" +
					entry.generation +
					"/app/" +
					assetRow.path,
				{ headers: remoteHeaders },
			);
			assert.equal(downloaded.status, 200);
			const bytes = Buffer.from(await downloaded.arrayBuffer());
			assert.equal(assetRow.bytes, bytes.length);
			assert.equal(assetRow.sha256, createHash("sha256").update(bytes).digest("hex"));
			assert.equal(downloaded.headers.get("etag"), '"' + assetRow.sha256 + '"');
			const registration = listed.decoded.result.registrations.find((row) => row.facet === "backend")!;
			const ui = listed.decoded.result.registrations.find((row) => row.facet === "webui")!;
			const call = {
				extension: "http-example",
				generation: registration.generation,
				action: "card",
				requestId: "same-card",
				input: {},
				target: m.ref,
			};
			const saved = await m.extensionRpc({ op: "call", call });
			assert.ok("result" in saved.decoded && saved.decoded.result.kind === "operation");
			assert.equal(saved.decoded.result.operation.state, "done");
			const duplicate = await m.extensionRpc({ op: "call", call });
			assert.ok("result" in duplicate.decoded);
			assert.deepEqual(duplicate.decoded.result, saved.decoded.result);
			const lookup = {
				op: "operationByRequest",
				request: { extension: call.extension, requestId: call.requestId, target: m.ref },
			};
			const found = await m.extensionRpc(lookup);
			assert.equal(found.response.status, 200);
			assert.ok("result" in found.decoded);
			assert.deepEqual(found.decoded.result, saved.decoded.result);
			const wrongResource = await m.extensionRpc({
				...lookup,
				request: { ...lookup.request, target: { ...m.ref, profile: "foreign-profile" } },
			});
			assert.equal(wrongResource.response.status, 403);
			assert.ok("error" in wrongResource.decoded && wrongResource.decoded.error.outcome === "denied");
			const wrongIncarnation = await m.extensionRpc({
				...lookup,
				request: { ...lookup.request, target: { ...m.ref, incarnation: "stale-incarnation" } },
			});
			assert.equal(wrongIncarnation.response.status, 403);
			assert.ok("error" in wrongIncarnation.decoded && wrongIncarnation.decoded.error.outcome === "denied");
			const invitation = await m.people.invite(m.actor, {
				requestId: "viewer",
				role: "viewer",
				resources: [m.ref.conversationId],
				ttlMs: 60000,
			});
			assert.ok(invitation.token);
			const viewer = await m.exchange(invitation.token, "invite", "Viewer");
			const otherActor = await m.extensionRpc(lookup, viewer);
			assert.equal(otherActor.response.status, 403);
			assert.ok("error" in otherActor.decoded && otherActor.decoded.error.outcome === "denied");
			const denied = await m.extensionRpc(
				{ op: "call", call: { ...call, requestId: "viewer-write" } },
				viewer,
			);
			assert.equal(denied.response.status, 403);
			assert.ok("error" in denied.decoded);
			assert.equal(denied.decoded.error.outcome, "denied");
			const csrf = await m.extensionRpc({ op: "call", call }, m.admin, { "X-Pakka-CSRF": "" });
			assert.equal(csrf.response.status, 403);
			const asset = `/pocket/extensions/assets/http-example/webui/${ui.generation}/index.js?conversationId=${m.ref.conversationId}`;
			assert.equal((await fetch(m.pluginHttp.origin + asset)).status, 401);
			assert.match(
				await (await fetch(m.pluginHttp.origin + asset, { headers: { Cookie: viewer.cookies } })).text(),
				/PUBLIC-PLUGIN-CONTENT/,
			);
			assert.equal(
				(
					await fetch(m.pluginHttp.origin + asset.replace("index.js", "private.txt"), {
						headers: { Cookie: m.admin.cookies },
					})
				).status,
				403,
			);
			const snapshot = await m.client.read(m.ref);
			assert.equal(snapshot.entries.filter((e) => e.display?.text === "HTTP-PLUGIN-CARD").length, 1);
			assert.equal(m.f.requests.length, 0);
			const senderInvite = await m.people.invite(m.actor, {
				requestId: "lookup-sender",
				role: "sender",
				resources: [m.ref.conversationId],
				ttlMs: 60000,
			});
			assert.ok(senderInvite.token);
			const sender = await m.exchange(senderInvite.token, "invite", "Lookup sender");
			const senderCall = { ...call, requestId: "sender-card" };
			assert.equal((await m.extensionRpc({ op: "call", call: senderCall }, sender)).response.status, 200);
			const senderLookup = {
				op: "operationByRequest",
				request: { extension: senderCall.extension, requestId: senderCall.requestId, target: m.ref },
			};
			assert.equal((await m.extensionRpc(senderLookup, sender)).response.status, 200);
			const person = (await m.people.list(m.actor)).people.find((row) => row.name === "Lookup sender");
			assert.ok(person);
			await m.people.revokePerson(m.actor, person.id);
			const revokedLookup = await m.extensionRpc(senderLookup, sender);
			assert.equal(revokedLookup.response.status, 401);
			assert.ok("error" in revokedLookup.decoded && revokedLookup.decoded.error.outcome === "denied");
			assert.equal(m.f.requests.length, 0);
		} finally {
			await m.close();
		}
	},
);

test(
	"Extension HTTP: real effect with lost handler result stays unknown through public client; disable seals old generation",
	{ timeout: 15000 },
	async () => {
		const m = await setup();
		try {
			const headers = {
				Origin: m.pluginHttp.origin,
				Cookie: m.admin.cookies,
				"X-Pakka-CSRF": m.admin.csrf,
				"Content-Type": "application/json",
			};
			// Node has no cookie jar. The local forwarding server adds only this test's issued cookie/Origin.
			const { createServer } = await import("node:http");
			const proxy = createServer((req, res) => {
				void (async () => {
					const chunks: Buffer[] = [];
					for await (const chunk of req) chunks.push(Buffer.from(chunk));
					const response = await fetch(m.pluginHttp.origin + "/pocket/extensions/rpc", {
						method: "POST",
						headers,
						body: Buffer.concat(chunks),
					});
					res.writeHead(response.status, { "Content-Type": "application/json" });
					res.end(await response.text());
				})().catch(() => {
					res.writeHead(500);
					res.end();
				});
			});
			await new Promise<void>((resolve) => proxy.listen(0, "127.0.0.1", resolve));
			try {
				const address = proxy.address();
				assert.ok(address && typeof address !== "string");
				const client = createExtensionClient({
					endpoint: `http://127.0.0.1:${address.port}/pocket/extensions/rpc`,
					personId: () => m.actor.person.id,
				});
				const row = (await client.list(m.ref)).find((item) => item.facet === "backend")!;
				const lifetime = new AbortController(),
					memberLifetime = new AbortController();
				const service = bindExtensionService(client, {
					extensionId: row.manifest.id,
					personId: m.actor.person.id,
					serverId: "test-server",
					signal: lifetime.signal,
					backend: () => row,
				});
				const selected = service.forConversation(m.ref, { signal: memberLifetime.signal });
				const card = await selected.call("card", {}, { requestId: "selected-card" });
				assert.deepEqual(await selected.operationByRequest("selected-card"), card);
				const peer = await m.client.create({ requestId: "peer", name: "Peer", profile: "default" });
				await assert.rejects(service.forConversation(peer).operationByRequest("selected-card"));
				assert.throws(() => service.forConversation({ ...m.ref, extra: true } as typeof m.ref));
				memberLifetime.abort();
				await assert.rejects(selected.call("card", {}, { requestId: "closed-member" }));
				await assert.rejects(
					selected.forConversation(peer).call("card", {}, { requestId: "inherited-close" }),
				);
				assert.equal(service.signal.aborted, false);
				lifetime.abort();
				await assert.rejects(service.forConversation(peer).call("card", {}, { requestId: "closed-ui" }));
				assert.equal(
					(await m.client.read(m.ref)).entries.filter((item) => item.display?.text === "HTTP-PLUGIN-CARD")
						.length,
					1,
				);
				assert.equal((await m.client.read(peer)).entries.length, 0);
				const call = {
					extension: row.manifest.id,
					generation: row.generation,
					action: "work",
					requestId: "one-effect",
					input: {},
					target: m.ref,
				};
				const result = await client.call(call);
				assert.equal(result.state, "unknown");
				await m.runtime.waitForIdle();
				assert.deepEqual(await client.call(call), result);
				assert.deepEqual(await client.operation(result.id), result);
				assert.deepEqual(
					await client.operationByRequest({
						extension: call.extension,
						requestId: call.requestId,
						target: m.ref,
					}),
					result,
				);
				assert.equal(m.f.requests.length, 1);
				await client.control({
					extension: row.manifest.id,
					facet: "backend",
					action: "disable",
					expectedGeneration: row.generation,
					requestId: "disable-backend",
				});
				await assert.rejects(
					client.call({ ...call, requestId: "stale" }),
					(error) => !!error && typeof error === "object" && "outcome" in error && error.outcome === "denied",
				);
				assert.equal(m.f.requests.length, 1);
			} finally {
				await new Promise<void>((resolve) => {
					proxy.close(() => resolve());
					proxy.closeAllConnections();
				});
			}
		} finally {
			await m.close();
		}
	},
);
