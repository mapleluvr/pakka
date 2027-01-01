import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createHash } from "node:crypto";
import { listenHttp } from "../../../apps/server/src/http-listener.ts";
import { createWebUiServiceClient } from "../src/webui.ts";
import { PocketRemoteError } from "../src/pocket.ts";
import { WEBUI_SERVICE_API, decodeWebUiRequest } from "@pakka/protocol/webui";

test("Generation retry service binds settings, old actions and history to their exact scope", async () => {
	const target = {
		key: "reader",
		sessionId: "s",
		conversationId: "1",
		incarnation: "first",
		profile: "default",
	};
	const change = {
		kind: "action" as const,
		target,
		action: "now" as const,
		requestId: "request",
		revision: "old",
		workId: "original",
		generationId: "g1",
	};
	const receipt = { kind: "generation-retry-receipt", status: "accepted", change };
	let response: unknown = receipt,
		calls = 0;
	const client = createWebUiServiceClient({
		endpoint: "http://127.0.0.1/pakka-webui/services",
		personId: () => "person",
		serverId: () => "server",
		fetch: async (_url, init) => {
			calls++;
			const { requestId } = decodeWebUiRequest(JSON.parse(String(init?.body)));
			return Response.json({ api: WEBUI_SERVICE_API, serverId: "server", requestId, result: response });
		},
	});
	assert.deepEqual(await client.request({ op: "generation-retry.write", change }), receipt);
	for (const diff of [
		{ action: "stop" },
		{ revision: "other" },
		{ requestId: "other" },
		{ target: { ...target, sessionId: "other" } },
	]) {
		response = { ...receipt, change: { ...change, ...diff } };
		await assert.rejects(client.request({ op: "generation-retry.lookup", change }));
	}
	const scope = { kind: "personal" as const },
		policy = { mode: "fixed" as const, exponentialAttempts: 3, fixedAttempts: 20, fixedSeconds: 5 };
	const settings = {
		kind: "generation-retry-settings",
		scope,
		policy,
		source: "personal",
		revision: "r1",
		maxAttempts: 20,
		maxFixedSeconds: 600,
		writable: true,
	};
	response = settings;
	assert.deepEqual(await client.request({ op: "generation-retry.settings", scope }), settings);
	await assert.rejects(
		client.request({ op: "generation-retry.settings", scope: { kind: "conversation", target } }),
	);
	const before = calls;
	for (const bad of [
		{ fixedSeconds: 0 },
		{ exponentialAttempts: -1 },
		{ fixedAttempts: 21 },
		{ fixedSeconds: 601 },
		{ implicit: true },
	])
		await assert.rejects(
			client.request({
				op: "generation-retry.write",
				change: { kind: "policy", requestId: "save", revision: "r1", scope, policy: { ...policy, ...bad } },
			}),
		);
	assert.equal(calls, before);
	const query = { op: "generation-retry.read" as const, target, entryIds: ["4"] };
	const attempt = { attemptId: "retry", trigger: "manual", entryId: "4", state: "done", reason: null };
	const item = {
		workId: "w1",
		generationId: "g1",
		inputEntryId: "1",
		receiptId: null,
		state: "done",
		reason: null,
		retries: 1,
		automatic: 0,
		limit: 0,
		dueAt: null,
		actions: [],
		revision: "t",
		truncated: false,
		attempts: [
			{
				...attempt,
				entryId: "3",
				attemptId: "first",
				state: "failed",
				reason: "overload",
				trigger: "initial",
			},
			attempt,
		],
	};
	const page = { kind: "generation-retry", now: 0, current: null, items: [item], target, truncated: false };
	const paused = {
		...item,
		state: "waiting",
		limit: 1,
		reason: "rate-limit",
		manualAt: 50,
		dueAt: 100,
		actions: ["stop"],
		attempts: [{ ...attempt, reason: "rate-limit", trigger: "initial", state: "failed" }],
		retries: 0,
	};
	response = { ...page, current: paused };
	assert.deepEqual(await client.request(query), response);
	for (const wrong of [{ manualAt: -1 }, { manualAt: 104 }, { actions: ["now"] }]) {
		response = { ...page, current: { ...paused, ...wrong } };
		await assert.rejects(client.request(query));
	}
	response = page;
	assert.deepEqual(await client.request(query), page);
	for (const wrong of [
		{ retries: 0 },
		{ attempts: [attempt, attempt] },
		{ actions: ["now"] },
		{ secret: true },
		{ automatic: 2 },
	]) {
		response = { ...page, items: [{ ...item, ...wrong }] };
		await assert.rejects(client.request(query));
	}
	response = page;
	await assert.rejects(client.request({ ...query, entryIds: ["8"] }));
});

