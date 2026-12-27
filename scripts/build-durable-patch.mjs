import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { productionDurableVersion } from "./durable-patch-version.mjs";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const version = process.argv[3] ?? productionDurableVersion(root);
if (!/^\d+\.\d+\.\d+-pakka\.\d+$/.test(version)) throw new Error("Invalid patch version");
const patchDir = join(root, "patches", "pi-durable", version);
const baseline = parseJson(
	readFileSync(join(patchDir, "baseline.json"), "utf8"),
	join(patchDir, "baseline.json"),
);
const upstream = process.argv[2];
if (!upstream) throw new Error("Usage: npm run build:durable-patch -- <upstream-checkout> [patched-version]");
const npmCli = process.env.npm_execpath;
if (!npmCli) throw new Error("Run with npm run build:durable-patch");
const stage = realpathSync.native(mkdtempSync(join(tmpdir(), "pakka-durable-build-")));
console.log(JSON.stringify({ stage, version }));
function run(command, args, cwd = stage) {
	const result = spawnSync(command, args, { cwd, encoding: "utf8", maxBuffer: 16 * 1024 * 1024 });
	if (result.status !== 0) throw new Error(`${command} failed:\n${result.stdout}\n${result.stderr}`);
	if (result.stdout && !args.includes("--json")) console.log(result.stdout.trimEnd());
	return result.stdout.trim();
}
function parseJson(source, label) {
	try {
		return JSON.parse(source);
	} catch (cause) {
		throw new Error(`Invalid JSON in ${label}`, { cause });
	}
}
const revision = run("git", ["rev-parse", "HEAD"], resolve(upstream));
if (revision !== baseline.upstreamCommit) throw new Error("Upstream commit differs from patch baseline");
const archive = join(stage, "upstream.tar");
run(
	"git",
	[
		"archive",
		"--format=tar",
		"--output=" + archive,
		revision,
		"packages/durable",
		"tsconfig.base.json",
		...(baseline.sharedVitestSetup
			? ["vitest.base.ts", "vitest.shared-setup.ts", "vitest.support-hooks.ts"]
			: []),
		...(baseline.sqliteTestHelper ? ["packages/chord/test/sqlite/helpers.ts"] : []),
		...(baseline.sqliteCompanion ? ["packages/chord", "LICENSE"] : []),
	],
	resolve(upstream),
);
run("tar", ["-xf", archive]);
// Apply to an isolated copy of the exact commit; never touch upstream or an installed dependency.
run("git", ["init", "--quiet"]);
run("git", ["apply", "--check", join(patchDir, "source.patch")]);
run("git", ["apply", join(patchDir, "source.patch")]);
// The upstream compile counter is test-only. Bind it to the same published Chord as Durable.
if (baseline.sqliteTestHelper) {
	const helper = join(stage, "packages/chord/test/sqlite/helpers.ts");
	const original = readFileSync(helper, "utf8");
	const source = original.replace('"../../src/sqlite/node.ts"', '"@earendil-works/chord/sqlite/node"');
	if (original === source) throw new Error("Unexpected upstream SQLite test helper");
	writeFileSync(helper, source);
}
const durableDir = join(stage, "packages", "durable");
const packagePath = join(durableDir, "package.json");
const pkg = parseJson(readFileSync(packagePath, "utf8"), packagePath);
if (pkg.version !== baseline.upstreamVersion) throw new Error("Unexpected source package version");
pkg.version = baseline.patchedVersion;
pkg.dependencies["@earendil-works/pi-ai"] = baseline.upstreamVersion;
pkg.dependencies["@earendil-works/chord"] = baseline.upstreamVersion;
writeFileSync(packagePath, JSON.stringify(pkg, null, "\t") + "\n");
const tsconfigPath = join(durableDir, "tsconfig.build.json");
const tsconfigSource = readFileSync(tsconfigPath, "utf8");
const overrides = {
	"@earendil-works/pi-ai": baseline.upstreamVersion,
	"@earendil-works/chord": baseline.upstreamVersion,
	"@earendil-works/pi-telemetry": baseline.upstreamVersion,
};
if (pkg.dependencies["@earendil-works/pi-codemode"])
	overrides["@earendil-works/pi-codemode"] = baseline.upstreamVersion;
