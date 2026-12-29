import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import { lstat, readFile, realpath } from "node:fs/promises";
import { join } from "node:path";
import { assertPlainPath } from "./private-files.ts";

export interface ActiveRelease {
	schema: 1;
	id: string;
	version: string;
	entry: string;
	sha256: string;
}

function object(value: unknown): Record<string, unknown> {
	if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid release record");
	return value as Record<string, unknown>;
}
async function exists(path: string) {
	try {
		await lstat(path);
		return true;
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
		throw error;
	}
}
function semver(value: unknown): value is string {
	return typeof value === "string" && /^\d+\.\d+\.\d+(?:-[A-Za-z0-9.-]+)?$/.test(value);
}
function hash(value: unknown): value is string {
	return typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
}
async function json(path: string) {
	await assertPlainPath(path);
	if ((await lstat(path)).size > 131072) throw new Error("Release metadata too large");
	try {
		return object(JSON.parse(await readFile(path, "utf8")));
	} catch {
		throw new Error("Invalid release JSON metadata");
	}
}
export function decodeActiveRelease(value: unknown, home: string): ActiveRelease {
	const item = object(value);
	if (
		item.schema !== 1 ||
		!hash(item.id) ||
		!semver(item.version) ||
		typeof item.entry !== "string" ||
		item.entry !==
			join(home, "maintenance", "releases", item.id, "node_modules", "@pakka", "cli", "dist", "main.js") ||
		!hash(item.sha256)
	)
		throw new Error("Invalid active release selection");
	return { schema: 1, id: item.id, version: item.version, entry: item.entry, sha256: item.sha256 };
}
export async function readActiveRelease(home: string): Promise<ActiveRelease | null> {
	const path = join(home, "active-release.json");
	return (await exists(path)) ? decodeActiveRelease(await json(path), home) : null;
}
async function fileSha256(path: string): Promise<string> {
	const bytes = await readFile(path);
	return createHash("sha256").update(bytes).digest("hex");
}
function samePath(a: string, b: string): boolean {
	return process.platform === "win32" ? a.toLowerCase() === b.toLowerCase() : a === b;
}

/** Boot-time observation only; never infer the running release from a later selection read. */
export async function observeRunningRelease(
	home: string,
	entry = process.argv[1],
): Promise<Readonly<{
	id: string;
	version: string;
	entrySha256: string;
}> | null> {
	try {
		if (!entry) return null;
		const selected = await readActiveRelease(home);
		if (!selected) return null;
		await assertPlainPath(selected.entry);
		if (!samePath(await realpath(entry), await realpath(selected.entry))) return null;
		if ((await fileSha256(entry)) !== selected.sha256) return null;
		return Object.freeze({ id: selected.id, version: selected.version, entrySha256: selected.sha256 });
	} catch {
		// Unavailable/malformed selection is not evidence about this process's release.
		return null;
	}
}

/**
 * Lightweight active-release delegation without loading @pakka/agent or backup modules.
 * When the currently running CLI entry already resolves to the verified active release,
 * continue in-process instead of spawning a redundant second Node.js process.
 */
export async function delegateActiveRelease(
	home: string,
	args: readonly string[],
): Promise<number | undefined> {
	if (process.env.PAKKA_RELEASE_ID || args[0] === "upgrade") return;
	const selected = await readActiveRelease(home);
	if (!selected) return;
	await assertPlainPath(selected.entry);
	if ((await fileSha256(selected.entry)) !== selected.sha256)
		throw new Error("Selected release program digest changed");
	const current = process.argv[1] ? await realpath(process.argv[1]).catch(() => undefined) : undefined;
	if (current) {
		const target = await realpath(selected.entry).catch(() => selected.entry);
		if (samePath(current, target)) {
			process.env.PAKKA_RELEASE_ID = selected.id;
			return undefined;
		}
	}
	return new Promise<number>((done, reject) => {
		const task = spawn(process.execPath, [selected.entry, ...args], {
			env: { ...process.env, PAKKA_RELEASE_ID: selected.id },
			stdio: "inherit",
			windowsHide: true,
		});
		const interrupt = () => {
				if (process.platform !== "win32") task.kill("SIGINT");
			},
			terminate = () => task.kill("SIGTERM");
		process.on("SIGINT", interrupt);
		process.on("SIGTERM", terminate);
		const cleanup = () => {
			process.off("SIGINT", interrupt);
			process.off("SIGTERM", terminate);
		};
		task.once("error", (error) => {
			cleanup();
			reject(error);
		});
		task.once("exit", (code) => {
			cleanup();
			done(code ?? 1);
		});
	});
}
