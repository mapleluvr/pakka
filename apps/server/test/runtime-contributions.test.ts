import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { validateRuntimeContributions, loadRuntimeContributions } from "../src/runtime-contributions.ts";
import { bootstrapServer, decodeBootstrap, type BootstrapConfig } from "../src/bootstrap.ts";

const context = { profiles: ["default", "worker"], getMas: () => undefined };

test("host contributions accept bounded explicit module presets and refuse remote code and executable settings", () => {
	validateRuntimeContributions([{ module: "@example/plugin/server", options: { profiles: ["worker"] } }]);
	for (const value of [
		null,
		{},
		[{ module: "https://example.org/plugin.js" }],
		[{ module: "../plugin.js" }],
		[{ module: "@example/plugin", options: { execute() {} } }],
		[{ module: "@example/plugin", unknown: true }],
	]) {
		assert.throws(() => validateRuntimeContributions(value));
	}
});

test("host loads a generic plugin, binds only approved profiles and closes its contribution once", async (t) => {
	const dir = await mkdtemp(join(tmpdir(), "pakka-contribution-"));
	t.after(() => rm(dir, { recursive: true, force: true }));
	const file = join(dir, "plugin.mjs");
	await writeFile(
		file,
		`export let closes=0; export function createServerContribution(options, context) { return { profiles: new Map([[options.profile, { tools: [], instructions: 'approved plugin' }]]), close() {closes++} }; }`,
	);
	const module = pathToFileURL(file).href;
	const contribution = await loadRuntimeContributions([{ module, options: { profile: "worker" } }], context);
	assert.equal(contribution.profiles.get("worker")?.instructions, "approved plugin");
	assert.equal(contribution.profiles.has("default"), false);
	await contribution.close();
	await contribution.close();
	assert.equal((await import(module)).closes, 1);
	await assert.rejects(
		loadRuntimeContributions([{ module, options: { profile: "foreign" } }], context),
		/profile/i,
	);
	assert.equal((await import(module)).closes, 2, "invalid returned contribution is also released");
});

test("failure after a valid contribution releases prior contributions before runtime publication", async (t) => {
	const dir = await mkdtemp(join(tmpdir(), "pakka-contribution-"));
	t.after(() => rm(dir, { recursive: true, force: true }));
	const file = join(dir, "plugin.mjs");
	await writeFile(
		file,
		`export let closes=0; export function createServerContribution(options) { if (options.fail) throw Error('plugin failed'); return { profiles: new Map([['default', { tools: [], instructions: 'one' }]]), close() {closes++} }; }`,
	);
	const module = pathToFileURL(file).href;
	await assert.rejects(
		loadRuntimeContributions(
			[
				{ module, options: {} },
				{ module, options: { fail: true } },
			],
			context,
		),
		/plugin failed/,
	);
	assert.equal((await import(module)).closes, 1);
});

test("bootstrap releases accepted contributions when composing their tool declarations fails", async (t) => {
	const dir = await mkdtemp(join(tmpdir(), "pakka-contribution-compose-"));
	t.after(() => rm(dir, { recursive: true, force: true }));
	const file = join(dir, "plugin.mjs");
	await writeFile(
		file,
		`
export let closes = 0;
const tools = [{name:'first'}, {name:'second'}];
export function createServerContribution(options) {
  if (options.change) tools[1].name = tools[0].name;
  return {profiles: new Map([[options.change ? 'worker' : 'default', {
    tools: options.change ? [] : tools, instructions: ''
  }]]), close() {closes++}};
}`,
	);
	const module = pathToFileURL(file).href;
	await assert.rejects(
		bootstrapServer({
			schema: "pakka.server.v1",
			runtime: {
				cwd: dir,
				dataDir: join(dir, "data"),
				endpoint: "http://127.0.0.1:1/v1",
				model: "unused",
				apiKey: "test-only",
				systemPrompt: "cleanup fixture",
				profiles: [{ id: "worker", systemPrompt: "worker" }],
			},
			mas: { namespace: "cleanup", maxPending: 2 },
			members: [{ key: "root", owner: "operator" }],
			roles: [
				{
					token: "local-cleanup-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
					principal: "operator",
					sourceKey: null,
					grants: ["discover"],
				},
			],
			contributions: [
				{ module, options: {} },
				{ module, options: { change: true } },
			],
		}),
		/Conflicting approved product tools/,
	);
	assert.equal(
		(await import(module)).closes,
		2,
		"every acquired contribution is released before publication",
	);
});

