import { createHash } from "node:crypto";
import { lstat, open, realpath } from "node:fs/promises";
import { join, resolve } from "node:path";
import { decodeWebUiAssetManifest, type WebUiAssetManifest } from "@pakka/protocol/webui-assets";
import { WEBUI_SERVICE_API } from "@pakka/protocol/webui";
import { POCKET_VERSION } from "@pakka/protocol/pocket";
import { EXTENSION_VERSION } from "@pakka/protocol/extension-rpc";

export interface WebUiArtifactSource {
	readonly directory: string;
	/** Pin the exact manifest bytes, not an unversioned path or the renderer's descriptive name. */
	readonly manifestSha256: string;
}
export interface LoadedWebUiAssets {
	readonly manifest: WebUiAssetManifest;
	readonly assets: ReadonlyMap<string, { readonly type: string; readonly body: Uint8Array }>;
}
const media = new Set([
	"text/html; charset=utf-8",
	"text/javascript; charset=utf-8",
	"text/css; charset=utf-8",
	"text/plain; charset=utf-8",
	"application/json; charset=utf-8",
	"application/manifest+json",
	"image/svg+xml",
	"image/png",
	"image/jpeg",
	"image/webp",
	"image/x-icon",
	"font/woff2",
]);
const hash = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

/** Verify before a Session opens. No downloads, compilation, npm resolution or fallback to another frontend. */
export async function loadWebUiAssets(input: WebUiArtifactSource): Promise<LoadedWebUiAssets> {
	if (
		!input ||
		typeof input.directory !== "string" ||
		!input.directory ||
		!/^[a-f0-9]{64}$/.test(input.manifestSha256)
	)
		throw new Error("A fixed frontend artifact and manifest digest are required");
	const directory = resolve(input.directory);
	const directoryStat = await lstat(directory);
	if (!directoryStat.isDirectory() || directoryStat.isSymbolicLink())
		throw new Error("Frontend artifact directory must be a regular directory");
	const root = await realpath(directory);
	const verifiedDirs = new Map<string, Promise<void>>();
	function ensurePlainDir(relDir: string): Promise<void> {
		const cached = verifiedDirs.get(relDir);
		if (cached) return cached;
		const promise = (async () => {
			const slash = relDir.lastIndexOf("/");
			if (slash > 0) await ensurePlainDir(relDir.slice(0, slash));
			if ((await lstat(join(root, relDir))).isSymbolicLink())
				throw new Error("Frontend asset links are refused");
		})();
		verifiedDirs.set(relDir, promise);
		return promise;
	}
	async function bytes(path: string, max: number): Promise<Buffer> {
		const slash = path.lastIndexOf("/");
		if (slash > 0) await ensurePlainDir(path.slice(0, slash));
		const current = join(root, path);
		if ((await lstat(current)).isSymbolicLink()) throw new Error("Frontend asset links are refused");
		const file = await open(current, "r");
		try {
			const stat = await file.stat();
			if (!stat.isFile() || stat.size > max) throw new Error("Frontend asset exceeds its read bound");
			// The bounded read cannot expand if a producer is concurrently replacing a file.
			const value = Buffer.alloc(Number(stat.size));
			let offset = 0;
			while (offset < value.length) {
				const next = await file.read(value, offset, value.length - offset, offset);
				if (next.bytesRead === 0) throw new Error("Frontend asset changed during verification");
				offset += next.bytesRead;
			}
			if ((await file.stat()).size !== stat.size)
				throw new Error("Frontend asset changed during verification");
			return value;
		} finally {
			await file.close();
		}
	}
	const raw = await bytes("asset-manifest.json", 2 * 1024 * 1024);
	if (hash(raw) !== input.manifestSha256) throw new Error("Frontend manifest identity mismatch");
	let manifest: WebUiAssetManifest;
	try {
		manifest = decodeWebUiAssetManifest(JSON.parse(raw.toString("utf8")));
	} catch {
		throw new Error("Invalid frontend asset manifest");
	}
	if (
		manifest.requires.services !== WEBUI_SERVICE_API ||
		manifest.requires.workbench !== POCKET_VERSION ||
		manifest.requires.extensions !== EXTENSION_VERSION
	)
		throw new Error("Frontend requires an unsupported service version");
	const files = manifest.files;
	for (const file of files) {
		if (!media.has(file.type)) throw new Error("Unsupported frontend media type");
	}
	const loaded = new Array<{ readonly url: string; readonly type: string; readonly body: Uint8Array }>(
		files.length,
	);
	let size = 0;
	let nextIndex = 0;
	let failure: unknown;
	let failed = false;
	const workerCount = Math.min(32, files.length);
	async function worker() {
		while (!failed) {
			const index = nextIndex++;
			if (index >= files.length) return;
			const file = files[index]!;
			try {
				const body = await bytes(file.path, 32 * 1024 * 1024);
				size += body.length;
				if (size > 128 * 1024 * 1024) throw new Error("Frontend artifact exceeds its total byte bound");
				if (hash(body) !== file.sha256) throw new Error("Frontend asset identity mismatch");
				loaded[index] = { url: file.url, type: file.type, body };
			} catch (error) {
				if (!failed) {
					failed = true;
					failure = error;
				}
				return;
			}
		}
	}
	await Promise.all(Array.from({ length: workerCount }, () => worker()));
	if (failed) throw failure;
	const assets = new Map<string, { type: string; body: Uint8Array }>();
	for (const entry of loaded) assets.set(entry.url, { type: entry.type, body: entry.body });
	return { manifest, assets };
}
