import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
	createLocalExecutionEnvironment,
	createRuntime,
	type ExecutionBytes,
	type ExecutionConfiguration,
	type ExecutionTarget,
} from "../src/index.ts";
import { fixture, text } from "./fixture.ts";
import { runtimeLimits } from "./runtime-fixture.ts";

// Inheriting the default driver for every profile writes the wrong bytes in beta's real directory.
test("execution: concurrent Conversations use their own approved profile driver and cwd", async () => {
	const targets: ExecutionTarget[] = [];
	let cleaned = 0;
	const execution = (id: string): ExecutionConfiguration => ({
		id,
		tools: ["write"],
		open: (target) => {
			targets.push(target);
			const env = createLocalExecutionEnvironment({ cwd: target.cwd });
			return Object.freeze({
				...env,
				writeFile: (path: string, content: string | ExecutionBytes, signal?: AbortSignal) =>
					env.writeFile(path, `${id}:${content}`, signal),
				cleanup: async () => {
					await env.cleanup();
					cleaned++;
				},
			});
		},
	});
	const f = await fixture({}, (body) =>
		body.messages.some((m) => m.role === "tool")
			? { text: "DONE" }
			: { tool: "write", args: { path: "profile.txt", content: "WORK" } },
	);
	const other = join(f.root, "beta");
	await mkdir(other);
	const runtime = await createRuntime({
		cwd: f.cwd,
		dataDir: f.dataDir,
		endpoint: f.endpoint,
		model: "local-model",
		apiKey: "local-only",
		limits: runtimeLimits,
		execution: execution("alpha-v1"),
		profiles: [{ id: "beta", cwd: other, execution: execution("beta-v1") }],
	});
	try {
		const betaRef = await runtime.createConversation({ key: "beta", profile: "beta" });
		const beta = await runtime.conversation(betaRef);
		await Promise.all(
			[runtime.root(), beta].map((host) =>
				host.connect("operator", ["input.submit"]).submit({ key: "write", text: "Write the profile file" }),
			),
		);
		await runtime.waitForIdle();
		assert.equal(await readFile(join(f.cwd, "profile.txt"), "utf8"), "alpha-v1:WORK");
		assert.equal(await readFile(join(other, "profile.txt"), "utf8"), "beta-v1:WORK");
		assert.equal(new Set(targets.map((t) => t.conversationId)).size, 2);
		assert.deepEqual(targets.map((t) => t.profile).sort(), ["beta", "default"]);
		assert.equal(targets.find((t) => t.profile === "beta")?.incarnation, betaRef.incarnation);
		assert.equal(f.requests.length, 4);
		await runtime.close();
		assert.equal(cleaned, 2);
	} finally {
		await runtime.close();
		await f.close();
	}
});

// Omitting execution from the saved profile hash accepts a changed policy or tool set on reopen.
test("execution: reopen checks policy, native tool selection and presence before dispatch", async () => {
	const execution: ExecutionConfiguration = {
		id: "policy-v1",
		tools: ["read"],
		open: (target) => createLocalExecutionEnvironment({ cwd: target.cwd }),
	};
	const f = await fixture({ execution });
	try {
		const first = await f.start();
		await first.connect("operator", ["input.submit"]).submit({ key: "seed", text: "Seed" });
		await first.waitForIdle();
		const reopenSessionFile = first.view().sessionFile;
		await first.dispose();
		for (const changed of [
			{ ...execution, id: "policy-v2" },
			{ ...execution, tools: ["write"] as const },
			undefined,
		]) {
			await assert.rejects(async () => {
				const host = await f.start({ reopenSessionFile, execution: changed });
				await host.dispose();
			}, /profile|configuration|execution/i);
		}
		const same = await f.start({ reopenSessionFile, execution });
		assert.equal(same.view().phase, "ready");
		assert.equal(f.requests.length, 1, "Reopen never replays a request");
	} finally {
		await f.close();
	}
});

