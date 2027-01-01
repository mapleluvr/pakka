import type { ContextFrame, PrimaryAttempt, PrimaryWork, JsonObject } from "./types.ts";

export type Mutable<T> = { -readonly [K in keyof T]: T[K] };
export type WorkRecord = {
	workId: string;
	retry?: import("./generation-retry.ts").RetryHistory;
	first: string;
	leaf: string | null;
	runInputs: string[];
	inputs: PrimaryWork["inputs"][number][];
	toolGroups: PrimaryWork["toolGroups"][number][];
	attempts: Mutable<PrimaryAttempt>[];
	continuations: {
		continuationId: string;
		submissionId: string;
		cut: boolean;
		principal: string;
		revision: string;
		target: number | null;
		cutRoute?: string;
	}[];
	managed: boolean;
	route: string;
	/** Per rejected route: a required cut target, or null when a cut cannot authorize dispatch. */
	holds?: Record<string, number | null>;
	hold?: { route: string; target: number | null }; // earlier single-route records
	setupFailure?: { attemptId: string; timestamp: number };
};
export function primaryHolds(work: WorkRecord): Record<string, number | null> {
	if (work.holds) return work.holds;
	// Old records stored only the last input cap. A later joint refusal can refer
	// to a different route, so retain both constraints until a normal response.
	const holds: Record<string, number | null> = {};
	if (work.hold) holds[work.hold.route] = work.hold.target;
	const last = work.attempts.at(-1);
	if (last?.status === "provider-refusal" || last?.retryOf) {
		if (last.reason !== "input-limit" || work.hold?.route !== work.route) holds[work.route] = null;
	}
	return holds;
}

export function primaryHistory(projection: ContextFrame["projection"], inputs: WorkRecord["inputs"]) {
	const protectedIds = new Set(inputs.map((i) => i.entryId));
	const first = inputs[0]?.entryId;
	const groups: WorkRecord["toolGroups"] = [];
	const pending = new Map<string, string>();
	let current: string | undefined;
	let latest: string | undefined;
	let active = false;
	let complete = true;
	for (const entry of projection) {
		const id = entry.sourceEntryId;
		if (id === first) active = true;
		if (!active) continue;
		for (const m of entry.messages) {
			if (m.role === "assistant") {
				if (pending.size) complete = false;
				current = undefined;
				for (const b of (Array.isArray(m.content) ? m.content : []) as JsonObject[]) {
					if (b.type !== "toolCall") continue;
					if (typeof b.id !== "string" || pending.has(b.id)) {
						complete = false;
						continue;
					}
					current = id;
					latest = id;
					pending.set(b.id, id);
				}
				if (current) groups.push({ entryId: id, resultEntryIds: [], complete: false });
			}
			if (m.role === "toolResult") {
				const call = m.toolCallId;
				const group = groups.at(-1);
				if (!group || typeof call !== "string" || pending.get(call) !== group.entryId) {
					complete = false;
					continue;
				}
				pending.delete(call);
				groups[groups.length - 1] = {
					entryId: group.entryId,
					resultEntryIds: [...group.resultEntryIds, id],
					complete: pending.size === 0,
				};
			}
		}
	}
	for (const group of groups)
		if (group.entryId === latest || !group.complete) {
			protectedIds.add(group.entryId);
			for (const result of group.resultEntryIds) protectedIds.add(result);
		}
	return {
		groups,
		protectedEntryIds: [...protectedIds],
		complete: active && complete && !pending.size && groups.every((g) => g.complete),
	};
}

export const unresolved = (a: PrimaryAttempt) =>
	a.status === "unknown" || a.status === "possible-send" || a.status === "preparing";
