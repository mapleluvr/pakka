import { test } from "node:test";
import { strict as assert } from "node:assert";
import { createRuntime } from "../../../packages/agent/src/index.ts";
import { runtimeFixture } from "../../../packages/agent/test/runtime-fixture.ts";
import { deferred } from "../../../packages/agent/test/fixture.ts";
import { createPocketPeople } from "../src/pocket-people.ts";
import { createPocketWorkspace } from "../src/pocket-workspace.ts";

const catalog = { namespace: "pocket-workbench", maxDeliveries: 32, maxPending: 8 };
const ceiling = () => ["default"];

// Another person with access to the same resource still cannot claim the original person's input receipt.
test("WebUI workspace: shared resource does not share message authority or allow forged actor/request fields", async () => {
	const m = await runtimeFixture();
	try {
		const people = await createPocketPeople({ runtime: m.runtime, namespace: "people" });
		const session = await people.initializeOwner("Owner"),
			admin = await people.authenticate(session.token);
		const workspace = createPocketWorkspace({ runtime: m.runtime, people, catalog, profileCeiling: ceiling });
		const owner = workspace.bind(admin),
			ref = await owner.create({ requestId: "one", name: "Work", profile: "default" });
		const invite = await people.invite(admin, {
			requestId: "sender",
			role: "sender",
			resources: [ref.conversationId],
			ttlMs: 60000,
		});
		assert.ok(invite.token);
		const visitorSession = await people.redeem(invite.token, "Visitor"),
			actor = await people.authenticate(visitorSession.token),
			visitor = workspace.bind(actor);
		const input = { requestId: "private", text: "OWNER-INPUT", mode: "prompt" as const };
		assert.equal(await owner.inputReceipt(ref, input), null);
		assert.equal(m.f.requests.length, 0);
		const admitted = await owner.submit(ref, input);
		await owner.wait(admitted.id);
		assert.equal((await owner.inputReceipt(ref, input))?.id, admitted.id);
		assert.equal(await visitor.inputReceipt(ref, input), null);
		assert.deepEqual((await visitor.inputHistory(ref)).items, []);
		const history = await owner.inputHistory(ref);
		assert.equal(history.items[0]?.receipt.id, admitted.id);
		assert.equal(history.items[0]?.preview, input.text);
		const query = { op: "primary-work.read" as const, target: ref, receiptId: admitted.id };
		const proof = await owner.primaryWork(query);
		assert.equal(proof.status, "found");
		await assert.rejects(visitor.primaryWork(query), /denied/i);
		await assert.rejects(visitor.primaryWork({ ...query, receiptId: "missing" }), /denied/i);
		await assert.rejects(owner.primaryWork({ ...query, receiptId: "" }));
		await assert.rejects(visitor.inputHistory(ref, admitted.id), /cursor|scope/i);
		for (const changed of [
			{ ...input, text: "ALTERED" },
			{ ...input, mode: "followUp" as const },
		])
			await assert.rejects(owner.inputReceipt(ref, changed), /conflict/i);
		for (const operation of [
			() => visitor.receipt(admitted.id),
			() => visitor.wait(admitted.id),
			() => visitor.withdraw(admitted.id),
		])
			await assert.rejects(operation(), /denied/i);
		await assert.rejects(
			visitor.display(ref, {
				requestId: "fake",
				kind: "chat",
				text: "Pretend owner",
				...{ actorId: admin.person.id },
			}),
			/input|field/i,
		);
		await assert.rejects(
			visitor.submit(ref, {
				requestId: "fake",
				text: "Pretend owner",
				mode: "prompt",
				...{ actorId: admin.person.id },
			}),
			/input|field/i,
		);
		await assert.rejects(
			visitor.submit(ref, { requestId: "steer", text: "Steer", mode: "steer" }),
			/denied/i,
		);
		assert.equal(m.f.requests.length, 1);
		// A real catalog member may send on the same principal's behalf. Its source is not null.
		const source = await owner.create({ requestId: "source", name: "Source", profile: "default" });
		const deliveries = m.runtime.catalog({ ...catalog, directoryScope: "host" });
		const sourced = await deliveries.deliver(
			{
				principal: people.current(admin).id,
				source,
				target: ref,
				requestId: "indirect",
				mode: "prompt",
				text: "INDIRECT",
			},
			() => {},
		);
		await m.runtime.waitForIdle();
		await assert.rejects(owner.primaryWork({ ...query, receiptId: sourced.id }), /denied/i);
		assert.deepEqual(
			(await owner.inputHistory(ref)).items.map((item) => item.receipt.id),
			[admitted.id],
		);
		await assert.rejects(owner.primaryWork({ ...query, target: m.runtime.view().conversations[0]! }), {
			name: "PocketInputLookupUnsupported",
		});
	} finally {
		await m.close();
	}
});