// Reusing a cached env after configureAgent writes into the previous cwd instead of the newly approved cwd.
test("execution: changing approved cwd binds a fresh environment and retains the selected model", async () => {
	const opened: string[] = [];
	let cleaned = 0;
	const f = await fixture({}, (body) =>
		body.messages.filter((m) => m.role === "tool").length >=
		body.messages.filter((m) => m.role === "user").length
			? { text: "DONE" }
			: { tool: "write", args: { path: "cwd.txt", content: "SELECTED" } },
	);
	const other = join(f.root, "other");
	await mkdir(other);
	const runtime = await createRuntime({
		cwd: f.cwd,
		dataDir: f.dataDir,
		endpoint: f.endpoint,
		model: "local-model",
		apiKey: "local-only",
		limits: runtimeLimits,
		cwdRoots: [f.cwd, other],
		execution: {
			id: "cwd-v1",
			tools: ["write"],
			open: (target) => {
				opened.push(target.cwd);
				const env = createLocalExecutionEnvironment({ cwd: target.cwd });
				return Object.freeze({
					...env,
					cleanup: async () => {
						await env.cleanup();
						cleaned++;
					},
				});
			},
		},
	});
	try {
		const catalog = runtime.catalog({ namespace: "env", maxDeliveries: 8, maxPending: 4 });
		let ref = (await catalog.enroll([{ key: "worker", data: { phase: "active" } }], () => {}))[0]!.ref;
		const deliver = async (key: string) => {
			const sent = await catalog.deliver(
				{
					requestId: key,
					principal: "operator",
					source: null,
					target: ref,
					text: "Write cwd",
					mode: "prompt",
				},
				() => {},
			);
			assert.equal((await catalog.wait(sent.id, () => {})).status, "done");
		};
		await deliver("first");
		ref = (await catalog.configureAgent(ref, { cwd: other }, () => {})).ref;
		await deliver("second");
		assert.equal(await readFile(join(other, "cwd.txt"), "utf8"), "SELECTED");
		assert.equal(await readFile(join(f.cwd, "cwd.txt"), "utf8"), "SELECTED");
		assert.deepEqual(opened, [f.cwd, other]);
		assert.ok(f.requests.every((r) => r.model === "local-model"));
		assert.match(text(f.requests.at(-1)!), /DONE|cwd/);
		await runtime.close();
		assert.equal(cleaned, 2);
	} finally {
		await runtime.close();
		await f.close();
	}
});

// A returned but invalid owner must still be cleaned; validation must not abandon its resources.
test("execution: a mismatched driver blocks HTTP and still owns cleanup", async () => {
	let cleaned = 0;
	const f = await fixture({
		execution: {
			id: "mismatch-v1",
			tools: ["write"],
			open: (target) => {
				const env = createLocalExecutionEnvironment({ cwd: target.cwd });
				return {
					...env,
					cwd: target.cwd + "-wrong",
					cleanup: async () => {
						await env.cleanup();
						cleaned++;
					},
				};
			},
		},
	});
	try {
		const host = await f.start();
		const user = host.connect("operator", ["input.submit"]);
		const sent = await user.submit({ key: "mismatch", text: "Do not dispatch" });
		await host.waitForIdle();
		assert.equal(user.receipt(sent.id)?.generation?.status, "blocked");
		assert.equal(f.requests.length, 0);
		await host.dispose();
		assert.equal(cleaned, 1);
	} finally {
		await f.close();
	}
});

// The existing execution ID also covers native calls admitted before a restart.
// Read-only spelling fallbacks must never become alternate mutation targets.
test("execution: one approved file spelling survives read, edit and write without widening aliases", async () => {
	const writes: string[] = [];
	const calls = [
		{ tool: "read", args: { path: "@one\u00a0two" } },
		{ tool: "edit", args: { path: "@one\u00a0two", oldText: "same", newText: "edited" } },
		{ tool: "write", args: { path: "@@new", content: "created" } },
		{ tool: "read", args: { path: "a'b" } },
		{ tool: "edit", args: { path: "capture AM.png", oldText: "same", newText: "wrong" } },
		{ tool: "edit", args: { path: "can't-probe", oldText: "same", newText: "wrong" } },
		{ tool: "edit", args: { path: "a'b", oldText: "same", newText: "wrong" } },
	];
	const f = await fixture(
		{
			execution: {
				id: "files-v1",
				tools: ["read", "edit", "write"],
				open: ({ cwd }) => {
					const local = createLocalExecutionEnvironment({ cwd });
					return {
						...local,
						exists: (path, signal) =>
							path === join(cwd, "can't-probe")
								? Promise.resolve({
										ok: false,
										error: { code: "not_supported", message: "no probe" },
									} as const)
								: local.exists(path, signal),
						writeFile(path, content, signal) {
							writes.push(path);
							return local.writeFile(path, content, signal);
						},
					};
				},
			},
		},
		(_, n) => calls[n - 1] ?? { text: "done" },
	);
	try {
		await writeFile(join(f.cwd, "one two"), "same original");
		const other = ["@one\u00a0two", "capture\u202fAM.png", "a’b", "can't-probe"];
		for (const file of other) await writeFile(join(f.cwd, file), "same untouched");
		const host = await f.start();
		await host.connect("op", ["input.submit"]).submit({ key: "paths", text: "apply" });
		await host.waitForIdle();
		assert.equal(f.requests.length, calls.length + 1);
		assert.match(text(f.requests[1]!), /same original/);
		assert.match(JSON.stringify(f.requests[4]!.messages.at(-1)), /same untouched/);
		assert.deepEqual(writes, [join(f.cwd, "one two"), join(f.cwd, "@new")]);
		assert.equal(await readFile(writes[0]!, "utf8"), "edited original");
		for (const file of other) assert.equal(await readFile(join(f.cwd, file), "utf8"), "same untouched");
	} finally {
		await f.close();
	}
});

