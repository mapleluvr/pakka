import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { writeReleaseManifest } from "./pack-release.mjs";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const root = dirname(dirname(fileURLToPath(import.meta.url)));
const consumer = realpathSync.native(mkdtempSync(join(tmpdir(), "pakka-packed-consumer-")));
let workspace;
try {
	workspace = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
} catch (cause) {
	throw new Error("Invalid workspace package metadata", { cause });
}
const sdkArchive = workspace.devDependencies["@pakka/webui-sdk"];
if (!sdkArchive.startsWith("file:product/vendor/")) throw new Error("Expected fixed WebUI SDK archive");
copyFileSync(join(root, sdkArchive.slice(5)), join(consumer, "pakka-webui-sdk.tgz"));
const versions = Object.fromEntries(
	["agent", "mas", "mas-devpack", "protocol", "client", "cli", "server", "webui", "rsi", "memo"].map(
		(name) => {
			try {
				return [
					name,
					JSON.parse(
						readFileSync(
							join(
								root,
								["server", "cli", "webui"].includes(name) ? "apps" : "packages",
								name,
								"package.json",
							),
							"utf8",
						),
					).version,
				];
			} catch (error) {
				throw new Error("Invalid " + name + " package metadata", { cause: error });
			}
		},
	),
);
const artifacts = join(root, "artifacts", "package-smoke");
mkdirSync(artifacts, { recursive: true });
const npmCli = process.env.npm_execpath;
if (!npmCli) throw new Error("Run via npm run smoke:package");
const env = {};
for (const k of ["PATH", "PATHEXT", "SystemRoot", "WINDIR", "COMSPEC", "TEMP", "TMP", "PAKKA_TEST_CHROME"])
	if (process.env[k]) env[k] = process.env[k];
Object.assign(env, {
	HOME: consumer,
	USERPROFILE: consumer,
	PI_CODING_AGENT_DIR: join(consumer, "isolated-agent"),
	DO_NOT_TRACK: "1",
	PI_OFFLINE: "1",
	NO_COLOR: "1",
	npm_execpath: npmCli,
});
function run(name, args, cwd) {
	const startedAt = Date.now();
	const r = spawnSync(process.execPath, ["--experimental-import-meta-resolve", ...args], {
		cwd,
		env,
		encoding: "utf8",
		// Cold installs of the bundled native cohort can exceed three minutes on Windows.
		// Keep functional consumers bounded separately; do not retry a failed operation.
		timeout: name.startsWith("install") || name === "maintenance" ? 600000 : 180000,
		maxBuffer: 4 * 1024 * 1024,
	});
	writeFileSync(
		join(artifacts, name + ".log"),
		"cwd=" +
			cwd +
			"\n" +
			(r.stdout ?? "") +
			(r.stderr ?? "") +
			"\nexit=" +
			r.status +
			"\nsignal=" +
			r.signal +
			"\nerror=" +
			r.error?.code +
			"\nelapsedMs=" +
			(Date.now() - startedAt) +
			"\n",
	);
	if (r.status !== 0)
		throw new Error(
			name + " failed (" + (r.error?.code ?? r.signal ?? r.status) + "): " + r.stdout + "\n" + r.stderr,
		);
	return r.stdout;
}
run("pack", [join(root, "scripts", "pack-agent.mjs"), consumer], root);
run(
	"pack-mas",
	[npmCli, "pack", "--ignore-scripts", "--pack-destination", consumer],
	join(root, "packages", "mas"),
);
run(
	"pack-devpack",
	[npmCli, "pack", "--ignore-scripts", "--pack-destination", consumer],
	join(root, "packages", "mas-devpack"),
);
for (const name of ["protocol", "client", "cli", "server", "webui", "rsi", "memo"])
	run(
		"pack-" + name,
		[npmCli, "pack", "--ignore-scripts", "--pack-destination", consumer],
		join(root, ["cli", "server", "webui"].includes(name) ? "apps" : "packages", name),
	);
await writeReleaseManifest(consumer);
writeFileSync(
	join(consumer, "package.json"),
	JSON.stringify(
		{
			name: "pakka-external-smoke",
			private: true,
			type: "module",
			dependencies: {
				"@pakka/agent": `file:./pakka-agent-${versions.agent}.tgz`,
				"@pakka/mas": `file:./pakka-mas-${versions.mas}.tgz`,
				"@pakka/server": `file:./pakka-server-${versions.server}.tgz`,
				"@pakka/mas-devpack": `file:./pakka-mas-devpack-${versions["mas-devpack"]}.tgz`,
				"@pakka/protocol": `file:./pakka-protocol-${versions.protocol}.tgz`,
				"@pakka/client": `file:./pakka-client-${versions.client}.tgz`,
				"@pakka/cli": `file:./pakka-cli-${versions.cli}.tgz`,
				"@pakka/webui": `file:./pakka-webui-${versions.webui}.tgz`,
				"@pakka/rsi": `file:./pakka-rsi-${versions.rsi}.tgz`,
				"@pakka/memo": `file:./pakka-memo-${versions.memo}.tgz`,
			},
			devDependencies: {
				typescript: "7.0.2",
				"@types/node": "26.6.4",
				"@types/react": workspace.devDependencies["@types/react"],
				"@pakka/webui-sdk": "file:./pakka-webui-sdk.tgz",
				react: workspace.devDependencies.react,
				"@astryxdesign/core": workspace.devDependencies["@astryxdesign/core"],
			},
		},
		null,
		2,
	),
);
for (const name of ["consumer-dynamite-missing.mjs", "consumer-dynamite-product.test.mjs"])
	copyFileSync(join(root, "scripts", name), join(consumer, name));
