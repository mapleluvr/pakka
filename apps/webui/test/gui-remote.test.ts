import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash, createPublicKey, verify } from "node:crypto";
import { PNG } from "pngjs";
import jsQR from "jsqr";
import { fixture } from "./fixture.ts";
import { createPocketHttp } from "../src/http.ts";
import { createPocketClient } from "@pakka/client/pocket";
import { verifyGuiNodePing } from "@pakka/protocol/gui";
import { POCKET_VERSION } from "@pakka/protocol/pocket";

import { createWebUiServices } from "../src/webui-services.ts";
const origin = "https://gui.example";
test("unenrolled target reports enrollment capability while refusing a management grant", async () => {
 const m=await fixture();
 const service=await createWebUiServices({runtime:m.runtime,people:m.people,workspace:m.workspace});
 try {
  const capabilities=await service.execute(m.actor,{op:"capabilities"});
  assert.equal(capabilities.kind,"capabilities");
  assert.ok(capabilities.kind === "capabilities" && capabilities.capabilities.features.includes("host-management.enrollment"));
  const token=/pakka_pocket=([^;]+)/.exec(m.admin.cookies)![1];
  const result=await fetch(m.http.origin+"/pakka-webui/host-management/grant",{method:"POST",headers:{"Content-Type":"application/json",Authorization:`Bearer ${token}`,"X-Pakka-Person":m.actor.person.id,"X-Pakka-Server":m.http.serverId},body:"{}"});
  assert.equal(result.status,404);
  assert.equal(m.f.requests.length,0);
 } finally {await service.close(); await m.close();}
});
test("native host grants bind the current login and reject cookie/browser requests", async () => {
	const m = await fixture();
	const calls: string[] = [];
	const http = await createPocketHttp({
		runtime: m.runtime,
		people: m.people,
		workspace: m.workspace,
		hostManagement: {
			targetId: "host-target",
			endpoint: "https://host.example/host-management",
			issue: (loginId, personId) => {
				calls.push(loginId);
				assert.equal(personId, m.actor.person.id);
				return "x".repeat(43);
			},
		},
	});
	const token = /pakka_pocket=([^;]+)/.exec(m.admin.cookies)![1];
	const send = (headers: Record<string, string>) =>
		fetch(http.origin + "/pakka-webui/host-management/grant", {
			method: "POST",
			headers: {
				"Content-Type": "application/json",
				"X-Pakka-Person": m.actor.person.id,
				"X-Pakka-Server": http.serverId,
				...headers,
			},
			body: "{}",
		});
	try {
		assert.equal(
			(await send({ Cookie: m.admin.cookies, Origin: http.origin, "X-Pakka-CSRF": m.admin.csrf })).status,
			403,
		);
		assert.equal((await send({ Authorization: `Bearer ${token}`, Origin: origin })).status, 403);
		const response = await send({ Authorization: `Bearer ${token}` });
		assert.equal(response.status, 200);
		assert.equal((await response.json()).targetId, "host-target");
		assert.equal(calls.length, 1);
		await m.people.logout(m.actor);
		assert.equal((await send({ Authorization: `Bearer ${token}` })).status, 401);
		assert.equal(calls.length, 1);
	} finally {
		await http.close();
		await m.close();
	}
});
test("public ping derives its identity from the signing key and persists across listener starts", async () => {
	const m = await fixture();
	try {
		async function probe() {
			const http = await createPocketHttp({
				runtime: m.runtime,
				people: m.people,
				workspace: m.workspace,
				dataDir: m.f.root,
			});
			try {
				const r = await fetch(http.origin + "/pakka-webui/ping", { headers: { Origin: origin } });
				assert.equal(r.status, 200);
				assert.equal(r.headers.get("cache-control"), "no-store");
				assert.equal(r.headers.get("access-control-allow-origin"), "*");
				assert.equal(r.headers.get("access-control-allow-credentials"), null);
				assert.deepEqual(r.headers.getSetCookie(), []);
				const body = await r.text();
				assert.ok(Buffer.byteLength(body) <= 16384);
				const p = JSON.parse(body),
					der = Buffer.from(p.publicKey, "base64"),
					digest = createHash("sha256").update(der).digest();
				assert.equal(p.nodeId, "node_" + digest.subarray(0, 16).toString("base64url"));
				assert.equal(p.fingerprint, "ed25519-sha256:" + digest.toString("hex"));
				assert.ok(
					verify(
						null,
						Buffer.from(["pakka-ping-v1", p.nodeId, p.bootId, p.timestamp].join("\n")),
						createPublicKey({ key: der, type: "spki", format: "der" }),
						Buffer.from(p.signature, "base64url"),
					),
				);
				assert.equal(await verifyGuiNodePing(p), true);
				assert.equal(await verifyGuiNodePing({ ...p, timestamp: p.timestamp + 1 }), false);
				assert.equal(
					await verifyGuiNodePing({ ...p, fingerprint: "ed25519-sha256:" + "0".repeat(64) }),
					false,
				);
				return p;
			} finally {
				await http.close();
			}
		}
		const first = await probe(),
			second = await probe();
		assert.equal(second.nodeId, first.nodeId);
		assert.equal(second.fingerprint, first.fingerprint);
	} finally {
		await m.close();
	}
});
test("cross-origin bearer exchange, hello, preflight and strict cookie fallback", async () => {
	const m = await fixture();
	try {
		const base = m.http.origin + "/pakka-webui";
		const pre = await fetch(base + "/rpc", {
			method: "OPTIONS",
			headers: {
				Origin: origin,
				"Access-Control-Request-Headers": "authorization,content-type",
				"Access-Control-Request-Method": "POST",
			},
		});
		assert.equal(pre.status, 204);
		assert.match(pre.headers.get("access-control-allow-headers")!, /authorization/i);
		const response = await fetch(base + "/token-exchange", {
			method: "POST",
			headers: { Origin: origin, "Content-Type": "application/json" },
			body: JSON.stringify({ kind: "session", token: /pakka_pocket=([^;]+)/.exec(m.admin.cookies)![1] }),
		});
		assert.equal(response.status, 200);
		assert.deepEqual(response.headers.getSetCookie(), []);
		const grant = await response.json();
		assert.equal(grant.kind, "pakka.token.issued");
		const client = createPocketClient({
			endpoint: base + "/rpc",
			getBearerToken: () => grant.sessionToken,
			csrf: () => {
				throw Error("unexpected cookie access");
			},
			fetch: async (input, init) => {
				assert.equal(init?.credentials, "omit");
				const headers = new Headers(init?.headers);
				headers.set("Origin", origin);
				assert.equal(input, base + "/rpc");
				const r = await fetch(base + "/rpc", { ...init, headers });
				assert.equal(r.headers.get("access-control-allow-origin"), origin);
				assert.equal(r.headers.get("access-control-allow-credentials"), null);
				assert.match(r.headers.get("vary")!, /Origin/i);
				return r;
			},
		});
		const hello = await client.request({ op: "hello" });
		assert.ok(hello.kind === "hello");
		assert.equal(hello.nodeId, grant.nodeId);
		assert.equal((await client.request({ op: "list" })).kind, "list");
		assert.equal(
			(
				await fetch(base + "/modpack", {
					headers: { Authorization: "Bearer invalid", Cookie: m.admin.cookies },
				})
			).status,
			401,
		);
		assert.equal(
			(
				await fetch(base + "/rpc", {
					method: "POST",
					headers: { Origin: origin, Cookie: m.admin.cookies, "Content-Type": "application/json" },
					body: JSON.stringify({ version: POCKET_VERSION, requestId: "cookie", command: { op: "hello" } }),
				})
			).status,
			403,
		);
	} finally {
		await m.close();
	}
});
test("owner-issued pair PNG decodes to exact URI and concurrent redemption issues one device", async (t) => {
	const m = await fixture();
	const http = await createPocketHttp({
		runtime: m.runtime,
		people: m.people,
		workspace: m.workspace,
		ownerId: m.actor.person.id,
	});
	try {
		const base = http.origin + "/pakka-webui";
		const issue = (ttlSeconds?: number) =>
			fetch(base + "/pair", {
				method: "POST",
				headers: {
					Cookie: m.admin.cookies,
					"X-Pakka-CSRF": m.admin.csrf,
					Origin: http.origin,
					"Content-Type": "application/json",
				},
				body: JSON.stringify({ ttlSeconds }),
			});
		const invitation = await m.people.invite(m.actor, {
			requestId: "other-admin",
			role: "admin",
			resources: "*",
			ttlMs: 30000,
		});
		const grant = await fetch(base + "/token-exchange", {
			method: "POST",
			headers: { Origin: origin, "Content-Type": "application/json" },
			body: JSON.stringify({ kind: "invite", token: invitation.token, name: "Other admin" }),
		});
		assert.equal(grant.status, 200);
		const other = await grant.json();
		assert.equal(
			(
				await fetch(base + "/pair", {
					method: "POST",
					headers: {
						Authorization: "Bearer " + other.sessionToken,
						"X-Pakka-Person": other.person.id,
						"X-Pakka-Server": other.serverId,
						Origin: origin,
						"Content-Type": "application/json",
					},
					body: "{}",
				})
			).status,
			403,
		);
		assert.equal((await issue(901)).status, 400);
		assert.equal((await issue(29)).status, 400);
		const r = await issue();
		assert.equal(r.status, 200);
		const pair = await r.json();
		const png = PNG.sync.read(Buffer.from(pair.qrDataUri.split(",")[1], "base64"));
		assert.equal(jsQR.default(new Uint8ClampedArray(png.data), png.width, png.height)?.data, pair.uri);
		const uri = new URL(pair.uri);
		assert.equal(uri.host, "pair");
		assert.equal(uri.searchParams.get("token"), pair.pairToken);
		const redeem = () =>
			fetch(base + "/token-exchange", {
				method: "POST",
				headers: { Origin: origin, "Content-Type": "application/json" },
				body: JSON.stringify({ kind: "pair", token: pair.pairToken }),
			});
		const both = await Promise.all([redeem(), redeem()]);
		assert.deepEqual(both.map((x) => x.status).sort(), [200, 401]);
		const first = await both.find((x) => x.status === 200)!.json();
		assert.equal(first.person.id, m.actor.person.id);
		const devices = async () => (await m.people.settings(m.actor)).devices.map((device) => device.id).sort();
		const beforeLogout = await devices();
		const actor = await m.people.authenticate(first.sessionToken);
		const current = (await m.people.settings(actor)).devices.find((device) => device.current)!.id;
		const native = createPocketClient({
			endpoint: base + "/rpc",
			bearerToken: first.sessionToken,
			fetch: async (input, init) =>
				fetch(input, {
					...init,
					headers: { ...Object.fromEntries(new Headers(init?.headers)), Origin: origin },
				}),
		});
		await native.request({ op: "hello" });
		assert.equal((await native.request({ op: "session.logout" })).kind, "updated");
		assert.deepEqual(
			await devices(),
			beforeLogout.filter((id) => id !== current),
		);
		await assert.rejects(() => m.people.authenticate(first.sessionToken));
		const replacement = await (await issue()).json();
		const exchanged = await fetch(base + "/token-exchange", {
			method: "POST",
			headers: { Origin: origin, "Content-Type": "application/json" },
			body: JSON.stringify({ kind: "pair", token: replacement.pairToken }),
		});
		assert.equal(exchanged.status, 200);
		assert.equal((await devices()).length, beforeLogout.length);
		const expiry = await (await issue(30)).json();
		t.mock.method(Date, "now", () => expiry.expiresAt);
		const expired = await fetch(base + "/token-exchange", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ kind: "pair", token: expiry.pairToken }),
		});
		assert.equal(expired.status, 401);
		t.mock.restoreAll();
		for (let i = 0; i < 8; i++) assert.equal((await issue(30)).status, 200);
		assert.equal((await issue(30)).status, 429);
	} finally {
		await http.close();
		await m.close();
	}
});