// Build only the SQLite companion from this source workspace. The released Chord runtime stays unchanged.
if (baseline.sqliteCompanion) delete overrides["@earendil-works/chord"];
writeFileSync(
	join(stage, "package.json"),
	JSON.stringify(
		{
			name: "pakka-durable-patch-build",
			private: true,
			workspaces: ["packages/durable", ...(baseline.sqliteCompanion ? ["packages/chord"] : [])],
			devDependencies: { typescript: "7.0.2", "@types/node": "26.6.4", ...baseline.buildDevDependencies },
			overrides,
		},
		null,
		"\t",
	) + "\n",
);
cpSync(join(patchDir, "build-lock.json"), join(stage, "package-lock.json"));
run(process.execPath, [npmCli, "ci", "--ignore-scripts", "--no-audit", "--no-fund"]);
let sqliteCompanion;
if (baseline.sqliteCompanion) {
	const chord = join(stage, "packages", "chord");
	run(process.execPath, [
		join(stage, "node_modules", "typescript", "bin", "tsc"),
		"-p",
		join(chord, "tsconfig.build.json"),
	]);
	const target = join(durableDir, "dist", "storage", "sqlite", "chord-sqlite");
	mkdirSync(target, { recursive: true });
	const files = {};
	for (const module of ["database", "node"]) {
		for (const extension of [".js", ".js.map", ".d.ts", ".d.ts.map"]) {
			const name = module + extension;
			cpSync(join(chord, "dist", "sqlite", name), join(target, name));
			files[name] = createHash("sha256")
				.update(readFileSync(join(target, name)))
				.digest("hex");
		}
	}
	cpSync(join(stage, "LICENSE"), join(target, "LICENSE"));
	sqliteCompanion = { owner: "@earendil-works/chord", upstreamVersion: baseline.upstreamVersion, files };
	run(
		process.execPath,
		[join(stage, "node_modules", "vitest", "vitest.mjs"), "run", ...baseline.sqliteCompanion.testFiles],
		chord,
	);
}
let tsconfig;
if (baseline.buildDevDependencies?.["jsonc-parser"]) {
	const { parse } = createRequire(join(stage, "package.json"))("jsonc-parser");
	const errors = [];
	tsconfig = parse(tsconfigSource, errors, { allowTrailingComma: true });
	if (errors.length !== 0) throw new Error("Invalid upstream TypeScript build configuration");
} else {
	tsconfig = parseJson(tsconfigSource, tsconfigPath);
}
delete tsconfig.compilerOptions.paths;
writeFileSync(tsconfigPath, JSON.stringify(tsconfig, null, "\t") + "\n");
run(process.execPath, [
	join(stage, "node_modules", "typescript", "bin", "tsc"),
	"-p",
	join(durableDir, "tsconfig.build.json"),
]);
// Resolve dependencies through published entries while testing Durable candidate source.
const sourceTestConfig = baseline.publishedDependencyConditions
	? ["--config", "vitest.pakka.config.mjs"]
	: [];
