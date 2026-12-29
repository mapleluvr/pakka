import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { writeReleaseManifest } from "./pack-release.mjs";
import {
	copyFileSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	realpathSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const consumerSource = join(root, "consumer");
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

// Verify fixed product built-in WebUI extension archives without introducing reverse core dependencies.
const productExtensions = JSON.parse(readFileSync(join(root, "product/extensions.json"), "utf8"));
assert.ok(
	Array.isArray(productExtensions) && productExtensions.length > 0,
	"Expected product/extensions.json entries",
);
for (const item of productExtensions) {
	const archivePath = join(root, "product/vendor", item.archive);
	assert.equal(createHash("sha256").update(readFileSync(archivePath)).digest("hex"), item.sha256);
}
assert.ok(existsSync(join(root, "apps/webui/dist/extensions")), "Expected built WebUI default extensions");

const coreNames = ["agent", "mas", "protocol", "client", "cli", "server", "webui"];
const versions = Object.fromEntries(
	coreNames.map((name) => {
		try {
			return [
				name,
				JSON.parse(
					readFileSync(
						join(root, ["server", "cli", "webui"].includes(name) ? "apps" : "packages", name, "package.json"),
						"utf8",
					),
				).version,
			];
		} catch (error) {
			throw new Error("Invalid " + name + " package metadata", { cause: error });
		}
	}),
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
for (const name of ["protocol", "client", "cli", "server", "webui"])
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
				"@pakka/protocol": `file:./pakka-protocol-${versions.protocol}.tgz`,
				"@pakka/client": `file:./pakka-client-${versions.client}.tgz`,
				"@pakka/cli": `file:./pakka-cli-${versions.cli}.tgz`,
				"@pakka/webui": `file:./pakka-webui-${versions.webui}.tgz`,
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
for (const entry of readdirSync(consumerSource, { withFileTypes: true })) {
	if (entry.isFile() && entry.name !== "headless.mjs" && entry.name !== "tsconfig.json")
		copyFileSync(join(consumerSource, entry.name), join(consumer, entry.name));
}
mkdirSync(join(consumer, "tls"));
for (const asset of ["key.pem", "cert.pem"])
	copyFileSync(join(root, "apps", "webui", "test", "tls", asset), join(consumer, "tls", asset));
copyFileSync(join(root, "apps/webui/test/browser.ts"), join(consumer, "pocket-browser.ts"));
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
		files: ["browser.ts"],
	}),
);
run(
	"install",
	[npmCli, "install", "--ignore-scripts", "--no-audit", "--no-fund", "--registry=https://registry.npmjs.org"],
	consumer,
);
// A separate sibling install must not resolve optional browser peers or downstream domain packages.
const headless = realpathSync.native(mkdtempSync(join(tmpdir(), "pakka-headless-consumer-")));
const headlessDependencies = {};
for (const name of ["agent", "mas", "protocol", "client", "server"]) {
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
copyFileSync(join(consumerSource, "headless.mjs"), join(headless, "headless.mjs"));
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
console.log(run("headless-composition", [join(headless, "headless.mjs")], headless));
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
		"types.ts",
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
for (const probe of [
	"smoke",
	"runtime",
	"execution",
	"mas",
	"broker",
	"apps",
	"launcher",
	"maintenance",
	"product",
	"pocket-services",
	"pocket-product",
	"pocket-workflows",
	"pocket-controlled",
	"pocket-notifications",
	"pocket-schedules",
	"pocket-memory",
	"pocket-hooks",
]) {
	console.log(run(probe, [join(consumer, probe + ".mjs")], consumer));
}
writeFileSync(join(artifacts, "consumer-path.txt"), consumer + "\n");
