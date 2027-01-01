import { test } from "node:test";
import { createServer } from "node:http";
import { listenHttp } from "@pakka/server/http-listener";
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { createRuntime, type Runtime } from "@pakka/agent";
import { createWebUiServiceClient } from "@pakka/client/webui";
import { createPocketClient, PocketRemoteError } from "@pakka/client/pocket";
import {
	WEBUI_SERVICE_API,
	WEBUI_CONTENT_DOWNLOAD_PATH,
	decodeWebUiResponse,
	type ConversationReference,
	type WebUiCommand,
} from "@pakka/protocol/webui";
import { startPocket } from "../src/bootstrap.ts";
import { deferred, fixture } from "../../../packages/agent/test/fixture.ts";
import { runtimeLimits } from "../../../packages/agent/test/runtime-fixture.ts";

type Product = Awaited<ReturnType<typeof startPocket>>;
const address = (ref: { sessionId: string; conversationId: string }): ConversationReference => ({
	kind: "conversation",
	sessionId: ref.sessionId,
	conversationId: ref.conversationId,
});

async function login(app: Product, token: string) {
	const origin = app.http.origin;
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
	const sessionToken = /pakka_pocket=([^;]+)/.exec(cookie)![1]!;
	const actor = await app.people.authenticate(sessionToken);
	const personId = app.people.current(actor).id;
	async function raw(command: WebUiCommand, api: number = WEBUI_SERVICE_API) {
		const requestId = crypto.randomUUID();
		const response = await fetch(origin + "/pakka-webui/services", {
			method: "POST",
			headers: { Origin: origin, Cookie: cookie, "Content-Type": "application/json", "X-Pakka-CSRF": csrf },
			body: JSON.stringify({ api, requestId, binding: { personId, serverId: app.http.serverId }, command }),
		});
		return { status: response.status, value: decodeWebUiResponse(await response.json(), requestId) };
	}
	async function service(command: WebUiCommand) {
		const reply = await raw(command);
		if ("error" in reply.value)
			throw new PocketRemoteError(reply.value.error.code, reply.value.error.outcome, reply.value.requestId);
		assert.equal(reply.status, 200);
		return reply.value.result;
	}
	return { actor, personId, token: sessionToken, cookie, raw, service };
}

