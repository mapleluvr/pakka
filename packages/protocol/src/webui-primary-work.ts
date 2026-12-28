import { identity } from "./index.ts";
import { decodeTarget } from "./extension-rpc.ts";
import { isRecord } from "./extensions.ts";
import type { AgentRef } from "./pocket.ts";

export const PRIMARY_WORK_PAGE_SIZE = 16;
export interface PrimaryWorkCursor {
	readonly workId: string;
	readonly revision: string;
	/** Exclusive, zero-based end offsets in the complete work. */
	readonly beforeAttempt: number;
	readonly beforeGroup: number;
}
export interface PrimaryWorkRead {
	readonly op: "primary-work.read";
	/** Full original input target, even after a binding change. */
	readonly target: AgentRef;
	readonly receiptId: string;
	readonly workId?: string;
	readonly cursor?: PrimaryWorkCursor;
}

const statuses = [
	"preparing",
	"local-refusal",
	"possible-send",
	"response",
	"provider-refusal",
	"unknown",
] as const;
const reasons = [
	"projection",
	"budget",
	"authority",
	"source",
	"capacity",
	"protocol",
	"unavailable",
	"input-limit",
	"joint-limit",
	"inconsistent",
	"transport",
] as const;
const denied = ["unresolved", "queue", "active", "stale", "incomplete", "settled", "unavailable"] as const;
export interface PrimaryWorkAttempt {
	readonly position: number;
	readonly attemptId: string;
	readonly retryOf: string | null;
	readonly status: (typeof statuses)[number];
	readonly reason: (typeof reasons)[number] | null;
	/** Prepared input, output allowance and explicit refusal evidence; not billed usage. */
	readonly inputTokens: number | null;
	readonly outputTokens: number | null;
	readonly providerInputTokens: number | null;
}
export interface PrimaryToolGroup {
	readonly position: number;
	readonly entryId: string;
	readonly resultCount: number;
	readonly complete: boolean;
}
export type PrimaryWorkInspection =
	| { readonly status: "unlinked" | "stale" | "unavailable" }
	| {
			readonly status: "found";
			readonly workId: string;
			readonly revision: string;
			readonly entryId: string;
			readonly unresolved: boolean;
			/** Runtime observation only. No caller authorization or execution capability. */
			readonly eligibility: {
				readonly status: "continue" | "cut" | "denied";
				readonly reason: "local-refusal" | "route-changed" | "input-limit" | (typeof denied)[number];
			};
			readonly attemptCount: number;
			readonly groupCount: number;
			readonly attempts: readonly PrimaryWorkAttempt[];
			readonly toolGroups: readonly PrimaryToolGroup[];
			readonly nextCursor?: PrimaryWorkCursor;
	  };
export interface PrimaryWorkResult {
	readonly kind: "primary-work";
	readonly target: AgentRef;
	readonly actorId: string;
	readonly receiptId: string;
	readonly cursor?: PrimaryWorkCursor;
	readonly inspection: PrimaryWorkInspection;
}

function requireValid(ok: unknown): asserts ok {
	if (!ok) throw Error("Invalid primary work observation");
}
function fields(
	v: unknown,
	required: string[],
	optional: string[] = [],
): asserts v is Record<string, unknown> {
	requireValid(
		isRecord(v) &&
			required.every((k) => Object.hasOwn(v, k)) &&
			Object.keys(v).every((k) => required.includes(k) || optional.includes(k)),
	);
}
const count = (n: unknown): n is number => typeof n === "number" && Number.isSafeInteger(n) && n >= 0;
const member = (v: unknown, options: readonly string[]) => typeof v === "string" && options.includes(v);
function checkCursor(v: unknown): asserts v is PrimaryWorkCursor {
	fields(v, ["workId", "revision", "beforeAttempt", "beforeGroup"]);
	requireValid(
		identity(v.workId) &&
			identity(v.revision) &&
			count(v.beforeAttempt) &&
			count(v.beforeGroup) &&
			(v.beforeAttempt || v.beforeGroup),
	);
}
export function checkPrimaryWorkRead(v: unknown): asserts v is PrimaryWorkRead {
	fields(v, ["op", "target", "receiptId"], ["workId", "cursor"]);
	decodeTarget(v.target);
	requireValid(
		v.op === "primary-work.read" && identity(v.receiptId) && (v.workId === undefined || identity(v.workId)),
	);
	if (v.cursor !== undefined) {
		checkCursor(v.cursor);
		requireValid(v.cursor.workId === v.workId);
	}
}

