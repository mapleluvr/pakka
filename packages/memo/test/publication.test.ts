import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createAuthority } from "@pakka/agent";
import { openMemo, MemoError, type SourceProvider, type SourceRef } from "../src/index.ts";

const ref: SourceRef = { kind: "source", libraryId: "work", sourceId: "book", version: "1" };
const registration = {
	libraryId: "work",
	sourceId: "book",
	requestId: "register",
	baseVersion: 0,
	provider: "book",
	address: "book:fixed",
	version: "1",
	title: "Book",
	summary: "Registered source",
};
async function fixture(t: import("node:test").TestContext, provider: SourceProvider) {
	const dir = await mkdtemp(join(tmpdir(), "memo-publication-"));
	const memo = openMemo({ file: join(dir, "memo.sqlite"), providers: { book: provider } });
	t.after(async () => {
		memo.close();
		await rm(dir, { recursive: true, force: true });
	});
	memo.createLibrary({ id: "work", title: "Work", ownerId: "owner" });
	const client = memo.connect({ id: "owner", authority: createAuthority() });
	await client.registerSource(registration);
	return { memo, client };
}
// Removing the public client final check must expose this real source own-permission gap.
for (const action of ["read", "search"] as const) {
	test(`Memo ${action} rechecks source own authority after the source helper returns`, async (t) => {
		let allowed = true,
			armed = false,
			produced = false,
			queued = false;
		const provider: SourceProvider = {
			check() {
				if (!allowed) throw new MemoError("denied", "Source own read revoked");
				if (armed && produced && !queued) {
					queued = true;
					queueMicrotask(() => {
						allowed = false;
					});
				}
			},
			async read(input) {
				produced = true;
				return { ref: input.ref, text: "SOURCE-OWN-BODY", nextOffset: null, sources: [] };
			},
			async search() {
				produced = true;
				return {
					items: [{ ref, title: "Source", path: "chapter", excerpt: "SOURCE-OWN-BODY" }],
					cursor: null,
				};
			},
		};
		const { client } = await fixture(t, provider);
		const first = await client.search({ libraryId: "work", query: "needle" });
		assert.ok(first.cursor);
		const invoke = () =>
			action === "read"
				? client.read(ref)
				: client.search({ libraryId: "work", query: "needle", cursor: first.cursor! });
		assert.match(JSON.stringify(await invoke()), /SOURCE-OWN-BODY/);
		produced = false;
		armed = true;
		await assert.rejects(invoke(), { code: "denied" });
		assert.equal(allowed, false);
	});
}

test("Memo retains source result verifier for original and cloned results while supporting async verifiers and rejecting forged or other-client results", async (t) => {
	let allowed = true,
		mode: "sync" | "async" = "sync";
	const replies = new WeakSet<object>();
	const provider: SourceProvider = {
		check() {},
		async read(input) {
			const result = Object.freeze({ ref: input.ref, text: "FIXED SOURCE", nextOffset: null, sources: [] });
			replies.add(result);
			return result;
		},
		publicationCheck(result: unknown) {
			assert.ok(typeof result === "object" && result !== null && replies.has(result));
			if (mode === "async") {
				return async () => {
					await Promise.resolve();
					if (!allowed) throw new MemoError("denied", "Async resolved object revoked");
				};
			}
			return () => {
				if (!allowed) throw new MemoError("denied", "Resolved object revoked");
			};
		},
	};
	const { client, memo } = await fixture(t, provider);
	const value = await client.read(ref);
	assert.equal(value.text, "FIXED SOURCE");
	assert.equal(typeof client.publicationCheck, "function");
	await client.publicationCheck(value)();
	await client.publicationCheck(structuredClone(value))();
	assert.throws(
		() => client.publicationCheck({ ...structuredClone(value), text: "FORGED SOURCE" }),
		{ code: "invalid" },
	);
	assert.throws(
		() => memo.connect({ id: "owner", authority: createAuthority() }).publicationCheck(value),
		{ code: "invalid" },
	);
	allowed = false;
	await assert.rejects(Promise.resolve().then(() => client.publicationCheck(value)()), { code: "denied" });
	await assert.rejects(Promise.resolve().then(() => client.publicationCheck(structuredClone(value))()), { code: "denied" });
	allowed = true;
	mode = "async";
	const asyncValue = await client.read(ref);
	assert.equal(asyncValue.text, "FIXED SOURCE");
	await client.publicationCheck(asyncValue)();
	await client.publicationCheck(structuredClone(asyncValue))();
	allowed = false;
	await assert.rejects(Promise.resolve().then(() => client.publicationCheck(asyncValue)()), { code: "denied" });
	await assert.rejects(Promise.resolve().then(() => client.publicationCheck(structuredClone(asyncValue))()), { code: "denied" });
	await assert.rejects(client.read(ref), { code: "denied" });
	allowed = true;
	mode = "sync";
	assert.equal((await client.read(ref)).text, "FIXED SOURCE");
});
