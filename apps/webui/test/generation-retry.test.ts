import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { fork } from "node:child_process";
import { recoverStorageWriter } from "@pakka/agent";
import { listenHttp } from "@pakka/server/http-listener";
import { mkdir, mkdtemp, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import { createPocketClient } from "@pakka/client/pocket";
import {
	createWebUiServiceClient,
	type GenerationRetryItem,
	type GenerationRetryPolicy,
} from "@pakka/client/webui";
import { startPocket } from "../src/bootstrap.ts";

type Outcome = number | "disconnect" | "tool-fragment" | { error: string };
async function setup(codes: Outcome[], max = 48) {
	const dir = await mkdtemp(join(tmpdir(), "replacement-"));
	const calls: string[] = [];
	let tools = 0;
	const model = createServer(async (req, res) => {
		let b = "";
		for await (const x of req) b += x;
		calls.push(b);
		const code = codes.shift() ?? 200;
		if (code === "disconnect") return res.destroy();
		if (typeof code === "object") {
			res.writeHead(200, { "content-type": "text/event-stream" });
			res.end(`data: ${JSON.stringify({ error: { message: code.error } })}\n\n`);
			return;
		}
		if (code === 429 || code === 431) {
			res.writeHead(429, { "content-type": "application/json", "Retry-After": "2" });
			res.end(
				JSON.stringify({
					error:
						code === 429
							? { message: "TPM quota exceeded; rate limit reached for tokens per minute" }
							: { code: "insufficient_quota", message: "Token quota exhausted; check your billing balance." },
				}),
			);
			return;
		}
		if (typeof code === "number" && code >= 300) {
			res.writeHead(code, { "content-type": "application/json" });
			res.end(JSON.stringify({ error: { type: "server_error", message: "overloaded" } }));
			return;
		}
		res.writeHead(200, { "content-type": "text/event-stream" });
		const send = (delta: object, finish_reason: string | null = null) =>
			res.write(
				"data: " +
					JSON.stringify({
						id: "c" + calls.length,
						object: "chat.completion.chunk",
						created: 1,
						model: "sample",
						choices: [{ index: 0, delta, finish_reason }],
					}) +
					"\n\n",
			);
		send({ role: "assistant" });
		if (code === "tool-fragment") {
			send({
				tool_calls: [
					{ index: 0, id: "partial", type: "function", function: { name: "stamp", arguments: "{" } },
				],
			});
			setTimeout(() => res.destroy(), 160);
			return;
		}
		if (code === 2 || code === 3) {
			send(code === 2 ? { reasoning_content: "read-only" } : { content: "partial answer" });
			setTimeout(() => res.destroy(), 160);
			return;
		}
		if (code === 1) {
			send({
				tool_calls: [
					{ index: 0, id: "stamp", type: "function", function: { name: "stamp", arguments: "{}" } },
				],
			});
			send({}, "tool_calls");
		} else {
			send({ content: "finished" });
			send({}, "stop");
		}
		res.end("data: [DONE]\n\n");
	});
	const addr = await listenHttp(model, { host: "127.0.0.1" });
	const runtime = {
		cwd: dir,
		dataDir: join(dir, "data"),
		endpoint: "http://127.0.0.1:" + addr.port + "/v1",
		apiKey: "fixture",
		model: "sample",
		limits: { maxPrimaryAttempts: max, maxAuxiliaryAttempts: 4, maxConversations: 5 },
		tools: [
			{
				name: "stamp",
				description: "Test tool",
				replay: "unsafe" as const,
				parameters: { type: "object", properties: {} },
				async execute() {
					tools++;
					return "SAVED-ONLY-ONCE";
				},
			},
		],
	};
	let app: Awaited<ReturnType<typeof startPocket>> | undefined, token: string | undefined;
	const close = async () => {
		try {
			await app?.close();
		} finally {
			model.closeAllConnections();
			await new Promise<void>((resolve) => model.close(() => resolve()));
		}
	};
	const open = async () => {
		const file = app?.runtime.view().sessionFile;
		await app?.close();
		app = await startPocket({
			runtime: { ...runtime, ...(file ? { reopenSessionFile: file } : {}) },
			owner: "operator",
			initial: [{ name: "Question", profile: "default" }],
		});
		token ??= app.initialOwner!.token;
		const endpoint = app.http.origin + "/pakka-webui/";
		const rpc = createPocketClient({ endpoint: endpoint + "rpc", bearerToken: token });
		const hello = await rpc.request({ op: "hello" });
		assert.equal(hello.kind, "hello");
		const client = createWebUiServiceClient({
			endpoint: endpoint + "services",
			bearerToken: token,
			personId: () => hello.person.id,
			serverId: () => hello.serverId,
		});
		const row = await rpc.request({ op: "list" });
		assert.equal(row.kind, "list");
		const target = row.conversations[0]!;
		const submit = async (text = "load the stamp") => {
			const requestId = crypto.randomUUID();
			const sent = await rpc.request(
				{ op: "submit", target, input: { requestId, text, mode: "prompt" } },
				{ requestId },
			);
			assert.equal(sent.kind, "receipt");
			const done = await rpc.request({ op: "wait", sessionId: target.sessionId, id: sent.receipt.id });
			assert.equal(done.kind, "receipt");
			return done.receipt;
		};
		const read = () => client.request({ op: "generation-retry.read", target });
		const until = async (state: GenerationRetryItem["state"]) => {
			const end = Date.now() + 10000;
			let current;
			do {
				current = (await read()).current;
				if (current?.state === state) return current;
				await delay(60);
			} while (Date.now() < end);
			throw Error("Expected " + state + " observed " + JSON.stringify(current));
		};
		const action = (r: GenerationRetryItem, action: "now" | "stop" = "now") => ({
			kind: "action" as const,
			requestId: crypto.randomUUID(),
			target,
			workId: r.workId,
			generationId: r.generationId,
			revision: r.revision,
			action,
		});
		const set = async (policy: GenerationRetryPolicy) => {
			const scope = { kind: "conversation" as const, target };
			const { revision } = await client.request({ op: "generation-retry.settings", scope });
			const change = { kind: "policy" as const, requestId: crypto.randomUUID(), scope, revision, policy };
			assert.equal((await client.request({ op: "generation-retry.write", change })).status, "accepted");
			assert.equal((await client.request({ op: "generation-retry.lookup", change })).status, "accepted");
		};
		return { rpc, client, target, read, until, submit, action, set, app, token };
	};
	return { calls, open, close, dir, tools: () => tools };
}

const fixed: GenerationRetryPolicy = {
	mode: "fixed",
	fixedSeconds: 1,
	fixedAttempts: 2,
	exponentialAttempts: 3,
};
test("personal defaults snapshot into a new conversation on either Session; a stale update never overwrites it", async (t) => {
	const h = await setup([503, 200]);
	t.after(h.close);
	const q = await h.open();
	const personal = { kind: "personal" as const },
		before = await q.client.request({ op: "generation-retry.settings", scope: personal });
	assert.equal(before.policy.mode, "off");
	const change = {
		kind: "policy" as const,
		scope: personal,
		revision: before.revision,
		policy: fixed,
		requestId: "defaults",
	};
	assert.equal((await q.client.request({ op: "generation-retry.write", change })).status, "accepted");
	const stale = { ...change, requestId: "stale", policy: { ...fixed, fixedSeconds: 55 } };
	assert.equal((await q.client.request({ op: "generation-retry.write", change: stale })).status, "rejected");
	const settings = (target: typeof q.target) =>
		q.client.request({ op: "generation-retry.settings", scope: { kind: "conversation", target } });
	assert.equal((await settings(q.target)).policy.mode, "off");
	const child = await q.rpc.request({ op: "session.create", requestId: "child", name: "B", cwd: h.dir });
	assert.ok(child.kind === "managed.session" && child.session);
	for (const sessionId of [q.target.sessionId, child.session.id]) {
		const next = await q.rpc.request({
			op: "create",
			name: "sibling",
			requestId: "create-" + sessionId,
			profile: "default",
			sessionId,
		});
		assert.equal(next.kind, "reference");
		const selected = await settings(next.ref);
		assert.equal(selected.source, "personal");
		assert.deepEqual(selected.policy, fixed);
		if (sessionId === child.session.id) {
			const id = "only-once";
			await q.rpc.request(
				{ op: "submit", target: next.ref, input: { requestId: id, text: "child", mode: "prompt" } },
				{ requestId: id },
			);
			const end = Date.now() + 7000;
			let item;
			do {
				await delay(80);
				item = (await q.client.request({ op: "generation-retry.read", target: next.ref })).current;
				if (item?.state === "done") break;
			} while (Date.now() < end);
			assert.equal(item?.state, "done");
			assert.equal(item?.automatic, 1);
		}
	}
	assert.equal(h.calls.length, 2);
});
test("a previously authorized actor loses dispatch and lookup rights without locking the current authorized reader", async (t) => {
	const h = await setup([503]);
	t.after(h.close);
	const q = await h.open();
	await q.set(fixed);
	const invitation = await q.app.people.invite(await q.app.people.authenticate(q.token), {
		requestId: "device",
		role: "admin",
		resources: "*",
		ttlMs: 60000,
	});
	const account = await q.app.people.redeem(invitation.token!, "Member");
	const rpc = createPocketClient({
		endpoint: q.app.http.origin + "/pakka-webui/rpc",
		bearerToken: account.token,
	});
	const hi = await rpc.request({ op: "hello" });
	assert.equal(hi.kind, "hello");
	const service = createWebUiServiceClient({
		endpoint: q.app.http.origin + "/pakka-webui/services",
		bearerToken: account.token,
		serverId: () => hi.serverId,
		personId: () => hi.person.id,
	});
	const sent = await rpc.request(
		{ op: "submit", target: q.target, input: { requestId: "query", text: "query", mode: "prompt" } },
		{ requestId: "query" },
	);
	assert.equal(sent.kind, "receipt");
	await rpc.request({ op: "wait", sessionId: q.target.sessionId, id: sent.receipt.id });
	const req = { op: "generation-retry.read" as const, target: q.target };
	const first = (await service.request(req)).current;
	assert.ok(first?.actions.includes("stop"));
	const owner = (await q.read()).current;
	assert.ok(owner);
	assert.deepEqual(owner.actions, []);
	assert.equal(owner.receiptId, null);
	await q.app.people.revokePerson(await q.app.people.authenticate(q.token), hi.person.id);
	await assert.rejects(service.request(req));
	await delay(1450);
	assert.equal(h.calls.length, 1);
	assert.equal((await q.read()).current?.state, "stopped");
});

test("Retry-After reserves no click: a temporary TPM quota and a billing denial require different handling", async (t) => {
	const h = await setup([429, 431, 429, 200, 502]);
	t.after(h.close);
	const q = await h.open();
	await q.submit();
	const first = await q.until("failed");
	assert.equal(first.reason, "rate-limit");
	assert.ok(first.manualAt);
	assert.equal(first.dueAt, null);
	assert.deepEqual(first.actions, []);
	assert.equal(
		(await q.client.request({ op: "generation-retry.write", change: q.action(first) })).status,
		"rejected",
	);
	await delay(2200);
	assert.deepEqual((await q.read()).current?.actions, ["now"]);
	assert.equal(h.calls.length, 1);
	await q.set(fixed);
	await q.submit("denied");
	const quota = await q.until("failed");
	assert.equal(quota.reason, "quota");
	assert.deepEqual(quota.actions, []);
	await q.submit("temporary");
	const scheduled = await q.until("waiting");
	assert.equal(scheduled.manualAt, scheduled.dueAt);
	assert.deepEqual(scheduled.actions, ["stop"]);
	await delay(1300);
	assert.equal(h.calls.length, 3);
	await q.until("done");
	assert.equal(h.calls.length, 4);
	await q.submit("gateway");
	const gateway = await q.until("waiting");
	assert.deepEqual(gateway.actions, ["now", "stop"]);
	assert.ok(gateway.dueAt);
	assert.equal((await q.until("done")).automatic, 1);
});
test("fallback respects the original retry budget across in-stream errors and a missing status after a completed tool", async (t) => {
	const h = await setup([1, { error: "Service temporarily unavailable. [code=20000]" }, "disconnect", 200]);
	t.after(h.close);
	const q = await h.open();
	await q.set(fixed);
	await q.submit();
	const current = (await q.read()).current!;
	assert.equal(current.state, "waiting");
	const done = await q.until("done");
	assert.deepEqual(
		done.attempts.map((step) => step.trigger),
		["initial", "automatic", "automatic"],
	);
	assert.equal(done.automatic, 2);
	assert.equal(h.calls.length, 4);
	assert.equal(h.tools(), 1);
	for (const body of h.calls.slice(1)) assert.equal(body.split("SAVED-ONLY-ONCE").length, 2);
});

test("a settled but unfamiliar stream error remains manually recoverable with automatic retry off", async (t) => {
	const h = await setup([{ error: "backend error 817" }, 200]);
	t.after(h.close);
	const q = await h.open();
	await q.submit();
	const failed = (await q.read()).current!;
	assert.equal(failed.dueAt, null);
	assert.deepEqual(failed.actions, ["now"]);
	assert.equal(
		(await q.client.request({ op: "generation-retry.write", change: q.action(failed) })).status,
		"accepted",
	);
	assert.equal((await q.until("done")).retries, 1);
	assert.equal(h.calls.length, 2);
});

test("explicit stream refusals do not spend retries", async (t) => {
	const errors = [
		["invalid_api_key", "auth"],
		["insufficient_quota", "quota"],
		["maximum context length exceeded", "context"],
		["invalid_request_error", "rejected"],
	] as const;
	const h = await setup(errors.map(([error]) => ({ error })));
	t.after(h.close);
	const q = await h.open();
	await q.set(fixed);
	for (const [message, reason] of errors) {
		await q.submit(message);
		const item = (await q.read()).current!;
		assert.equal(item.reason, reason);
		assert.deepEqual(item.actions, []);
		assert.equal(item.dueAt, null);
	}
	assert.equal(h.calls.length, errors.length);
});

test("observed answer and tool fragments block fallback; thinking alone can resume until superseded", async (t) => {
	const h = await setup([2, 3, "tool-fragment", 200]);
	t.after(h.close);
	const q = await h.open();
	await q.set(fixed);
	await q.submit();
	const thought = (await q.read()).current!;
	assert.equal(thought.reason, "interrupted");
	assert.equal(thought.state, "waiting");
	assert.deepEqual(thought.actions, ["now", "stop"]);
	for (const prompt of ["partial", "incomplete tool"]) {
		await q.submit(prompt);
		const body = (await q.read()).current!;
		assert.equal(body.state, "unknown");
		assert.deepEqual(body.actions, []);
	}
	assert.equal(h.tools(), 0);
	const next = await q.submit("new request");
	assert.equal(next.status, "done");
	assert.equal(
		(await q.client.request({ op: "generation-retry.write", change: q.action(thought) })).status,
		"rejected",
	);
	assert.equal(h.calls.length, 4);
});

test(
	"only this writer's live dispatch is running; a confirmed replacement with a lost outcome stays counted once",
	{ timeout: 30000 },
	async (t) => {
		const cwd = await mkdtemp(join(tmpdir(), "retry-interrupted-"));
		let calls = 0;
		const provider = createServer(async (req, res) => {
			for await (const _ of req) {
				/* drain */
			}
			if (++calls !== 1) return; // Hold the second HTTP request open across process death.
			res.writeHead(503, { "content-type": "application/json" });
			res.end(JSON.stringify({ error: { type: "server_error", message: "overloaded" } }));
		});
		const addr = await listenHttp(provider, { host: "127.0.0.1" });
		const child = fork(new URL("./generation-retry-child.ts", import.meta.url), [cwd, String(addr.port)], {
			execArgv: ["--experimental-strip-types"],
			silent: true,
		});
		const exit = once(child, "exit");
		child.stdout!.resume();
		child.stderr!.resume();
		t.after(async () => {
			if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
			await exit;
			provider.closeAllConnections();
			await new Promise<void>((resolve) => provider.close(() => resolve()));
		});
		const [msg] = await Promise.race([
			once(child, "message", { signal: AbortSignal.timeout(12000) }),
			exit.then(() => {
				throw Error("writer did not open");
			}),
		]);
		const rpc = createPocketClient({ endpoint: msg.origin + "/pakka-webui/rpc", bearerToken: msg.token });
		const hello = await rpc.request({ op: "hello" });
		assert.equal(hello.kind, "hello");
		const listed = await rpc.request({ op: "list" });
		assert.equal(listed.kind, "list");
		const target = listed.conversations[0]!;
		const bind = (origin: string, id: string) =>
			createWebUiServiceClient({
				endpoint: origin + "/pakka-webui/services",
				bearerToken: msg.token,
				personId: () => hello.person.id,
				serverId: () => id,
			});
		const before = bind(msg.origin, hello.serverId);
		const scope = { kind: "conversation" as const, target };
		const { revision } = await before.request({ op: "generation-retry.settings", scope });
		assert.equal(
			(
				await before.request({
					op: "generation-retry.write",
					change: { kind: "policy", scope, revision, requestId: "enable", policy: fixed },
				})
			).status,
			"accepted",
		);
		await rpc.request(
			{ op: "submit", target, input: { requestId: "q", mode: "prompt", text: "question" } },
			{ requestId: "q" },
		);
		const deadline = Date.now() + 6500;
		while (calls < 2 && Date.now() < deadline) await delay(50);
		assert.equal(calls, 2);
		const read = { op: "generation-retry.read" as const, target };
		const live = (await before.request(read)).current!;
		assert.equal(live.state, "running");
		assert.equal(live.retries, 1);
		const storageDir = dirname(msg.file);
		const claim = JSON.parse(await readFile(join(storageDir, "pakka-writer.json"), "utf8"));
		assert.equal(claim.pid, child.pid);
		child.kill("SIGKILL");
		await exit;
		await recoverStorageWriter({ storageDir, expectedClaim: { pid: claim.pid, nonce: claim.nonce } });
		const app = await startPocket({
			runtime: {
				cwd,
				dataDir: join(cwd, "data"),
				endpoint: "http://127.0.0.1:" + addr.port + "/v1",
				model: "sample",
				apiKey: "fixture",
				reopenSessionFile: msg.file,
			},
			owner: "operator",
			initial: [{ name: "Question", profile: "default" }],
		});
		try {
			const after = await createPocketClient({
				endpoint: app.http.origin + "/pakka-webui/rpc",
				bearerToken: msg.token,
			}).request({ op: "hello" });
			assert.equal(after.kind, "hello");
			const row = (await bind(app.http.origin, after.serverId).request(read)).current!;
			assert.equal(row.generationId, live.generationId);
			assert.equal(row.attempts.at(-1)?.attemptId, live.attempts.at(-1)?.attemptId);
			assert.equal(row.retries, 1);
			assert.equal(row.state, "unknown");
			assert.equal(row.attempts.at(-1)?.state, "unknown");
			assert.deepEqual(row.actions, []);
			await delay(1150);
			assert.equal(calls, 2);
		} finally {
			await app.close();
		}
	},
);

test("a schedule resumes once after reopen, counts actual attempts and never needs a polled reader", async (t) => {
	const h = await setup([503, 503, 200]);
	t.after(h.close);
	const start = await h.open();
	await start.set(fixed);
	await start.submit();
	const waiting = await start.until("waiting");
	assert.equal(waiting.automatic, 0);
	assert.equal(waiting.limit, 2);
	assert.equal(waiting.retries, 0);
	const q = await h.open();
	await delay(3200);
	assert.equal(h.calls.length, 3);
	const done = await q.until("done");
	assert.equal(done.automatic, 2);
	assert.deepEqual(
		done.attempts.map((a) => a.trigger),
		["initial", "automatic", "automatic"],
	);
	assert.ok(done.attempts.every((a) => !!a.entryId));
	assert.equal(
		(await q.client.request({ op: "generation-retry.write", change: q.action(waiting) })).status,
		"rejected",
	);
	await h.open();
	await delay(1150);
	assert.equal(h.calls.length, 3);
});

test("manual takeover uses one decision; stopping a new countdown or sending a correction cancels only that wait", async (t) => {
	const h = await setup([503, 503, 503, 503, 200]);
	t.after(h.close);
	const q = await h.open();
	await q.set(fixed);
	await q.submit();
	const first = await q.until("waiting");
	assert.equal(
		(await q.client.request({ op: "generation-retry.write", change: q.action(first) })).status,
		"accepted",
	);
	const stopped = await q.until("stopped");
	assert.equal(stopped.retries, 1);
	assert.equal(stopped.automatic, 0);
	await q.submit("new work");
	const second = await q.until("waiting");
	const stop = q.action(second, "stop");
	assert.equal((await q.client.request({ op: "generation-retry.write", change: stop })).status, "accepted");
	assert.equal((await q.until("stopped")).retries, 0);
	await q.submit("question");
	await q.until("waiting");
	await q.submit("correction");
	await delay(1650);
	assert.equal(h.calls.length, 5);
	const page = await q.client.request({
		op: "generation-retry.read",
		target: q.target,
		entryIds: [first.inputEntryId, second.inputEntryId],
	});
	assert.equal(page.items.length, 2);
	assert.ok(page.items.every((x) => !x.actions.length && x.dueAt === null));
});

test("budget and permanent refusal prevent another automatic request", async (t) => {
	const h = await setup([401, 503], 2);
	t.after(h.close);
	const q = await h.open();
	await q.set(fixed);
	await q.submit();
	const auth = await q.until("failed");
	assert.equal(auth.reason, "auth");
	assert.deepEqual(auth.actions, []);
	await q.submit("second");
	const exhausted = await q.until("exhausted");
	assert.deepEqual(exhausted.actions, []);
	await delay(1150);
	assert.equal(h.calls.length, 2);
});

test("manual recovery claims one failed generation across two pages, preserves the tool result and survives reopening", async (t) => {
	const h = await setup([1, 503, 200]);
	t.after(h.close);
	const q = await h.open();
	const receipt = await q.submit();
	assert.equal(h.calls.length, 2);
	assert.equal(h.tools(), 1);
	assert.equal(receipt.status, "unanswered");
	const failed = await q.until("failed");
	assert.equal(failed.retries, 0);
	assert.equal(failed.receiptId, receipt.id);
	assert.deepEqual(failed.actions, ["now"]);
	assert.equal(failed.reason, "overload");
	assert.ok(failed.attempts[0]!.entryId);
	const writes = await Promise.all(
		[q.action(failed), q.action(failed)].map((change) =>
			q.client.request({ op: "generation-retry.write", change }),
		),
	);
	assert.deepEqual(writes.map((r) => r.status).sort(), ["accepted", "rejected"]);
	const done = await q.until("done");
	assert.equal(done.generationId, failed.generationId);
	assert.equal(done.retries, 1);
	assert.equal(done.automatic, 0);
	assert.equal(h.tools(), 1);
	assert.equal(h.calls.length, 3);
	assert.ok(h.calls[2]!.includes("SAVED-ONLY-ONCE"));
	assert.equal(JSON.parse(h.calls[2]!).messages.filter((m: { role: string }) => m.role === "user").length, 1);
	const winner = writes.find((r) => r.status === "accepted")!;
	const again = await h.open();
	assert.equal(
		(await again.client.request({ op: "generation-retry.lookup", change: winner.change })).status,
		"accepted",
	);
	for (const entryId of [done.inputEntryId, ...done.attempts.map((a) => a.entryId!)]) {
		assert.ok(entryId);
		const page = await again.client.request({
			op: "generation-retry.read",
			target: again.target,
			entryIds: [entryId],
		});
		assert.equal(page.items[0]?.retries, 1);
	}
	assert.equal(h.tools(), 1);
	assert.equal(h.calls.length, 3);
});
