import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { validateRuntimeContributions, loadRuntimeContributions } from "../src/runtime-contributions.ts";
import { bootstrapServer } from "../src/bootstrap.ts";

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
