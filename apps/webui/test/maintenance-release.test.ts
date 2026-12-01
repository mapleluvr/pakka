import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { inspectProductRelease } from "../src/maintenance-release.ts";

test("fixed release accepts core-only and explicit optional packages while retaining archive integrity", async () => {
	const root = await mkdtemp(join(tmpdir(), "pakka-release-cohort-"));
	const core = ["agent", "mas", "protocol", "client", "cli", "server", "webui"];
	const content = "isolated release identity probe";
	const archive = (name: string) => ({
		name: "@pakka/" + name,
		version: "0.1.0",
		file: name + ".tgz",
		size: Buffer.byteLength(content),
		sha256: createHash("sha256").update(content).digest("hex"),
	});
	const path = join(root, "release.json");
	async function inspect(names: string[]) {
		const packages = names.map(archive);
		for (const item of packages) await writeFile(join(root, item.file), content);
		await writeFile(
			path,
			JSON.stringify({
				schema: 1,
				maintenanceProtocol: 1,
				version: "0.1.0",
				nodeMajor: Number(process.versions.node.split(".")[0]),
				packages,
			}),
		);
		return inspectProductRelease(path);
	}
	try {
		assert.equal((await inspect(core)).release.packages.length, 7);
		assert.equal((await inspect([...core, "mas-devpack"])).release.packages.length, 8);
		assert.equal((await inspect([...core, "example-extension"])).release.packages.length, 8);
		await assert.rejects(inspect([...core.slice(1), "example-extension"]), /cohort/);
		await assert.rejects(inspect([...core, "agent"]), /cohort/);
		await inspect(core);
		await writeFile(join(root, "webui.tgz"), "tampered");
		await assert.rejects(inspectProductRelease(path), /digest\/size mismatch/);
	} finally {
		await rm(root, { recursive: true, force: true });
	}
});
