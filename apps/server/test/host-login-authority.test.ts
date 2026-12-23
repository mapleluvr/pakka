import { test } from "node:test";
import { strict as assert } from "node:assert";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { HostLoginAuthority } from "../src/host-login-authority.ts";
import { createPocketPeople } from "../src/pocket-people.ts";
import { createRuntime } from "../../../packages/agent/src/index.ts";
import { runtimeFixture } from "../../../packages/agent/test/runtime-fixture.ts";

test("host authority retains revocations across reopen and stale People snapshots; admission serializes with revocation", async () => {
	const dir = await mkdtemp(join(tmpdir(), "pakka-host-authority-"));
	const file = join(dir, "authority.sqlite");
	assert.throws(() => new HostLoginAuthority(file, "session-original"), /enrolled/);
	let ledger = new HostLoginAuthority(file, "session-original", { enroll: true });
	assert.throws(() => new HostLoginAuthority(file, "session-original", { enroll: true }), /EEXIST/);
	const snapshot = {
		sessionId: "session-original",
		people: [{ id: "owner", active: true, canManage: true }],
		logins: [
			{ id: "login-a", personId: "owner", expiresAt: Date.now() + 60000, active: true },
			{ id: "login-b", personId: "owner", expiresAt: Date.now() + 60000, active: true },
		],
	};
	try {
		assert.throws(() => new HostLoginAuthority(file, "another-session"), /identity/);
		ledger.initialize(snapshot);
		const a = ledger.issue("login-a", "owner"),
			b = ledger.issue("login-b", "owner");
		const accepted = ledger.accept(a, "request-1", "start");
		assert.equal(accepted.execute, true);
		ledger.revoke(b, "login-a");
		assert.throws(() => ledger.accept(a, "request-2", "stop"), /denied/);
		ledger.finish("request-1", "completed");
		assert.equal(ledger.lookup(b, "request-1").phase, "completed");
		assert.equal(ledger.accept(b, "request-1", "start").execute, false);
		assert.throws(() => ledger.accept(b, "request-1", "update"), /conflict/);
		ledger.close();
		ledger = new HostLoginAuthority(file, "session-original");
		ledger.initialize(snapshot);
		assert.throws(() => ledger.check("login-a", "owner"), /denied/);
		assert.throws(() => ledger.accept(a, "request-3", "start"), /denied/);
		assert.equal(ledger.accept(b, "request-4", "stop").execute, true);
		ledger.finish("request-4", "unknown");
		assert.throws(() => ledger.accept(b, "blocked", "start"), /conflict/);
		assert.throws(() => ledger.reconcile("request-4", "different-intent", "completed"), /conflict/);
		ledger.reconcile("request-4", "stop", "completed");
		assert.equal(ledger.lookup(b, "request-4").phase, "completed");
		assert.equal(ledger.accept(b, "request-4", "stop").execute, false);
		assert.equal(ledger.accept(b, "after-reconciliation", "start").execute, true);
		assert.throws(() => ledger.initialize({ ...snapshot, sessionId: "replacement" }), /identity/);
		ledger.retireForRestore("restore-1");
		assert.throws(() => ledger.accept(b, "after-restore", "start"), /denied/);
		const later = {...snapshot, logins: [...snapshot.logins, {id:"recovery-later",personId:"owner",active:true,expiresAt:Date.now()+60000}]};
		ledger.prepare(snapshot,later).commit();
		ledger.retireForRestore("restore-1");
		ledger.check("recovery-later","owner");
	} finally {
		ledger.close();
		await rm(dir, { recursive: true, force: true });
	}
});