copyFileSync(join(root, "scripts", "consumer-smoke.mjs"), join(consumer, "smoke.mjs"));
copyFileSync(
	join(root, "scripts", "consumer-native-storage.mjs"),
	join(consumer, "consumer-native-storage.mjs"),
);
copyFileSync(join(root, "scripts", "consumer-types.ts"), join(consumer, "consumer-types.ts"));
copyFileSync(join(root, "scripts", "consumer-rsi.mjs"), join(consumer, "rsi.mjs"));
copyFileSync(join(root, "packages", "rsi", "examples", "workbench.mjs"), join(consumer, "rsi-workbench.mjs"));
copyFileSync(join(root, "scripts", "consumer-runtime.mjs"), join(consumer, "runtime.mjs"));
copyFileSync(join(root, "scripts", "consumer-execution.mjs"), join(consumer, "execution.mjs"));
copyFileSync(join(root, "scripts", "consumer-mas.mjs"), join(consumer, "mas.mjs"));
copyFileSync(join(root, "scripts", "consumer-broker.mjs"), join(consumer, "broker.mjs"));
copyFileSync(join(root, "scripts", "consumer-devpack.mjs"), join(consumer, "devpack.mjs"));
copyFileSync(join(root, "scripts", "consumer-apps.mjs"), join(consumer, "apps.mjs"));
copyFileSync(join(root, "scripts", "consumer-launcher.mjs"), join(consumer, "launcher.mjs"));
copyFileSync(join(root, "scripts", "consumer-maintenance.mjs"), join(consumer, "maintenance.mjs"));
copyFileSync(join(root, "scripts", "consumer-product.mjs"), join(consumer, "product.mjs"));
copyFileSync(join(root, "scripts", "consumer-pocket-services.mjs"), join(consumer, "pocket-services.mjs"));
copyFileSync(join(root, "scripts", "consumer-mas-board.mjs"), join(consumer, "mas-board.mjs"));
copyFileSync(join(root, "scripts", "consumer-pocket-workflows.mjs"), join(consumer, "pocket-workflows.mjs"));
copyFileSync(
	join(root, "scripts", "consumer-pocket-controlled.mjs"),
	join(consumer, "pocket-controlled.mjs"),
);
copyFileSync(join(root, "scripts", "consumer-webui-http.mjs"), join(consumer, "consumer-webui-http.mjs"));
copyFileSync(join(root, "scripts", "consumer-pocket-product.mjs"), join(consumer, "pocket-product.mjs"));
copyFileSync(join(root, "scripts", "consumer-pocket-schedules.mjs"), join(consumer, "pocket-schedules.mjs"));
copyFileSync(join(root, "scripts", "consumer-pocket-memory.mjs"), join(consumer, "pocket-memory.mjs"));
copyFileSync(join(root, "scripts", "consumer-pocket-hooks.mjs"), join(consumer, "pocket-hooks.mjs"));
copyFileSync(
	join(root, "scripts", "consumer-pocket-notifications.mjs"),
	join(consumer, "pocket-notifications.mjs"),
);
mkdirSync(join(consumer, "tls"));
for (const asset of ["key.pem", "cert.pem"])
	copyFileSync(join(root, "apps", "webui", "test", "tls", asset), join(consumer, "tls", asset));
