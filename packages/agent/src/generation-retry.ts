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
// Eligibility belongs to the settled generation. HTTP is evidence for a refusal
// or backoff, not a prerequisite for recovering from a stream/transport failure.
export function classifyRetry(
	statuses: readonly number[],
	retryAfter: string | undefined,
	outcome: "error" | "stopped" | "ineligible",
	detail: string,
): Failure {
	const state = (reason: RetryFailure): Failure => {
		const automatic = reason === "interrupted" || reason === "overload" || reason === "rate-limit";
		return {
			reason,
			automatic,
			manual: automatic || reason === "stopped",
			notBefore: retryDelay(retryAfter, Date.now()),
		};
	};
	if (outcome === "ineligible" || statuses.length > 1) return state("unknown");
	if (outcome === "stopped") return state("stopped");
	const status = statuses[0];
	const error = detail.toLowerCase().replace(/[_-]/g, " ");
	if (
		status === 401 ||
		status === 403 ||
		/(?:incorrect|invalid|missing) api key|authentication (?:error|failed)|unauthorized|permission denied/.test(
			error,
		)
	)
		return state("auth");
	const rate = /\b(?:tpm|rpm|rps|tps)\b|(?:requests|tokens) per (?:minute|second)|每分钟|每秒/.test(error);
	if (
		status === 402 ||
		/insufficient (?:quota|funds|credits?|balance)|credits? (?:exhausted|depleted)|billing hard limit|payment required|余额不足|欠费/.test(
			error,
		) ||
		(!rate &&
			/quota (?:exceeded|exhausted|depleted)|exceeded (?:your )?(?:current )?quota|额度(?:不足|耗尽)/.test(
				error,
			))
	)
		return state("quota");
	if (
		status === 413 ||
		/context (?:length|window) exceeded|maximum context length|prompt (?:is )?too long|上下文(?:过长|超限)/.test(
			error,
		)
	)
		return state("context");
	if (status === 429) return state("rate-limit");
	if (
		(status !== undefined && status >= 400 && status < 500 && status !== 408 && status !== 409) ||
		/invalid request|model not found|content policy violation/.test(error)
	)
		return state("rejected");
	return state(status === 503 || status === 529 ? "overload" : "interrupted");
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
