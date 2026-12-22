import type { ContextFrame, PrimaryAttempt, PrimaryWork, JsonObject } from "./types.ts";

export type Mutable<T> = { -readonly [K in keyof T]: T[K] };
export type WorkRecord = {
	workId: string;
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
	}[];
	managed: boolean;
	route: string;
	hold?: { route: string; target: number | null };
};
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