// Cross-person steering shares the work, not the other person's receipt. A later successful
// prompt changes the leaf but cannot settle the original unknown or turn an old page into a new one.
test("Work inspection: mixed direct inputs, partial evidence, versioned pages and read-only access", async () => {
	const started = deferred(),
		release = deferred();
	let effects = 0;
	const m = await runtimeFixture(
		{
			tools: [
				{
					name: "stamp",
					description: "stamp",
					parameters: { type: "object", properties: {} },
					replay: "unsafe",
					async execute() {
						if (++effects === 1) {
							started.resolve();
							await release.promise;
						}
						return "PRIVATE-TOOL-BODY";
					},
				},
			],
		},
		undefined,
		(_, n) => (n <= 17 ? { tool: "stamp" } : n === 18 ? { error: 400 } : { text: "DONE" }),
	);
	try {
		const people = await createPocketPeople({ runtime: m.runtime, namespace: "people" });
		const admin = await people.authenticate((await people.initializeOwner("Owner")).token);
		const workspace = createPocketWorkspace({ runtime: m.runtime, people, catalog, profileCeiling: ceiling });
		const owner = workspace.bind(admin),
			target = await owner.create({ requestId: "create", name: "Work", profile: "default" });
		const resources = [people.resourceId(target)];
		async function login(role: "driver" | "viewer", personId?: string) {
			const invite = await people.invite(admin, {
				requestId: role,
				role,
				resources,
				ttlMs: 60000,
				...(personId ? { personId } : {}),
			});
			assert.ok(invite.token);
			return people.authenticate((await people.redeem(invite.token, "Peer")).token);
		}
		const peer = await login("driver"),
			driver = workspace.bind(peer);
		const first = await owner.submit(target, { requestId: "first", text: "FIRST-PRIVATE", mode: "prompt" });
		await started.promise;
		const extra = await driver.submit(target, {
			requestId: "extra",
			text: "CORRECTION-PRIVATE",
			mode: "steer",
		});
		release.resolve();
		await m.runtime.waitForIdle();
		const own = { op: "primary-work.read" as const, target, receiptId: first.id };
		const other = { ...own, receiptId: extra.id };
		await assert.rejects(owner.primaryWork(other), /denied/i);
		await assert.rejects(driver.primaryWork(own), /denied/i);
		const page = await owner.primaryWork(own),
			shared = await driver.primaryWork(other);
		assert.ok(page.status === "found" && shared.status === "found");
		assert.equal(page.workId, shared.workId);
		assert.notEqual(page.entryId, shared.entryId);
		assert.equal(page.unresolved, true);
		assert.equal(page.attemptCount, 18);
		assert.equal(page.groupCount, 17);
		assert.equal(page.attempts.at(-1)?.status, "unknown");
		assert.equal(page.eligibility.reason, "unresolved");
		assert.ok(page.nextCursor);
		assert.equal(page.attempts[0]?.position, 3);
		assert.equal(page.toolGroups[0]?.position, 2);
		assert.ok(page.toolGroups.every((g) => g.complete && g.resultCount === 1));
		const older = { ...own, workId: page.workId, cursor: page.nextCursor };
		const head = await owner.primaryWork(older);
		assert.ok(head.status === "found");
		assert.deepEqual(
			head.attempts.map((a) => a.position),
			[1, 2],
		);
		assert.deepEqual(
			head.toolGroups.map((g) => g.position),
			[1],
		);
		assert.equal(head.nextCursor, undefined);
		for (const forbidden of [
			first.id,
			extra.id,
			"PRIVATE",
			"fingerprint",
			"continuationId",
			"requestId",
			"submissionId",
			"providerLimit",
			"toolCallId",
			"local-model",
		])
			assert.ok(!JSON.stringify([page, head, shared]).includes(forbidden));
		assert.deepEqual([effects, m.f.requests.length], [17, 18]);
		const later = await owner.submit(target, { requestId: "later", text: "NEW-INPUT", mode: "prompt" });
		assert.equal((await owner.wait(later.id)).status, "done");
		assert.deepEqual(await owner.primaryWork(older), { status: "stale" });
		const latest = await owner.primaryWork({ ...own, receiptId: later.id });
		assert.ok(latest.status === "found" && latest.workId !== page.workId);
		assert.deepEqual(await owner.primaryWork({ ...own, workId: latest.workId }), { status: "unlinked" });
		const personId = people.current(peer).id;
		await people.setPerson(admin, personId, { role: "viewer", resources });
		await assert.rejects(driver.primaryWork(other));
		const reader = workspace.bind(await login("viewer", personId));
		const refreshed = await reader.primaryWork({ ...other, workId: page.workId });
		assert.ok(refreshed.status === "found" && refreshed.unresolved);
		await assert.rejects(reader.submit(target, { requestId: "read-only", text: "STOP", mode: "prompt" }));
		assert.deepEqual([effects, m.f.requests.length], [17, 19]);
	} finally {
		release.resolve();
		await m.close();
	}
});

