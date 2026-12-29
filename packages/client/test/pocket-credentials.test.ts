import { POCKET_VERSION } from "@pakka/protocol/pocket";
import { test } from "node:test";
import { strict as assert } from "node:assert";
import { createServer } from "node:http";
import { createPocketClient, PocketRemoteError } from "../src/pocket.ts";
import { createWebUiServiceClient } from "../src/webui.ts";
import { createExtensionClient } from "../src/extensions.ts";
import { WEBUI_SERVICE_API } from "@pakka/protocol/webui";
import { EXTENSION_VERSION } from "@pakka/protocol/extension-rpc";

// A structurally legal but unrelated status must not turn a possibly committed private write into success.
test("WebUI private client: real HTTP requires the original version and replace/clear outcome, with no automatic replay", async () => {
	let requests = 0;
	let status: Record<string, unknown> = { version: 1, configured: true };
	const server = createServer((req, res) => {
		void (async () => {
			let body = "";
			for await (const chunk of req) body += chunk;
			const request: unknown = JSON.parse(body);
			assert.ok(request && typeof request === "object" && "requestId" in request);
			requests++;
			res.setHeader("Content-Type", "application/json");
			res.end(
				JSON.stringify({
					version: POCKET_VERSION,
					requestId: request.requestId,
					serverId: "server",
					result: { kind: "credential", status },
				}),
			);
		})().catch((error) => res.destroy(error));
	});
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	const address = server.address();
	assert.ok(address && typeof address !== "string");
	try {
		const client = createPocketClient({ endpoint: `http://127.0.0.1:${address.port}/pocket/rpc` });
		const command = {
			op: "credential.replace" as const,
			input: { requestId: "replace", expectedVersion: 0, secret: "SYNTHETIC-CLIENT-KEY" },
		};
		const replaced = await client.request(command);
		assert.equal(replaced.kind, "credential");
		for (status of [
			{ version: 2, configured: true },
			{ version: 1, configured: false },
			{ version: 1, configured: true, secret: "SYNTHETIC-LEAK" },
		]) {
			await assert.rejects(
				client.request(command),
				(error) => error instanceof PocketRemoteError && error.outcome === "unknown",
			);
		}
		status = { version: 1, configured: true };
		await assert.rejects(
			client.request({ op: "credential.clear", input: { requestId: "clear", expectedVersion: 0 } }),
			(error) => error instanceof PocketRemoteError && error.outcome === "unknown",
		);
		assert.equal(requests, 5);
	} finally {
		server.closeAllConnections();
		await new Promise<void>((resolve) => server.close(() => resolve()));
	}
});