copyFileSync(join(root, "apps/webui/test/browser.ts"), join(consumer, "pocket-browser.ts"));
copyFileSync(join(root, "scripts", "consumer-browser.ts"), join(consumer, "consumer-browser.ts"));
writeFileSync(
	join(consumer, "tsconfig.browser.json"),
	JSON.stringify({
		compilerOptions: {
			target: "ES2022",
			module: "ESNext",
			moduleResolution: "Bundler",
			strict: true,
			noEmit: true,
			types: [],
			lib: ["ES2022", "DOM"],
		},
		files: ["consumer-browser.ts"],
	}),
);
run(
	"install",
	[npmCli, "install", "--ignore-scripts", "--no-audit", "--no-fund", "--registry=https://registry.npmjs.org"],
	consumer,
);
// A separate sibling install must not resolve optional browser peers from this full consumer's node_modules.
const headless = realpathSync.native(mkdtempSync(join(tmpdir(), "pakka-headless-consumer-")));
const headlessDependencies = {};
for (const name of ["agent", "mas", "mas-devpack", "rsi", "memo", "protocol"]) {
	const archive = `pakka-${name}-${versions[name]}.tgz`;
	copyFileSync(join(consumer, archive), join(headless, archive));
	headlessDependencies["@pakka/" + name] = "file:./" + archive;
}
writeFileSync(
	join(headless, "package.json"),
	JSON.stringify({
		name: "pakka-headless-smoke",
		private: true,
		type: "module",
		dependencies: headlessDependencies,
	}),
);
copyFileSync(join(root, "scripts", "consumer-devpack-headless.mjs"), join(headless, "headless.mjs"));
run(
	"install-headless",
	[
		npmCli,
		"install",
		"--offline",
		"--ignore-scripts",
		"--no-audit",
		"--no-fund",
		"--registry=https://registry.npmjs.org",
	],
	headless,
);
console.log(run("devpack-headless", [join(headless, "headless.mjs")], headless));
writeFileSync(join(artifacts, "headless-consumer-path.txt"), headless + "\n");
run(
	"declarations",
	[
		join(consumer, "node_modules", "typescript", "bin", "tsc"),
		"--noEmit",
		"--strict",
		"--module",
		"NodeNext",
		"--target",
		"ES2022",
		"consumer-types.ts",
	],
	consumer,
);
run(
	"browser-declarations",
	[join(consumer, "node_modules", "typescript", "bin", "tsc"), "-p", "tsconfig.browser.json"],
	consumer,
);
writeFileSync(
	join(consumer, "dependency-tree.json"),
	run("dependency-tree", [npmCli, "ls", "--all", "--json"], consumer),
);
console.log(run("rsi", [join(consumer, "rsi.mjs")], consumer));
console.log(run("smoke", [join(consumer, "smoke.mjs")], consumer));
console.log(run("runtime", [join(consumer, "runtime.mjs")], consumer));
console.log(run("execution", [join(consumer, "execution.mjs")], consumer));
console.log(run("mas", [join(consumer, "mas.mjs")], consumer));
console.log(run("broker", [join(consumer, "broker.mjs")], consumer));
console.log(run("devpack", [join(consumer, "devpack.mjs")], consumer));
console.log(run("apps", [join(consumer, "apps.mjs")], consumer));
console.log(run("launcher", [join(consumer, "launcher.mjs")], consumer));
console.log(run("maintenance", [join(consumer, "maintenance.mjs")], consumer));
console.log(run("product", [join(consumer, "product.mjs")], consumer));
console.log(run("pocket-services", [join(consumer, "pocket-services.mjs")], consumer));
console.log(run("pocket-product", [join(consumer, "pocket-product.mjs")], consumer));
console.log(run("mas-board", [join(consumer, "mas-board.mjs")], consumer));
console.log(run("pocket-workflows", [join(consumer, "pocket-workflows.mjs")], consumer));
console.log(run("pocket-controlled", [join(consumer, "pocket-controlled.mjs")], consumer));
console.log(run("pocket-notifications", [join(consumer, "pocket-notifications.mjs")], consumer));
console.log(run("pocket-schedules", [join(consumer, "pocket-schedules.mjs")], consumer));
console.log(run("pocket-memory", [join(consumer, "pocket-memory.mjs")], consumer));
console.log(run("pocket-hooks", [join(consumer, "pocket-hooks.mjs")], consumer));
console.log(run("dynamite-missing-peer", [join(consumer, "consumer-dynamite-missing.mjs")], consumer));
const dynamite = JSON.parse(readFileSync(join(root, "product/extensions.json"), "utf8")).find(
	(item) => item.name === "@pakka/dynamite",
);
assert.ok(dynamite, "Default product must select a fixed Dynamite archive");
const dynamiteArchive = join(root, "product/vendor", dynamite.archive);
assert.equal(createHash("sha256").update(readFileSync(dynamiteArchive)).digest("hex"), dynamite.sha256);
copyFileSync(dynamiteArchive, join(consumer, dynamite.archive));
run(
	"install-dynamite",
	[npmCli, "install", "--ignore-scripts", "--no-audit", "--no-fund", "--save-exact", "./" + dynamite.archive],
	consumer,
);
const dynamiteOutput = run(
	"dynamite-product",
	["--test", "--test-concurrency=1", "--test-reporter=tap", "consumer-dynamite-product.test.mjs"],
	consumer,
);
for (const [key, expected] of Object.entries({
	tests: 5,
	pass: 5,
	fail: 0,
	cancelled: 0,
	skipped: 0,
	todo: 0,
})) {
	const matches = [...dynamiteOutput.matchAll(new RegExp("^# " + key + " (\\d+)$", "gm"))];
	assert.equal(matches.length, 1, "Missing or duplicate Dynamite test count: " + key);
	assert.equal(Number(matches[0][1]), expected, "Incomplete Dynamite product acceptance: " + key);
}
console.log(dynamiteOutput);
writeFileSync(join(artifacts, "consumer-path.txt"), consumer + "\n");
