import type { ExecutionAccess, ExecutionResult, NativeExecutionTool } from "../execution-types.ts";

// This spelling is part of the existing execution approval. A stored tool call may
// still be waiting for its first intent when a different writer opens the Session.
function approvedFilePath(path: string): string {
	return path.replace(/^@/, "").replace(/[\u00a0\u2000-\u200a\u202f\u205f\u3000]/g, " ");
}

export function nativeToolInput(name: NativeExecutionTool, args: unknown): unknown {
	if (name !== "read" && name !== "edit" && name !== "write") return args;
	if (!args || typeof args !== "object" || !("path" in args) || typeof args.path !== "string")
		throw new Error("Expected a file tool path");
	return { ...args, path: approvedFilePath(args.path) };
}

// A nested outcome is already settled. Keep its subject whole or explicitly omit the path.
export function fileSubject(args: unknown): { path: string } | { pathOmitted: true } {
	if (args && typeof args === "object" && "path" in args && typeof args.path === "string") {
		const subject = { path: approvedFilePath(args.path) };
		if (JSON.stringify(subject).length <= 1024) return subject;
	}
	return { pathOmitted: true };
}

function missing(path: string): ExecutionResult<never> {
	return { ok: false, error: { code: "not_found", path, message: "Approved file not found" } };
}

// Only read can try other spellings, in the original driver's absolute namespace.
async function readTarget(
	access: ExecutionAccess,
	path: string,
	signal?: AbortSignal,
): Promise<ExecutionResult<string>> {
	const placed = await access.absolutePath(path, signal);
	if (!placed.ok) return placed;
	const exact = placed.value;
	const decomposed = exact.normalize("NFD");
	for (const candidate of new Set([
		exact,
		exact.replace(/ (AM|PM)\./gi, "\u202f$1."),
		decomposed,
		exact.replace(/'/g, "’"),
		decomposed.replace(/'/g, "’"),
	])) {
		const found = await access.exists(candidate, signal);
		if (!found.ok) return found;
		if (found.value) return { ok: true, value: candidate };
	}
	return missing(exact);
}

// Pi may look for a different spelling on { ok: true, value: false }. Once an
// object has been selected, a miss or an uncertain probe must stop that call.
export function nativeFileAccess(
	name: "read" | "edit",
	access: ExecutionAccess,
	missingExists: boolean,
): ExecutionAccess {
	return {
		...access,
		absolutePath: name === "read" ? (path, signal) => readTarget(access, path, signal) : access.absolutePath,
		async exists(path, signal) {
			if (name === "edit" && missingExists) {
				// An absent method can use the exact fileInfo probe already needed for edit.
				// An implemented method's refusal, including not_supported, is authoritative.
				const info = await access.fileInfo(path, signal);
				return info.ok ? { ok: true, value: true } : info;
			}
			const result = await access.exists(path, signal);
			return result.ok && !result.value ? missing(path) : result;
		},
	};
}
