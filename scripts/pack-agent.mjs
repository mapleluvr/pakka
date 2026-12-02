import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const agent = join(root, "packages", "agent");
const destination = resolve(process.argv[2] ?? join(root, "artifacts"));
mkdirSync(destination, { recursive: true });
const npmCli = process.env.npm_execpath;
if (!npmCli) throw new Error("Run via npm run pack:agent or npm run smoke:package");
function run(args, cwd) {
	const r = spawnSync(process.execPath, args, { cwd, encoding: "utf8", maxBuffer: 4 * 1024 * 1024 });
	if (r.status !== 0) throw new Error("pack-agent failed: " + r.stdout + "\n" + r.stderr);
	return r.stdout;
}

function buildStageLock(rootLock, manifest, vendorSpec) {
	const allPackages = rootLock.packages ?? {};
	const selected = new Map();
	const queue = [];
	function resolveKey(fromPrefix, depName) {
		let cursor = fromPrefix;
		while (true) {
			const candidate = (cursor ? cursor + "/" : "") + "node_modules/" + depName;
			if (Object.hasOwn(allPackages, candidate)) return candidate;
			const idx = cursor.lastIndexOf("/node_modules/");
			if (idx >= 0) cursor = cursor.slice(0, idx);
			else if (cursor.startsWith("node_modules/")) cursor = "";
			else if (cursor) cursor = "";
			else return null;
		}
	}
	for (const depName of Object.keys(manifest.dependencies ?? {})) {
		const key = resolveKey("packages/agent", depName);
		if (!key) throw new Error("Missing locked production dependency in root package-lock.json: " + depName);
		queue.push(key);
	}
	while (queue.length) {
		const key = queue.shift();
		if (selected.has(key)) continue;
		const entry = structuredClone(allPackages[key]);
		if (!entry || entry.link)
			throw new Error("Unexpected workspace link in @pakka/agent production graph: " + key);
		delete entry.dev;
		delete entry.devOptional;
		const stageKey = key.startsWith("packages/agent/") ? key.slice("packages/agent/".length) : key;
		if (stageKey === "node_modules/@earendil-works/pi-durable") entry.resolved = vendorSpec;
		selected.set(stageKey, entry);
		for (const child of [
			...Object.keys(entry.dependencies ?? {}),
			...Object.keys(entry.optionalDependencies ?? {}),
			...Object.keys(entry.peerDependencies ?? {}),
		]) {
			const childKey = resolveKey(key, child);
			if (childKey) queue.push(childKey);
		}
	}
	const packages = {
		"": {
			name: manifest.name,
			version: manifest.version,
			bundleDependencies: manifest.bundleDependencies,
			dependencies: manifest.dependencies,
		},
	};
	for (const key of [...selected.keys()].sort()) packages[key] = selected.get(key);
	return {
		name: manifest.name,
		version: manifest.version,
		lockfileVersion: rootLock.lockfileVersion ?? 3,
		requires: true,
		packages,
	};
}

run([join(root, "scripts", "verify-durable-patch.mjs")], root);
const stage = mkdtempSync(join(tmpdir(), "pakka-agent-pack-"));
try {
	if (!existsSync(join(agent, "dist", "index.js"))) throw new Error("Build @pakka/agent before packing");
	cpSync(join(agent, "dist"), join(stage, "dist"), { recursive: true });
	const manifest = JSON.parse(readFileSync(join(agent, "package.json"), "utf8"));
	const rootLock = JSON.parse(readFileSync(join(root, "package-lock.json"), "utf8"));
	const vendorSpec = manifest.dependencies["@earendil-works/pi-durable"];
	if (typeof vendorSpec !== "string" || !vendorSpec.startsWith("file:vendor/"))
		throw new Error("Expected file:vendor/ Durable dependency in @pakka/agent");
	cpSync(join(agent, vendorSpec.slice(5)), join(stage, vendorSpec.slice(5)), { recursive: true });
	delete manifest.devDependencies;
	delete manifest.scripts;
	writeFileSync(join(stage, "package.json"), JSON.stringify(manifest, null, 2));
	writeFileSync(
		join(stage, "package-lock.json"),
		JSON.stringify(buildStageLock(rootLock, manifest, vendorSpec), null, 2),
	);
	run(
		[
			npmCli,
			"ci",
			"--omit=dev",
			"--ignore-scripts",
			"--no-audit",
			"--no-fund",
			"--registry=https://registry.npmjs.org",
		],
		stage,
	);
	rmSync(join(stage, "vendor"), { recursive: true, force: true });
	rmSync(join(stage, "package-lock.json"), { force: true });
	const durableVersion = JSON.parse(
		readFileSync(join(stage, "node_modules", "@earendil-works", "pi-durable", "package.json"), "utf8"),
	).version;
	manifest.dependencies["@earendil-works/pi-durable"] = durableVersion;
	writeFileSync(join(stage, "package.json"), JSON.stringify(manifest, null, 2));
	process.stdout.write(run([npmCli, "pack", "--ignore-scripts", "--pack-destination", destination], stage));
} finally {
	rmSync(stage, { recursive: true, force: true });
}