test("Work inspection: check the original person, receipt, target, pinned work and exact page", async () => {
	const target = {
		key: "work",
		sessionId: "session",
		conversationId: "1",
		incarnation: "original",
		profile: "default",
	};
	const cursor = { workId: "work-1", revision: "r1", beforeAttempt: 1, beforeGroup: 0 };
	const query = {
		op: "primary-work.read" as const,
		target,
		receiptId: "receipt",
		workId: cursor.workId,
		cursor,
	};
	const attempt = {
		position: 1,
		attemptId: "a",
		retryOf: null,
		status: "unknown",
		reason: "transport",
		inputTokens: null,
		outputTokens: null,
		providerInputTokens: null,
	};
	const inspection = {
		status: "found",
		workId: cursor.workId,
		revision: cursor.revision,
		entryId: "1",
		unresolved: true,
		eligibility: { status: "denied", reason: "unresolved" },
		attemptCount: 17,
		groupCount: 0,
		attempts: [attempt],
		toolGroups: [],
	};
	const result = {
		kind: "primary-work",
		target,
		actorId: "person",
		receiptId: query.receiptId,
		cursor,
		inspection,
	};
	let response: unknown = result;
	let calls = 0;
	const client = createWebUiServiceClient({
		endpoint: "http://127.0.0.1/pakka-webui/services",
		personId: () => "person",
		serverId: () => "server",
		fetch: async (_url, init) => {
			calls++;
			const { requestId } = decodeWebUiRequest(JSON.parse(String(init?.body)));
			return Response.json({ api: WEBUI_SERVICE_API, requestId, serverId: "server", result: response });
		},
	});
	assert.deepEqual(await client.request(query), result);
	for (const bad of [
		{ actorId: "other" },
		{ receiptId: "other" },
		{ target: { ...target, incarnation: "current" } },
		{ cursor: undefined },
		{ cursor: { ...cursor, revision: "r2" }, inspection: { ...inspection, revision: "r2" } },
		{ inspection: { ...inspection, workId: "work-2" } },
		{ inspection: { ...inspection, inputs: [] } },
		{ inspection: { ...inspection, attempts: [{ ...attempt, requestId: "secret" }] } },
		{ inspection: { ...inspection, attempts: [{ ...attempt, status: "sent" }] } },
		{ inspection: { ...inspection, attempts: [{ ...attempt, position: 2 }] } },
		{ inspection: { ...inspection, attempts: Array(17).fill(attempt) } },
		{ inspection: { ...inspection, nextCursor: cursor } },
		{
			inspection: { ...inspection, unresolved: false, eligibility: { status: "denied", reason: "settled" } },
		},
		{ inspection: { ...inspection, attemptCount: 1 } },
		{ inspection: { ...inspection, eligibility: { status: "continue", reason: "local-refusal" } } },
	]) {
		response = { ...result, ...bad };
		const before = calls;
		await assert.rejects(client.request(query), { code: "UNKNOWN" });
		assert.equal(calls, before + 1);
	}
	const before = calls;
	for (const bad of [
		{ receiptId: "" },
		{ actorId: "other" },
		{ workId: "other" },
		{ cursor: { ...cursor, beforeGroup: -1 } },
	]) {
		await assert.rejects(client.request({ ...query, ...bad }));
	}
	assert.equal(calls, before);
	response = result;
	const controller = new AbortController();
	const late = client.request(query, { signal: controller.signal });
	controller.abort();
	await assert.rejects(late, { code: "UNKNOWN" });
});