test("WebUI workspace: submit and input.lookup accept and recover inputs longer than 65536 characters", async () => {
	const m = await runtimeFixture();
	try {
		const people = await createPocketPeople({ runtime: m.runtime, namespace: "people" });
		const actor = await people.authenticate((await people.initializeOwner("Owner")).token);
		const client = createPocketWorkspace({
				runtime: m.runtime,
				people,
				catalog,
				profileCeiling: ceiling,
			}).bind(actor),
			ref = await client.create({ requestId: "long-work", name: "LongWork", profile: "default" });
		const longInput = {
			requestId: "long-input-1",
			text: "LONG-WEBUI-" + "B".repeat(70000),
			mode: "prompt" as const,
		};
		const admitted = await client.submit(ref, longInput);
		await client.wait(admitted.id);
		assert.equal((await client.inputReceipt(ref, longInput))?.id, admitted.id);
		assert.equal(m.f.requests.length, 1);
	} finally {
		await m.close();
	}
});

// Re-bootstrap must reuse the committed resource, original message and spent primary quota.
test("WebUI workspace: normal reopen reattaches original creation/admission without allocating or dispatching again", async () => {
	const m = await runtimeFixture();
	let reopened: Awaited<ReturnType<typeof createRuntime>> | undefined;
	try {
		let people = await createPocketPeople({ runtime: m.runtime, namespace: "people" });
		const session = await people.initializeOwner("Owner");
		let actor = await people.authenticate(session.token);
		let client = createPocketWorkspace({ runtime: m.runtime, people, catalog, profileCeiling: ceiling }).bind(
			actor,
		);
		const spec = { requestId: "same-work", name: "Work", profile: "default" },
			ref = await client.create(spec);
		const input = { requestId: "same-input", text: "ONE-NATIVE-INPUT", mode: "prompt" as const };
		const receipt = await client.submit(ref, input);
		await client.wait(receipt.id);
		await client.display(ref, { requestId: "card", kind: "card", text: "HUMAN-DISPLAY-ONLY" });
		const file = m.runtime.view().sessionFile,
			budget = m.runtime.view().budget.primaryAttempts;
		await m.runtime.close();
		reopened = await createRuntime({ ...m.config, reopenSessionFile: file });
		people = await createPocketPeople({ runtime: reopened, namespace: "people" });
		actor = await people.authenticate(session.token);
		client = createPocketWorkspace({ runtime: reopened, people, catalog, profileCeiling: ceiling }).bind(
			actor,
		);
		assert.deepEqual(await client.create(spec), ref);
		assert.equal((await client.inputReceipt(ref, input))?.id, receipt.id);
		assert.equal((await client.receipt(receipt.id)).status, "done");
		assert.equal((await client.list()).length, 1);
		assert.equal(
			(await client.read(ref)).entries.filter((e) => e.display?.text === "HUMAN-DISPLAY-ONLY").length,
			1,
		);
		assert.equal(reopened.view().budget.primaryAttempts, budget);
		assert.equal(m.f.requests.length, 1);
	} finally {
		await reopened?.close();
		await m.close();
	}
});

// UI wait cancellation must not be confused with withdrawing queued input or stopping model work.
test("WebUI workspace: cancelled receipt wait preserves native delivery and an explicit follow-up", async () => {
	const entered = deferred(),
		release = deferred();
	const m = await runtimeFixture({}, undefined, async (_request, index) => {
		if (index === 1) {
			entered.resolve();
			await release.promise;
		}
		return { text: "done" };
	});
	try {
		const people = await createPocketPeople({ runtime: m.runtime, namespace: "people" });
		const actor = await people.authenticate((await people.initializeOwner("Owner")).token);
		const client = createPocketWorkspace({
				runtime: m.runtime,
				people,
				catalog,
				profileCeiling: ceiling,
			}).bind(actor),
			ref = await client.create({ requestId: "work", name: "Work", profile: "default" });
		const receipt = await client.submit(ref, { requestId: "first", text: "BUSY-WORK", mode: "prompt" });
		await entered.promise;
		const follow = await client.submit(ref, {
			requestId: "second",
			text: "NATIVE-FOLLOW-UP",
			mode: "followUp",
		});
		assert.equal(follow.status, "queued");
		const query = { op: "primary-work.read" as const, target: ref, receiptId: follow.id };
		assert.deepEqual(await client.primaryWork(query), { status: "unlinked" });
		assert.equal(m.f.requests.length, 1);
		const page = await client.inputHistory(ref);
		assert.deepEqual(
			page.items.map((row) => row.receipt.id),
			[follow.id, receipt.id],
		);
		assert.equal(page.items[0]?.mode, "followUp");
		const controller = new AbortController(),
			wait = client.wait(receipt.id, controller.signal);
		controller.abort(new Error("BROWSER-LEFT"));
		await assert.rejects(wait, /BROWSER-LEFT/);
		assert.equal((await client.receipt(follow.id)).status, "queued");
		release.resolve();
		assert.equal((await client.wait(follow.id)).status, "done");
		assert.equal((await client.primaryWork(query)).status, "found");
		assert.equal(m.f.requests.length, 2);
	} finally {
		release.resolve();
		await m.close();
	}
});
