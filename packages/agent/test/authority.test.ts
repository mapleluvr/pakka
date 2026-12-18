import { test } from "node:test";
import assert from "node:assert/strict";
import {
	composeAuthority,
	createAuthority,
	isAbortSignal,
	isAuthorityHandle,
	toAuthority,
	verifyAuthority,
} from "../src/index.ts";
import { MutationDenied } from "../src/authority.ts";
import { runtimeFixture } from "./runtime-fixture.ts";

test("authority helpers normalize, compose, and enforce AbortSignal and verifier revocation", () => {
	const controller = new AbortController();
	const fromSignal = createAuthority(controller.signal);
	assert.equal(isAbortSignal(controller.signal), true);
	assert.equal(isAuthorityHandle(fromSignal), true);
	assert.equal(fromSignal.signal, controller.signal);

	let active = true;
	const fromFn = createAuthority(() => {
		if (!active) throw new MutationDenied("Custom revoked");
	});
	const composed = composeAuthority(fromSignal, fromFn);
	assert.equal(isAuthorityHandle(composed), true);
	verifyAuthority(composed);

	active = false;
	assert.throws(() => verifyAuthority(composed), MutationDenied);
	active = true;
	verifyAuthority(composed);

	controller.abort(new MutationDenied("Signal revoked"));
	assert.throws(() => verifyAuthority(composed), /Signal revoked/);
	assert.throws(() => verifyAuthority(toAuthority(controller.signal)), /Signal revoked/);
});

test("AbortSignal-driven revocation fences RuntimeStore, RuntimeRecords, RuntimeCatalog, and Runtime.writeDisplay", async () => {
	const f = await runtimeFixture();
	try {
		const storeCtrl = new AbortController();
		const store = f.runtime
			.store({ namespace: "auth.store", maxBytes: 64 * 1024 })
			.withAuthority(storeCtrl.signal);
		const committed = await store.compareAndSet(0, { ok: true });
		assert.equal(committed.version, 1);

		storeCtrl.abort(new MutationDenied("Store revoked"));
		await assert.rejects(store.compareAndSet(1, { ok: false }), /Store revoked/);
		assert.equal((await f.runtime.store({ namespace: "auth.store", maxBytes: 64 * 1024 }).snapshot()).version, 1);

		const recCtrl = new AbortController();
		const records = f.runtime.records({ namespace: "auth.records" }).withAuthority(recCtrl.signal);
		await records.commit({
			requestId: "r1",
			reads: [{ key: "k", version: 0 }],
			writes: [{ key: "k", data: { v: 1 } }],
			append: [],
		});
		recCtrl.abort(new MutationDenied("Records revoked"));
		await assert.rejects(
			records.commit({
				requestId: "r2",
				reads: [{ key: "k", version: 1 }],
				writes: [{ key: "k", data: { v: 2 } }],
				append: [],
			}),
			/Records revoked|refused before commit/i,
		);
		assert.deepEqual((await f.runtime.records({ namespace: "auth.records" }).get("k")).data, { v: 1 });

		const catCtrl = new AbortController();
		const catalog = f.runtime
			.catalog({ namespace: "auth.cat", maxMembers: 4, maxDeliveries: 4, maxPending: 2 })
			.withAuthority(catCtrl.signal);
		const snap = await catalog.snapshot();
		catCtrl.abort(new MutationDenied("Catalog revoked"));
		await assert.rejects(
			catalog.create("m1", { phase: "active" }, snap.version, { profile: "default" }),
			/Catalog revoked/,
		);

		const rtCtrl = new AbortController();
		const scopedRuntime = f.runtime.withAuthority(rtCtrl.signal);
		const ref = f.runtime.view().conversations[0]!;
		rtCtrl.abort(new MutationDenied("Runtime revoked"));
		await assert.rejects(
			scopedRuntime.writeDisplay(ref, {
				namespace: "auth.display",
				actorId: "host",
				requestId: "d1",
				kind: "card",
				text: "should-not-write",
			}),
			/Runtime revoked/,
		);
	} finally {
		await f.close();
	}
});
