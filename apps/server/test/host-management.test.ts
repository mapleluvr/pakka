import { test } from "node:test";
import { strict as assert } from "node:assert";
import { createServer } from "node:http";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { HostLoginAuthority } from "../src/host-login-authority.ts";
import { createHostManagementHandler } from "../src/host-management.ts";
import { runtimeFixture } from "../../../packages/agent/test/runtime-fixture.ts";
import { createRuntime } from "../../../packages/agent/src/index.ts";
import { createPocketPeople, type PocketSession } from "../src/pocket-people.ts";

test("independent host HTTP admits once, preserves queryable receipts and denies revoked logins", async () => {
	const dir = await mkdtemp(join(tmpdir(), "pakka-host-http-"));
	const authority = new HostLoginAuthority(join(dir, "authority.sqlite"), "original", { enroll: true });
	authority.initialize({
		sessionId: "original",
		people: [{ id: "owner", active: true, canManage: true }],
		logins: ["a", "b"].map((id) => ({ id, personId: "owner", active: true, expiresAt: Date.now() + 60000 })),
	});
	const a = authority.issue("a", "owner"),
		b = authority.issue("b", "owner");
	const effects: string[] = [];
	let finish!: () => void;
	let observedComplete = false;
	const server = createServer(
		createHostManagementHandler({
			authority,
			targetId: "target",
			releases: ["approved-release"],
			status: async () => ({ state: "stopped" }),
			reconcile: async () => (observedComplete ? "completed" : undefined),
			execute: async (action, id) => {
				effects.push(action.op);
				if (id === "needs-local-check") return "not-activated" as const;
				await new Promise<void>((resolve) => {
					finish = resolve;
				});
			},
		}),
	);
	server.listen(0, "127.0.0.1");
	await once(server, "listening");
	const url = `http://127.0.0.1:${(server.address() as import("node:net").AddressInfo).port}/host-management`;
	const request = (token: string, body: unknown) =>
		fetch(url, {
			method: "POST",
			headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
			body: JSON.stringify(body),
		});
	try {
		assert.equal(
			(await request(a, { op: "update", targetId: "other", requestId: "bad", releaseId: "approved-release" }))
				.status,
			400,
		);
		assert.equal(
			(await request(a, { op: "update", targetId: "target", requestId: "bad", releaseId: "arbitrary-path" }))
				.status,
			400,
		);
		const original = {
			op: "update",
			targetId: "target",
			requestId: "operation",
			releaseId: "approved-release",
		};
		const accepted = await request(a, original);
		assert.equal(accepted.status, 202);
		assert.equal((await request(b, original)).status, 200);
		assert.deepEqual(effects, ["update"]);
		assert.equal((await request(b, { op: "stop", targetId: "target", requestId: "overlap" })).status, 409);
		assert.deepEqual(effects, ["update"], "another operation must not race an accepted maintenance effect");
		authority.revoke(b, "a");
		assert.equal((await request(a, { op: "start", targetId: "target", requestId: "revoked" })).status, 403);
		finish();
		await new Promise((resolve) => setImmediate(resolve));
		assert.equal(
			(await (await request(b, { op: "status", targetId: "target", requestId: "state" })).json()).state,
			"stopped",
		);
		const receipt = await request(b, { op: "lookup", targetId: "target", requestId: "operation" });
		assert.equal((await receipt.json()).phase, "completed");
		authority.accept(b, "lost-publication", JSON.stringify({ op: "stop" }));
		authority.finish("lost-publication", "unknown");
		assert.equal(
			(await (await request(b, { op: "lookup", targetId: "target", requestId: "lost-publication" })).json())
				.phase,
			"unknown",
		);
		observedComplete = true;
		assert.equal(
			(await (await request(b, { op: "lookup", targetId: "target", requestId: "lost-publication" })).json())
				.phase,
			"completed",
		);
		assert.deepEqual(effects, ["update"], "reconciliation must never execute another effect");
		const denied = { ...original, requestId: "needs-local-check" };
		assert.equal((await request(b, denied)).status, 202);
		await new Promise((resolve) => setImmediate(resolve));
		for (const body of [{ op: "lookup", targetId: "target", requestId: denied.requestId }, denied]) {
			const result = await (await request(b, body)).json();
			assert.equal(result.phase, "not-activated");
			assert.match(result.next, /目标机/);
		}
		assert.deepEqual(effects, ["update", "update"]);
		assert.equal(
			(await request(b, { op: "start", targetId: "target", requestId: "resume-original" })).status,
			202,
		);
		finish();
		assert.equal((await request(b, { op: "stop", targetId: "target", requestId: "operation" })).status, 409);
		assert.equal(
			(
				await fetch(url, {
					method: "POST",
					headers: {
						origin: "https://untrusted.example",
						authorization: `Bearer ${b}`,
						"content-type": "application/json",
					},
					body: JSON.stringify(original),
				})
			).status,
			403,
		);
	} finally {
		server.closeAllConnections();
		await new Promise<void>((resolve) => server.close(() => resolve()));
		authority.close();
		await rm(dir, { recursive: true, force: true });
	}
});