test("Authorized assistant text survives a long preview gap and binds only the observed generation", async () => {
	const f = await fixture(),
		release = deferred();
	const answer = "a".repeat(16383) + "🙂中" + "b".repeat(105000) + "end";
	let calls = 0;
	const model = createServer(async (request, response) => {
		for await (const _chunk of request) {
		}
		calls++;
		response.writeHead(200, { "content-type": "text/event-stream" });
		const send = (delta: unknown, finish_reason: string | null = null) =>
			response.write(
				"data: " +
					JSON.stringify({
						id: "sample",
						model: "local-model",
						object: "chat.completion.chunk",
						created: 1730000000,
						choices: [{ index: 0, delta, finish_reason }],
					}) +
					"\n\n",
			);
		send({ role: "assistant" });
		send({ content: answer });
		await release.promise;
		send({}, "stop");
		response.end("data: [DONE]\n\n");
	});
	const port = await listenHttp(model, { host: "127.0.0.1" });
	let app: Product | undefined;
	try {
		app = await startPocket({
			runtime: {
				cwd: f.cwd,
				dataDir: f.dataDir,
				endpoint: "http://127.0.0.1:" + port.port + "/v1",
				apiKey: "local-only",
				model: "local-model",
				limits: runtimeLimits,
			},
			owner: "Owner",
			initial: [{ name: "Output", profile: "default" }],
		});
		const token = app.initialOwner!.token;
		const origin = app.http.origin;
		const rpc = createPocketClient({ endpoint: origin + "/pakka-webui/rpc", bearerToken: token });
		const hello = await rpc.request({ op: "hello" });
		assert.equal(hello.kind, "hello");
		const client = createWebUiServiceClient({
			endpoint: origin + "/pakka-webui/services",
			personId: () => hello.person.id,
			serverId: () => hello.serverId,
			bearerToken: token,
		});
		const list = await rpc.request({ op: "list" });
		assert.equal(list.kind, "list");
		const target = list.conversations[0]!;
		const reference = address(target);
		const command = { op: "resource.assistant-text" as const, reference };
		assert.ok((await client.request({ op: "capabilities" })).capabilities.features.includes(command.op));
		assert.equal((await client.request(command)).status, "absent");
		const submitted = await rpc.request(
			{
				op: "submit",
				target,
				input: { requestId: "one", mode: "prompt", text: "sample" },
			},
			{ requestId: "one" },
		);
		assert.equal(submitted.kind, "receipt");
		const deadline = Date.now() + 8000;
		let part = await client.request(command);
		while (part.status === "absent" && Date.now() < deadline) {
			await new Promise((r) => setTimeout(r, 25));
			part = await client.request(command);
		}
		assert.equal(part.status, "live");
		const { sourceId, partIndex } = part;
		assert.equal(part.offset, 0);
		assert.equal(part.nextOffset, 16383);
		assert.equal(part.partIndex, 0);
		assert.ok(part.more);
		assert.equal(
			(await client.request({ ...command, sourceId: crypto.randomUUID(), partIndex, offset: 0 })).status,
			"absent",
		);
		const read = { ...command, sourceId, partIndex };
		assert.equal((await client.request({ ...read, offset: 16384 })).status, "absent");
		let text = part.text;
		while (part.more) {
			const next: number = part.nextOffset;
			part = await client.request({ ...read, offset: next });
			assert.equal(part.status, "live");
			assert.equal(part.offset, next);
			text += part.text;
		}
		assert.equal(text, answer);
		release.resolve();
		const done = await rpc.request({ op: "wait", sessionId: target.sessionId, id: submitted.receipt.id });
		assert.equal(done.kind, "receipt");
		assert.equal(done.receipt.status, "done");
		const slot = await client.request({ ...command, sourceId });
		assert.equal(slot.status, "stored");
		const archived = await client.request({
			op: "resource.window",
			reference,
			anchor: slot.entryId,
			limit: 1,
		});
		assert.equal(archived.entries[0]?.messages[slot.messageIndex]?.role, "assistant");
		assert.equal((await client.request(command)).status, "absent");
		const actor = await app.people.authenticate(token);
		await app.people.logout(actor);
		await assert.rejects(client.request({ ...command, sourceId }));
		assert.equal(calls, 1);
	} finally {
		release.resolve();
		await app?.close();
		model.closeAllConnections();
		await new Promise<void>((r) => model.close(() => r()));
		await f.close();
	}
});