/** Both tails move together. A shorter sequence stays at zero on older pages. */
export function matchesPrimaryWorkPage(cursor: PrimaryWorkCursor, attempts: number, groups: number) {
	const distance = cursor.beforeAttempt ? attempts - cursor.beforeAttempt : groups - cursor.beforeGroup;
	return (
		distance > 0 &&
		distance % PRIMARY_WORK_PAGE_SIZE === 0 &&
		cursor.beforeAttempt === Math.max(0, attempts - distance) &&
		cursor.beforeGroup === Math.max(0, groups - distance)
	);
}

function checkPage(items: unknown, end: number, check: (item: unknown, position: number) => string) {
	const start = Math.max(0, end - PRIMARY_WORK_PAGE_SIZE);
	requireValid(Array.isArray(items) && items.length === end - start);
	const ids = new Set<string>();
	for (const [i, item] of items.entries()) ids.add(check(item, start + i + 1));
	requireValid(ids.size === items.length);
	return start;
}
function checkAttempt(v: unknown, position: number) {
	fields(v, [
		"position",
		"attemptId",
		"retryOf",
		"status",
		"reason",
		"inputTokens",
		"outputTokens",
		"providerInputTokens",
	]);
	requireValid(
		v.position === position &&
			identity(v.attemptId) &&
			(v.retryOf === null || (identity(v.retryOf) && v.retryOf !== v.attemptId && position > 1)) &&
			member(v.status, statuses) &&
			(v.reason === null || member(v.reason, reasons)) &&
			[v.inputTokens, v.outputTokens, v.providerInputTokens].every((n) => n === null || count(n)),
	);
	return v.attemptId;
}
function checkGroup(v: unknown, position: number) {
	fields(v, ["position", "entryId", "resultCount", "complete"]);
	requireValid(
		v.position === position &&
			identity(v.entryId) &&
			count(v.resultCount) &&
			typeof v.complete === "boolean" &&
			(!v.complete || v.resultCount > 0),
	);
	return v.entryId;
}
export function checkPrimaryWorkResult(v: unknown) {
	fields(v, ["kind", "target", "actorId", "receiptId", "inspection"], ["cursor"]);
	decodeTarget(v.target);
	requireValid(identity(v.actorId) && identity(v.receiptId));
	const { cursor, inspection: p } = v;
	if (cursor !== undefined) checkCursor(cursor);
	requireValid(isRecord(p));
	if (p.status !== "found") {
		fields(p, ["status"]);
		requireValid(
			p.status === "unlinked" || p.status === "unavailable" || (p.status === "stale" && cursor !== undefined),
		);
		return;
	}
	fields(
		p,
		[
			"status",
			"workId",
			"revision",
			"entryId",
			"unresolved",
			"eligibility",
			"attemptCount",
			"groupCount",
			"attempts",
			"toolGroups",
		],
		["nextCursor"],
	);
	requireValid(
		identity(p.workId) &&
			identity(p.revision) &&
			identity(p.entryId) &&
			count(p.attemptCount) &&
			count(p.groupCount),
	);
	const e = p.eligibility;
	fields(e, ["status", "reason"]);
	requireValid(
		p.unresolved === (e.reason === "unresolved") &&
			((e.status === "denied" && member(e.reason, denied)) ||
				(e.status === "continue" && member(e.reason, ["local-refusal", "route-changed"])) ||
				(e.status === "cut" && e.reason === "input-limit")),
	);
	if (cursor)
		requireValid(
			cursor.workId === p.workId &&
				cursor.revision === p.revision &&
				matchesPrimaryWorkPage(cursor, p.attemptCount, p.groupCount),
		);
	let uncertain = false;
	const a = checkPage(p.attempts, cursor?.beforeAttempt ?? p.attemptCount, (item, position) => {
		const id = checkAttempt(item, position);
		if (isRecord(item) && member(item.status, ["unknown", "preparing", "possible-send"])) uncertain = true;
		return id;
	});
	// A partial page may omit the unresolved attempt, but cannot contradict one on the page.
	requireValid((!uncertain || p.unresolved) && (a > 0 || cursor !== undefined || uncertain === p.unresolved));
	const g = checkPage(p.toolGroups, cursor?.beforeGroup ?? p.groupCount, checkGroup);
	if (a || g) {
		checkCursor(p.nextCursor);
		requireValid(
			p.nextCursor.workId === p.workId &&
				p.nextCursor.revision === p.revision &&
				p.nextCursor.beforeAttempt === a &&
				p.nextCursor.beforeGroup === g,
		);
	} else requireValid(p.nextCursor === undefined);
}