test("host listener survives a real Runtime stop; independent login can revoke and reopen the original Session", async () => {
	const m = await runtimeFixture();
	const dir = await mkdtemp(join(tmpdir(), "pakka-host-live-"));
	const original = m.runtime.view().sessionId,
		sessionFile = m.runtime.view().sessionFile;
	const authority = new HostLoginAuthority(join(dir, "authority.sqlite"), original, { enroll: true });
	let issue!: (ownerId: string) => Promise<PocketSession>;
	let runtime = m.runtime;
	const people = await createPocketPeople({
		runtime,
		namespace: "host-live",
		loginAuthority: authority,
		bindLocalDeviceIssuer: (fn) => {
			issue = fn;
		},
	});
	const one = await people.initializeOwner("Owner"),
		two = await issue(one.person.id);
	const actor1 = await people.authenticate(one.token),
		actor2 = await people.authenticate(two.token);
	const lease1 = people.lease(actor1, "invite"),
		lease2 = people.lease(actor2, "invite");
	const a = authority.issue(lease1.id, one.person.id),
		b = authority.issue(lease2.id, two.person.id);
	lease1.close();
	lease2.close();
	const server = createServer(
		createHostManagementHandler({
			authority,
			targetId: original,
			releases: [],
			execute: async (action) => {
				if (action.op === "stop") await runtime.close();
				else if (action.op === "start")
					runtime = await createRuntime({ ...m.config, reopenSessionFile: sessionFile });
				else throw Error("No approved release");
			},
		}),
	);
	server.listen(0, "127.0.0.1");
	await once(server, "listening");
	const endpoint = `http://127.0.0.1:${(server.address() as import("node:net").AddressInfo).port}/host-management`;
	const request = (token: string, body: object) =>
		fetch(endpoint, {
			method: "POST",
			headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
			body: JSON.stringify({ ...body, targetId: original }),
		});
	const complete = async (requestId: string) => {
		for (let i = 0; i < 100; i++) {
			const row = await (await request(b, { op: "lookup", requestId })).json();
			if (row.phase === "completed") return;
			assert.equal(row.phase, "accepted");
			await new Promise((resolve) => setTimeout(resolve, 10));
		}
		assert.fail("host operation did not complete");
	};
	try {
		assert.equal((await request(a, { op: "stop", requestId: "stop" })).status, 202);
		await complete("stop");
		assert.equal(runtime.view().phase, "closed");
		assert.equal((await request(b, { op: "revoke", requestId: "revoke", loginId: lease1.id })).status, 200);
		for (const op of ["start", "stop"])
			assert.equal((await request(a, { op, requestId: `revoked-${op}` })).status, 403);
		assert.equal((await request(b, { op: "start", requestId: "reopen" })).status, 202);
		await complete("reopen");
		assert.equal(runtime.view().sessionId, original);
		const restored = await createPocketPeople({ runtime, namespace: "host-live", loginAuthority: authority });
		await assert.rejects(restored.authenticate(one.token), /denied/);
		(await restored.authenticate(two.token)).check("invite");
		assert.equal(m.f.requests.length, 0);
	} finally {
		server.closeAllConnections();
		await new Promise<void>((resolve) => server.close(() => resolve()));
		await runtime.close();
		authority.close();
		await m.close();
		await rm(dir, { recursive: true, force: true });
	}
});
