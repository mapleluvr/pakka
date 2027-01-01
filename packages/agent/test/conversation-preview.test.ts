import { test } from "node:test";
import { strict as assert } from "node:assert";
import { createHash } from "node:crypto";
import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import { createSession, type ConversationId } from "@earendil-works/pi-durable";
import { openNodeSqliteStorage } from "@earendil-works/pi-durable/storage/sqlite/node";
import { createRuntime, readStoredConversation } from "../src/index.ts";
import { runtimeFixture } from "./runtime-fixture.ts";

import { SavedPreview } from "../src/conversation-preview.ts";

const allow = () => {};

test("The saved range survives progress only inside its measured byte interval and commit epoch", () => {
	const cache = new SavedPreview();
	const saved = { entries: [], entriesTruncated: false };
	const first = cache.epoch;
	cache.remember(first, "ref/32", saved, 75, 100);
	assert.equal(cache.get("ref/32", 74), undefined);
	assert.equal(cache.get("ref/32", 75), saved);
	assert.equal(cache.get("ref/32", 99), saved);
	assert.equal(cache.get("ref/32", 100), undefined, "the next omitted entry can now fit");
	assert.equal(cache.get("ref/16", 80), undefined);
	cache.invalidate();
	cache.remember(first, "ref/32", saved, 75, 100);
	assert.equal(cache.get("ref/32", 80), undefined, "a late reader cannot republish the old head");
	cache.remember(cache.epoch, "ref/32", saved, 75, Infinity);
	assert.equal(cache.get("ref/32", 100), saved);
	cache.invalidate();
	assert.equal(cache.get("ref/32", 100), undefined);
});

import { AssistantTextFeed } from "../src/assistant-text.ts";

test("Assistant source identities end on revision, retry and a new tool round; late and unrelated commits cannot bind", async () => {
	const stream = new AssistantTextFeed();
	const parts = [
		{ type: "thinking" },
		{ type: "text", text: "first" },
		{ type: "toolCall" },
		{ type: "text", text: "second" },
	];
	const live = { task: 9, turn: 0, attempt: 1, parts };
	const issue = () => {
		const a = stream.read({});
		assert.equal(a.status, "live");
		assert.equal(a.partIndex, 1);
		assert.equal(a.nextPartIndex, 3);
		assert.equal(a.text, "first");
		assert.equal(stream.read({ sourceId: a.sourceId, partIndex: 0, offset: 0 }).status, "absent");
		return a.sourceId;
	};
	stream.advance(live);
	const original = issue();
	stream.advance({ ...live, parts: [...parts.slice(0, 3), { type: "text", text: "second tail" }] });
	const last = stream.read({ sourceId: original, partIndex: 3, offset: 6 });
	assert.equal(last.status, "live");
	assert.equal(last.text, " tail");
	stream.advance({ ...live, parts: [{ type: "text", text: "changed" }] });
	stream.advance({ ...live, parts: [...parts.slice(0, 3), { type: "text", text: "second tail" }] });
	assert.equal(stream.read({ sourceId: original }).status, "absent");
	const restored = issue();
	stream.advance({ ...live, attempt: 2 });
	assert.equal(stream.read({ sourceId: restored }).status, "absent");
	const retry = issue();
	stream.advance({ ...live, attempt: 2, turn: 1 });
	assert.equal(stream.read({ sourceId: retry }).status, "absent");
	const turn = issue();
	stream.advance(undefined);
	stream.commit(10, "41", parts);
	await Promise.resolve();
	stream.commit(9, "42", parts);
	assert.equal(stream.read({ sourceId: turn }).status, "absent");
	stream.advance(live);
	const revised = issue();
	stream.advance(undefined);
	stream.commit(9, "43", [{ type: "text", text: "new" }]);
	assert.equal(stream.read({ sourceId: revised }).status, "absent");
	let first = "";
	for (let i = 0; i < 33; i++) {
		stream.advance(live);
		const sourceId = issue();
		stream.advance(undefined);
		stream.commit(9, String(i + 77), parts);
		assert.deepEqual(stream.read({ sourceId }), {
			status: "stored",
			sourceId,
			entryId: String(i + 77),
			messageIndex: 0,
		});
		if (!i) first = sourceId;
	}
	assert.equal(stream.read({ sourceId: first }).status, "absent");
	stream.advance({ ...live, parts: [{ type: "text", text: "z".repeat(1048577) }] });
	assert.equal(stream.read({}).status, "absent");
});

