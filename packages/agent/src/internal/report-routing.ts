export interface StructuredDurableReport {
	readonly kind?: unknown;
	readonly error?: unknown;
	readonly conversationId?: unknown;
	readonly extension?: unknown;
	readonly reason?: unknown;
	readonly callback?: unknown;
	readonly task?: {
		readonly id?: unknown;
		readonly kind?: unknown;
		readonly conversationId?: unknown;
	};
}

export type ReportRouteDecision =
	| { readonly scope: "session"; readonly error: Error }
	| { readonly scope: "conversation"; readonly conversationId: string; readonly error: Error }
	| {
			readonly scope: "task_terminal";
			readonly conversationId: string;
			readonly taskId: string;
			readonly taskKind: string;
			readonly error: Error;
	  };

function toError(raw: unknown, fallback: string): Error {
	if (raw instanceof Error) return raw;
	if (typeof raw === "string" && raw.length > 0) return new Error(raw);
	return new Error(fallback);
}

function validId(value: unknown): string | undefined {
	if (typeof value === "string" && value.length > 0) return value;
	if (typeof value === "number" && Number.isSafeInteger(value) && value >= 0) return String(value);
	return undefined;
}

/**
 * Known per-Conversation local extension name prefixes owned by Pakka.
 * Unclassified or unknown extensions default to sealing the entire owning Session.
 */
function isLocalConversationExtension(name: unknown): boolean {
	if (typeof name !== "string" || !name) return false;
	return (
		name === "pakka" ||
		name.startsWith("pakka-") ||
		name.startsWith("pakka.")
	);
}

function looksLikeStorageFailure(error: Error): boolean {
	const name = error.name.toLowerCase();
	const msg = error.message.toLowerCase();
	return (
		name.includes("storage") ||
		name.includes("sqlite") ||
		msg.includes("storage_failed") ||
		msg.includes("database is locked") ||
		msg.includes("sqlite_corrupt")
	);
}

/**
 * Whitelist-isolated, default-fail-closed routing for pi-durable HarnessOptions.onReport.
 * - storage_failed, listener_error, host_error, migration_failed, task_outdated, missing conversationId,
 *   and unclassified extension_error ALWAYS route to "session".
 * - task_faulted / task_interrupted with verified conversationId route to "task_terminal" so commit-based
 *   side-effect verification decides whether the owning Host fails or records a local failure.
 * - extension_error with verified conversationId AND known local conversation extension AND non-storage error
 *   routes to "conversation" without taking down peer Conversations in the same Runtime.
 */
export function classifyDurableReport(raw: unknown): ReportRouteDecision {
	if (!raw || typeof raw !== "object") {
		return { scope: "session", error: toError(raw, "Durable runtime report failure") };
	}
	const report = raw as StructuredDurableReport;
	const kind = typeof report.kind === "string" ? report.kind : undefined;
	const error = toError(report.error, kind ? `Durable runtime failure (${kind})` : "Durable runtime failure");

	if (
		!kind ||
		kind === "storage_failed" ||
		kind === "listener_error" ||
		kind === "host_error" ||
		kind === "migration_failed" ||
		kind === "task_outdated"
	) {
		return { scope: "session", error };
	}

	if (looksLikeStorageFailure(error)) {
		return { scope: "session", error };
	}

	if (kind === "task_faulted" || kind === "task_interrupted") {
		const conversationId = validId(report.task?.conversationId);
		const taskId = validId(report.task?.id);
		const taskKind = typeof report.task?.kind === "string" ? report.task.kind : undefined;
		if (conversationId && taskId && taskKind) {
			return { scope: "task_terminal", conversationId, taskId, taskKind, error };
		}
		return { scope: "session", error };
	}

	if (kind === "extension_error") {
		const conversationId = validId(report.conversationId) ?? validId(report.task?.conversationId);
		if (conversationId && isLocalConversationExtension(report.extension)) {
			return { scope: "conversation", conversationId, error };
		}
		return { scope: "session", error };
	}

	if (kind === "task_error") {
		const conversationId = validId(report.task?.conversationId);
		const taskKind = typeof report.task?.kind === "string" ? report.task.kind : undefined;
		if (
			conversationId &&
			(taskKind === "pi.tool" || taskKind === "pi.generation") &&
			isLocalConversationExtension(report.extension)
		) {
			return { scope: "conversation", conversationId, error };
		}
		return { scope: "session", error };
	}

	return { scope: "session", error };
}
