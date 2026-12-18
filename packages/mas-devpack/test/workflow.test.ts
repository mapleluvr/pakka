import { test } from "node:test";
import assert from "node:assert/strict";
import { createMasWorkflow } from "../src/index.ts";
import { runtimeFixture } from "../../agent/test/runtime-fixture.ts";

test("createMasWorkflow bootstraps, activates, serializes store updates, validates reopen, and disposes cleanly", async () => {
	const f = await runtimeFixture();
	const config = f.config;
	await f.runtime.close();

	let sessionFile: string;
	let admissionCount = 0;

	try {
		{
			const wf = await createMasWorkflow({
				runtime: {
					...config,
					maxConversations: 6,
				},
				catalog: {
					namespace: "wf.test",
					maxMembers: 4,
					maxDeliveries: 8,
					maxPending: 2,
				},
				store: {
					namespace: "wf.state",
					maxBytes: 64 * 1024,
				},
				roles: {
					lead: {
						grants: ["discover", "send", "reply", "observe"],
						systemPrompt: "Lead role",
					},
					worker: {
						grants: ["reply", "observe"],
						systemPrompt: "Worker role",
					},
				},
				members: [
					{ key: "lead", role: "Lead", profile: "lead" },
					{ key: "worker", role: "Worker", profile: "worker" },
				],
				admission: () => {
					admissionCount++;
					return true;
				},
			});

			sessionFile = wf.runtime.view().sessionFile;
			assert.equal(wf.closed, false);
			assert.equal(wf.members.length, 2);
			assert.ok(wf.refs.lead);
			assert.ok(wf.refs.worker);

			const updated = await wf.update<{ count?: number }>((cur) => ({ count: (cur.count ?? 0) + 1 }));
			assert.equal(updated.count, 1);

			const host = wf.connect({ principal: "host", source: null, grants: ["discover", "send", "observe"] });
			assert.equal(host.signal.aborted, false);
			assert.equal(host.discover().length, 2);

			const receipt = await host.send(wf.refs.lead!, { requestId: "r1", text: "Hello lead" });
			await host.wait(receipt.id);
			assert.equal(admissionCount, 1);

			// Principal revocation aborts MasClient.signal and blocks further actions
			wf.mas.revoke("host");
			assert.equal(host.signal.aborted, true);
			await assert.rejects(host.send(wf.refs.worker!, { requestId: "r2", text: "Revoked" }), /revoked/i);
			await wf[Symbol.asyncDispose]();
			assert.equal(wf.closed, true);
			assert.equal(wf.authority.signal?.aborted, true);
		}
		// After Symbol.asyncDispose, workflow is closed and runtime is closed; reopen validates roots
		const reopened = await createMasWorkflow({
			runtime: {
				...config,
				reopenSessionFile: sessionFile!,
				maxConversations: 6,
			},
			catalog: {
				namespace: "wf.test",
				maxMembers: 4,
				maxDeliveries: 8,
				maxPending: 2,
			},
			store: {
				namespace: "wf.state",
				maxBytes: 64 * 1024,
			},
			roles: {
				lead: { grants: ["discover", "send", "reply", "observe"] },
				worker: { grants: ["reply", "observe"] },
			},
			members: [
				{ key: "lead", role: "Lead", profile: "lead" },
				{ key: "worker", role: "Worker", profile: "worker" },
			],
		});
		try {
			const snap = await reopened.store!.snapshot();
			assert.equal((snap.data as { count?: number }).count, 1);
			assert.equal(reopened.members.length, 2);
		} finally {
			await reopened.close();
			assert.equal(reopened.closed, true);
			assert.equal(reopened.authority.signal?.aborted, true);
		}

		// Reopen with mismatched roots fails validation
		await assert.rejects(
			createMasWorkflow({
				runtime: {
					...config,
					reopenSessionFile: sessionFile!,
					maxConversations: 6,
				},
				catalog: {
					namespace: "wf.test",
					maxMembers: 4,
					maxDeliveries: 8,
					maxPending: 2,
				},
				roles: {
					lead: { grants: ["discover", "send", "reply", "observe"] },
				},
				members: [{ key: "different-root", role: "Other", profile: "lead" }],
			}),
		);
	} finally {
		await f.close();
	}
});
