import { POCKET_VERSION } from "@pakka/protocol/pocket";
import { test } from "node:test";
import { strict as assert } from "node:assert";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { once } from "node:events";
import { createPocketClient, PocketRemoteError } from "../src/pocket.ts";
import { createWebUiServiceClient } from "../src/webui.ts";
import { createExtensionClient } from "../src/extensions.ts";

const ref = {
	key: "root",
	sessionId: "storage-a",
	conversationId: "c1",
	incarnation: "instance-a",
	profile: "default",
};
const person = { id: "human-a", name: "Alice", role: "sender", resources: ["c1"], active: true };
for (const channel of ["pocket", "webui", "extension-rpc"] as const) {
	test(`${channel}: read delivery, matching errors, caller withdrawal and deadline are distinct`, async () => {
		const requestId = "receipt-check",
			serverId = "server";
		for (const mode of [
			"normal",
			"pre",
			"late",
			"deadline",
			"transport",
			"body",
			"invalid",
			"version",
			"request",
			"identity",
			"result",
			"http",
			"service",
		] as const) {
			const controller = new AbortController();
			const signal = controller.signal;
			let calls = 0;
			const options = {
				personId: () => person.id,
				serverId: () => serverId,
				timeoutMs: mode === "deadline" ? 10 : 5000,
				fetch: async (_url: string | URL | Request, init?: RequestInit) => {
					calls++;
					const cmd = JSON.parse(String(init!.body));
					if (mode === "transport") throw new PocketRemoteError("FORBIDDEN", "denied", "private");
					if (mode === "deadline")
						await new Promise<void>((r) =>
							init!.signal!.addEventListener("abort", () => r(), { once: true }),
						);
					if (mode === "late") controller.abort("private");
					if (mode === "body") return new Response(null, { status: 503 });
					if (mode === "invalid") return new Response("{private");
					const result =
						channel === "webui"
							? { kind: "input-history", target: ref, page: { items: [] } }
							: channel === "extension-rpc"
								? { kind: "registrations", registrations: [] }
								: cmd.command.op === "hello"
									? { kind: "hello", versions: [POCKET_VERSION], person, sessionId: ref.sessionId }
									: { kind: "list", conversations: [] };
					return Response.json(
						{
							[channel === "webui" ? "api" : "version"]: mode === "version" ? 999 : (cmd.api ?? cmd.version),
							requestId: mode === "request" ? "invalid" : cmd.requestId,
							serverId: mode === "identity" && cmd.command.op !== "hello" ? "other" : serverId,
							...(mode === "service"
								? { error: { code: "FORBIDDEN", outcome: "denied", message: "Refused" } }
								: {
										result:
											mode === "result"
												? channel === "webui"
													? { ...result, target: { ...ref, incarnation: "other" } }
													: channel === "pocket"
														? { kind: "hello", versions: [POCKET_VERSION], person, sessionId: ref.sessionId }
														: { kind: "control-operation", receipt: null }
												: result,
									}),
						},
						{ status: mode === "service" ? 403 : mode === "http" || mode === "request" ? 503 : 200 },
					);
				},
			};
			if (mode === "pre") controller.abort("private");
			const input = { requestId, signal };
			const root = "http://localhost/pakka-webui/";
			const run = async () => {
				if (channel === "webui")
					return createWebUiServiceClient({ ...options, endpoint: root + "services" }).request(
						{ op: "input.history", target: ref },
						input,
					);
				if (channel === "extension-rpc")
					return createExtensionClient({ ...options, endpoint: root + "extensions/rpc" }).list(
						undefined,
						input,
					);
				const pocket = createPocketClient({ ...options, endpoint: "http://localhost/pocket/rpc" });
				if (mode === "identity") await pocket.request({ op: "hello" });
				return pocket.request({ op: "list" }, input);
			};
			if (mode === "normal") {
				await run();
				continue;
			}
			await assert.rejects(run(), (e) => {
				assert.ok(e instanceof PocketRemoteError, mode);
				const d = e.diagnostic;
				assert.ok(d, mode);
				assert.equal(d.channel, channel);
				assert.equal(d.handedOff, mode !== "pre");
				assert.equal(
					d.reason,
					mode === "pre" || mode === "late" ? "cancelled" : mode === "invalid" ? "invalid-response" : mode,
					mode,
				);
				assert.equal(
					d.cancellation,
					mode === "pre" || mode === "late" ? "caller" : mode === "deadline" ? "deadline" : null,
				);
				assert.equal(d.stage === "prepare", mode === "pre");
				assert.equal(e.outcome, mode === "pre" || mode === "service" ? "denied" : "unknown");
				assert.equal(
					e.code,
					mode === "service"
						? "FORBIDDEN"
						: mode === "version" && channel === "webui"
							? "VERSION_MISMATCH"
							: "UNKNOWN",
				);
				assert.equal(e.requestId, requestId);
				if (mode === "request" || mode === "identity") assert.equal(d.correlation, "mismatch");
				if (mode === "service" || mode === "late") assert.equal(d.correlation, "matched");
				if (mode === "request") assert.equal(d.httpStatus, 503);
				assert.doesNotMatch(JSON.stringify(d), /private|localhost|receipt-check|reader/);
				return true;
			});
			assert.equal(calls, mode === "pre" ? 0 : mode === "identity" && channel === "pocket" ? 2 : 1);
		}
	});
}