test("Provider credentials: old peers cannot silently accept a credential read or validation", async () => {
	let calls = 0;
	const client = createWebUiServiceClient({
		endpoint: "http://127.0.0.1/pakka-webui/services",
		personId: () => "person",
		serverId: () => "server",
		fetch: async (_url, init) => {
			calls++;
			const { requestId, command } = decodeWebUiRequest(JSON.parse(String(init?.body)));
			const result =
				command.op === "model-connections.read"
					? {
							kind: "model-configuration",
							configuration: {
								source: "models.json",
								version: "v",
								document: {},
								protectedPaths: [],
								load: "ready",
							},
						}
					: { kind: "model-validation", validator: "pi-coding-agent-model-runtime", valid: true };
			return Response.json({ api: WEBUI_SERVICE_API, requestId, serverId: "server", result });
		},
	});
	const change = {
		requestId: "credential-test",
		expectedVersion: "v",
		edits: [],
		credentials: { provider: "example", apiKey: { action: "set" as const, value: "synthetic-key" } },
	};
	assert.equal((await client.request({ op: "model-connections.read" })).configuration.load, "ready");
	await assert.rejects(client.request({ op: "model-connections.read", credentials: true }), {
		code: "UNKNOWN",
	});
	await assert.rejects(client.request({ op: "model-connections.validate", change }), { code: "UNKNOWN" });
	await assert.rejects(client.request({ op: "model-connections.lookup", original: change }));
	assert.equal(calls, 3);
});

test("WebUI notification client: exact original, Person and browser subscription are correlated without retry", async () => {
	const target = {
		key: "main",
		sessionId: "session",
		conversationId: "one",
		incarnation: "original",
		profile: "default",
	};
	const subscription = {
		endpoint: "https://fcm.googleapis.com/push/original",
		keys: { p256dh: "B" + "x".repeat(86), auth: "x".repeat(22) },
	};
	const preference = {
		op: "notification.preferences" as const,
		target,
		input: { requestId: "preference", preferences: { chat: false } },
	};
	const registration = {
		op: "notification.subscribe" as const,
		target,
		input: { requestId: "device", subscription },
	};
	const key = createHash("sha256").update(JSON.stringify(subscription)).digest("hex");
	let mode = "valid",
		calls = 0;
	const server = createServer(async (request, response) => {
		const parts: Buffer[] = [];
		for await (const part of request) parts.push(part);
		const envelope = decodeWebUiRequest(JSON.parse(Buffer.concat(parts).toString("utf8")));
		if (envelope.command.op !== "notification.lookup")
			throw Error("Unexpected notification client operation");
		calls++;
		const original = structuredClone(
			envelope.command.original.op === "notification.subscribe" ? registration : preference,
		);
		if (mode === "request") original.input.requestId = "other-request";
		if (mode === "session") original.target.sessionId = "other-session";
		if (mode === "binding" || mode === "empty-binding") original.target.incarnation = "other-binding";
		if (mode === "intent" && original.op === "notification.preferences")
			original.input.preferences.chat = true;
		const status = {
			publicKey: subscription.keys.p256dh,
			preferences: {
				done: true,
				approval: true,
				chat: original.op === "notification.preferences" ? original.input.preferences.chat : true,
				mention: true,
			},
			devices:
				original.op === "notification.subscribe"
					? [{ id: "device", subscriptionKey: mode === "subscription" ? "a".repeat(64) : key }]
					: [],
		};
		response.setHeader("Content-Type", "application/json");
		response.end(
			JSON.stringify({
				api: WEBUI_SERVICE_API,
				requestId: envelope.requestId,
				serverId: "server",
				result: {
					kind: "notification-operation",
					actorId: mode === "actor" || mode === "empty-actor" ? "other" : "person",
					original,
					status: ["absent", "empty-actor", "empty-binding"].includes(mode) ? null : status,
				},
			}),
		);
	});
	const listening = await listenHttp(server, { host: "127.0.0.1" });
	try {
		const client = createWebUiServiceClient({
			endpoint: `http://127.0.0.1:${listening.port}/pakka-webui/services`,
			personId: () => "person",
			serverId: () => "server",
		});
		const query = { op: "notification.lookup" as const, original: preference };
		assert.equal((await client.request(query)).status?.preferences.chat, false);
		mode = "absent";
		assert.equal((await client.request(query)).status, null);
		for (mode of ["actor", "request", "intent", "session", "binding", "empty-actor", "empty-binding"])
			await assert.rejects(client.request(query), { code: "UNKNOWN", outcome: "unknown" });
		mode = "valid";
		assert.equal(
			(await client.request({ op: "notification.lookup", original: registration })).status?.devices[0]
				?.subscriptionKey,
			key,
		);
		mode = "subscription";
		await assert.rejects(client.request({ op: "notification.lookup", original: registration }), {
			code: "UNKNOWN",
			outcome: "unknown",
		});
		assert.equal(calls, 11);
	} finally {
		await new Promise<void>((resolve, reject) => {
			server.close((error) => (error ? reject(error) : resolve()));
			server.closeAllConnections();
		});
	}
});

