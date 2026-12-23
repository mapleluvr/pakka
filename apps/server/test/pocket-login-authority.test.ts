import { test } from "node:test";
import { strict as assert } from "node:assert";
import { runtimeFixture } from "../../../packages/agent/test/runtime-fixture.ts";
import { createPocketPeople, type PocketLoginSnapshot, type PocketSession } from "../src/pocket-people.ts";

// A separately owned authority survives the business Runtime and receives no bearer or CSRF.
function authorityFixture() {
	const logins = new Map<string, { personId: string; expiresAt: number }>();
	const retired = new Set<string>();
	const people = new Set<string>();
	let initialized = false;
	const check = (id: string, personId: string) => {
		const login = logins.get(id);
		if (
			!login ||
			login.personId !== personId ||
			retired.has(id) ||
			people.has(personId) ||
			login.expiresAt <= Date.now()
		)
			throw Error("authority denied");
	};
	return {
		logins,
		retired,
		people,
		authority: {
			initialize(snapshot: PocketLoginSnapshot) {
				assert.equal(JSON.stringify(snapshot).includes("tokenHash"), false);
				assert.equal(JSON.stringify(snapshot).includes("csrfHash"), false);
				if (initialized) return;
				initialized = true;
				for (const login of snapshot.logins) if (login.active) logins.set(login.id, login);
			},
			check,
			prepare(before: PocketLoginSnapshot, after: PocketLoginSnapshot) {
				const ownedRetirements = new Set<string>();
				for (const login of before.logins)
					if (login.active && !after.logins.some((s) => s.id === login.id && s.active)) {
						check(login.id, login.personId);
						retired.add(login.id);
						ownedRetirements.add(login.id);
					}
				for (const person of before.people)
					if (person.active && !after.people.some((p) => p.id === person.id && p.active))
						people.add(person.id);
				return {
					checkRetired(id: string, personId: string) {
						if (!ownedRetirements.has(id)) return check(id, personId);
						if (people.has(personId)) throw Error("authority denied");
					},
					commit() {
						for (const login of after.logins)
							if (login.active && !before.logins.some((s) => s.id === login.id)) {
								if (retired.has(login.id) || people.has(login.personId)) throw Error("authority denied");
								logins.set(login.id, login);
							}
					},
				};
			},
		},
	};
}

test("external login authority fences real People credentials and survives Runtime shutdown", async () => {
	const m = await runtimeFixture();
	const external = authorityFixture();
	let issue: (ownerId: string) => Promise<PocketSession>;
	try {
		const people = await createPocketPeople({
			runtime: m.runtime,
			namespace: "external-authority",
			loginAuthority: external.authority,
			bindLocalDeviceIssuer: (fn) => {
				issue = fn;
			},
		});
		const first = await people.initializeOwner("Owner");
		const second = await issue!(first.person.id);
		const actor1 = await people.authenticate(first.token);
		const actor2 = await people.authenticate(second.token);
		const lease1 = people.lease(actor1, "invite"),
			lease2 = people.lease(actor2, "invite");
		external.retired.add(lease1.id);
		assert.throws(() => actor1.check("invite"), /denied/);
		await assert.rejects(people.authenticate(first.token), /denied/);
		actor2.check("invite");
		await people.logout(actor2);
		assert.equal(external.retired.has(lease2.id), true);
		lease1.close();
		lease2.close();
		await m.runtime.close();
		assert.throws(() => external.authority.check(lease2.id, first.person.id), /denied/);
		assert.equal(m.f.requests.length, 0);
	} finally {
		await m.close();
	}
});

test("rotation retires the old login before publication and only publishes the replacement", async () => {
	const m = await runtimeFixture();
	const external = authorityFixture();
	try {
		const people = await createPocketPeople({
			runtime: m.runtime,
			namespace: "external-rotation",
			loginAuthority: external.authority,
		});
		const old = await people.initializeOwner("Owner");
		const actor = await people.authenticate(old.token);
		const oldLease = people.lease(actor, "invite");
		const replacement = await people.rotate(actor);
		assert.equal(external.retired.has(oldLease.id), true);
		assert.throws(() => actor.check("invite"), /denied/);
		(await people.authenticate(replacement.token)).check("invite");
		oldLease.close();
		assert.equal(external.logins.size, 2);
	} finally {
		await m.close();
	}
});
