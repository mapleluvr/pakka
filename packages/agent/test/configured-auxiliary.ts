import { join } from "node:path";
import { createCompresserSession, type HostOptions } from "../src/index.ts";
import { fixture, seed } from "./fixture.ts";
import { binding, target } from "./strategy-fixture.ts";

export const candidate = { tool: "submit_candidate", args: { text: "COMPLETE" } };

export async function configuredJobs(
	f: Awaited<ReturnType<typeof fixture>>,
	source: NonNullable<NonNullable<HostOptions["inference"]>["configured"]>["models"],
	options: Partial<HostOptions> = {},
) {
	const compresserSession = await createCompresserSession({
		storageDir: join(f.root, "compresser"),
		toolCallingTolerance: 2,
		unresolvedErrorTolerance: 2,
	});
	try {
		const host = await f.start({
			...options,
			inference: {
				models: [],
				policies: [],
				compresserSession,
				configured: {
					models: source,
					policies: [
						{
							strategyId: "strategy",
							modelKeys: null,
							maxCalls: 0,
							maxJobCalls: 2,
							maxOutputTokens: 128,
							timeoutMs: 5000,
						},
					],
				},
			},
		});
		await seed(host);
		const owner = host.connect("owner", ["context_artifacts.write", "model.infer"]);
		owner.activateStrategy({ id: "strategy", hooks: ["context_artifacts.write"] });
		const strategy = binding(owner);
		let n = 0;
		return {
			async run(mode: "infer" | "converse", modelKey = "alpha/reasoner", prepare?: () => void) {
				const frame = strategy.readFrame();
				const job = strategy.createJob(frame.basis, {
					planId: "aux-" + ++n,
					targetEntryIds: [target(frame)],
					maxCalls: 2,
				});
				if (prepare) {
					await job.prepare();
					prepare();
				}
				return job[mode]({
					modelKey,
					prompt: "SOURCE",
					outputTool: {
						name: candidate.tool,
						description: "Complete candidate",
						parameters: {
							type: "object",
							properties: { text: { type: "string" } },
							required: ["text"],
							additionalProperties: false,
						},
					},
				});
			},
			pending: () => strategy.pendingWork(),
			close: () => compresserSession.close(),
		};
	} catch (e) {
		await compresserSession.close();
		throw e;
	}
}