test("only an exact, current write receipt survives caller cancellation across all three transports", async () => {
	const requestId = "write-1",
		serverId = "server";
	const retry = {
		kind: "action" as const,
		target: ref,
		action: "now" as const,
		requestId,
		revision: "r",
		workId: "w",
		generationId: "g",
	};
	const control = {
		extension: "alpha",
		facet: "backend" as const,
		action: "disable" as const,
		requestId,
		expectedGeneration: "g",
	};
	for (const mismatch of [false, true])
		for (const channel of ["pocket", "webui", "extension-rpc"]) {
			const controller = new AbortController();
			const id = mismatch ? "other" : requestId;
			const receipt =
				channel === "pocket"
					? {
							kind: "receipt",
							receipt: { id: "original", requestId: id, actorId: person.id, target: ref, status: "done" },
						}
					: channel === "webui"
						? { kind: "generation-retry-receipt", status: "accepted", change: { ...retry, requestId: id } }
						: {
								kind: "control",
								receipt: {
									...control,
									requestId: id,
									actorId: person.id,
									state: "done",
									publication: { version: "1.1.1", generation: "g2", phase: "disabled" },
								},
							};
			let calls = 0;
			const options = {
				personId: () => person.id,
				serverId: () => serverId,
				fetch: async (_url: RequestInfo | URL, init?: RequestInit) => {
					calls++;
					const cmd = JSON.parse(String(init?.body));
					controller.abort();
					return Response.json({
						requestId: cmd.requestId,
						serverId,
						[channel === "webui" ? "api" : "version"]: cmd.api ?? cmd.version,
						result: receipt,
					});
				},
			};
			const root = "http://localhost/pakka-webui/",
				input = { requestId, signal: controller.signal };
			const pending =
				channel === "pocket"
					? createPocketClient({ ...options, endpoint: "http://localhost/pocket/rpc" }).request(
							{ op: "submit", target: ref, input: { requestId, text: "Test", mode: "prompt" } },
							input,
						)
					: channel === "webui"
						? createWebUiServiceClient({ ...options, endpoint: root + "services" }).request(
								{ op: "generation-retry.write", change: retry },
								input,
							)
						: createExtensionClient({ ...options, endpoint: root + "extensions/rpc" }).control(
								control,
								input,
							);
			if (mismatch)
				await assert.rejects(pending, {
					code: "UNKNOWN",
					outcome: "unknown",
					diagnostic: {
						channel,
						stage: "correlate",
						reason: "result",
						correlation: "mismatch",
						cancellation: "caller",
						handedOff: true,
						httpStatus: 200,
					},
				});
			else assert.ok(await pending);
			assert.equal(calls, 1);
		}
});

async function localServer(handler: (request: IncomingMessage, response: ServerResponse) => void) {
	const server = createServer(handler);
	server.listen(0, "127.0.0.1");
	await once(server, "listening");
	const address = server.address();
	assert.ok(address && typeof address !== "string");
	return {
		endpoint: `http://127.0.0.1:${address.port}/pocket/rpc`,
		close: () =>
			new Promise<void>((resolve, reject) => {
				server.close((error) => (error ? reject(error) : resolve()));
				server.closeAllConnections();
			}),
	};
}

// The browser-safe path must retain instance correlation and send only explicit finite WebUI commands.
test("WebUI fetch client: actual HTTP uses the Pocket wire version and CSRF and reconnect checks the storage instance", async () => {
	const seen: Record<string, unknown>[] = [];
	const server = await localServer((req, res) => {
		const parts: Buffer[] = [];
		req.on("data", (chunk) => parts.push(chunk));
		req.on("end", () => {
			let request: { requestId: string; command: { op: string } };
			try {
				request = JSON.parse(Buffer.concat(parts).toString("utf8"));
			} catch {
				res.destroy();
				return;
			}
			seen.push({ path: req.url, csrf: req.headers["x-pakka-csrf"], ...request });
			const result =
				request.command.op === "hello"
					? { kind: "hello", versions: [POCKET_VERSION], person, sessionId: "storage-a" }
					: { kind: "list", conversations: [ref] };
			res.setHeader("Content-Type", "application/json");
			res.end(
				JSON.stringify({
					version: POCKET_VERSION,
					requestId: request.requestId,
					serverId: "server-a",
					result,
				}),
			);
		});
	});
	try {
		const client = createPocketClient({ endpoint: server.endpoint, csrf: () => "x".repeat(43) });
		const list = await client.reconnect();
		assert.equal(list.kind, "list");
		assert.equal(list.serverId, "server-a");
		assert.equal(seen.length, 2);
		assert.equal(seen[0]!.path, "/pocket/rpc");
		assert.equal(seen[0]!.version, POCKET_VERSION);
		assert.equal(seen[0]!.csrf, "x".repeat(43));
		assert.equal(Object.isFrozen(list), true);
	} finally {
		await server.close();
	}
});