// Removing confirmed-source resolution, original identity checks, fork attribution redaction, or read authorization must fail on real HTTP.
test("Reading history: real HTTP and SDK find encoded middle bytes and navigate committed anchors", async () => {
	const f = await fixture();
	const app = await startPocket({
		runtime: {
			cwd: f.cwd,
			dataDir: f.dataDir,
			endpoint: f.endpoint,
			model: "local-model",
			apiKey: "local-only",
			limits: runtimeLimits,
		},
		owner: "Owner",
	});
	try {
		const o = await login(app, app.initialOwner!.token);
		const ref = app.runtime.view().conversations[0]!;
		const reference = address(ref);
		const record = (id: string, text: string) =>
			app.runtime.writeDisplay(
				ref,
				{ namespace: "history", actorId: o.personId, requestId: id, kind: "chat", text },
				() => {},
			);
		const first = await record("first", "前文 NEEDLE");
		const prefix = '\\\n"汉🙂'.repeat(300);
		const middle = await record("middle", prefix + "中段Needle" + "乙".repeat(2000));
		const last = await record("last", "末尾");
		const search = { op: "resource.search" as const, query: "needle", reference, limit: 1 };
		const client = createWebUiServiceClient({
			endpoint: app.http.origin + "/pakka-webui/services",
			bearerToken: o.token,
			personId: () => o.personId,
			serverId: () => app.http.serverId,
		});
		const page = await client.request(search);
		const hit = page.hits[0]!;
		assert.equal(hit.entryId, middle.entryId);
		assert.equal(hit.snippet.slice(hit.start, hit.end), "Needle");
		assert.equal(hit.field, "display");
		assert.ok(hit.content);
		assert.equal(hit.offset, Buffer.byteLength(JSON.stringify(prefix + "中段")) - 2);
		const original = await client.request({
			op: "resource.content",
			reference,
			content: hit.content,
			range: { offset: hit.offset, length: 512 },
		});
		assert.ok(original.chunk.text.startsWith("Needle"));
		assert.ok(page.next);

		const stale = await client.request({ ...search, cursor: "no-such-position" });
		assert.equal(stale.coverage, "changed");
		assert.deepEqual(stale.hits, []);
		assert.equal(
			(await client.request({ ...search, query: "different", cursor: page.next })).coverage,
			"changed",
		);
		const empty = await client.request({ ...search, query: "not-logged-here" });
		assert.equal(empty.coverage, "complete");
		assert.equal(empty.gaps, 0);
		assert.deepEqual(empty.hits, []);
		const aborted = new AbortController();
		aborted.abort();
		await assert.rejects(client.request(search, { signal: aborted.signal }));
		const peerInvite = await app.people.invite(o.actor, {
			requestId: "other-login",
			personId: o.personId,
			role: "admin",
			resources: "*",
			ttlMs: 60000,
		});
		const peer = (await app.people.redeem(peerInvite.token!)).token;
		const second = createWebUiServiceClient({
			endpoint: app.http.origin + "/pakka-webui/services",
			bearerToken: peer,
			personId: () => o.personId,
			serverId: () => app.http.serverId,
		});
		assert.equal((await second.request({ ...search, cursor: page.next })).coverage, "changed");
		assert.equal((await second.request(search)).hits[0]?.entryId, middle.entryId);
		const otherNode = createWebUiServiceClient({
			endpoint: app.http.origin + "/pakka-webui/services",
			bearerToken: peer,
			personId: () => o.personId,
			serverId: () => crypto.randomUUID(),
		});
		await assert.rejects(otherNode.request(search));
		const prior = await client.request({ ...search, cursor: page.next });
		assert.equal(prior.hits[0]?.entryId, first.entryId);
		const window = { op: "resource.window" as const, reference, anchor: middle.entryId, limit: 3 };
		const view = await client.request({ ...window, version: page.version });
		assert.equal(view.status, "ok");
		assert.deepEqual(
			view.entries.map((x) => x.id),
			[first.entryId, middle.entryId, last.entryId],
		);
		assert.deepEqual(view.times, [null, null, null]);
		const added = await record("new", "追加");
		assert.equal((await client.request({ ...search, cursor: page.next })).coverage, "changed");
		assert.equal((await client.request({ ...window, version: view.version })).status, "changed");
		assert.deepEqual(
			(await client.request({ ...window, direction: "newer" })).entries.map((x) => x.id),
			[last.entryId, added.entryId],
		);
		assert.equal(
			(await client.request({ ...window, direction: "older", limit: 1 })).entries[0]?.id,
			first.entryId,
		);
		assert.equal((await client.request({ ...window, anchor: "99999999" })).status, "missing");
		await app.people.logout(o.actor);
		await assert.rejects(client.request({ ...search, cursor: page.next }));
	} finally {
		await app.close();
		await f.close();
	}
});

