import { identity } from "./index.ts";
import { decodeTarget } from "./extension-rpc.ts";
import { isRecord } from "./extensions.ts";
import type { AgentRef } from "./pocket.ts";

export type GenerationRetryPolicy = {
	readonly mode: "off" | "exponential" | "fixed";
	readonly exponentialAttempts: number;
	readonly fixedAttempts: number;
	readonly fixedSeconds: number;
};
export type GenerationRetryScope =
	| { readonly kind: "personal" }
	| { readonly kind: "conversation"; readonly target: AgentRef };
export type GenerationRetryChange =
	| {
			readonly kind: "policy";
			readonly scope: GenerationRetryScope;
			readonly revision: string;
			readonly policy: GenerationRetryPolicy;
			readonly requestId: string;
	  }
	| {
			readonly kind: "action";
			readonly target: AgentRef;
			readonly workId: string;
			readonly generationId: string;
			readonly revision: string;
			readonly action: "now" | "stop";
			readonly requestId: string;
	  };
export type GenerationRetryCommand =
	| { readonly op: "generation-retry.settings"; readonly scope: GenerationRetryScope }
	| { readonly op: "generation-retry.read"; readonly target: AgentRef; readonly entryIds?: readonly string[] }
	| {
			readonly op: "generation-retry.write" | "generation-retry.lookup";
			readonly change: GenerationRetryChange;
	  };
export type GenerationRetrySettings = {
	readonly kind: "generation-retry-settings";
	readonly scope: GenerationRetryScope;
	readonly revision: string;
	readonly policy: GenerationRetryPolicy;
	readonly source: "default" | "personal" | "conversation";
	readonly writable: boolean;
	readonly maxAttempts: number;
	readonly maxFixedSeconds: number;
};
export type GenerationRetryReason =
	| "overload"
	| "rate-limit"
	| "quota"
	| "context"
	| "auth"
	| "rejected"
	| "interrupted"
	| "stopped"
	| "unknown"
	| "unavailable";
export type GenerationRetryAttempt = {
	readonly attemptId: string;
	readonly trigger: "initial" | "automatic" | "manual";
	readonly entryId: string | null;
	readonly state: "started" | "failed" | "unknown" | "done";
	readonly reason: GenerationRetryReason | null;
};
export type GenerationRetryItem = {
	readonly workId: string;
	readonly generationId: string;
	readonly revision: string;
	readonly inputEntryId: string;
	readonly receiptId: string | null; // 原主输入条目及本人回执（其他主体 null）
	readonly state: "waiting" | "running" | "stopped" | "failed" | "exhausted" | "unknown" | "done";
	readonly reason: GenerationRetryReason | null;
	readonly retries: number;
	readonly automatic: number;
	readonly limit: number;
	readonly dueAt: number | null;
	/** Recheck manual eligibility at this host time. It never schedules a dispatch. */
	readonly manualAt?: number;
	readonly actions: readonly ("now" | "stop")[];
	readonly attempts: readonly GenerationRetryAttempt[];
	readonly truncated: boolean;
};
export type GenerationRetryPage = {
	readonly kind: "generation-retry";
	readonly target: AgentRef;
	readonly now: number;
	readonly current: GenerationRetryItem | null;
	readonly items: readonly GenerationRetryItem[];
	readonly truncated: boolean;
};
export type GenerationRetryReceipt = {
	readonly kind: "generation-retry-receipt";
	readonly change: GenerationRetryChange;
	readonly status: "accepted" | "rejected" | "unknown";
};

export interface GenerationRetryResults {
	"generation-retry.settings": GenerationRetrySettings;
	"generation-retry.read": GenerationRetryPage;
	"generation-retry.write": GenerationRetryReceipt;
	"generation-retry.lookup": GenerationRetryReceipt;
}
function valid(v: unknown): asserts v {
	if (!v) throw Error("Invalid generation retry evidence");
}
function fields(
	v: unknown,
	required: string[],
	optional: string[] = [],
): asserts v is Record<string, unknown> {
	valid(
		isRecord(v) &&
			required.every((k) => Object.hasOwn(v, k)) &&
			Object.keys(v).every((k) => required.includes(k) || optional.includes(k)),
	);
}
const choices = (x: unknown, ...options: string[]) => typeof x === "string" && options.includes(x);
const n = (x: unknown, max = Number.MAX_SAFE_INTEGER): x is number =>
	typeof x === "number" && Number.isSafeInteger(x) && x >= 0 && x <= max;
