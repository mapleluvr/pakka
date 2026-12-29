import { readFileSync, readdirSync, existsSync, realpathSync, mkdirSync, writeFileSync } from "node:fs";
import { join, dirname, relative, resolve, extname } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript-ast";

const requireDist = process.argv.includes("--require-dist");
const root = realpathSync(dirname(dirname(fileURLToPath(import.meta.url))));
const metadata = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
const domains = new Set(["@pakka/dynamite", "@pakka/mas-devpack", "@pakka/memo", "@pakka/rsi"]);
// Sole runtime import shell for @earendil-works/pi-durable. Other source/dist files may only use
// explicitly allowlisted pure `import type` references (no value imports, no dynamic imports).
const durableRuntimeShells = new Set([
	"packages/agent/src/durable-adapter.ts",
	"packages/agent/dist/durable-adapter.js",
]);
const durableTypeImportAllowlist = new Set([
	"packages/agent/src/durable-adapter.ts",
	"packages/agent/dist/durable-adapter.d.ts",
	"packages/agent/src/conversation-preview.ts",
	"packages/agent/dist/conversation-preview.d.ts",
	"packages/agent/src/entry-preview.ts",
	"packages/agent/dist/entry-preview.d.ts",
]);
const packages = metadata.workspaces.map((path) => ({
	path: resolve(root, path),
	...JSON.parse(readFileSync(join(root, path, "package.json"), "utf8")),
}));
const failures = [],
	edges = [],
	dynamic = [];
const normal = (p) => p.replaceAll("\\", "/");
function files(path) {
	return existsSync(path)
		? readdirSync(path, { withFileTypes: true }).flatMap((item) =>
				item.isDirectory()
					? files(join(path, item.name))
					: /\.(?:[cm]?ts|tsx|[cm]?js)$/.test(item.name)
						? [join(path, item.name)]
						: [],
			)
		: [];
}
function owner(file) {
	return packages.find((pkg) => file.startsWith(pkg.path + "\\") || file.startsWith(pkg.path + "/"));
}
const options = {
	module: ts.ModuleKind.NodeNext,
	moduleResolution: ts.ModuleResolutionKind.NodeNext,
	allowImportingTsExtensions: true,
	resolvePackageJsonExports: true,
};
for (const name of Object.keys({
	...metadata.dependencies,
	...metadata.peerDependencies,
	...metadata.devDependencies,
}))
	if (domains.has(name)) failures.push("pakka-workspace: reverse root manifest dependency " + name);