// The subject is the production HTTP client. A controlled peer exercises semantically valid
// but uncorrelated replies that the shape decoder alone cannot reject.
test("WebUI history client: original Session, content identity, byte range and service version are correlated without retry", async () => {
	const reference = { kind: "conversation" as const, sessionId: "session-a", conversationId: "12" };
	const content = {
		id: "c".repeat(64),
		source: "entry" as const,
		entryId: "9",
		revision: "3",
		path: "/data/text",
		encoding: "text" as const,
		byteLength: 1024,
		previewComplete: false,
	};
	const history = {
		status: "unloaded",
		page: {
			reference,
			sequence: "10",
			entries: [],
			entriesTruncated: false,
			saved: { busy: false, tools: [] },
			usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: null },
		},
	};
	let mode = "valid",
		calls = 0;
	const server = createServer(async (request, response) => {
		const parts: Buffer[] = [];
		for await (const part of request) parts.push(part);
		const parsed = JSON.parse(Buffer.concat(parts).toString("utf8"));
		calls++;
		assert.equal(parsed.api, WEBUI_SERVICE_API);
		const target = mode === "session" ? { ...reference, sessionId: "session-b" } : reference;
		const result =
			parsed.command.op === "resource.history"
				? { kind: "resource-history", history: { ...history, page: { ...history.page, reference: target } } }
				: {
						kind: "resource-content",
						reference: target,
						chunk: {
							reference: mode === "locator" ? { ...content, revision: "4" } : content,
							text: "original",
							offset: mode === "offset" ? 1 : 0,
							nextOffset: mode === "range" ? 32 : 8,
							complete: false,
						},
					};
		response.setHeader("Content-Type", "application/json");
		response.end(
			JSON.stringify({
				api: mode === "version" ? 3 : WEBUI_SERVICE_API,
				requestId: parsed.requestId,
				serverId: "server",
				result,
			}),
		);
	});
	const listening = await listenHttp(server, { host: "127.0.0.1" });
	try {
		const client = createWebUiServiceClient({
			endpoint: `http://127.0.0.1:${listening.port}/pakka-webui/services`,
			personId: () => "person",
			serverId: () => "server",
		});
		const read = { op: "resource.history" as const, reference };
		const range = { op: "resource.content" as const, reference, content, range: { offset: 0, length: 16 } };
		assert.deepEqual((await client.request(read)).history, history);
		assert.equal((await client.request(range)).chunk.text, "original");
		mode = "session";
		for (const command of [read, range])
			await assert.rejects(client.request(command), { code: "UNKNOWN", outcome: "unknown" });
		for (mode of ["locator", "offset", "range"])
			await assert.rejects(client.request(range), { code: "UNKNOWN", outcome: "unknown" });
		mode = "version";
		await assert.rejects(
			client.request(read),
			(error: unknown) =>
				error instanceof PocketRemoteError &&
				error.code === "VERSION_MISMATCH" &&
				error.outcome === "unknown",
		);
		assert.equal(calls, 8);
	} finally {
		await new Promise<void>((resolve, reject) => {
			server.close((error) => (error ? reject(error) : resolve()));
			server.closeAllConnections();
		});
	}
});

