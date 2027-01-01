import { randomUUID } from "node:crypto";
import type { AssistantTextRequest, AssistantTextResult } from "./types.ts";

type Part = { readonly type: string; readonly text?: string };
type Parts = readonly Part[];
type Live = { readonly task: number; readonly turn: number; readonly attempt: number; readonly parts: Parts };
const maxUnits = 1024 * 1024;
const absent = { status: "absent" } as const;
const high = (n: number) => n >= 0xd800 && n <= 0xdbff;
const low = (n: number) => n >= 0xdc00 && n <= 0xdfff;

function nextText(parts: Parts, from: number) {
	for (let i = from; i < parts.length; i++) if (parts[i]?.type === "text") return i;
	return undefined;
}

/** Conversation-local bridge. Native task identity and the generation boundary establish
 * provenance. Comparing text can only invalidate a binding, never create one. */
export class AssistantTextFeed {
	#live?: Live;
	#sourceId?: string;
	#ending?: { task: number; id: string; parts: Parts };
	#stored = new Map<string, string>();

	reset() {
		this.#live = undefined;
		this.#sourceId = undefined;
		this.#ending = undefined;
		this.#stored.clear();
	}

	advance(live: Live | undefined) {
		const previous = this.#live;
		// Durable publishes stored commits as a microtask before resolving application waits.
		// Keep an ending observation private to this publication, never across another turn.
		this.#ending = undefined;
		if (previous && this.#sourceId && !live) {
			const ending = { task: previous.task, id: this.#sourceId, parts: previous.parts };
			this.#ending = ending;
			queueMicrotask(() => {
				if (this.#ending === ending) this.#ending = undefined;
			});
		}
		if (!live || live.parts.length > 256) {
			this.#sourceId = undefined;
			this.#live = undefined;
			return;
		}
		// Retain only the bounded text projection, not invocation arguments or images.
		const parts: Part[] = [];
		let units = 0;
		for (const p of live.parts) {
			if (p.type !== "text") {
				parts.push({ type: p.type });
				continue;
			}
			if (typeof p.text !== "string" || (units += p.text.length) > maxUnits) {
				this.#sourceId = undefined;
				this.#live = undefined;
				return;
			}
			parts.push({ type: "text", text: p.text });
		}
		if (
			this.#sourceId &&
			(!previous ||
				previous.task !== live.task ||
				previous.turn !== live.turn ||
				previous.attempt !== live.attempt ||
				!this.#continues(parts, previous.parts))
		)
			this.#sourceId = undefined;
		this.#live = { ...live, parts };
	}

	#continues(next: Parts, previous: Parts) {
		if (!previous || next.length < previous.length || next.length > 256) return false;
		if (previous === next) return true;
		return previous.every((p, i) => {
			const value = next[i];
			if (!value || p.type !== value.type) return false;
			if (p.type !== "text") return true;
			if (typeof p.text !== "string" || typeof value.text !== "string") return false;
			return i === previous.length - 1 ? value.text.startsWith(p.text) : value.text === p.text;
		});
	}

	/** Only a native entry by the observed task can confirm the original live source. */
	commit(task: number | undefined, entryId: string, parts: Parts | undefined) {
		const ending = this.#ending;
		if (!ending || task !== ending.task) return;
		const source = ending;
		this.#ending = undefined;
		if (parts && this.#continues(parts, source.parts)) {
			if (this.#stored.size >= 32) this.#stored.delete(this.#stored.keys().next().value!);
			this.#stored.set(source.id, entryId);
		}
	}

	read({ sourceId, partIndex, offset = 0 }: AssistantTextRequest): AssistantTextResult {
		if (
			(sourceId === undefined && (partIndex !== undefined || offset !== 0)) ||
			(partIndex !== undefined && (!Number.isSafeInteger(partIndex) || partIndex < 0 || partIndex >= 256)) ||
			!Number.isSafeInteger(offset) ||
			offset < 0 ||
			offset > maxUnits ||
			(offset !== 0 && partIndex === undefined)
		)
			return absent;
		if (sourceId !== undefined) {
			const entryId = this.#stored.get(sourceId);
			if (entryId !== undefined) return { status: "stored", sourceId, entryId, messageIndex: 0 };
			if (sourceId !== this.#sourceId) return absent;
		}
		const parts = this.#live?.parts;
		if (!parts) return absent;
		const index = partIndex ?? nextText(parts, 0);
		if (index === undefined || parts[index]?.type !== "text") return absent;
		const body = parts[index]!.text!;
		if (offset > body.length || low(body.charCodeAt(offset))) return absent;
		let nextOffset = Math.min(offset + 16384, body.length);
		if (high(body.charCodeAt(nextOffset - 1))) nextOffset--;
		if (nextOffset < offset) return absent;
		const text = body.slice(offset, nextOffset);
		if (/[\uD800-\uDFFF]/u.test(text)) return absent;
		const nextPartIndex = nextText(parts, index + 1);
		const id = (this.#sourceId ??= randomUUID());
		return {
			status: "live",
			sourceId: id,
			partIndex: index,
			offset,
			text,
			nextOffset,
			more:
				nextOffset < body.length && !(nextOffset === body.length - 1 && high(body.charCodeAt(nextOffset))),
			...(nextPartIndex === undefined ? {} : { nextPartIndex }),
		};
	}
}
