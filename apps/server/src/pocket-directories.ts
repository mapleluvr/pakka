import { realpath, stat, opendir, access } from "node:fs/promises";
import { constants, mkdirSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, relative, dirname, join, parse } from "node:path";

export interface PocketDirectories {
	readonly path: string;
	readonly parent: string | null;
	readonly roots: readonly string[];
	readonly directories: readonly string[];
	readonly places: readonly string[];
	readonly truncated: boolean;
}
const inside = (root: string, path: string) => {
	const part = relative(root, path);
	return part === "" || (!part.startsWith("..") && !isAbsolute(part));
};
/** null is an explicit host-wide directory-selection scope, supplied only by trusted composition. */
export const directoryWithin = (path: string, roots: readonly string[] | null) =>
	roots === null || roots.some((root) => inside(root, path));
const valid = (value: unknown): value is string =>
	typeof value === "string" &&
	value.length > 0 &&
	value.length <= 8192 &&
	isAbsolute(value) &&
	!/[\x00-\x1f\x7f]/.test(value);
export async function resolveDirectory(path: unknown, roots: readonly string[] | null): Promise<string> {
	if (!valid(path) || !directoryWithin(path, roots)) throw new Error("Directory authority denied");
	try {
		const canonical = await realpath(path);
		if (!directoryWithin(canonical, roots) || !(await stat(canonical)).isDirectory()) throw Error();
		await access(canonical, constants.R_OK | constants.X_OK);
		return canonical;
	} catch {
		throw new Error("Directory authority denied");
	}
}
export interface DirectoryCreation {
	readonly parent: string;
	readonly name: string;
}
export class DirectoryCreationRefused extends Error {
	readonly code: "INVALID_REQUEST" | "FORBIDDEN" | "CONFLICT";
	constructor(code: "INVALID_REQUEST" | "FORBIDDEN" | "CONFLICT") {
		super(code);
		this.code = code;
	}
}
/** Creates exactly one child. Existing paths are never adopted or overwritten; callers never auto-retry. */
export async function createDirectory(
	roots: readonly string[] | null,
	input: DirectoryCreation,
	check: () => void,
): Promise<string> {
	check();
	if (
		!input ||
		Object.keys(input).some((key) => !["parent", "name"].includes(key)) ||
		!valid(input.parent) ||
		typeof input.name !== "string" ||
		!input.name.trim() ||
		input.name.length > 255 ||
		input.name === "." ||
		input.name === ".." ||
		/[<>:"/\\\\|?*\x00-\x1f\x7f]/.test(input.name) ||
		/[. ]$/.test(input.name) ||
		/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(input.name)
	)
		throw new DirectoryCreationRefused("INVALID_REQUEST");
	const saved = { ...input };
	let parent: string;
	try {
		parent = await resolveDirectory(saved.parent, roots);
	} catch {
		throw new DirectoryCreationRefused("FORBIDDEN");
	}
	check();
	const child = join(parent, saved.name);
	try {
		// Recheck canonical identity immediately before the synchronous, non-recursive mutation.
		if (realpathSync.native(parent) !== parent || !directoryWithin(child, roots))
			throw new DirectoryCreationRefused("FORBIDDEN");
		mkdirSync(child);
	} catch (error) {
		if (error instanceof DirectoryCreationRefused) throw error;
		const code = (error as NodeJS.ErrnoException).code;
		if (code === "EEXIST") throw new DirectoryCreationRefused("CONFLICT");
		if (["EACCES", "EPERM", "ENOENT", "ENOTDIR"].includes(code ?? ""))
			throw new DirectoryCreationRefused("FORBIDDEN");
		throw error;
	}
	// An error after the mutation is an unknown publication outcome, never a no-effect refusal.
	check();
	return child;
}
/** Read-only server navigation. Neither listing nor selecting grants file/tool access or creates folders. */
export async function listDirectories(
	roots: readonly string[] | null,
	current: string,
	input: { readonly path?: string; readonly places?: readonly string[] },
	check: () => void,
): Promise<PocketDirectories> {
	check();
	if (
		!input ||
		typeof input !== "object" ||
		Array.isArray(input) ||
		Object.keys(input).some((key) => !["path", "places"].includes(key)) ||
		(input.places !== undefined &&
			(!Array.isArray(input.places) || input.places.length > 32 || !input.places.every(valid)))
	)
		throw new Error("Invalid directory query");

	const locations: string[] = [];
	const candidates = roots ?? [
		homedir(),
		...(process.platform === "win32"
			? Array.from({ length: 26 }, (_, index) => `${String.fromCharCode(65 + index)}:\\`)
			: [parse(current).root]),
	];
	for (const candidate of candidates) {
		try {
			const value = await resolveDirectory(candidate, roots);
			if (!locations.includes(value)) locations.push(value);
		} catch {
			/* Inaccessible drives and home directories are omitted. */
		}
		check();
	}
	let path: string;
	try {
		path = await resolveDirectory(input.path ?? current, roots);
	} catch (error) {
		if (input.path !== undefined || !locations.length) throw error;
		path = locations[0]!;
	}
	check();
	const directories: string[] = [];
	let truncated = false,
		scanned = 0,
		bytes = path.length + locations.join("").length;
	const stream = await opendir(path);
	for await (const entry of stream) {
		check();
		if (++scanned > 4096) {
			truncated = true;
			break;
		}
		if (!entry.isDirectory() && !entry.isSymbolicLink()) continue;
		try {
			const candidate = await resolveDirectory(join(path, entry.name), roots);
			check();
			if (bytes + candidate.length > 32768 || directories.length >= 128) {
				truncated = true;
				break;
			}
			if (!directories.includes(candidate)) {
				directories.push(candidate);
				bytes += candidate.length;
			}
		} catch {
			check();
		}
	}
	const places: string[] = [];
	for (const candidate of input.places ?? []) {
		check();
		try {
			const value = await resolveDirectory(candidate, roots);
			if (!places.includes(value)) places.push(value);
		} catch {
			check();
		}
	}
	const parent = dirname(path);
	check();
	return Object.freeze({
		path,
		parent: parent !== path && directoryWithin(parent, roots) ? parent : null,
		roots: Object.freeze(locations),
		directories: Object.freeze(directories.sort((a, b) => a.localeCompare(b))),
		places: Object.freeze(places),
		truncated,
	});
}
