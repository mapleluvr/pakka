import { createServer } from "node:http";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import { deferred } from "./fixture.ts";
import { test } from "node:test";
import { strict as assert } from "node:assert";
import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import { createSession, LiveDoc, type ConversationId, type LiveState } from "@earendil-works/pi-durable";
import { openNodeSqliteStorage } from "@earendil-works/pi-durable/storage/sqlite/node";
import { createRuntime } from "../src/index.ts";
import { runtimeFixture } from "./runtime-fixture.ts";

const allow = () => {};
test(
	"Live preview: deferred streaming progress advances revisions and invalidates cached pages",
	{ timeout: 15000 },
	async () => {
		const connected = deferred();
		let send!: (text: string) => void;
		let finish!: () => void;
		const server = createServer(async (req, res) => {
			for await (const _chunk of req) {
				/* Consume the local request. */
			}
			res.writeHead(200, { "content-type": "text/event-stream" });
			const chunk = (delta: object, reason: string | null = null) =>
				res.write(
					"data: " +
						JSON.stringify({
							id: "stream",
							object: "chat.completion.chunk",
							created: 1,
							model: "local-model",
							choices: [{ index: 0, delta, finish_reason: reason }],
						}) +
						"\n\n",
				);
			send = (text) => {
				chunk({ content: text });
			};
			finish = () => {
				if (!res.writableEnded) {
					chunk({}, "stop");
					res.end("data: [DONE]\n\n");
				}
			};
			chunk({ role: "assistant" });
			connected.resolve();
		});
		server.listen(0, "127.0.0.1");
		await once(server, "listening");
		const address = server.address();
		assert.ok(address && typeof address === "object");
		const m = await runtimeFixture({ observation: "lazy", endpoint: `http://127.0.0.1:${address.port}/v1` });
		const ref = m.runtime.view().conversations[0]!;
		try {
			await m.runtime.root().connect("operator", ["input.submit"]).submit({ key: "stream", text: "STREAM" });
			await connected.promise;
			const untilVisible = async (text: string) => {
				for (let attempt = 0; attempt < 200; attempt++) {
					const page = await m.runtime.readConversation(ref, allow);
					if (JSON.stringify(page.live.message)?.includes(text)) return;
					await delay(5);
				}
				assert.fail("stream did not publish " + text);
			};
			send("FIRST");
			await untilVisible("FIRST");
			const before = m.runtime.observationRevision(ref, allow);
			assert.match(JSON.stringify((await m.runtime.previewConversation(ref, allow)).live), /FIRST/);
			send("-SECOND");
			await untilVisible("FIRST-SECOND");
			assert.ok(
				m.runtime.observationRevision(ref, allow) > before,
				"deferred progress must refresh observers before storage flush",
			);
			assert.match(JSON.stringify((await m.runtime.previewConversation(ref, allow)).live), /FIRST-SECOND/);
			finish();
			await m.runtime.waitForIdle();
		} finally {
			finish?.();
			await m.close();
			server.closeAllConnections();
			await new Promise<void>((resolve) => server.close(() => resolve()));
		}
	},
);

const usage = {
	input: 0,
	output: 0,
	cacheRead: 0,
	cacheWrite: 0,
	totalTokens: 0,
	cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
};
async function liveFixture(state: LiveState) {
	const m = await runtimeFixture({ observation: "lazy" });
	const ref = m.runtime.view().conversations[0]!;
	const file = m.runtime.root().view().sessionFile;
	try {
		await m.runtime.close();
		// A passive, native committed presentation fixture: no model or executable task is created.
		const session = createSession(await openNodeSqliteStorage(file));
		try {
			await session.commit(async (tx) => {
				const live = await tx.doc(LiveDoc, Number(ref.conversationId) as ConversationId);
				Object.assign(live, state);
			}, BACKGROUND_CONTEXT);
		} finally {
			await session.close(BACKGROUND_CONTEXT);
		}
		const runtime = await createRuntime({ ...m.config, reopenSessionFile: file });
		return {
			runtime,
			ref,
			m,
			close: async () => {
				await runtime.close();
				await m.close();
			},
		};
	} catch (error) {
		await m.close();
		throw error;
	}
}