// Valid JSON for another binding or intent must not acknowledge a pending configuration.
test("WebUI configuration client: correlates the original binding and intent even on empty lookup", async () => {
	const target = {
		key: "work",
		sessionId: "session",
		conversationId: "1",
		incarnation: "before",
		profile: "default",
	};
	const original = {
		requestId: "config",
		target,
		selection: { kind: "agent" as const, change: { model: "provider/model", thinkingLevel: "low" as const } },
	};
	const receipt = { actorId: "person", original, ref: { ...target, incarnation: "after" }, at: 1 };
	let mode = "valid",
		calls = 0;
	const server = createServer(async (request, response) => {
		const chunks: Buffer[] = [];
		for await (const chunk of request) chunks.push(chunk);
		const envelope = JSON.parse(Buffer.concat(chunks).toString("utf8"));
		calls++;
		const changed = structuredClone(receipt);
		if (mode === "actor" || mode === "empty-actor") changed.actorId = "other";
		if (mode === "intent") changed.original.selection.change.model = "provider/other";
		if (mode === "binding" || mode === "empty-binding") changed.original.target.incarnation = "other";
		if (mode === "result") changed.ref.conversationId = "2";
		const result = {
			kind: "conversation-configuration-operation",
			actorId: changed.actorId,
			original: changed.original,
			receipt: ["absent", "empty-actor", "empty-binding"].includes(mode) ? null : changed,
		};
		response.setHeader("Content-Type", "application/json");
		response.end(
			JSON.stringify({ api: WEBUI_SERVICE_API, requestId: envelope.requestId, serverId: "server", result }),
		);
	});
	const listening = await listenHttp(server, { host: "127.0.0.1" });
	try {
		const client = createWebUiServiceClient({
			endpoint: `http://127.0.0.1:${listening.port}/pakka-webui/services`,
			personId: () => "person",
			serverId: () => "server",
		});
		const query = { op: "conversation-configuration.lookup" as const, original };
		assert.deepEqual((await client.request(query)).receipt, receipt);
		mode = "absent";
		assert.equal((await client.request(query)).receipt, null);
		for (mode of ["actor", "intent", "binding", "result", "empty-actor", "empty-binding"])
			await assert.rejects(client.request(query), { code: "UNKNOWN", outcome: "unknown" });
		assert.equal(calls, 8);
	} finally {
		await new Promise<void>((resolve, reject) => {
			server.close((error) => (error ? reject(error) : resolve()));
			server.closeAllConnections();
		});
	}
});

// Wrong budget receipts can clear an unresolved write, so check correlation through the actual client.
test("WebUI budget client: rejects mismatched Session, person, intent and policy version without retry", async () => {
	const change = {
		requestId: "budget",
		expectedVersion: 0,
		limits: { maxConversations: 4, maxPrimaryAttempts: 6, maxAuxiliaryAttempts: 2 },
		reason: "Reviewed",
	};
	const receipt = {
		version: 1,
		source: "management",
		actorId: "person",
		requestId: change.requestId,
		reason: change.reason,
		at: 1,
		before: change.limits,
		after: change.limits,
		budget: { primaryAttempts: 1, auxiliaryAttempts: 0 },
		conversationCount: 1,
		addedProfiles: [],
	};
	let mode = "valid",
		calls = 0;
	const server = createServer(async (request, response) => {
		const parts: Buffer[] = [];
		for await (const part of request) parts.push(part);
		const parsed = JSON.parse(Buffer.concat(parts).toString("utf8"));
		calls++;
		const changed = structuredClone(receipt);
		if (mode === "actor") changed.actorId = "another-person";
		if (mode === "request") changed.requestId = "another-request";
		if (mode === "version") changed.version = 2;
		if (mode === "intent") changed.reason = "Another intent";
		if (mode === "limits") changed.after = { ...change.limits, maxPrimaryAttempts: 7 };
		response.setHeader("Content-Type", "application/json");
		response.end(
			JSON.stringify({
				api: WEBUI_SERVICE_API,
				requestId: parsed.requestId,
				serverId: "server",
				result: {
					kind: "session-budget-operation",
					sessionId: mode === "session" ? "other-session" : "session",
					receipt:
						mode === "absent" ? null : mode === "source" ? { ...changed, source: ["management"] } : changed,
				},
			}),
		);
	});
	const listening = await listenHttp(server, { host: "127.0.0.1" });
	try {
		const client = createWebUiServiceClient({
			endpoint: `http://127.0.0.1:${listening.port}/pakka-webui/services`,
			personId: () => "person",
			serverId: () => "server",
		});
		const command = { op: "session-budget.lookup" as const, sessionId: "session", original: change };
		assert.deepEqual((await client.request(command)).receipt, receipt);
		mode = "absent";
		assert.equal((await client.request(command)).receipt, null);
		for (mode of ["actor", "request", "version", "intent", "limits", "session", "source"])
			await assert.rejects(client.request(command), { code: "UNKNOWN", outcome: "unknown" });
		assert.equal(calls, 9);
	} finally {
		await new Promise<void>((resolve, reject) => {
			server.close((error) => (error ? reject(error) : resolve()));
			server.closeAllConnections();
		});
	}
});

