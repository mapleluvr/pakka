import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { strict as assert } from "node:assert";
import type { PocketEvent } from "@pakka/protocol/pocket";
import { stream } from "./events.ts";
import { fixture } from "./fixture.ts";

function conversation(event: PocketEvent | null) {
	assert.ok(event?.kind === "conversation");
	return event;
}

test("WebUI SSE: healthy reading outlives short leases, while the real login still expires", async () => {
	let now = Date.now();
	const m = await fixture({}, { now: () => now, sessionTtlMs: 4 * 600000 });
	const channel = await stream(m.http.origin, m.ref.conversationId, m.admin.cookies);
	try {
		const first = conversation(await channel.next());
		const short = m.people.lease(m.actor, "read", { resourceId: m.ref.conversationId });
		for (let i = 1; i <= 3; i++) {
			now += 600001;
			// An unrelated People commit wakes even an idle authority watch.
			await m.people.invite(m.actor, {
				requestId: "invite" + i,
				role: "viewer",
				resources: [m.ref.conversationId],
				ttlMs: 60000,
			});
			assert.equal(short.signal.aborted, true);
			await m.client.display(m.ref, { requestId: "card" + i, kind: "card", text: "update" + i });
			const next = conversation(await channel.next());
			assert.equal(next.streamId, first.streamId);
			assert.equal(next.sequence, first.sequence + i);
			assert.equal(next.snapshot.entries.filter((entry) => entry.display).length, i);
		}
		now += 600001;
		assert.throws(() => m.people.current(m.actor));
		assert.equal(await channel.next(), null);
	} finally {
		channel.close();
		await m.close();
	}
});

test("WebUI SSE: a retired login closes its idle multiplexed and single-target streams before the next poll", async (t) => {
	const m = await fixture({ pollMs: 5000 });
	t.after(m.close);
	const b = await m.client.create({ requestId: "second", name: "B", profile: "default" });
	const targets = [m.ref, b].map(({ sessionId, conversationId }) => ({ sessionId, conversationId }));
	const invite = await m.people.invite(m.actor, {
		requestId: "both",
		role: "viewer",
		resources: [m.people.resourceId(m.ref), m.people.resourceId(b)],
		ttlMs: 60000,
	});
	assert.ok(invite.token);
	const visitor = await m.exchange(invite.token, "invite", "Reader");
	const actor = await m.people.authenticate(/pakka_pocket=([^;]+)/.exec(visitor.cookies)![1]!);
	const both = await stream(
		m.http.origin,
		new URLSearchParams({ mode: "preview", targets: JSON.stringify(targets) }),
		visitor.cookies,
	);
	const single = await stream(m.http.origin, b.conversationId, visitor.cookies);
	const peer = await stream(m.http.origin, b.conversationId, m.admin.cookies);
	try {
		const first = conversation(await both.next());
		assert.equal(conversation(await both.next()).streamId, first.streamId);
		conversation(await single.next());
		const live = conversation(await peer.next());
		await m.people.setPerson(m.actor, actor.person.id, {
			role: "viewer",
			resources: [m.people.resourceId(b)],
		});
		// person.set retires ALL the former logins. B is readable through a different, still valid login.
		assert.deepEqual(await Promise.all([both.next(), single.next()]), [null, null]);
		await m.client.display(b, { requestId: "after-change", kind: "chat", text: "AFTER-CHANGE" });
		const continued = conversation(await peer.next());
		assert.equal(continued.streamId, live.streamId);
		assert.ok(continued.snapshot.entries.some((e) => e.display?.text === "AFTER-CHANGE"));
		assert.equal(m.f.requests.length, 0);
	} finally {
		both.close();
		single.close();
		peer.close();
	}
});

test("WebUI SSE: real login deadline closes an idle stream without waiting for a poll", async (t) => {
	const issued = Date.now();
	let now = () => issued;
	const m = await fixture({ pollMs: 5000 }, { sessionTtlMs: 60000, now: () => now() });
	// Open the connection with 1.5 s of real login time left, independent of fixture startup time.
	const opened = Date.now();
	now = () => issued + 58500 + (Date.now() - opened);
	t.after(m.close);
	const reader = await stream(m.http.origin, m.ref.conversationId, m.admin.cookies);
	try {
		conversation(await reader.next());
		assert.equal(await reader.next(), null);
		assert.throws(() => m.people.current(m.actor));
	} finally {
		reader.close();
	}
});