test("Transcript ranges: original escapes, cross-64KiB hit, inherited clocks, omitted data, cancellation and gaps", async () => {
	const m = await runtimeFixture();
	const ref = m.runtime.view().conversations[0]!;
	const file = m.runtime.root().view().sessionFile;
	let runtime = m.runtime;
	try {
		await runtime.close();
		const session = createSession(await openNodeSqliteStorage(file));
		const conversationId = Number(ref.conversationId) as ConversationId;
		const leading = '\\\n"\u0002中🙂'.repeat(1024);
		const prefix = leading + "x".repeat(65534 - Buffer.byteLength(JSON.stringify(leading).slice(1, -1)));
		const term = "你🙂好needle";
		const stamp = 1735655421123;
		const append = (text: string) =>
			session.commit(
				(tx) =>
					tx.appendEntry(conversationId, {
						kind: "pi.tool-result",
						model: [
							{
								role: "toolResult",
								timestamp: stamp,
								toolCallId: "call-1",
								toolName: "inspect",
								isError: false,
								content: [
									{ type: "text", text },
									{ type: "image", data: "aGlkZGVu", mimeType: "image/png" },
								],
							},
						],
						data: { note: "not-in-transcript" },
					}),
				BACKGROUND_CONTEXT,
			);
		const entry = await append(prefix + term + "x".repeat(15000));
		await append("z".repeat(8 * 1024 * 1024));
		for (let i = 0; i < 130; i++) await append("short");
		await session.close(BACKGROUND_CONTEXT);
		runtime = await createRuntime({ ...m.config, observation: "lazy", reopenSessionFile: file });
		const request = { kind: "search" as const, query: term };
		const first = await runtime.readTranscript(ref, allow, request);
		assert.equal(first.kind, "search");
		assert.equal(first.coverage, "partial");
		assert.equal(first.scanned, 128);
		assert.ok(first.next);
		assert.deepEqual(first.hits, []);
		const next = await runtime.readTranscript(ref, allow, {
			...request,
			position: first.next,
			version: first.version,
		});
		assert.equal(next.kind, "search");
		assert.equal(next.gaps, 1);
		assert.equal(next.coverage, "partial");
		assert.equal(next.next, undefined);
		const hit = next.hits[0]!;
		assert.equal(hit.entryId, String(entry.id));
		assert.equal(hit.timestamp, stamp);
		assert.equal(hit.callId, "call-1");
		assert.equal(hit.partIndex, 0);
		assert.equal(hit.offset, 65534);
		assert.equal(hit.snippet.slice(hit.start, hit.end), term);
		assert.ok(hit.content);
		const chunk = await runtime.readContent(ref, hit.content, { offset: hit.offset, length: 65536 }, allow);
		assert.ok(chunk.text.startsWith(term));
		const focus = await runtime.readTranscript(ref, allow, {
			kind: "window",
			anchor: hit.entryId,
			limit: 3,
			version: next.version,
		});
		assert.equal(focus.kind, "window");
		assert.equal(focus.gaps, 1);
		assert.equal(focus.times[focus.entries.findIndex((e) => e.id === hit.entryId)], stamp);
		assert.ok(focus.entries.some((e) => e.kind === "pakka.preview-truncated"));
		for (const query of ["not-in-transcript", "aGlkZGVu"]) {
			const page = await runtime.readTranscript(ref, allow, {
				...request,
				query,
				position: first.next,
				version: first.version,
			});
			assert.equal(page.kind, "search");
			assert.deepEqual(page.hits, []);
		}
		const abort = new AbortController();
		const running = runtime.readTranscript(ref, allow, request, abort.signal);
		setImmediate(() => abort.abort());
		await assert.rejects(running);
		let count = 0;
		await assert.rejects(
			runtime.readTranscript(
				ref,
				() => {
					if (++count > 12) throw Error("revoked");
				},
				request,
			),
		);
		assert.ok(count > 12);
		assert.equal(m.f.requests.length, 0);
	} finally {
		await runtime.close();
		await m.close();
	}
});

