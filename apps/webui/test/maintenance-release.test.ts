import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { access, mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import * as activeRelease from "../src/active-release.ts";

test("running release observation binds actual entry and digest, remains fixed after selection changes", async () => {
	const root = await mkdtemp(join(tmpdir(), "pakka-running-release-"));
	const id = "a".repeat(64);
	const entry = join(root, "maintenance", "releases", id, "node_modules", "@pakka", "cli", "dist", "main.js");
	const content = "export const fixture = true;";
	const sha256 = createHash("sha256").update(content).digest("hex");
	try {
		await mkdir(dirname(entry), { recursive: true });
		await writeFile(entry, content);
		const selected = { schema: 1, id, version: "0.1.0", entry, sha256 };
		await writeFile(join(root, "active-release.json"), JSON.stringify(selected));
		assert.equal(typeof activeRelease.observeRunningRelease, "function");
		const observed = await activeRelease.observeRunningRelease(root, entry);
		assert.deepEqual(observed, { id, version: "0.1.0", entrySha256: sha256 });
		assert.equal(Object.isFrozen(observed), true);
		await writeFile(join(root, "active-release.json"), "{}");
		assert.equal(observed?.id, id);
		assert.equal(await activeRelease.observeRunningRelease(root, entry), null);
		await writeFile(join(root, "active-release.json"), JSON.stringify(selected));
		assert.equal(await activeRelease.observeRunningRelease(root, import.meta.filename), null);
		await writeFile(entry, "tampered");
		assert.equal(await activeRelease.observeRunningRelease(root, entry), null);
	} finally {
		await rm(root, { recursive: true, force: true });
	}
});
import { inspectProductRelease, upgradeProduct } from "../src/maintenance-release.ts";
import * as maintenanceRelease from "../src/maintenance-release.ts";
import { privateDirectory, writePrivateJson } from "../src/private-files.ts";

test("upgrade status reads the original receipt and never treats an absent journal as denial", async () => {
	const root = await mkdtemp(join(tmpdir(), "pakka-upgrade-status-"));
	const id = "c".repeat(64);
	const target = {
		version: 1 as const,
		dataDir: join(root, "data"),
		sessionId: "original-session",
		sessionFile: join(root, "main.sqlite"),
	};
	try {
		assert.equal(typeof maintenanceRelease.upgradeStatus, "function");
		assert.deepEqual(await maintenanceRelease.upgradeStatus(root, target, id), {
			operation: "upgrade",
			releaseId: id,
			sessionId: target.sessionId,
			phase: "unknown",
		});
		const directory = join(root, "maintenance", `upgrade-${id}`);
		await privateDirectory(join(root, "maintenance"));
		await privateDirectory(directory);
		await writePrivateJson(join(directory, "operation.json"), {
			schema: 1,
			id,
			sessionId: target.sessionId,
			dataDir: target.dataDir,
			phase: "activated",
		});
		assert.equal((await maintenanceRelease.upgradeStatus(root, target, id)).phase, "activated");
		await assert.rejects(
			maintenanceRelease.upgradeStatus(root, { ...target, sessionId: "other" }, id),
			/identity/,
		);
	} finally {
		await rm(root, { recursive: true, force: true });
	}
});

test("pinned preflight inspects even compatible candidates without stopping the host or publishing a release", async () => {
	const home = await mkdtemp(join(tmpdir(), "pk-preflight-"));
	const dataDir = join(home, "data");
	const target = {
		version: 1 as const,
		dataDir,
		sessionId: "original-session",
		sessionFile: join(dataDir, "main.sqlite"),
	};
	const manifest = join(home, "release.json");
	const content = "identity";
	const packages = ["agent", "mas", "protocol", "client", "cli", "server", "webui"].map((name) => ({
		name: "@pakka/" + name,
		version: "0.1.0",
		file: name + ".tgz",
		size: content.length,
		sha256: createHash("sha256").update(content).digest("hex"),
	}));
	try {
		for (const archive of packages) await writeFile(join(home, archive.file), content);
		await writeFile(
			manifest,
			JSON.stringify({
				schema: 1,
				maintenanceProtocol: 1,
				version: "0.1.0",
				nodeMajor: Number(process.versions.node.split(".")[0]),
				packages,
			}),
		);
		const { id } = await inspectProductRelease(manifest);
		const base = join(home, "maintenance"),
			folder = join(base, "releases", id);
		for (const p of [base, join(base, "releases"), folder]) await privateDirectory(p);
		const entry = join(folder, "node_modules", "@pakka", "cli", "dist", "main.js");
		await mkdir(dirname(entry), { recursive: true });
		const source = `if(process.argv[3] !== "profiles" || process.argv.includes("--confirm")) process.exit(9);
   const sessionId="original-session";
   console.log(JSON.stringify({sessionId,releaseId:process.env.PAKKA_RELEASE_ID,reopenProtocol:1,status:"compatible",binding:"b".repeat(64),sessions:[{sessionId,reopen:"compatible"}]}));`;
		await writeFile(entry, source);
		await writePrivateJson(join(folder, "installed.json"), {
			id,
			version: "0.1.0",
			sha256: createHash("sha256").update(source).digest("hex"),
		});
		const report = await upgradeProduct(home, target, manifest, undefined, id, { preflight: true });
		assert.equal(report.status, "preflight");
		assert.equal(report.profiles?.status, "compatible");
		await assert.rejects(
			upgradeProduct(home, target, manifest, target.sessionId, id, { preflight: true }),
			/preflight/,
		);
		for (const path of [
			join(home, "active-release.json"),
			join(base, "upgrade-" + id),
			dataDir + ".pakka-maintenance.json",
		])
			await assert.rejects(access(path), { code: "ENOENT" });
	} finally {
		await rm(home, { recursive: true, force: true });
	}
});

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
		await assert.rejects(
			upgradeProduct(
				root,
				{
					version: 1,
					dataDir: join(root, "data"),
					sessionId: "original-session",
					sessionFile: join(root, "data", "main.sqlite"),
				},
				path,
				undefined,
				"a".repeat(64),
			),
			/release identity changed/,
		);
		await writeFile(join(root, "webui.tgz"), "tampered");
		await assert.rejects(inspectProductRelease(path), /digest\/size mismatch/);
	} finally {
		await rm(root, { recursive: true, force: true });
	}
});