if (baseline.publishedDependencyConditions) {
	const aliases = Object.entries(pkg.exports)
		.filter(([, value]) => value.source)
		.sort(([a], [b]) => b.length - a.length)
		.map(([name, value]) => ({
			find: name === "." ? pkg.name : pkg.name + name.slice(1),
			replacement: resolve(durableDir, value.source),
		}));
	writeFileSync(
		join(durableDir, "vitest.pakka.config.mjs"),
		`import original from "./vitest.config.ts";\nexport default {...original, resolve: {...original.resolve, conditions: ${JSON.stringify(baseline.publishedDependencyConditions)}, alias: ${JSON.stringify(aliases)}}, ssr: {resolve: {conditions: ${JSON.stringify(baseline.publishedDependencyConditions)}}}};\n`,
	);
}
run(
	process.execPath,
	[
		join(stage, "node_modules", "vitest", "vitest.mjs"),
		"run",
		...sourceTestConfig,
		...(baseline.testFiles ?? [
			"test/harness-generation.test.ts",
			"test/harness-generation-recovery.test.ts",
			"test/harness-inbox.test.ts",
			"test/harness-tools.test.ts",
		]),
	],
	durableDir,
);
const vendor = join(root, "packages", "agent", "vendor");
mkdirSync(vendor, { recursive: true });
const packed = run(
	process.execPath,
	[npmCli, "pack", "--json", "--ignore-scripts", "--pack-destination", stage],
	durableDir,
);
const [{ filename }] = parseJson(packed, "npm pack output");
if (baseline.consumerTestFiles?.length) {
	// A separate install root: no workspace alias, source condition, or root overrides.
	const consumer = realpathSync.native(mkdtempSync(join(tmpdir(), "pakka-durable-consumer-")));
	const vitestVersion = parseJson(
		readFileSync(join(stage, "node_modules", "vitest", "package.json"), "utf8"),
		"build Vitest package",
	).version;
	writeFileSync(
		join(consumer, "package.json"),
		JSON.stringify(
			{
				name: "pakka-durable-patch-consumer",
				private: true,
				type: "module",
				dependencies: {
					"@earendil-works/pi-durable": "file:" + join(stage, filename).replaceAll("\\", "/"),
					"@earendil-works/pi-ai": baseline.upstreamVersion,
					"@earendil-works/chord": baseline.upstreamVersion,
				},
				devDependencies: {
					vitest: vitestVersion,
					...(baseline.consumerTypeFiles?.length ? { typescript: "7.0.2", "@types/node": "26.6.4" } : {}),
					...baseline.consumerDevDependencies,
				},
			},
			null,
			"\t",
		) + "\n",
	);
	writeFileSync(
		join(consumer, "vitest.config.mjs"),
		'export default { test: { include: ["*.test.ts"] }, resolve: { conditions: ["node"] } };\n',
	);
	for (const test of baseline.consumerTestFiles)
		cpSync(join(durableDir, test), join(consumer, basename(test)));
	run(process.execPath, [npmCli, "install", "--ignore-scripts", "--no-audit", "--no-fund"], consumer);
	const installed = parseJson(
		readFileSync(join(consumer, "node_modules", "@earendil-works", "pi-durable", "package.json"), "utf8"),
		"installed Durable package",
	);
	if (installed.version !== baseline.patchedVersion)
		throw new Error("Installed Durable version differs from artifact");
	run(
		process.execPath,
		[join(consumer, "node_modules", "vitest", "vitest.mjs"), "run", "--reporter=verbose"],
		consumer,
	);
	if (baseline.consumerTypeFiles?.length) {
		writeFileSync(
			join(consumer, "tsconfig.json"),
			JSON.stringify(
				{
					compilerOptions: {
						target: "ES2024",
						module: "NodeNext",
						moduleResolution: "NodeNext",
						strict: true,
						noEmit: true,
						types: ["node"],
					},
					include: baseline.consumerTypeFiles.map((file) => basename(file)),
				},
				null,
				"\t",
			) + "\n",
		);
		run(
			process.execPath,
			[join(consumer, "node_modules", "typescript", "bin", "tsc"), "-p", join(consumer, "tsconfig.json")],
			consumer,
		);
	}
	console.log(JSON.stringify({ consumer, installedVersion: installed.version }));
}
const destination = join(vendor, filename);
cpSync(join(stage, filename), destination);
const sha256 = createHash("sha256").update(readFileSync(destination)).digest("hex");
writeFileSync(
	join(patchDir, "artifact.json"),
	JSON.stringify(
		{
			filename,
			sha256,
			upstreamCommit: revision,
			upstreamVersion: baseline.upstreamVersion,
			patchedVersion: baseline.patchedVersion,
			...(sqliteCompanion ? { sqliteCompanion } : {}),
			sourcePatchSha256: createHash("sha256")
				.update(readFileSync(join(patchDir, "source.patch")))
				.digest("hex"),
			buildLockSha256: createHash("sha256")
				.update(readFileSync(join(patchDir, "build-lock.json")))
				.digest("hex"),
		},
		null,
		"\t",
	) + "\n",
);
console.log(JSON.stringify({ stage, destination, sha256 }));