test("oversized argument cards retain original references and page past both byte and node limits", async () => {
	const m = await runtimeFixture();
	const ref = m.runtime.view().conversations[0]!;
	const file = m.runtime.root().view().sessionFile;
	let runtime = m.runtime;
	try {
		await runtime.close();
		const session = createSession(await openNodeSqliteStorage(file));
		await session.commit(async (tx) => {
			const id = Number(ref.conversationId) as ConversationId;
			for (const count of [5000, 20000, 3000]) {
				await tx.appendEntry(id, {
					kind: "pi.assistant",
					model: [
						{
							role: "assistant",
							timestamp: 1,
							stopReason: "toolUse",
							content: Array.from({ length: count === 3000 ? 60 : 1 }, (_, i) => ({
								type: "toolCall" as const,
								id: "call-" + count + (i ? "-" + i : ""),
								name: "wide",
								arguments: { rows: Array(i ? 2 : count).fill("abcdef") },
							})),
							api: "openai-completions",
							provider: "test",
							model: "test",
							usage: {
								input: 0,
								output: 0,
								totalTokens: 0,
								cacheRead: 0,
								cacheWrite: 0,
								cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
							},
						},
					],
					data: {},
				});
			}
			await tx.appendEntry(id, { kind: "pakka.test-wide", data: { rows: Array(20000).fill(1) } });
		}, BACKGROUND_CONTEXT);
		await session.close(BACKGROUND_CONTEXT);
		runtime = await createRuntime({ ...m.config, observation: "lazy", reopenSessionFile: file });
		const pageOptions = { maxBytes: 16384, limit: 1 };
		const reference = { sessionId: ref.sessionId, conversationId: ref.conversationId };
		const stored = async (beforeEntryId?: string) => {
			const result = await readStoredConversation(
				{ reference, sessionFile: file, check: allow },
				{ kind: "page", options: { ...pageOptions, beforeEntryId } },
			);
			assert.equal(result.kind, "page");
			assert.ok(Buffer.byteLength(JSON.stringify(result.page)) <= 16384);
			return result.page;
		};
		const argumentsPage = await runtime.readTranscript(ref, allow, {
			kind: "search",
			query: "abcdef",
			limit: 1,
		});
		assert.equal(argumentsPage.kind, "search");
		assert.equal(argumentsPage.coverage, "partial");
		assert.ok(argumentsPage.gaps > 0);
		const match = argumentsPage.hits[0]!;
		assert.equal(match.field, "arguments");
		assert.ok(match.content);
		const range = await runtime.readContent(ref, match.content, { offset: match.offset, length: 128 }, allow);
		assert.equal(range.text.slice(0, 6), "abcdef");
		const more = await runtime.readTranscript(ref, allow, {
			kind: "search",
			query: "abcdef",
			limit: 1,
			version: argumentsPage.version,
			position: argumentsPage.next!,
		});
		assert.equal(more.kind, "search");
		assert.equal(more.hits[0]?.entryId, match.entryId);
		assert.notEqual(more.hits[0]?.partIndex, match.partIndex);
		const newest = await runtime.previewConversation(ref, allow, pageOptions);
		assert.equal(newest.entries[0]?.kind, "pakka.preview-truncated");
		assert.deepEqual((await stored()).entries, newest.entries);
		let beforeEntryId = newest.olderBeforeId;
		assert.ok(beforeEntryId);
		for (const count of [3000, 20000, 5000]) {
			const page = await runtime.previewConversation(ref, allow, {
				limit: 1,
				maxBytes: 16384,
				beforeEntryId,
			});
			assert.ok(Buffer.byteLength(JSON.stringify(page)) <= 16384);
			assert.deepEqual((await stored(beforeEntryId)).entries, page.entries);
			const parts = page.entries[0]!.messages[0]!.content;
			assert.ok(Array.isArray(parts));
			assert.equal(parts[0].id, "call-" + count);
			const original = parts[0].contentReference;
			assert.equal(original.previewComplete, false);
			assert.equal(original.byteLength, JSON.stringify({ rows: Array(count).fill("abcdef") }).length);
			const chunk = await runtime.readContent(ref, original, { offset: 0, length: 32 }, allow);
			assert.match(chunk.text, /abcdef/);
			beforeEntryId = page.olderBeforeId;
			if (count === 20000) assert.ok(beforeEntryId);
		}
	} finally {
		await runtime.close();
		await m.close();
	}
});