// Exercise the shipped client: valid JSON for another request must not acknowledge collaboration.
test("WebUI collaboration client: rejects foreign or altered receipts and empty lookup bindings", async () => {
	const target = {
		key: "work",
		sessionId: "session",
		conversationId: "one",
		incarnation: "original",
		profile: "default",
	};
	const original = {
		requestId: "shared-note",
		target,
		action: { kind: "note" as const, expectedVersion: 0, text: "ORIGINAL" },
	};
	const receipt = {
		actorId: "person",
		original,
		version: 1,
		at: 1,
		result: { kind: "note" as const, version: 1 },
	};
	let mode = "valid",
		calls = 0;
	const server = createServer(async (request, response) => {
		const parts: Buffer[] = [];
		for await (const part of request) parts.push(part);
		const envelope = JSON.parse(Buffer.concat(parts).toString("utf8"));
		calls++;
		const changed = structuredClone(receipt);
		if (mode === "actor" || mode === "empty-actor") changed.actorId = "other";
		if (mode === "request") changed.original.requestId = "other-request";
		if (mode === "intent") changed.original.action.text = "ALTERED";
		if (mode === "session") changed.original.target.sessionId = "other-session";
		if (mode === "binding" || mode === "empty-binding")
			changed.original.target.incarnation = "other-incarnation";
		if (mode === "result") changed.result.version = 2;
		response.setHeader("Content-Type", "application/json");
		response.end(
			JSON.stringify({
				api: WEBUI_SERVICE_API,
				requestId: envelope.requestId,
				serverId: "server",
				result: {
					kind: "collaboration-operation",
					actorId: changed.actorId,
					original: changed.original,
					receipt: ["absent", "empty-actor", "empty-binding"].includes(mode) ? null : changed,
				},
			}),
		);
	});
	const listening = await listenHttp(server, { host: "127.0.0.1" });
	try {
		const client = createWebUiServiceClient({
			endpoint: `http://127.0.0.1:${listening.port}/pakka-webui/services`,
			personId: () => "person",
			serverId: () => "server",
		});
		const query = { op: "collaboration.lookup" as const, original };
		assert.deepEqual((await client.request(query)).receipt, receipt);
		mode = "absent";
		assert.equal((await client.request(query)).receipt, null);
		for (mode of [
			"actor",
			"request",
			"intent",
			"session",
			"binding",
			"result",
			"empty-actor",
			"empty-binding",
		])
			await assert.rejects(client.request(query), { code: "UNKNOWN", outcome: "unknown" });
		assert.equal(calls, 10);
	} finally {
		await new Promise<void>((resolve, reject) => {
			server.close((error) => (error ? reject(error) : resolve()));
			server.closeAllConnections();
		});
	}
});

