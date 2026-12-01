import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile, mkdir, mkdtemp, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("../", import.meta.url));
const product = fileURLToPath(new URL("../../../product/", import.meta.url));
const integration = join(product, "vendor");
const definitions = JSON.parse(await readFile(join(product, "extensions.json"), "utf8"));
const target = join(root, "dist", "extensions");
await mkdir(target, { recursive: true });
const tar = (...args) =>
	execFileSync("tar", args, { encoding: "utf8", maxBuffer: 8 * 1024 * 1024, timeout: 30000 });
const entries = [];
for (const item of definitions) {
	if (
		!/^[a-z][a-z0-9-]*$/.test(item.id) ||
		!/^[a-z0-9.-]+\.tgz$/.test(item.archive) ||
		!/^[a-f0-9]{64}$/.test(item.sha256)
	)
		throw Error("Invalid fixed extension identity");
	const archive = join(integration, item.archive);
	const digest = createHash("sha256")
		.update(await readFile(archive))
		.digest("hex");
	if (digest !== item.sha256) throw Error("Fixed extension archive mismatch: " + item.id);
	const members = tar("-tzf", archive).trim().split(/\r?\n/);
	if (
		new Set(members).size !== members.length ||
		members.some(
			(path) =>
				!path.startsWith("package/") ||
				path.includes("\\") ||
				path.split("/").some((segment) => segment === ".." || segment === "."),
		)
	)
		throw Error("Invalid extension archive members");
	if (
		tar("-tvzf", archive)
			.trim()
			.split(/\r?\n/)
			.some((row) => !["-", "d"].includes(row[0]))
	)
		throw Error("Extension archive links are unsupported");
	const stage = await mkdtemp(join(target, ".unpack-"));
	try {
		tar("-xzf", archive, "-C", stage);
		const metadata = JSON.parse(await readFile(join(stage, "package", "package.json"), "utf8"));
		if (metadata.name !== item.name || metadata.version !== item.version)
			throw Error("Extension package identity mismatch");
		await readFile(join(stage, "package", "dist", "webui.js"));
		await rm(join(target, item.id), { recursive: true, force: true });
		await rename(join(stage, "package"), join(target, item.id));
		entries.push(item.id + "/dist/webui.js");
	} finally {
		await rm(stage, { recursive: true, force: true });
	}
}
await writeFile(join(target, "index.json"), JSON.stringify(entries) + "\n");
console.log("Installed " + entries.length + " fixed independent product extensions");