test("Conversation preview: large tool text and original image stay readable without putting either whole body in a page", async () => {
	const m = await runtimeFixture();
	const ref = m.runtime.view().conversations[0]!;
	const file = m.runtime.root().view().sessionFile;
	let runtime = m.runtime;
	try {
		await runtime.close();
		const storage = await openNodeSqliteStorage(file);
		const session = createSession(storage);
		const original = "TOOL-FIRST\n" + '中🙂\\"\n'.repeat(1200000) + "TOOL-LAST\ud800";
		const image = Buffer.alloc(3 * 1024 * 1024, 119).toString("base64");
		const entry = await session.commit(
			async (tx) =>
				tx.appendEntry(Number(ref.conversationId) as ConversationId, {
					kind: "pi.tool-result",
					model: [
						{
							role: "toolResult",
							toolCallId: "large-call",
							toolName: "command",
							isError: true,
							timestamp: 1,
							content: [
								{ type: "text", text: original },
								{ type: "image", data: image, mimeType: "image/png" },
							],
						},
					],
					data: { privateNativeField: "NOT-FOR-PREVIEW" },
				}),
			BACKGROUND_CONTEXT,
		);
		await session.close(BACKGROUND_CONTEXT);
		runtime = await createRuntime({ ...m.config, observation: "lazy", reopenSessionFile: file });
		assert.equal(
			typeof runtime.previewConversation,
			"function",
			"the runtime needs an independent bounded browser projection",
		);
		const page = await runtime.previewConversation(ref, allow, { limit: 64 });
		assert.ok(Buffer.byteLength(JSON.stringify(page)) < 256 * 1024);
		assert.equal(JSON.stringify(page).includes("NOT-FOR-PREVIEW"), false);
		const visible = page.entries.find((row) => row.id === String(entry.id))!;
		assert.equal(visible.messages[0]?.isError, true);
		const parts = visible.messages[0]!.content;
		assert.ok(Array.isArray(parts));
		const text = parts.find((part) => part.type === "text")!;
		const imagePart = parts.find((part) => part.type === "image")!;
		assert.ok(String(text.text).startsWith("TOOL-FIRST"));
		assert.ok(String(text.text).includes("TOOL-LAST"));
		assert.equal(imagePart.data, "");
		const reference = text.contentReference;
		assert.ok(reference && typeof reference === "object" && !Array.isArray(reference));
		let offset = 0,
			rebuilt = "",
			count = 0;
		while (offset < reference.byteLength) {
			const chunk = await runtime.readContent(ref, reference, { offset, length: 65536 }, allow);
			assert.equal(chunk.reference.id, reference.id);
			assert.ok(chunk.nextOffset > offset);
			assert.ok(chunk.nextOffset - offset <= 65536);
			rebuilt += chunk.text;
			offset = chunk.nextOffset;
			count++;
		}
		assert.equal(
			createHash("sha256").update(rebuilt).digest("hex"),
			createHash("sha256").update(original).digest("hex"),
		);
		assert.ok(count > 100);
		await assert.rejects(
			runtime.readContent(
				ref,
				{ ...reference, path: "/data/privateNativeField" },
				{ offset: 0, length: 65536 },
				allow,
			),
		);
		await assert.rejects(
			runtime.readContent(
				ref,
				{ ...reference, revision: "not-original" },
				{ offset: 0, length: 65536 },
				allow,
			),
		);
		await assert.rejects(
			runtime.readContent(ref, reference, { offset: 0, length: 65536 }, () => {
				throw Error("revoked");
			}),
		);
		assert.equal(m.f.requests.length, 0);
	} finally {
		await runtime.close();
		await m.close();
	}
});

test("Conversation preview: a byte page advances through history rather than turning a large entry into a permanent stop", async () => {
	const m = await runtimeFixture();
	const ref = m.runtime.view().conversations[0]!;
	try {
		assert.equal(typeof m.runtime.previewConversation, "function", "the bounded page must exist");
		for (let index = 0; index < 130; index++)
			await m.runtime.writeDisplay(
				ref,
				{
					namespace: "preview-test",
					actorId: "operator",
					requestId: "display-" + index,
					kind: "chat",
					text: "X".repeat(16000),
				},
				allow,
			);
		const ids = new Set<string>();
		let beforeEntryId: string | undefined;
		do {
			const page = await m.runtime.previewConversation(ref, allow, {
				limit: 64,
				...(beforeEntryId ? { beforeEntryId } : {}),
			});
			assert.ok(Buffer.byteLength(JSON.stringify(page)) <= 256 * 1024);
			for (const row of page.entries) {
				assert.equal(ids.has(row.id), false);
				ids.add(row.id);
			}
			beforeEntryId = page.olderBeforeId;
		} while (beforeEntryId !== undefined);
		assert.ok(ids.size >= 130);
		assert.equal(m.f.requests.length, 0);
	} finally {
		await m.close();
	}
});