// A valid but unrelated authority receipt must never release the browser's pending operation.
test("WebUI people client: correlates actor, request and exact permission intent without retry", async () => {
	const original = {
		requestId: "authority-change",
		action: {
			op: "person.set" as const,
			personId: "target",
			role: "viewer" as const,
			resources: ["resource-a", "resource-b"],
		},
	};
	const receipt = { ...original, actorId: "issuer", sessionId: "primary", version: 2, at: 1 };
	let mode = "valid",
		calls = 0;
	const server = createServer(async (request, response) => {
		const parts: Buffer[] = [];
		for await (const part of request) parts.push(part);
		const envelope = JSON.parse(Buffer.concat(parts).toString("utf8"));
		calls++;
		const actorId = mode === "actor" || mode === "empty-actor" ? "other-issuer" : "issuer";
		const requestId = mode === "request" ? "other-request" : original.requestId;
		const action =
			mode === "role"
				? { ...original.action, role: "sender" }
				: mode === "target"
					? { ...original.action, personId: "other-target" }
					: mode === "scope"
						? { ...original.action, resources: "*" }
						: { ...original.action, resources: [...original.action.resources].reverse() };
		const result = {
			kind: "people-operation",
			actorId,
			requestId,
			receipt:
				mode === "absent" || mode === "empty-actor" ? null : { ...receipt, actorId, requestId, action },
		};
		response.setHeader("Content-Type", "application/json");
		response.end(
			JSON.stringify({ api: WEBUI_SERVICE_API, requestId: envelope.requestId, serverId: "server", result }),
		);
	});
	const listening = await listenHttp(server, { host: "127.0.0.1" });
	try {
		const client = createWebUiServiceClient({
			endpoint: `http://127.0.0.1:${listening.port}/pakka-webui/services`,
			personId: () => "issuer",
			serverId: () => "server",
		});
		const query = { op: "people.lookup" as const, original };
		assert.equal((await client.request(query)).receipt?.requestId, original.requestId);
		mode = "absent";
		assert.equal((await client.request(query)).receipt, null);
		for (mode of ["actor", "request", "role", "target", "scope", "empty-actor"])
			await assert.rejects(client.request(query), { code: "UNKNOWN", outcome: "unknown" });
		assert.equal(calls, 8);
	} finally {
		await new Promise<void>((resolve, reject) => {
			server.close((error) => (error ? reject(error) : resolve()));
			server.closeAllConnections();
		});
	}
});

test("Model reference client: only publishes the requested query, provider, offset and revision", async () => {
	const query = { query: "local", provider: "test", offset: 1, revision: "fixed" };
	let override: Partial<typeof query> = {},
		calls = 0;
	const server = createServer(async (request, response) => {
		const parts: Buffer[] = [];
		for await (const part of request) parts.push(part);
		const envelope = decodeWebUiRequest(JSON.parse(Buffer.concat(parts).toString("utf8")));
		calls++;
		response.setHeader("Content-Type", "application/json");
		response.end(
			JSON.stringify({
				api: WEBUI_SERVICE_API,
				requestId: envelope.requestId,
				serverId: "server",
				result: {
					kind: "model-reference",
					page: {
						...query,
						...override,
						status: "ready",
						piVersion: "1.7.0",
						fetchedAt: 1,
						total: 1,
						providers: ["test"],
						models: [],
						nextOffset: null,
					},
				},
			}),
		);
	});
	const listening = await listenHttp(server, { host: "127.0.0.1" });
	try {
		const client = createWebUiServiceClient({
			endpoint: `http://127.0.0.1:${listening.port}/pakka-webui/services`,
			personId: () => "person",
			serverId: () => "server",
		});
		const read = () => client.request({ op: "model-reference.read", query });
		assert.equal((await read()).page.revision, "fixed");
		for (override of [{ query: "other" }, { provider: "elsewhere" }, { offset: 0 }, { revision: "other" }])
			await assert.rejects(read(), { code: "UNKNOWN", outcome: "unknown" });
		assert.equal(calls, 5);
	} finally {
		await new Promise<void>((resolve, reject) => {
			server.close((error) => (error ? reject(error) : resolve()));
			server.closeAllConnections();
		});
	}
});