// A connection drop after the server receives a mutation is not proof of refusal and must not auto-replay it.
test("WebUI fetch client: a received mutation followed by disconnect remains unknown with zero automatic retries", async () => {
	let received = 0;
	const server = await localServer((req, res) => {
		req.resume();
		req.on("end", () => {
			received++;
			res.destroy();
		});
	});
	try {
		const client = createPocketClient({ endpoint: server.endpoint });
		await assert.rejects(
			client.request(
				{ op: "submit", target: ref, input: { requestId: "stable-message", text: "Work", mode: "prompt" } },
				{ requestId: "transport-id" },
			),
			(error) =>
				error instanceof PocketRemoteError &&
				error.outcome === "unknown" &&
				error.requestId === "transport-id",
		);
		assert.equal(received, 1);
	} finally {
		await server.close();
	}
});

// HTTP status cannot substitute for a valid correlated protocol refusal; malformed bytes must not be replaced.
test("WebUI fetch client: unrelated errors, wrong target and malformed UTF-8 remain unknown", async () => {
	let mode = "unrelated";
	const server = await localServer((req, res) => {
		req.resume();
		req.on("end", () => {
			res.statusCode = 403;
			res.setHeader("Content-Type", "application/json");
			const body = {
				version: POCKET_VERSION,
				requestId: mode === "unrelated" ? "other" : "rpc",
				serverId: "server-a",
				error: { code: "FORBIDDEN", outcome: "denied", message: "Refused" },
			};
			if (mode === "utf8") {
				const bytes = Buffer.from(JSON.stringify(body));
				const at = bytes.indexOf("Refused");
				bytes[at] = 0xc3;
				bytes[at + 1] = 0x28;
				res.end(bytes);
			} else res.end(JSON.stringify(body));
		});
	});
	try {
		const client = createPocketClient({ endpoint: server.endpoint });
		for (mode of ["unrelated", "utf8"])
			await assert.rejects(
				client.request({ op: "list" }, { requestId: "rpc" }),
				(error) => error instanceof PocketRemoteError && error.outcome === "unknown",
			);
		mode = "correlated";
		await assert.rejects(
			client.request({ op: "list" }, { requestId: "rpc" }),
			(error) => error instanceof PocketRemoteError && error.outcome === "denied",
		);
	} finally {
		await server.close();
	}
});

// A well-formed result for a different resource/profile still cannot confirm a requested human mutation.
test("WebUI fetch client: create/configure/fork results bind the requested resource and profile", async () => {
	let wrong = false;
	const server = await localServer((req, res) => {
		const chunks: Buffer[] = [];
		req.on("data", (chunk) => chunks.push(chunk));
		req.on("end", () => {
			let request: { requestId: string; command: { op: string } };
			try {
				request = JSON.parse(Buffer.concat(chunks).toString("utf8"));
			} catch {
				res.destroy();
				return;
			}
			const next = {
				...ref,
				profile: wrong ? "powerful" : "safe",
				incarnation: "new-instance",
				...(request.command.op === "fork" ? { key: "forked", conversationId: "c2" } : {}),
			};
			res.setHeader("Content-Type", "application/json");
			res.end(
				JSON.stringify({
					version: POCKET_VERSION,
					requestId: request.requestId,
					serverId: "server-a",
					result: { kind: "reference", ref: next },
				}),
			);
		});
	});
	try {
		const client = createPocketClient({ endpoint: server.endpoint });
		for (const command of [
			{ op: "create" as const, requestId: "create", name: "Work", profile: "safe" },
			{ op: "configure" as const, target: ref, profile: "safe" },
			{
				op: "fork" as const,
				target: ref,
				requestId: "fork",
				name: "Alternative",
				profile: "safe",
				entryId: "1",
			},
		]) {
			wrong = false;
			assert.equal((await client.request(command)).kind, "reference");
			wrong = true;
			await assert.rejects(
				client.request(command),
				(error) => error instanceof PocketRemoteError && error.outcome === "unknown",
			);
		}
	} finally {
		await server.close();
	}
});