for (const pkg of packages) {
	if (requireDist && !existsSync(join(pkg.path, "dist")))
		failures.push(pkg.name + ": missing built dist directory");
	for (const file of [...files(join(pkg.path, "src")), ...files(join(pkg.path, "dist"))]) {
		const path = normal(relative(root, file));
		// The app's fixed external frontend and extension artifacts have their own published graph and digest checks.
		if (path.startsWith("apps/webui/dist/frontend/") || path.startsWith("apps/webui/dist/extensions/"))
			continue;
		const source = ts.createSourceFile(
			file,
			readFileSync(file, "utf8"),
			ts.ScriptTarget.Latest,
			true,
			extname(file) === ".tsx" ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
		);
		function record(node, arg, typeOnly = false, kind = "import") {
			const line = source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
			if (!arg || !ts.isStringLiteralLike(arg)) {
				dynamic.push({ file: path, line, kind, expression: arg?.getText(source) });
				return;
			}
			const spec = arg.text;
			if (spec.startsWith("node:")) return;
			const parts = spec.split("/"),
				name = spec.startsWith("@") ? parts.slice(0, 2).join("/") : parts[0];
			if (domains.has(name)) failures.push(path + ": upstream imports downstream " + spec);
			if (name === "@earendil-works/pi-durable") {
				const isAllowedTypeOnly = typeOnly && durableTypeImportAllowlist.has(path);
				const isAllowedRuntimeShell = durableRuntimeShells.has(path);
				if (kind === "dynamic" && !isAllowedRuntimeShell)
					failures.push(
						path + ": dynamic import of @earendil-works/pi-durable is forbidden outside durable-adapter",
					);
				else if (!typeOnly && !isAllowedRuntimeShell)
					failures.push(
						path +
							": runtime import of @earendil-works/pi-durable is forbidden outside durable-adapter (" +
							spec +
							")",
					);
				else if (typeOnly && !isAllowedTypeOnly && !isAllowedRuntimeShell)
					failures.push(
						path + ": unallowlisted type-only import of @earendil-works/pi-durable (" + spec + ")",
					);
			}
			if (
				!spec.startsWith(".") &&
				!spec.startsWith("#") &&
				name !== pkg.name &&
				!pkg.dependencies?.[name] &&
				!pkg.peerDependencies?.[name] &&
				!pkg.devDependencies?.[name]
			)
				failures.push(path + ": undeclared dependency " + name);
			if (!spec.startsWith(".") && /\/(?:src|dist)\//.test(spec))
				failures.push(path + ": private dependency path " + spec);
			const resolved = ts.resolveModuleName(spec, file, options, ts.sys).resolvedModule;
			if (!resolved) {
				failures.push(path + ": unresolved " + spec);
				return;
			}
			const target = realpathSync(resolved.resolvedFileName),
				targetOwner = owner(target);
			if (spec.startsWith(".") && targetOwner?.name !== pkg.name)
				failures.push(path + ": relative import crosses package " + spec);
			if ([...domains].some((domain) => normal(target).includes("/node_modules/" + domain + "/")))
				failures.push(path + ": downstream alias " + spec);
			edges.push({ file: path, line, spec, typeOnly, target: normal(relative(root, target)), kind });
		}
		function isImportClauseTypeOnly(clause) {
			if (!clause) return false;
			if (clause.isTypeOnly) return true;
			if (clause.name) return false;
			const bindings = clause.namedBindings;
			if (!bindings || !ts.isNamedImports(bindings) || bindings.elements.length === 0) return false;
			return bindings.elements.every((el) => el.isTypeOnly);
		}
		function isExportClauseTypeOnly(node) {
			if (node.isTypeOnly) return true;
			const clause = node.exportClause;
			if (!clause || !ts.isNamedExports(clause) || clause.elements.length === 0) return false;
			return clause.elements.every((el) => el.isTypeOnly);
		}
		function visit(node) {
			if (ts.isImportDeclaration(node))
				record(node, node.moduleSpecifier, isImportClauseTypeOnly(node.importClause));
			else if (ts.isExportDeclaration(node) && node.moduleSpecifier)
				record(node, node.moduleSpecifier, isExportClauseTypeOnly(node));
			else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument))
				record(node, node.argument.literal, true);
			else if (
				ts.isCallExpression(node) &&
				(node.expression.kind === ts.SyntaxKind.ImportKeyword ||
					(ts.isIdentifier(node.expression) && node.expression.text === "require"))
			)
				record(node, node.arguments[0], false, "dynamic");
			ts.forEachChild(node, visit);
		}
		visit(source);
	}
}
const output = join(root, "docs/.temp/boundaries");
mkdirSync(output, { recursive: true });
// Reviewed executable composition points. A new dynamic loader requires an explicit review here.
const loaders = new Map([
	["apps/server/src/runtime-contributions.ts", "spec.module"],
	["apps/webui/src/builtin-extensions.ts", 'newURL(entry,newURL("./extensions/",import.meta.url)).href'],
	[
		"apps/webui/src/extension-source.ts",
		// A locked Mod executes its verified, self-contained Backend bytes. Legacy trusted sources retain their file origin.
		'entry.moduleSource?"data:text/javascript;base64,"+entry.moduleSource+"#"+entry.view.generation:pathToFileURL(join(entry.source.root,path)).href+"?pakka="+entry.view.generation',
	],
	["apps/webui/src/main.ts", "pathToFileURL(path).href"],
]);
const seenLoaders = new Set();
for (const entry of dynamic) {
	const path = entry.file.replace("/dist/", "/src/").replace(/\.js$/, ".ts");
	let expression = entry.expression.replace(/\s+/g, "");
	if (expression.startsWith("__rewriteRelativeImportExtension(")) expression = expression.slice(33, -1);
	if (loaders.get(path) !== expression)
		failures.push(entry.file + ": unreviewed dynamic loader " + entry.expression);
	const key = entry.file;
	if (seenLoaders.has(key)) failures.push(entry.file + ": additional dynamic loader");
	seenLoaders.add(key);
}
for (const pkg of packages) {
	for (const name of Object.keys({ ...pkg.dependencies, ...pkg.peerDependencies, ...pkg.devDependencies }))
		if (domains.has(name)) failures.push(pkg.name + ": reverse manifest dependency " + name);
	if (requireDist || existsSync(join(pkg.path, "dist"))) {
		const checkExport = (value) => {
			if (typeof value === "string") {
				if (!value.startsWith("./") || !existsSync(join(pkg.path, value)))
					failures.push(pkg.name + ": missing or escaping export " + value);
			} else if (value && typeof value === "object") Object.values(value).forEach(checkExport);
		};
		checkExport(pkg.exports);
	}
}
writeFileSync(join(output, "graph.json"), JSON.stringify({ edges, dynamic, failures }, null, 2));
for (const name of ["dynamite", "memo", "rsi", "mas-devpack"])
	if (existsSync(join(root, "packages", name))) failures.push("Retired domain workspace remains: " + name);
if (existsSync(join(root, "product/domain-packages.json")))
	failures.push("Retired product/domain-packages.json remains");
if (existsSync(join(root, "apps/server/src/product-dynamite.ts")))
	failures.push("Retired apps/server/src/product-dynamite.ts remains");
for (const file of files(join(root, "consumer"))) {
	const path = normal(relative(root, file));
	const source = ts.createSourceFile(
		file,
		readFileSync(file, "utf8"),
		ts.ScriptTarget.Latest,
		true,
		ts.ScriptKind.TS,
	);
	const visitConsumer = (node) => {
		if (
			ts.isImportDeclaration(node) &&
			node.moduleSpecifier &&
			ts.isStringLiteralLike(node.moduleSpecifier)
		) {
			const spec = node.moduleSpecifier.text;
			const parts = spec.split("/"),
				name = spec.startsWith("@") ? parts.slice(0, 2).join("/") : parts[0];
			if (domains.has(name)) failures.push(path + ": consumer imports downstream " + spec);
		}
		ts.forEachChild(node, visitConsumer);
	};
	visitConsumer(source);
}
if (failures.length) {
	console.error([...new Set(failures)].join("\n"));
	process.exitCode = 1;
} else
	console.log(
		JSON.stringify({
			status: "passed",
			packages: packages.length,
			resolvedEdges: edges.length,
			dynamicLoaders: dynamic.length,
			review: normal(relative(root, join(output, "graph.json"))),
		}),
	);