test("decodeBootstrap enforces inference bounds and refuses retired domain-specific fields", () => {
	const valid: BootstrapConfig = {
		schema: "pakka.server.v1",
		runtime: {
			cwd: "/approved/cwd",
			dataDir: "/approved/data",
			endpoint: "http://127.0.0.1:1/v1",
			apiKey: "test-only",
			model: "local",
			systemPrompt: "server",
			profiles: [{ id: "worker", systemPrompt: "worker" }],
			inference: {
				models: [
					{
						key: "fast",
						model: "local",
						endpoint: "http://127.0.0.1:1/v1",
						apiKey: "test-only",
						contextWindow: 4096,
						maxTokens: 256,
					},
				],
				policies: [
					{
						strategyId: "aux-strategy",
						modelKeys: ["fast"],
						maxCalls: 8,
						maxJobCalls: 2,
						maxOutputTokens: 128,
						timeoutMs: 1000,
					},
				],
			},
		},
		mas: { namespace: "product", maxPending: 4 },
		members: [
			{ key: "root", owner: "operator" },
			{ key: "worker", owner: "operator", profile: "worker" },
		],
		roles: [
			{
				token: "local-bootstrap-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
				principal: "operator",
				sourceKey: null,
				grants: ["discover", "send", "observe"],
			},
		],
	};
	assert.equal(decodeBootstrap(valid).mas.namespace, "product");
	assert.throws(
		() => decodeBootstrap({ ...valid, dynamite: { enabled: true } }),
		/Invalid explicit server configuration/,
	);
	assert.throws(
		() =>
			decodeBootstrap({
				...valid,
				runtime: {
					...valid.runtime,
					inference: {
						...valid.runtime.inference!,
						policies: [{ ...valid.runtime.inference!.policies[0]!, maxCalls: 0 }],
					},
				},
			}),
		/Invalid explicit server configuration/,
	);
});

test("bootstrapServer runs generic install, member revocation, and pre-runtime close hooks in order", async (t) => {
	const dir = await mkdtemp(join(tmpdir(), "pakka-contribution-lifecycle-"));
	t.after(() => rm(dir, { recursive: true, force: true }));
	const file = join(dir, "lifecycle-plugin.mjs");
	await writeFile(
		file,
		`
export const events = [];
export function createServerContribution(options, context) {
  events.push("create:" + context.masNamespace + ":" + context.members.map((m) => m.key).join(","));
  const active = new Set(options.memberKeys);
  let runtimeRef;
  return {
    fixedProfileAuthority: true,
    profiles: new Map([["default", { tools: [], instructions: "" }]]),
    async install(runtime, mas) {
      runtimeRef = runtime;
      const view = await mas.view();
      events.push("install:" + runtime.view().phase + ":" + view.members.length);
    },
    revokeMember(key) {
      if (!active.delete(key)) return false;
      events.push("revoke:" + key);
      return true;
    },
    async beforeRuntimeClose() {
      events.push("beforeClose:" + runtimeRef.view().phase);
    },
    async close() {
      events.push("close:" + runtimeRef.view().phase);
    },
  };
}`,
	);
	const module = pathToFileURL(file).href;
	const started = await bootstrapServer({
		schema: "pakka.server.v1",
		runtime: {
			cwd: dir,
			dataDir: join(dir, "data"),
			endpoint: "http://127.0.0.1:1/v1",
			model: "unused",
			apiKey: "test-only",
			systemPrompt: "lifecycle fixture",
			profiles: [{ id: "worker", systemPrompt: "worker" }],
		},
		mas: { namespace: "lifecycle", maxPending: 2 },
		members: [
			{ key: "root", owner: "operator" },
			{ key: "peer", owner: "operator", profile: "worker" },
		],
		roles: [
			{
				token: "local-lifecycle-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
				principal: "operator",
				sourceKey: null,
				grants: ["discover"],
			},
		],
		contributions: [{ module, options: { memberKeys: ["root", "peer"] } }],
		http: { port: 0, origins: [] },
	});
	assert.equal(typeof started.revokeContributionMember, "function");
	started.revokeContributionMember!("root");
	assert.throws(() => started.revokeContributionMember!("root"), /No active contribution lease/);
	assert.throws(() => started.revokeContributionMember!("missing"), /No active contribution lease/);
	await started.close();
	assert.throws(() => started.revokeContributionMember!("peer"), /closed/);
	const events = (await import(module)).events as string[];
	assert.deepEqual(events, [
		"create:lifecycle:root,peer",
		"install:ready:2",
		"revoke:root",
		"beforeClose:ready",
		"close:closed",
	]);
});