test("execution: exact non-ASCII edits use a partial driver and stop at an uncertain target", async () => {
	const writes: string[] = [];
	const reads: string[] = [];
	const names = ["ascii", "café", "a'b", "no'access", "un'known", "not'found"];
	const f = await fixture(
		{
			execution: {
				id: "partial-v1",
				tools: ["edit"],
				open: ({ cwd }) => ({
					id: "virtual",
					cwd,
					absolutePath: async (path) => ({ ok: true, value: path }),
					fileInfo: async (path) => {
						if (path === "no'access")
							return { ok: false, error: { code: "permission_denied", message: "private" } };
						if (path === "un'known") return { ok: false, error: { code: "unknown", message: "offline" } };
						if (path === "not'found") return { ok: false, error: { code: "not_found", message: "missing" } };
						return { ok: true, value: { kind: "file", name: path, path, size: 3, mtimeMs: 0 } };
					},
					readTextFile: async (path) => {
						reads.push(path);
						return { ok: true, value: "old" };
					},
					writeFile: async (path) => {
						writes.push(path);
						return { ok: true, value: undefined };
					},
					async cleanup() {},
				}),
			},
		},
		(_, n) =>
			n <= names.length
				? { tool: "edit", args: { path: names[n - 1], oldText: "old", newText: "new" } }
				: { text: "next" },
	);
	try {
		const host = await f.start();
		await host.connect("op", ["input.submit"]).submit({ key: "partial", text: "edit" });
		await host.waitForIdle();
		assert.equal(f.requests.length, names.length + 1);
		assert.deepEqual(reads, names.slice(0, 3));
		assert.deepEqual(writes, reads);
		assert.equal(host.view().phase, "ready");
	} finally {
		await f.close();
	}
});

test("execution: an oversized nested file subject cannot turn a completed effect into a failed Conversation", async () => {
	const paths = ["short", "deep/".repeat(210) + "end"];
	const writes: string[] = [];
	const f = await fixture(
		{
			codemode: { enabled: true },
			execution: {
				id: "nested-files-v1",
				tools: ["write"],
				open: ({ cwd }) => ({
					id: "virtual",
					cwd,
					absolutePath: async (path) => ({ ok: true, value: path }),
					writeFile: async (path) => {
						writes.push(path);
						return { ok: true, value: undefined };
					},
					async cleanup() {},
				}),
			},
		},
		(_, n) =>
			n <= paths.length
				? {
						tool: "codemode",
						args: {
							code: "return await tools.write({path:" + JSON.stringify(paths[n - 1]) + ',content:"x"});',
						},
					}
				: { text: "next" },
	);
	try {
		const host = await f.start();
		const user = host.connect("op", ["input.submit"]);
		const first = await user.submit({ key: "writes", text: "write" });
		await host.waitForIdle();
		assert.deepEqual(writes, paths);
		assert.equal(host.view().phase, "ready");
		assert.equal(user.receipt(first.id)?.state, "committed");
		for (const request of [f.requests[1], f.requests[2]]) {
			assert.match(JSON.stringify(request?.messages.at(-1)), /Successfully wrote/);
		}
		await user.submit({ key: "next", text: "continue" });
		await host.waitForIdle();
		assert.equal(f.requests.length, 4);
		assert.deepEqual(writes, paths);
	} finally {
		await f.close();
	}
});
