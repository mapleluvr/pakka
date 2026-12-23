import assert from "node:assert/strict";
import { test } from "node:test";
import { createRuntime } from "../src/index.ts";
import { runtimeFixture } from "./runtime-fixture.ts";

const allow = () => {};
const original = "RESULT:" + "abcd".repeat(10_000);
const shortened = original.slice(0, 4007);

// The HTTP fixture counts fully received bodies. Neither a reservation nor an
// assistant error says whether the provider received a particular attempt.
for (const [scenario, attempts, requests, reason] of [
	["repair", 2, 2, undefined],
	["policy refusal", 1, 1, "blocked"],
	["source revoked", 2, 1, "blocked"],
	["credentials unavailable", 2, 1, "model_error"],
	["response lost", 2, 2, "model_error"],
] as const) {
	test(
		`post-tool settlement: ${scenario} preserves original work across lookup and reopen`,
		{ timeout: 15000 },
		async () => {
			let effects = 0,
				permitted = true;
			const m = await runtimeFixture(
				{
					tools: [
						{
							name: "stamp",
							description: "Record one non-repeatable effect",
							parameters: { type: "object", properties: {} },
							replay: "unsafe",
							async execute() {
								effects++;
								return original;
							},
						},
					],
					contextSources: [
						{
							id: "source",
							version: 1,
							profiles: ["default"],
							render: () => ({
								text: "MOUNT",
								check() {
									if (!permitted) throw Error("source revoked");
								},
							}),
						},
					],
					resolveApiKey: async () => {
						if (effects && scenario === "source revoked") permitted = false;
						if (effects && scenario === "credentials unavailable") throw Error("no credentials");
						return "fixture-only";
					},
				},
				undefined,
				(payload, n) => {
					if (n === 1) return { tool: "stamp" };
					if (scenario === "response lost") return { disconnect: true };
					const result = payload.messages.find((m) => m.role === "tool" && m.tool_call_id === "call-1");
					return { text: result?.content === shortened ? "USED-RESULT" : "WRONG-RESULT" };
				},
			);
			let reopened: Awaited<ReturnType<typeof createRuntime>> | undefined;
			try {
				const options = { namespace: "post-tool", maxPending: 4 };
				const catalog = m.runtime.catalog(options);
				const [member] = await catalog.enroll([{ key: "worker", data: { phase: "active" } }], allow);
				const target = member!.ref;
				const host = await m.runtime.conversation(target);
				const owner = host.connect("owner", ["real_context.write", "context_artifacts.write"]);
				owner.activateStrategy({ id: "policy", hooks: ["real_context.write", "context_artifacts.write"] });
				const binding = owner.bindStrategy("policy");
				binding.installProjector(async (frame) => {
					const slot = frame.projection.find((entry) => entry.messages.some((m) => m.role === "toolResult"));
					if (!slot || (scenario !== "repair" && scenario !== "policy refusal"))
						return { status: "disabled", basis: frame.basis };
					const write = await binding.artifacts.append(frame.basis, {
						expectedVersion: frame.artifacts.version,
						records: [{ selected: slot.sourceEntryId }],
					});
					assert.equal(write.status, "committed");
					const current = binding.readFrame();
					assert.ok(frame.requestId);
					assert.equal(current.requestId, frame.requestId);
					assert.equal(current.leafId, frame.leafId);
					assert.equal(current.artifacts.version, write.version);
					if (scenario === "policy refusal")
						return { status: "blocked", basis: current.basis, reason: "local limit" };
					return {
						status: "apply",
						basis: current.basis,
						patches: [
							{
								sourceEntryId: slot.sourceEntryId,
								messageIndex: 0,
								content: [{ type: "text", text: shortened }],
							},
						],
					};
				});
				const spec = {
					requestId: "original",
					principal: "operator",
					source: null,
					target,
					text: "START",
					mode: "prompt",
				} as const;
				const sent = await catalog.deliver(spec, allow);
				await m.runtime.waitForIdle();
				const settled = await catalog.lookupRequest(spec, allow);
				assert.ok(settled?.entryId);
				assert.equal(settled.id, sent.id);
				assert.equal(settled.status, reason ? "unanswered" : "done");
				assert.equal(settled.reason, reason);
				assert.equal(host.view().phase, "ready");
				assert.equal(effects, 1);
				assert.equal(m.runtime.view().budget.primaryAttempts, attempts);
				assert.equal(m.f.requests.length, requests);
				assert.deepEqual(m.f.errors, []);
				if (requests === 2) {
					const tool = m.f.requests[1]!.messages.find((m) => m.role === "tool");
					assert.equal(tool?.tool_call_id, "call-1");
					assert.equal(tool.content, scenario === "repair" ? shortened : original);
				}
				const file = m.runtime.view().sessionFile;
				await m.runtime.close();

				permitted = true;
				reopened = await createRuntime({ ...m.config, reopenSessionFile: file });
				const restored = reopened.catalog(options);
				assert.deepEqual(await restored.lookupRequest(spec, allow), settled);
				// A matching delivery is idempotent even when two callers arrive after policy changes.
				const duplicates = await Promise.all([restored.deliver(spec, allow), restored.deliver(spec, allow)]);
				assert.deepEqual(duplicates, [settled, settled]);
				await reopened.waitForIdle();
				const page = await reopened.previewConversation(target, allow);
				const messages = page.entries.flatMap((entry) => entry.messages);
				assert.deepEqual(
					messages.map((m) => m.role),
					reason === "blocked"
						? ["user", "assistant", "toolResult"]
						: ["user", "assistant", "toolResult", "assistant"],
				);
				assert.equal(
					page.entries.find((e) => e.messages.some((m) => m.role === "user"))?.id,
					settled.entryId,
				);
				const tool = messages[2]!;
				assert.equal(tool.toolCallId, "call-1");
				assert.ok(typeof tool.content !== "string");
				const ref = tool.content[0]?.contentReference;
				assert.ok(ref);
				const chunk = await reopened.readContent(target, ref, { offset: 0, length: 65536 }, allow);
				assert.equal(chunk.complete, true);
				assert.equal(chunk.text, original);
				if (reason === "model_error") {
					assert.equal(messages[3]!.stopReason, "error");
					assert.equal(messages[3]!.call?.usage, null);
				} else if (!reason) {
					const answer = messages[3]!.content;
					assert.ok(typeof answer !== "string");
					assert.equal(answer[0]?.text, "USED-RESULT");
				}
				assert.equal(reopened.view().budget.primaryAttempts, attempts);
				assert.equal(m.f.requests.length, requests);
				assert.equal(effects, 1);
			} finally {
				await reopened?.close();
				await m.close();
			}
		},
	);
}
