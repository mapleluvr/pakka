import { copy } from "../artifact-journal.ts";
import type { ExecutionFailure, ExecutionResult } from "../execution-types.ts";

export const EXECUTION_ERROR_CODES = [
	"aborted",
	"not_found",
	"permission_denied",
	"not_directory",
	"is_directory",
	"invalid",
	"not_supported",
	"unknown",
	"timeout",
	"shell_unavailable",
	"spawn_error",
	"callback_error",
] as const;

const EXECUTION_ERROR_CODE_SET = new Set<string>(EXECUTION_ERROR_CODES);

/** Pure read-only execution methods (including bound reader/dir operations) that cannot mutate external files. */
export const PURE_READONLY_EXECUTION_METHODS = new Set<string>([
	"absolutePath",
	"joinPath",
	"canonicalPath",
	"exists",
	"fileInfo",
	"listDir",
	"listFiles",
	"readTextFile",
	"readTextLines",
	"readBinaryFile",
	"openBinaryReader",
	"openTextLineReader",
	"openDirReader",
	"watch",
	// Bound reader methods
	"info",
	"read",
	"scanLines",
	"readLine",
	"next",
]);

const SINGLE_STEP_PRE_EFFECT_FILE_CODES = new Set<string>([
	"not_found",
	"permission_denied",
	"not_directory",
	"is_directory",
	"invalid",
	"not_supported",
]);

const EXEC_RECOVERABLE_CODES = new Set<string>([
	"shell_unavailable",
	"spawn_error",
	"not_supported",
	"timeout",
	"aborted",
	"invalid",
]);

export function isPureReadOnlyExecutionMethod(method: string): boolean {
	return PURE_READONLY_EXECUTION_METHODS.has(method);
}

export function missingExecutionFailure(method: string): ExecutionResult<never> {
	return copy({
		ok: false,
		error: {
			code: method === "exec" ? "shell_unavailable" : "not_supported",
			message: `Execution method unavailable: ${method}`,
			effectState: "none" as const,
		},
	});
}

export function checkedExecutionResult(
	result: unknown,
): asserts result is
	| { readonly ok: true; readonly value?: any }
	| { readonly ok: false; readonly error: ExecutionFailure } {
	if (!result || typeof result !== "object" || typeof (result as { ok?: unknown }).ok !== "boolean") {
		throw new Error("Invalid execution result; effects are unconfirmed");
	}
	const typed = result as { ok: boolean; error?: Record<string, unknown> };
	if (!typed.ok) {
		const err = typed.error;
		if (
			!err ||
			typeof err !== "object" ||
			typeof err.code !== "string" ||
			!EXECUTION_ERROR_CODE_SET.has(err.code) ||
			typeof err.message !== "string" ||
			(err.effectState !== undefined && err.effectState !== "none" && err.effectState !== "unknown")
		) {
			throw new Error("Invalid execution result; effects are unconfirmed");
		}
	}
}

export function executionFailureDTO(
	error: {
		readonly code: string;
		readonly message: string;
		readonly path?: unknown;
		readonly spillPath?: unknown;
		readonly effectState?: unknown;
	},
	forcedEffectState?: "none" | "unknown",
): ExecutionFailure {
	const effectState =
		forcedEffectState ??
		(error.effectState === "none" || error.effectState === "unknown" ? error.effectState : undefined);
	return copy({
		code: error.code as ExecutionFailure["code"],
		message: error.message,
		...(typeof error.path === "string" ? { path: error.path } : {}),
		...(typeof error.spillPath === "string" ? { spillPath: error.spillPath } : {}),
		...(effectState !== undefined ? { effectState } : {}),
	});
}

/**
 * Classifies whether a local NodeExecutionEnv failure is provably pre-effect ("none").
 * Multi-step mutations (writeFile/appendFile with parent mkdir, recursive createDir/remove)
 * and post-open/unknown/callback errors NEVER receive "none".
 */
export function classifyLocalExecutionEffectState(
	method: string,
	args: readonly unknown[],
	errorCode: string,
	abortedBeforeStart: boolean,
): "none" | undefined {
	if (isPureReadOnlyExecutionMethod(method)) return "none";
	if (errorCode === "unknown" || errorCode === "callback_error") return undefined;
	if (abortedBeforeStart && errorCode === "aborted") return "none";
	if (method === "exec") {
		if (errorCode === "shell_unavailable" || errorCode === "spawn_error" || errorCode === "not_supported") {
			return "none";
		}
		return undefined;
	}
	// Multi-step writes (mkdir parent + open/write) cannot prove zero parent-dir/file mutation.
	if (method === "writeFile" || method === "appendFile") return undefined;
	if (method === "truncateFile" || method === "flushFile" || method === "renameFile") {
		return SINGLE_STEP_PRE_EFFECT_FILE_CODES.has(errorCode) ? "none" : undefined;
	}
	if (method === "createDir") {
		const opts = args[1] as { readonly recursive?: boolean } | undefined;
		// NodeExecutionEnv defaults createDir recursive to true; only explicit recursive:false is single-step.
		if (opts?.recursive === false && SINGLE_STEP_PRE_EFFECT_FILE_CODES.has(errorCode)) return "none";
		return undefined;
	}
	if (method === "remove") {
		const opts = args[1] as { readonly recursive?: boolean } | undefined;
		// NodeExecutionEnv defaults remove recursive to false.
		if (opts?.recursive !== true && SINGLE_STEP_PRE_EFFECT_FILE_CODES.has(errorCode)) return "none";
		return undefined;
	}
	return undefined;
}

/**
 * Decides whether a validated ExecutionResult failure may be returned as { ok: false }
 * while keeping Host ready, or must fail closed via Host.markFailed.
 */
export function isRecoverableExecutionFailure(method: string, error: ExecutionFailure): boolean {
	if (isPureReadOnlyExecutionMethod(method)) return true;
	if (error.code === "unknown" || error.code === "callback_error") return false;
	if (method === "exec") {
		return EXEC_RECOVERABLE_CODES.has(error.code);
	}
	return error.effectState === "none";
}