function scope(v: unknown): asserts v is GenerationRetryScope {
	if (isRecord(v) && v.kind === "personal") {
		fields(v, ["kind"]);
		return;
	}
	fields(v, ["kind", "target"]);
	valid(v.kind === "conversation");
	decodeTarget(v.target);
}
function policy(v: unknown): asserts v is GenerationRetryPolicy {
	fields(v, ["mode", "fixedSeconds", "fixedAttempts", "exponentialAttempts"]);
	valid(
		choices(v.mode, "off", "exponential", "fixed") &&
			n(v.fixedSeconds, 600) &&
			v.fixedSeconds > 0 &&
			n(v.fixedAttempts, 20) &&
			n(v.exponentialAttempts, 20),
	);
}
export function checkGenerationRetryChange(v: unknown): asserts v is GenerationRetryChange {
	if (isRecord(v) && v.kind === "policy") {
		fields(v, ["kind", "scope", "revision", "policy", "requestId"]);
		scope(v.scope);
		policy(v.policy);
	} else {
		fields(v, ["kind", "action", "workId", "generationId", "revision", "requestId", "target"]);
		decodeTarget(v.target);
		valid(
			v.kind === "action" &&
				choices(v.action, "now", "stop") &&
				identity(v.workId) &&
				identity(v.generationId),
		);
	}
	valid(identity(v.revision) && identity(v.requestId));
}
export function checkGenerationRetryCommand(v: unknown): asserts v is GenerationRetryCommand {
	valid(isRecord(v));
	switch (v.op) {
		case "generation-retry.settings":
			fields(v, ["op", "scope"]);
			scope(v.scope);
			return;
		case "generation-retry.read":
			fields(v, ["op", "target"], ["entryIds"]);
			decodeTarget(v.target);
			if (v.entryIds !== undefined)
				valid(
					Array.isArray(v.entryIds) &&
						v.entryIds.length > 0 &&
						v.entryIds.length <= 64 &&
						v.entryIds.every((x) => identity(x)) &&
						new Set(v.entryIds).size === v.entryIds.length,
				);
			return;
		case "generation-retry.write":
		case "generation-retry.lookup":
			fields(v, ["op", "change"]);
			checkGenerationRetryChange(v.change);
			return;
		default:
			throw Error("Invalid retry operation");
	}
}
const reason = (r: unknown) =>
	r === null ||
	choices(
		r,
		"overload",
		"rate-limit",
		"quota",
		"context",
		"auth",
		"rejected",
		"interrupted",
		"stopped",
		"unknown",
		"unavailable",
	);
function item(v: unknown): asserts v is GenerationRetryItem {
	fields(
		v,
		[
			"workId",
			"generationId",
			"revision",
			"inputEntryId",
			"receiptId",
			"state",
			"reason",
			"retries",
			"automatic",
			"limit",
			"dueAt",
			"actions",
			"attempts",
			"truncated",
		],
		["manualAt"],
	);
	valid(
		identity(v.workId) &&
			identity(v.generationId) &&
			identity(v.revision) &&
			identity(v.inputEntryId) &&
			(v.receiptId === null || identity(v.receiptId)) &&
			choices(v.state, "waiting", "running", "stopped", "failed", "exhausted", "unknown", "done") &&
			reason(v.reason) &&
			n(v.retries) &&
			n(v.automatic, v.retries) &&
			n(v.limit, 20) &&
			v.automatic <= v.limit &&
			(v.state === "waiting" ? n(v.dueAt) : v.dueAt === null) &&
			typeof v.truncated === "boolean",
	);
	valid(
		Array.isArray(v.actions) &&
			v.actions.every((x) => x === "now" || (x === "stop" && v.state === "waiting")) &&
			new Set(v.actions).size === v.actions.length &&
			(v.manualAt === undefined ||
				(n(v.manualAt) &&
					!v.actions.includes("now") &&
					!choices(v.state, "done", "running", "unknown") &&
					(v.dueAt === null || n(v.manualAt, Number(v.dueAt))))) &&
			(!choices(v.state, "done", "running", "unknown") || !v.actions.length),
	);
	valid(Array.isArray(v.attempts) && v.attempts.length >= 1 && v.attempts.length <= 32);
	const ids = new Set<string>();
	let automatic = 0,
		retries = 0;
	for (const [i, a] of v.attempts.entries()) {
		fields(a, ["attemptId", "trigger", "entryId", "state", "reason"]);
		valid(
			identity(a.attemptId) &&
				!ids.has(a.attemptId) &&
				choices(a.trigger, "initial", "automatic", "manual") &&
				(a.entryId === null || identity(a.entryId)) &&
				choices(a.state, "started", "failed", "unknown", "done") &&
				reason(a.reason),
		);
		ids.add(a.attemptId);
		valid((a.trigger === "initial") === (i === 0 && !v.truncated));
		if (a.trigger === "automatic") automatic++;
		if (a.trigger !== "initial") retries++;
	}
	valid(
		v.truncated
			? retries <= v.retries && automatic <= v.automatic
			: v.retries === retries && v.automatic === automatic,
	);
}
export function checkGenerationRetryResult(
	v: unknown,
): asserts v is GenerationRetryResults[keyof GenerationRetryResults] {
	valid(isRecord(v));
	switch (v.kind) {
		case "generation-retry-settings":
			fields(v, [
				"kind",
				"scope",
				"revision",
				"policy",
				"source",
				"writable",
				"maxAttempts",
				"maxFixedSeconds",
			]);
			scope(v.scope);
			policy(v.policy);
			valid(
				identity(v.revision) &&
					choices(v.source, "default", "personal", "conversation") &&
					typeof v.writable === "boolean" &&
					n(v.maxAttempts, 20) &&
					n(v.maxFixedSeconds, 600) &&
					v.maxFixedSeconds > 0 &&
					v.policy.fixedSeconds <= v.maxFixedSeconds &&
					v.policy.exponentialAttempts <= v.maxAttempts &&
					v.policy.fixedAttempts <= v.maxAttempts,
			);
			return;
		case "generation-retry-receipt":
			fields(v, ["kind", "change", "status"]);
			checkGenerationRetryChange(v.change);
			valid(choices(v.status, "accepted", "rejected", "unknown"));
			return;
		case "generation-retry": {
			fields(v, ["kind", "target", "now", "current", "items", "truncated"]);
			decodeTarget(v.target);
			valid(n(v.now) && typeof v.truncated === "boolean" && Array.isArray(v.items) && v.items.length <= 64);
			if (v.current !== null) item(v.current);
			const ids = new Set();
			for (const row of v.items) {
				item(row);
				valid(!ids.has(row.generationId));
				ids.add(row.generationId);
			}
			return;
		}
		default:
			throw Error("Invalid retry result");
	}
}