test("Stored history HTTP: an unloaded original Session is readable without taking its active writer or granting inherited source authority", async () => {
	const f = await fixture();
	const config = {
		cwd: f.cwd,
		dataDir: f.dataDir,
		endpoint: f.endpoint,
		model: "local-model",
		apiKey: "local-only",
		limits: runtimeLimits,
		observation: "lazy" as const,
	};
	let app: Product | undefined;
	let external: Runtime | undefined;
	try {
		app = await startPocket({ runtime: config, owner: "Owner" });
		assert.ok(app.initialOwner);
		let owner = await login(app, app.initialOwner.token);
		const token = owner.token;
		const child = await app.sessions!.create(owner.actor, {
			requestId: "original-source",
			name: "Original Session",
			cwd: f.cwd,
		});
		const root = app.runtime.view().conversations[0]!;
		const childRuntime = app.sessions!.runtimeFor({ sessionId: child.id });
		const childRoot = childRuntime.view().conversations[0]!;
		assert.equal(
			root.conversationId,
			childRoot.conversationId,
			"the two real Sessions deliberately reuse a native number",
		);
		const parent = await app.workspace
			.bind(owner.actor)
			.create({ requestId: "parent", name: "Original work", profile: "default", sessionId: child.id });
		await childRuntime.writeDisplay(
			childRoot,
			{
				namespace: "history",
				actorId: owner.personId,
				requestId: "child-root",
				kind: "chat",
				text: "CHILD-ROOT-ONLY",
			},
			() => {},
		);
		const original = "CHILD-FIRST\n" + '中🙂\\\"\n'.repeat(1200) + "CHILD-LAST";
		await app.runtime.writeDisplay(
			root,
			{
				namespace: "history",
				actorId: owner.personId,
				requestId: "root-only",
				kind: "chat",
				text: "ROOT-ONLY",
			},
			() => {},
		);
		const written = await childRuntime.writeDisplay(
			parent,
			{ namespace: "history", actorId: owner.personId, requestId: "original", kind: "chat", text: original },
			() => {},
		);
		const fork = await app.workspace.bind(owner.actor).fork(parent, {
			requestId: "fork",
			name: "Authorized fork",
			profile: "default",
			sessionId: child.id,
			entryId: written.entryId,
		});
		const invited = await app.people.invite(owner.actor, {
			requestId: "fork-reader",
			role: "viewer",
			resources: [app.people.resourceId(fork)],
			ttlMs: 60000,
		});
		assert.ok(invited.token);
		const viewerToken = (await app.people.redeem(invited.token, "Fork reader")).token;
		const rootFile = app.runtime.view().sessionFile;
		const childFile = childRuntime.view().sessionFile;
		const cwdRoots = childRuntime.directoryRoots(["default"]);
		await app.close();
		app = undefined;
		// Real writer ownership prevents the product from loading this registered Session; the reader must coexist instead.
		external = await createRuntime({
			...config,
			cwdRoots,
			reservedSessionId: child.id,
			reopenSessionFile: childFile,
		});
		app = await startPocket({ runtime: { ...config, reopenSessionFile: rootFile }, owner: "Owner" });
		owner = await login(app, token);
		const viewer = await login(app, viewerToken);
		assert.throws(() => app!.sessions!.runtimeFor(parent), /unavailable/i);
		assert.equal(
			(await app.sessions!.list(owner.actor)).find((row) => row.id === child.id)?.status,
			"unavailable",
		);
		const beforeDatabase = await readFile(childFile);
		const beforeWal = await readFile(childFile + "-wal");

		// A read grant survives owner unavailability. No receipt or work fact is asserted without that owner.
		const probe = { op: "primary-work.read" as const, target: fork, receiptId: "retained-input" };
		const unavailable = await viewer.service(probe);
		assert.equal(unavailable.kind, "primary-work");
		if (unavailable.kind !== "primary-work") throw Error("Wrong result");
		assert.deepEqual(unavailable.inspection, { status: "unavailable" });
		await assert.rejects(viewer.service({ ...probe, target: parent }), { code: "FORBIDDEN" });
		const resolved = await viewer.service({ op: "resource.resolve", reference: address(fork) });
		assert.equal(resolved.kind, "resource");
		if (resolved.kind !== "resource") throw Error("Wrong result");
		assert.equal(resolved.resolution.status, "unloaded", JSON.stringify(resolved));
		assert.equal("history" in resolved.resolution && resolved.resolution.history, "readable");
		assert.equal("target" in resolved.resolution, false);
		assert.throws(() => app!.people.check(owner.actor, "send", app!.people.resourceId(parent)), /denied/i);
		const history = await viewer.service({
			op: "resource.history",
			reference: address(fork),
			options: { maxBytes: 16384 },
		});
		assert.equal(history.kind, "resource-history");
		if (history.kind !== "resource-history" || history.history.status !== "unloaded")
			throw Error("Expected original stored history");
		const page = history.history.page;
		const found = await viewer.service({
			op: "resource.search",
			reference: address(fork),
			query: "child-last",
		});
		if (found.kind !== "resource-search") throw Error("Expected search");
		assert.equal(found.hits[0]?.entryId, written.entryId);
		assert.ok(found.hits[0]?.content);
		assert.equal(found.hits[0].content.sourceConversationId, undefined);
		const around = await viewer.service({
			op: "resource.window",
			reference: address(fork),
			anchor: written.entryId,
			version: found.version,
		});
		if (around.kind !== "resource-window") throw Error("Expected window");
		assert.equal(around.entries.find((e) => e.id === written.entryId)?.sourceConversationId, undefined);
		await assert.rejects(
			viewer.service({ op: "resource.search", reference: address(parent), query: "child-last" }),
		);
		assert.deepEqual(page.reference, address(fork));
		assert.equal("ref" in page, false);
		assert.equal("live" in page, false);
		assert.equal(JSON.stringify(page).includes("ROOT-ONLY"), false);
		const inherited = page.entries.find((entry) => entry.id === written.entryId)!;
		assert.ok(inherited);
		assert.equal(inherited.sourceConversationId, undefined);
		const content = inherited.display?.contentReference;
		assert.ok(content);
		assert.equal(content.sourceConversationId, undefined);
		let rebuilt = "",
			offset = 0;
		while (offset < content.byteLength) {
			const result = await viewer.service({
				op: "resource.content",
				reference: address(fork),
				content,
				range: { offset, length: 1024 },
			});
			assert.equal(result.kind, "resource-content");
			if (result.kind !== "resource-content") throw Error("Wrong result");
			assert.equal(result.chunk.reference.sourceConversationId, undefined);
			assert.ok(result.chunk.nextOffset > offset);
			rebuilt += result.chunk.text;
			offset = result.chunk.nextOffset;
		}
		assert.equal(rebuilt, original);
		// The download path must use the same original identity and read-only owner as bounded RPC.
		const downloadRequest = {
			api: WEBUI_SERVICE_API,
			requestId: "download-history",
			binding: { personId: viewer.personId, serverId: app.http.serverId },
			command: {
				op: "resource.content",
				reference: address(fork),
				content,
				range: { offset: 0, length: 65536 },
			},
		};
		const download = (request: unknown = downloadRequest) =>
			fetch(
				app!.http.origin +
					WEBUI_CONTENT_DOWNLOAD_PATH +
					"?" +
					new URLSearchParams({ request: JSON.stringify(request) }),
				{ headers: { Origin: app!.http.origin, Cookie: viewer.cookie } },
			);
		const attachment = await download();
		assert.equal(attachment.status, 200);
		assert.match(attachment.headers.get("content-disposition") ?? "", /^attachment;/);
		assert.deepEqual(Buffer.from(await attachment.arrayBuffer()), Buffer.from(original));
		for (const request of [
			{ ...downloadRequest, api: WEBUI_SERVICE_API - 1 },
			{ ...downloadRequest, binding: { ...downloadRequest.binding, personId: owner.personId } },
			{ ...downloadRequest, binding: { ...downloadRequest.binding, serverId: "former-server" } },
			{ ...downloadRequest, command: { ...downloadRequest.command, reference: address(parent) } },
			{ ...downloadRequest, command: { ...downloadRequest.command, content: { ...content, revision: "0" } } },
		]) {
			const refused = await download(request);
			assert.notEqual(refused.status, 200);
			assert.equal(refused.headers.get("content-disposition"), null);
			assert.equal((await refused.text()).includes("CHILD-FIRST"), false);
		}
		await assert.rejects(
			viewer.service({
				op: "resource.content",
				reference: address(parent),
				content,
				range: { offset: 0, length: 1024 },
			}),
			{ code: "FORBIDDEN" },
		);
		await assert.rejects(
			viewer.service({
				op: "resource.content",
				reference: address(fork),
				content: { ...content, path: "/data/actorId" },
				range: { offset: 0, length: 1024 },
			}),
		);
		const loaded = await owner.service({ op: "resource.history", reference: address(root) });
		assert.equal(loaded.kind, "resource-history");
		if (loaded.kind !== "resource-history" || loaded.history.status !== "loaded")
			throw Error("Expected existing owner history");
		assert.ok(loaded.history.snapshot.entries.some((entry) => entry.display?.text === "ROOT-ONLY"));
		assert.equal(JSON.stringify(loaded).includes("CHILD-FIRST"), false);
		const otherRoot = await owner.service({ op: "resource.history", reference: address(childRoot) });
		if (otherRoot.kind !== "resource-history" || otherRoot.history.status !== "unloaded")
			throw Error("Expected other Session source");
		assert.ok(otherRoot.history.page.entries.some((entry) => entry.display?.text === "CHILD-ROOT-ONLY"));

		assert.equal(
			otherRoot.history.page.entries.some((entry) => entry.display?.text === "ROOT-ONLY"),
			false,
		);
		const foreign = await viewer.service({ op: "resource.resolve", reference: address(parent) });
		assert.equal(foreign.kind === "resource" && foreign.resolution.status, "forbidden");
		const provenancePath = join(dirname(childFile), "provenance.json");
		const provenance = await readFile(provenancePath, "utf8");
		try {
			await writeFile(
				provenancePath,
				JSON.stringify({ ...JSON.parse(provenance), sessionId: root.sessionId }),
			);
			const mismatch = await owner.service({ op: "resource.resolve", reference: address(parent) });
			assert.equal(mismatch.kind === "resource" && mismatch.resolution.status, "identity-mismatch");
		} finally {
			await writeFile(provenancePath, provenance);
		}
		await app.people.setPerson(owner.actor, viewer.personId, {
			role: "viewer",
			resources: [app.people.resourceId(root)],
		});
		await assert.rejects(viewer.service({ op: "resource.history", reference: address(fork) }), {
			code: "UNAUTHORIZED",
		});
		const revokedDownload = await download();
		assert.equal(revokedDownload.status, 401);
		assert.equal(revokedDownload.headers.get("content-disposition"), null);
		assert.equal((await revokedDownload.text()).includes("CHILD-FIRST"), false);
		const oldApi = await owner.raw({ op: "capabilities" }, 1);
		assert.ok("error" in oldApi.value);
		assert.equal(oldApi.value.error.code, "VERSION_MISMATCH");
		assert.deepEqual(await readFile(childFile), beforeDatabase);
		assert.deepEqual(await readFile(childFile + "-wal"), beforeWal);
		assert.equal(external.view().phase, "ready");
		assert.throws(() => app!.sessions!.runtimeFor(parent), /unavailable/i);
		assert.equal(f.requests.length, 0, "browsing and source resolution never dispatch model work");
	} finally {
		await app?.close();
		await external?.close();
		await f.close();
	}
});
