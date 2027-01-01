import type { ConversationRef, PrimaryAttempt } from "./types.ts";
import type { WorkRecord } from "./primary-work.ts";

export type RetryPolicy = {
	mode: "off" | "fixed" | "exponential";
	fixedSeconds: number;
	exponentialAttempts: number;
	fixedAttempts: number;
};
export type RetryFailure =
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
export type RetryTrigger = "manual" | "automatic" | "initial";
export interface RetryEvent {
	attemptId: string;
	trigger: RetryTrigger;
	entryId: string | null;
	state: "started" | "failed" | "unknown" | "done";
	reason: RetryFailure | null;
}
export interface RetryTarget {
	workId: string;
	generationId: string;
	revision: string;
	inputEntryId: string;
	receiptId: string | null;
	state: "waiting" | "running" | "stopped" | "failed" | "exhausted" | "unknown" | "done";
	reason: RetryFailure | null;
	retries: number;
	automatic: number;
	limit: number;
	dueAt: number | null;
	manualAt?: number;
	actions: ("now" | "stop")[];
	attempts: RetryEvent[];
	truncated: boolean;
}
export type RetryCommand =
	| {
			kind: "policy";
			scope: { kind: "personal" } | { kind: "conversation"; target: ConversationRef };
			requestId: string;
			revision: string;
			policy: RetryPolicy;
	  }
	| {
			kind: "action";
			target: ConversationRef;
			requestId: string;
			revision: string;
			generationId: string;
			workId: string;
			action: "stop" | "now";
	  };
export type RetryCheck = (principal: string, target: ConversationRef) => void;
export interface RetryPort {
	attach(check: RetryCheck): void;
	settings(
		principal: string,
		target: ConversationRef | null,
		check: () => void,
	): Promise<{ source: "personal" | "conversation" | "default"; policy: RetryPolicy; revision: string }>;
	read(
		principal: string,
		target: ConversationRef,
		entryIds: readonly string[],
		check: () => void,
	): Promise<{ now: number; current: RetryTarget | null; items: RetryTarget[]; truncated: boolean }>;
	decide(
		principal: string,
		input: RetryCommand,
		lookup: boolean,
		check: () => void,
	): Promise<"accepted" | "rejected" | "unknown">;
}
export const retryDefault: RetryPolicy = Object.freeze({
	mode: "off",
	fixedSeconds: 5,
	fixedAttempts: 20,
	exponentialAttempts: 3,
});
export const validPolicy = (value: RetryPolicy) => {
	const n = (v: number, max: number) => Number.isSafeInteger(v) && v >= 0 && v <= max;
	return (
		value &&
		Object.keys(value).sort().join(",") === "exponentialAttempts,fixedAttempts,fixedSeconds,mode" &&
		["off", "fixed", "exponential"].includes(value.mode) &&
		n(value.fixedSeconds, 600) &&
		value.fixedSeconds > 0 &&
		n(value.fixedAttempts, 20) &&
		n(value.exponentialAttempts, 20)
	);
};
export const retriesAllowed = (p: RetryPolicy) =>
	p.mode === "off" ? 0 : p.mode === "fixed" ? p.fixedAttempts : p.exponentialAttempts;
type Failure = { reason: RetryFailure; automatic: boolean; manual: boolean; notBefore: number | null };
export interface RetryStep extends Failure {
	attemptId: string;
	taskId: string;
	anchor: string;
	trigger: RetryTrigger;
	state: "started" | "failed" | "unknown" | "done";
}
export interface RetryChain {
	generationId: string;
	route: string;
	policy: RetryPolicy;
	steps: RetryStep[];
	due: number | null;
	stopped: boolean;
	pending?: { id: string; trigger: "manual" | "automatic" };
}
export interface RetryHistory {
	principal: string;
	target: ConversationRef;
	chains: RetryChain[];
}
export function retryDelay(value: string | undefined, now: number): number | null {
	if (!value) return null;
	const raw = value.trim();
	const at = /^\d+$/.test(raw) ? now + 1000 * Number(raw) : Date.parse(raw);
	return Number.isNaN(at) ? null : !Number.isSafeInteger(at) ? Number.MAX_SAFE_INTEGER : Math.max(now, at);
}
// Positive transient evidence must be a single HTTP refusal. Text only narrows it.
export function classifyRetry(
	statuses: readonly number[],
	retryAfter: string | undefined,
	empty: boolean,
	detail: string,
	interrupted: boolean,
	stopped: boolean,
): Failure {
	const state = (reason: RetryFailure, automatic = false, manual = false): Failure => ({
		reason,
		automatic,
		manual,
		notBefore: retryDelay(retryAfter, Date.now()),
	});
	if (stopped) return state("stopped", false, true);
	if (statuses.length !== 1) return state("unknown");
	const status = statuses[0]!;
	if (status === 200 && interrupted) return state("interrupted", false, true);
	if (!empty) return state("unknown");
	if (status === 401 || status === 403) return state("auth");
	if (
		status === 402 ||
		/insufficient[_ ]quota|credit|balance|billing|payment|spending|budget|funds|余额|账单|欠费/i.test(detail)
	)
		return state("quota");
	if (
		/quota|额度/i.test(detail) &&
		!(
			status === 429 &&
			/\b(?:tpm|rpm|rps|tps)\b|(?:requests|tokens)[ _-]+per[ _-]+(?:minute|second)|每分钟|每秒/i.test(detail)
		)
	)
		return state("quota");
	if (status === 429) return state("rate-limit", true, true);
	// A gateway may have forwarded the request: manual only, no claim about billing.
	if ([500, 502, 504].includes(status)) return state("interrupted", false, true);
	if (status === 503 || status === 529) return state("overload", true, true);
	if (status === 400 || status === 413 || status === 422)
		return state(/context|token/i.test(detail) ? "context" : "rejected");
	return state("unknown");
}
export function settleChain(chain: RetryChain, event: RetryStep) {
	const spent = chain.steps.filter((s) => s.trigger === "automatic").length;
	const { policy } = chain;
	chain.due = null;
	if (!event.automatic || chain.stopped || spent >= retriesAllowed(policy)) return;
	const seconds = policy.mode === "fixed" ? policy.fixedSeconds : Math.min(60, 2 ** (spent + 1));
	chain.due = Math.max(Date.now() + seconds * 1000, event.notBefore ?? 0);
}
// Previous attempts retain their original outcome. Only an explicit, persisted continuation
// of this exact generation can supersede an otherwise-unresolved failure.
export function unresolvedForDispatch(work: WorkRecord, attempt: PrimaryAttempt) {
	if (attempt.status !== "unknown")
		return attempt.status === "possible-send" || attempt.status === "preparing";
	return !work.retry?.chains.some((c) =>
		c.steps.some(
			(s, i) =>
				s.attemptId === attempt.attemptId &&
				s.manual &&
				s.state === "failed" &&
				(i < c.steps.length - 1 || !!c.pending),
		),
	);
}
