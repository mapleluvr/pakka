import test from "node:test";
import assert from "node:assert/strict";
import { runtimeFixture } from "./runtime-fixture.ts";
import type { ObservationEvent } from "../src/index.ts";

test(
	"read-only progress: ordered final delta, independent slow reader, idle cancellation and delivery authority",
	{ timeout: 10000 },
	async () => {
		const m = await runtimeFixture(
			{
				tools: [
					{
						name: "sample",
						description: "sample",
						parameters: { type: "object", properties: {} },
						execute: async () => "DONE",
					},
				],
			},
			undefined,
			(_, n) => (n === 1 ? { tool: "sample" } : { text: "STREAM-END" }),
		);
		const abort = new AbortController();
		try {
			const ref = m.runtime.view().conversations[0]!;
			const signal = abort.signal;
			const check = () => {};
			assert.throws(() =>
				m.runtime.observeConversation({ ...ref, incarnation: "foreign" }, { signal, check }),
			);
			const slow = m.runtime.observeConversation(ref, { signal, check, capacity: 1 });
			let allow = true;
			const revoked = m.runtime.observeConversation(ref, {
				signal,
				check() {
					if (!allow) throw Error("closed");
				},
			});
			const active = m.runtime.observeConversation(ref, { signal, check });
			const events: ObservationEvent[] = [];
			const consumer = (async () => {
				for await (const event of active) {
					assert.ok(Object.isFrozen(event));
					events.push(event);
				}
			})();
			await m.runtime.root().connect("client", ["input.submit"]).submit({ key: "one", text: "RUN" });
			await m.runtime.waitForIdle();
			const resync = await slow.next();
			assert.equal(resync.value?.kind, "resyncRequired");
			assert.equal(resync.value?.observationRevision, m.runtime.observationRevision(ref, check));
			allow = false;
			assert.equal((await revoked.next()).done, true);
			const waiting = slow.next();
			abort.abort();
			assert.equal((await waiting).done, true);
			await consumer;
			assert.ok(events.some((e) => e.kind === "tool" && e.name === "sample"));
			assert.equal(events.map((e) => (e.kind === "text" ? e.delta : "")).join(""), "STREAM-END");
			assert.equal(m.f.requests.length, 2);
		} finally {
			abort.abort();
			await m.close();
		}
	},
);