const specimens: { name: string; arguments: Record<string, string | string[]>; needle: string }[] = [
	{
		name: "large string",
		arguments: { content: "ARG-FIRST\n" + "x".repeat(768 * 1024) + "ARG-LAST" },
		needle: "ARG-FIRST",
	},
	{
		name: "wide collection",
		arguments: { rows: Array.from({ length: 12000 }, (_, at) => "ROW-" + at + "-" + "y".repeat(64)) },
		needle: "ROW-0-",
	},
];
for (const specimen of specimens) {
	test(
		"Live preview: " + specimen.name + " arguments stay bounded while retaining the call identity",
		async () => {
			const f = await liveFixture({
				generation: {
					attempt: 1,
					message: {
						role: "assistant",
						api: "openai-completions",
						provider: "local",
						model: "local-model",
						timestamp: 1,
						stopReason: "toolUse",
						usage,
						content: [
							{ type: "toolCall", id: "large-live-call", name: "write", arguments: specimen.arguments },
						],
					},
				},
			});
			try {
				const snapshot = await f.runtime.previewConversation(f.ref, allow);
				assert.ok(
					Buffer.byteLength(JSON.stringify(snapshot)) <= 16 * 1024,
					"an in-flight body must not fill the hot page",
				);
				const part = snapshot.live.message?.content[0];
				assert.ok(part && typeof part === "object" && !Array.isArray(part));
				assert.equal(part.type, "toolCall");
				assert.equal(part.id, "large-live-call");
				assert.equal(part.name, "write");
				const args = JSON.stringify(part.arguments);
				assert.ok(args.includes(specimen.needle));
				assert.ok(/preview/i.test(args), "a clipped in-flight body must identify itself as a preview");
				if (specimen.name === "large string") assert.ok(args.includes("ARG-LAST"));
				assert.equal(f.runtime.root().view().historyLoaded, false);
				assert.equal(f.m.f.requests.length, 0);
			} finally {
				await f.close();
			}
		},
	);
}

test("Live preview: small arguments retain their actual values", async () => {
	const f = await liveFixture({
		generation: {
			attempt: 1,
			message: {
				role: "assistant",
				api: "openai-completions",
				provider: "local",
				model: "local-model",
				timestamp: 1,
				stopReason: "toolUse",
				usage,
				content: [
					{
						type: "toolCall",
						id: "small-call",
						name: "read",
						arguments: { path: "README.md", offset: 2, enabled: false, options: [null, "small"] },
					},
				],
			},
		},
	});
	try {
		const snapshot = await f.runtime.previewConversation(f.ref, allow);
		const part = snapshot.live.message?.content[0];
		assert.ok(part && typeof part === "object" && !Array.isArray(part));
		assert.deepEqual(part.arguments, {
			path: "README.md",
			offset: 2,
			enabled: false,
			options: [null, "small"],
		});
	} finally {
		await f.close();
	}
});

test("Live preview: provider errors have bounded first/last text", async () => {
	const f = await liveFixture({
		generation: {
			attempt: 1,
			message: {
				role: "assistant",
				api: "openai-completions",
				provider: "local",
				model: "local-model",
				timestamp: 1,
				stopReason: "error",
				usage,
				content: [],
				errorMessage: "ERROR-FIRST\n" + "z".repeat(768 * 1024) + "ERROR-LAST",
			},
		},
	});
	try {
		const snapshot = await f.runtime.previewConversation(f.ref, allow);
		assert.ok(Buffer.byteLength(JSON.stringify(snapshot)) <= 16 * 1024);
		assert.ok(snapshot.live.message?.errorMessage?.startsWith("ERROR-FIRST"));
		assert.ok(snapshot.live.message?.errorMessage?.includes("ERROR-LAST"));
		assert.equal(snapshot.live.message?.stopReason, "error");
	} finally {
		await f.close();
	}
});

test("Live preview: parked tools remain in progress without executing during observation", async () => {
	const f = await liveFixture({
		tools: [
			{ callId: "sleeping-call", name: "sleeping-tool", status: "sleeping", output: "WAITING-TIMER" },
			{ callId: "waiting-call", name: "waiting-tool", status: "waiting", output: "WAITING-SIGNAL" },
		],
	});
	try {
		const snapshot = await f.runtime.previewConversation(f.ref, allow);
		assert.deepEqual(
			snapshot.live.tools.map(({ callId, status, output }) => ({ callId, status, output })),
			[
				{ callId: "sleeping-call", status: "running", output: "WAITING-TIMER" },
				{ callId: "waiting-call", status: "running", output: "WAITING-SIGNAL" },
			],
		);
		assert.equal(f.runtime.root().view().historyLoaded, false);
		assert.equal(f.m.f.requests.length, 0);
	} finally {
		await f.close();
	}
});

test("Live preview: native capture omissions remain distinct from a display preview", async () => {
	const f = await liveFixture({
		tools: [
			{
				callId: "captured-call",
				name: "command",
				status: "running",
				output: "RETAINED-OUTPUT",
				droppedBytes: 1234,
				droppedLines: 7,
			},
		],
	});
	try {
		const snapshot = await f.runtime.previewConversation(f.ref, allow);
		const tool = snapshot.live.tools[0];
		assert.ok(tool);
		assert.equal(tool.output, "RETAINED-OUTPUT");
		assert.equal(Reflect.get(tool, "droppedBytes"), 1234);
		assert.equal(Reflect.get(tool, "droppedLines"), 7);
		assert.equal(f.m.f.requests.length, 0);
	} finally {
		await f.close();
	}
});
