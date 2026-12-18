// Input -> {Conversation A, Conversation B} -> MAS 交流 -> X 生成 C -> A && B finished.
// 在仓库根目录先 npm run build，再 node examples/workflow.mjs "写一份简短的协作指南"。
import { mkdir, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { createAuthority } from "@pakka/agent";
import { createMasWorkflow } from "@pakka/mas-devpack/agent";

const input = process.argv[2] ?? "写一份简短的协作指南，由 A 起草、B 校对并保存。";
const directory = resolve(process.env.PAKKA_WORKFLOW_DIR ?? "artifacts/workflow-example");
const reopenSessionFile = process.env.PAKKA_REOPEN_FILE;

const tool = (wf, role, name, description, properties, change) => ({
	name,
	description,
	parameters: { type: "object", properties, required: Object.keys(properties), additionalProperties: false },
	async execute(args, signal, invocation) {
		const auth = createAuthority({ signal, verify: () => wf.catalog.checkInvocation(wf.refs[role], invocation) });
		const state = await wf.update((s) => {
			if (s.phase !== "running") throw new Error("Workflow is not accepting changes");
			return change(s, args);
		}, auth);
		return JSON.stringify({ artifact: state.artifact, finished: state.finished });
	},
});
const finish = (wf, role) =>
	tool(wf, role, "workflow_finish", "确认本次工作已完成；C 必须已经存在。之后停止发送消息。", { artifactId: { type: "string", enum: ["C"] } }, (s, a) => {
		if (a.artifactId !== "C" || !s.artifact) throw new Error("Artifact C is not committed");
		return { ...s, finished: { ...s.finished, [role]: true } };
	});
const saveC = (wf) =>
	tool(wf, "B", "X", "将 A、B 共同形成的最终正文保存为产物 C。只允许一次确定内容。", { content: { type: "string", minLength: 1, maxLength: 8192 } }, (s, a) => {
		if (typeof a.content !== "string" || !a.content.trim() || a.content.length > 8192) throw new Error("Invalid C content");
		if (s.artifact && s.artifact.content !== a.content) throw new Error("C is already sealed with different content");
		return { ...s, artifact: { id: "C", content: a.content } };
	});

await mkdir(join(directory, "workspace"), { recursive: true });
const tip = "向对方发消息使用 followUp，避免对方忙时 prompt 被拒绝。为每个逻辑消息使用稳定 requestId。完成后不要继续发送消息。";
const wf = await createMasWorkflow({
	runtime: {
		cwd: join(directory, "workspace"),
		dataDir: join(directory, "data"),
		endpoint: process.env.PAKKA_ENDPOINT ?? "http://127.0.0.1:45010/v1",
		model: process.env.PAKKA_MODEL ?? "local-workflow",
		apiKey: process.env.PAKKA_API_KEY ?? "local-only",
		...(reopenSessionFile ? { reopenSessionFile } : {}),
		tools: [],
		limits: { maxConversations: 3, maxPrimaryAttempts: 24, maxAuxiliaryAttempts: 1 },
	},
	catalog: { namespace: "workflow-team", maxDeliveries: 32, maxPending: 8 },
	store: { namespace: "ab-workflow-v1", maxBytes: 65536 },
	roles: {
		A: { grants: ["discover", "send", "reply"], systemPrompt: `WORKFLOW_ROLE_A\n你负责起草。收到 workflow-input 后，将草稿通过 mas_send 发给 members.B。等待 B 保存 C 并发来结果，再调用 workflow_finish({artifactId:'C'})。\n${tip}`, tools: (w) => [finish(w, "A")] },
		B: { grants: ["discover", "send", "reply"], systemPrompt: `WORKFLOW_ROLE_B\n你负责校对。收到 workflow-input 后等待 A 的草稿。结合输入和草稿，调用 X({content:最终正文}) 保存 C，再通过 mas_send 告诉 members.A 结果，最后调用 workflow_finish({artifactId:'C'})。\n${tip}`, tools: (w) => [saveC(w), finish(w, "B")] },
	},
	members: [
		{ key: "A", owner: "operator", profile: "A", lifetime: "persistent" },
		{ key: "B", owner: "operator", profile: "B", lifetime: "persistent" },
	],
	admission: async ({ source, target }) => {
		const { data } = await wf.store.snapshot();
		return data.phase === "running" && !data.finished[target.key] && (!source || !data.finished[source.profile]);
	},
});
try {
	const saved = await wf.store.snapshot();
	if (!reopenSessionFile) {
		await wf.update(() => ({ definition: "ab-workflow-v1", phase: "running", input, finished: { A: false, B: false }, artifact: null }));
		const operator = wf.connect({ principal: "operator", source: null, grants: ["send"] });
		const kickoff = JSON.stringify({ kind: "workflow-input", input, members: wf.refs });
		await Promise.all(["A", "B"].map((role) => operator.send(wf.refs[role], { requestId: "input-" + role, text: kickoff })));
		await wf.runtime.waitForIdle();
	} else if (saved.data.definition !== "ab-workflow-v1" || saved.data.input !== input) throw new Error("Reopen requires the same workflow definition and input");
	let state = (await wf.store.snapshot()).data;
	const complete = Boolean(state.artifact && state.finished.A && state.finished.B);
	if (complete && state.phase !== "done") state = await wf.update((s) => ({ ...s, phase: "done" }));
	const outputDirectory = join(directory, "exports", wf.runtime.view().sessionId);
	await mkdir(outputDirectory, { recursive: true });
	const artifactFile = state.artifact ? join(outputDirectory, "C.md") : null;
	if (artifactFile) await writeFile(artifactFile, state.artifact.content);
	const report = { sessionFile: wf.runtime.view().sessionFile, artifactFile, state, deliveries: (await wf.mas.history({ limit: 32 })).items.map((i) => i.receipt) };
	await writeFile(join(outputDirectory, "run.json"), JSON.stringify(report, null, 2) + "\n");
	process.stdout.write(JSON.stringify(report, null, 2) + "\n");
	if (!complete) process.exitCode = 1;
} finally {
	await wf.close();
}
