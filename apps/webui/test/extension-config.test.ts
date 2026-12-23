import { test } from "node:test";
import { strict as assert } from "node:assert";
import { resolve, join } from "node:path";
import { mkdtemp, symlink, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { decodePocketProduct } from "../src/main.ts";

test("WebUI CLI enters through an aliased installation path and remains inert when imported", async () => {
	const root = fileURLToPath(new URL("../../../", import.meta.url));
	const temp = await mkdtemp(join(tmpdir(), "pakka-cli-alias-"));
	try {
		const alias = join(temp, "installation");
		await symlink(root, alias, process.platform === "win32" ? "junction" : "dir");
		const result = spawnSync(
			process.execPath,
			[
				"--experimental-strip-types",
				"--disable-warning=ExperimentalWarning",
				"--preserve-symlinks-main",
				join(alias, "apps/webui/src/main.ts"),
				"--help",
			],
			{ cwd: root, encoding: "utf8", timeout: 30_000 },
		);
		assert.ifError(result.error);
		assert.equal(result.status, 1, result.stdout + result.stderr);
		assert.match(result.stderr, /WebUI startup\/control unconfirmed/);
		assert.equal(result.stdout, "");
		const imported = spawnSync(
			process.execPath,
			[
				"--experimental-strip-types",
				"--disable-warning=ExperimentalWarning",
				"--input-type=module",
				"--eval",
				'await import("./apps/webui/src/main.ts")',
			],
			{ cwd: root, encoding: "utf8", timeout: 30_000 },
		);
		assert.ifError(imported.error);
		assert.equal(imported.status, 0, imported.stderr);
		assert.equal(imported.stdout + imported.stderr, "");
	} finally {
		await rm(temp, { recursive: true, force: true });
	}
});

const config = {
	owner: "Owner",
	runtime: {
		cwd: resolve("."),
		dataDir: resolve("artifacts/config-example"),
		endpoint: "http://127.0.0.1:1/v1",
		model: "local",
		apiKey: "local-test-only",
		limits: { maxConversations: 2, maxPrimaryAttempts: 2, maxAuxiliaryAttempts: 1 },
	},
};
test("Extension product config: explicit trusted roots/facets survive finite decoding; arbitrary runtime/service injection is refused", () => {
	const root = resolve("apps/webui/contributions/files");
	assert.deepEqual(decodePocketProduct({ ...config, extensions: [{ root, facets: ["webui"] }] }).extensions, [
		{ root, facets: ["webui"] },
	]);
	for (const extensions of [
		[{ root: "../relative" }],
		[{ root, services: {} }],
		[{ root, facets: ["unknown"] }],
		[{ root, facets: ["webui", "webui"] }],
		Array.from({ length: 65 }, () => ({ root })),
	])
		assert.throws(() => decodePocketProduct({ ...config, extensions }));
	assert.throws(() => decodePocketProduct({ ...config, extensionServices: {} }));
});