test("externalAuth transport: permits cross-origin custom fetch without JS bearer/CSRF headers and rejects invalid option combinations", async () => {
	const previousLocation = Object.getOwnPropertyDescriptor(globalThis, "location");
	Object.defineProperty(globalThis, "location", {
		configurable: true,
		value: { origin: "tauri://localhost" },
	});
	try {
		const dummyFetch: typeof fetch = async () => new Response("{}", { status: 200 });
		assert.throws(
			() =>
				createPocketClient({
					endpoint: "http://10.144.0.2:8854/pakka-webui/rpc",
					externalAuth: true,
				}),
			/explicit fetch/,
		);
		assert.throws(
			() =>
				createPocketClient({
					endpoint: "http://10.144.0.2:8854/pakka-webui/rpc",
					externalAuth: true,
					fetch: dummyFetch,
					bearerToken: "a".repeat(43),
				}),
			/cannot be combined/,
		);
		assert.throws(
			() =>
				createWebUiServiceClient({
					endpoint: "http://10.144.0.2:8854/pakka-webui/services",
					externalAuth: true,
					fetch: dummyFetch,
					csrf: () => "b".repeat(43),
					personId: () => "person-1",
					serverId: () => "srv-1",
				}),
			/cannot be combined/,
		);
		assert.throws(
			() =>
				createExtensionClient({
					endpoint: "http://10.144.0.2:8854/pakka-webui/extensions/rpc",
					externalAuth: true,
					personId: () => "person-1",
					serverId: () => "srv-1",
				}),
			/explicit fetch/,
		);

		const seen: Array<{ url: string; credentials?: RequestCredentials; headers: Headers }> = [];
		const customFetch: typeof fetch = async (input, init) => {
			const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
			const headers = new Headers(init?.headers);
			seen.push({ url, credentials: init?.credentials, headers });
			const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
			if (url.endsWith("/pakka-webui/rpc")) {
				const cmd = body.command as { op?: string };
				if (cmd?.op === "hello") {
					return new Response(
						JSON.stringify({
							version: POCKET_VERSION,
							requestId: body.requestId,
							serverId: "srv-1",
							result: {
								kind: "hello",
								versions: [POCKET_VERSION],
								sessionId: "sess-1",
								person: { id: "person-1", name: "Owner", role: "admin", resources: "*", active: true },
							},
						}),
						{ status: 200, headers: { "Content-Type": "application/json" } },
					);
				}
				return new Response(
					JSON.stringify({
						version: POCKET_VERSION,
						requestId: body.requestId,
						serverId: "srv-1",
						result: { kind: "list", conversations: [] },
					}),
					{ status: 200, headers: { "Content-Type": "application/json" } },
				);
			}
			if (url.endsWith("/pakka-webui/services")) {
				return new Response(
					JSON.stringify({
						api: WEBUI_SERVICE_API,
						requestId: body.requestId,
						serverId: "srv-1",
						result: {
							kind: "capabilities",
							capabilities: {
								services: WEBUI_SERVICE_API,
								workbench: POCKET_VERSION,
								extensions: 3,
								features: [],
							},
						},
					}),
					{ status: 200, headers: { "Content-Type": "application/json" } },
				);
			}
			return new Response(
				JSON.stringify({
					version: EXTENSION_VERSION,
					requestId: body.requestId,
					serverId: "srv-1",
					result: { kind: "registrations", registrations: [] },
				}),
				{ status: 200, headers: { "Content-Type": "application/json" } },
			);
		};

		const pocket = createPocketClient({
			endpoint: "http://10.144.0.2:8854/pakka-webui/rpc",
			externalAuth: true,
			fetch: customFetch,
		});
		const hello = await pocket.request({ op: "hello" });
		assert.equal(hello.kind, "hello");
		const list = await pocket.request({ op: "list" });
		assert.equal(list.kind, "list");

		const services = createWebUiServiceClient({
			endpoint: "http://10.144.0.2:8854/pakka-webui/services",
			externalAuth: true,
			fetch: customFetch,
			personId: () => "person-1",
			serverId: () => "srv-1",
		});
		const caps = await services.request({ op: "capabilities" });
		assert.equal(caps.kind, "capabilities");

		const extensions = createExtensionClient({
			endpoint: "http://10.144.0.2:8854/pakka-webui/extensions/rpc",
			externalAuth: true,
			fetch: customFetch,
			personId: () => "person-1",
			serverId: () => "srv-1",
		});
		const extList = await extensions.list();
		assert.deepEqual(extList, []);

		assert.equal(seen.length, 4);
		for (const call of seen) {
			assert.equal(call.credentials, "omit");
			assert.equal(call.headers.get("authorization"), null);
			assert.equal(call.headers.get("x-pakka-csrf"), null);
		}
		assert.equal(seen[1]!.headers.get("x-pakka-person"), "person-1");
		assert.equal(seen[1]!.headers.get("x-pakka-server"), "srv-1");
		assert.equal(seen[2]!.headers.get("x-pakka-person"), "person-1");
		assert.equal(seen[2]!.headers.get("x-pakka-server"), "srv-1");
		assert.equal(seen[3]!.headers.get("x-pakka-person"), "person-1");
		assert.equal(seen[3]!.headers.get("x-pakka-server"), "srv-1");
	} finally {
		if (previousLocation) Object.defineProperty(globalThis, "location", previousLocation);
		else delete (globalThis as { location?: unknown }).location;
	}
});