test("real People logins share host authority through Runtime shutdown and offline revocation", async () => {
	const m = await runtimeFixture();
	const dir = await mkdtemp(join(tmpdir(), "pakka-real-host-authority-"));
	const ledger = new HostLoginAuthority(join(dir, "authority.sqlite"), m.runtime.view().sessionId, {
		enroll: true,
	});
	let issue: ((id: string) => Promise<import("../src/pocket-people.ts").PocketSession>) | undefined;
	let reopened: Awaited<ReturnType<typeof createRuntime>> | undefined;
	try {
		const people = await createPocketPeople({
			runtime: m.runtime,
			namespace: "host-people",
			loginAuthority: ledger,
			bindLocalDeviceIssuer: (fn) => {
				issue = fn;
			},
		});
		const first = await people.initializeOwner("Owner");
		const second = await issue!(first.person.id);
		const actor1 = await people.authenticate(first.token),
			actor2 = await people.authenticate(second.token);
		const lease1 = people.lease(actor1, "invite"),
			lease2 = people.lease(actor2, "invite");
		const a = ledger.issue(lease1.id, first.person.id),
			b = ledger.issue(lease2.id, second.person.id);
		ledger.accept(a, "update-before-revocation", "fixed-manifest");
		await people.change(actor2, {
			requestId: "revoke-first",
			action: { op: "device.revoke", id: lease1.id },
		});
		assert.throws(() => ledger.accept(a, "start-revoked", "start"), /denied/);
		actor2.check("invite");
		const sessionFile = m.runtime.view().sessionFile;
		lease1.close();
		lease2.close();
		await m.runtime.close();
		ledger.finish("update-before-revocation", "completed");
		assert.equal(ledger.lookup(b, "update-before-revocation").phase, "completed");
		assert.equal(ledger.accept(b, "start-while-runtime-stopped", "start").execute, true);
		ledger.revoke(b, lease2.id);
		assert.throws(() => ledger.accept(b, "start-revoked-offline", "start"), /denied/);
		reopened = await createRuntime({ ...m.config, reopenSessionFile: sessionFile });
		const restored = await createPocketPeople({
			runtime: reopened,
			namespace: "host-people",
			loginAuthority: ledger,
		});
		await assert.rejects(restored.authenticate(first.token), /denied/);
		await assert.rejects(restored.authenticate(second.token), /denied/);
		assert.equal(m.f.requests.length, 0);
	} finally {
		await reopened?.close();
		ledger.close();
		await m.close();
		await rm(dir, { recursive: true, force: true });
	}
});

test("host authority refuses expired, non-manager and person-revoked maintenance grants", async () => {
	const dir = await mkdtemp(join(tmpdir(), "pakka-host-authority-permissions-"));
	const ledger = new HostLoginAuthority(join(dir, "authority.sqlite"), "session", { enroll: true });
	const initial = {
		sessionId: "session",
		people: [
			{ id: "owner", active: true, canManage: true },
			{ id: "viewer", active: true, canManage: false },
		],
		logins: [
			{ id: "valid", personId: "owner", expiresAt: Date.now() + 60000, active: true },
			{ id: "expired", personId: "owner", expiresAt: 1, active: true },
			{ id: "viewer-login", personId: "viewer", expiresAt: Date.now() + 60000, active: true },
		],
	};
	try {
		ledger.initialize(initial);
		assert.throws(() => ledger.issue("expired", "owner"), /denied/);
		assert.throws(() => ledger.issue("viewer-login", "viewer"), /denied/);
		const secret = ledger.issue("valid", "owner");
		const reduced = { ...initial, people: initial.people.map((p) => ({ ...p, canManage: false })) };
		ledger.prepare(initial, reduced).commit();
		assert.throws(() => ledger.accept(secret, "unauthorized-update", "update"), /denied/);
		const retired = {
			...reduced,
			people: reduced.people.map((p) => ({ ...p, active: false })),
			logins: reduced.logins.map((login) => ({ ...login, active: false })),
		};
		ledger.prepare(reduced, retired).commit();
		ledger.initialize(initial);
		assert.throws(() => ledger.check("valid", "owner"), /denied/);
	} finally {
		ledger.close();
		await rm(dir, { recursive: true, force: true });
	}
});