test("WebUI SSE: repeated disconnects return every shared watcher slot; a long login survives Node's timer bound", async (t) => {
	const m = await fixture({ pollMs: 5000 }, { sessionTtlMs: 30 * 24 * 60 * 60 * 1000 });
	t.after(m.close);
	const resource = m.people.resourceId(m.ref);
	assert.throws(() => m.people.lease(m.actor, "read", { resourceId: resource, ttlMs: 600001 }));
	for (let i = 0; i < 8; i++) {
		const reader = await stream(m.http.origin, m.ref.conversationId, m.admin.cookies);
		try {
			conversation(await reader.next());
		} finally {
			reader.close();
		}
	}
	const connections: AbortController[] = [];
	const signals: AbortSignal[] = [];
	try {
		const end = Date.now() + 2500;
		while (connections.length < 512) {
			const ctl = new AbortController();
			try {
				signals.push(m.people.watchRead(m.actor, resource, ctl.signal));
				connections.push(ctl);
			} catch (error) {
				if (Date.now() >= end) throw error;
				await delay(20);
			}
		}
		await delay(30);
		assert.ok(signals.every((s) => !s.aborted));
		assert.throws(() => m.people.lease(m.actor, "read", { resourceId: resource }));
		connections[0]!.abort();
		assert.ok(signals[0]!.aborted);
		m.people.lease(m.actor, "read", { resourceId: resource }).close();
	} finally {
		for (const c of connections) c.abort();
	}
	assert.ok(signals.every((s) => s.aborted));
	assert.equal(m.f.requests.length, 0);
});

// A missing snapshot/subscribe handoff would omit the card; a global channel would leak the peer canary.
test(
	"WebUI SSE: initial scoped snapshot and subsequent committed update cross the same real authorization boundary",
	{ timeout: 15000 },
	async () => {
		const m = await fixture();
		let channel: Awaited<ReturnType<typeof stream>> | undefined;
		try {
			const privateRef = await m.client.create({ requestId: "hidden", name: "Hidden", profile: "default" });
			await m.client.display(privateRef, { requestId: "private", kind: "card", text: "SSE-PRIVATE-CANARY" });
			const invite = await m.people.invite(m.actor, {
				requestId: "observer",
				role: "viewer",
				resources: [m.ref.conversationId],
				ttlMs: 60000,
			});
			assert.ok(invite.token);
			const visitor = await m.exchange(invite.token, "invite", "Observer");
			channel = await stream(m.http.origin, m.ref.conversationId, visitor.cookies);
			const first = conversation(await channel.next());
			assert.equal(first.snapshot.ref.conversationId, m.ref.conversationId);
			await m.client.display(m.ref, { requestId: "during-stream", kind: "chat", text: "STREAM-UPDATE" });
			const second = conversation(await channel.next());
			assert.ok(second.sequence > first.sequence);
			assert.equal(second.streamId, first.streamId);
			assert.ok(second.snapshot.entries.some((entry) => entry.display?.text === "STREAM-UPDATE"));
			assert.equal(JSON.stringify(second).includes("SSE-PRIVATE-CANARY"), false);
			const actor = await m.people.authenticate(/pakka_pocket=([^;]+)/.exec(visitor.cookies)![1]!);
			await m.people.revokePerson(m.actor, actor.person.id);
			assert.equal(await channel.next(), null);
			const denied = await fetch(m.http.origin + "/pocket/events?conversationId=" + m.ref.conversationId, {
				headers: { Cookie: visitor.cookies },
			});
			assert.equal(denied.status, 401);
			assert.equal(m.f.requests.length, 0);
		} finally {
			channel?.close();
			await m.close();
		}
	},
);

// Reusing a cursor from any old/foreign incarnation must resnapshot, never replay a mutation or assume its authority.
test(
	"WebUI SSE: reconnect with stale cursor explicitly resnapshots current authorized state",
	{ timeout: 15000 },
	async () => {
		const m = await fixture();
		let old: Awaited<ReturnType<typeof stream>> | undefined,
			fresh: Awaited<ReturnType<typeof stream>> | undefined;
		try {
			old = await stream(m.http.origin, m.ref.conversationId, m.admin.cookies);
			const first = conversation(await old.next());
			old.close();
			await m.client.display(m.ref, {
				requestId: "offline",
				kind: "card",
				text: "MISSED-WHILE-DISCONNECTED",
			});
			fresh = await stream(
				m.http.origin,
				m.ref.conversationId,
				m.admin.cookies,
				`${first.serverId}:${first.streamId}:${first.sequence}`,
			);
			assert.equal((await fresh.next())?.kind, "resnapshot");
			const current = conversation(await fresh.next());
			assert.notEqual(current.streamId, first.streamId);
			assert.ok(
				current.snapshot.entries.some((entry) => entry.display?.text === "MISSED-WHILE-DISCONNECTED"),
			);
			assert.equal(m.f.requests.length, 0);
		} finally {
			old?.close();
			fresh?.close();
			await m.close();
		}
	},
);
