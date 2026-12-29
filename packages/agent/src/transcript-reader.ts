import { setImmediate as yieldTurn } from "node:timers/promises";
import { hash } from "./artifact-journal.ts";
import { PreviewCapacityError, type EntryBytes } from "./entry-preview.ts";
import { readPreviewContent, type IndexedConversationEntry } from "./conversation-preview.ts";
import type {
	ConversationSnapshot,
	ConversationContentReference,
	TranscriptRequest,
	TranscriptResult,
	TranscriptHit,
	TranscriptPosition,
} from "./types.ts";

type Header = IndexedConversationEntry["header"];
type Entry = ConversationSnapshot["entries"][number];
type Source = {
	readonly identity: readonly string[];
	readonly check: () => void;
	readonly scan: (
		direction: "ascending" | "descending",
		inclusive: number | undefined,
		limit: number,
	) => Promise<readonly Header[]>;
	readonly header: (id: number) => Promise<Header | undefined>;
	readonly load: (header: Header) => Promise<IndexedConversationEntry>;
	readonly read: (header: Header) => EntryBytes;
};
const maxRecord = 8 * 1024 * 1024;
const bytesPerPage = 4 * 1024 * 1024;
const fold = (text: string) => text.replace(/[A-Z]/g, (c) => c.toLowerCase());
const id = (s: string) => typeof s === "string" && /^[1-9]\d*$/.test(s) && Number.isSafeInteger(Number(s));

/** JSON string spans omit the quotes. Count original escapes, including escaped surrogate pairs. */
function sourceOffset(raw: string, units: number) {
	let i = 0;
	for (let n = 0; n < units; n++) {
		if (raw[i] === "\\") i += raw[i + 1] === "u" ? 6 : 2;
		else i++;
	}
	return Buffer.byteLength(raw.slice(0, i));
}

type Field = Pick<TranscriptHit, "field" | "messageIndex" | "partIndex" | "callId" | "content"> & {
	value: string;
};
function* fields(entry: Entry): Generator<Field> {
	if (entry.display)
		yield {
			field: "display",
			value: entry.display.text,
			...(entry.display.contentReference ? { content: entry.display.contentReference } : {}),
		};
	for (const [messageIndex, m] of entry.messages.entries()) {
		const meta = { messageIndex, ...(m.toolCallId ? { callId: m.toolCallId } : {}) };
		if (m.toolName) yield { ...meta, field: "toolName", value: m.toolName };
		if (m.toolCallId) yield { ...meta, field: "toolCallId", value: m.toolCallId };
		if (m.stopReason) yield { ...meta, field: "stopReason", value: m.stopReason };
		if (m.errorMessage)
			yield {
				...meta,
				field: "error",
				value: m.errorMessage,
				...(m.errorReference ? { content: m.errorReference } : {}),
			};
		if (typeof m.content === "string")
			yield {
				...meta,
				field: "text",
				value: m.content,
				...(m.contentReference ? { content: m.contentReference } : {}),
			};
		else
			for (const [partIndex, p] of m.content.entries()) {
				const at = { ...meta, partIndex };
				if (p.type === "toolCall" && typeof p.id === "string" && typeof p.name === "string") {
					const call = { ...at, callId: p.id };
					yield { ...call, field: "toolName", value: p.name };
					yield { ...call, field: "toolCallId", value: p.id };
					if (p.contentReference)
						yield { ...call, field: "arguments", value: "", content: p.contentReference };
				} else if (p.type === "text" || p.type === "thinking") {
					const value = p.type === "text" ? p.text : p.thinking;
					if (typeof value === "string")
						yield {
							...at,
							field: p.type,
							value,
							...(p.contentReference ? { content: p.contentReference } : {}),
						};
				}
			}
	}
}

// Read only spans admitted by the transcript projection. No native data/configuration paths.
async function match(
	item: IndexedConversationEntry,
	field: Field,
	needle: string,
	source: Source,
): Promise<TranscriptHit | undefined> {
	const { value, ...location } = field;
	const ref: ConversationContentReference | undefined = field.content;
	const span = ref ? item.contents.get(ref.id)?.span : undefined;
	if (ref && !span) throw Error("Missing authorized content");
	function found(text: string, at: number, offset: number): TranscriptHit {
		let from = Math.max(0, at - 64),
			to = Math.min(text.length, at + needle.length + 64);
		if (from && /[\uDC00-\uDFFF]/.test(text[from]!)) from--;
		if (to < text.length && /[\uDC00-\uDFFF]/.test(text[to]!)) to++;
		return {
			...location,
			entryId: item.entry.id,
			timestamp: field.messageIndex === undefined ? null : (item.times[field.messageIndex] ?? null),
			snippet: text.slice(from, to),
			start: at - from,
			end: at - from + needle.length,
			offset,
		};
	}
	if (!span || !ref) {
		const at = fold(value).indexOf(needle);
		return at < 0 ? undefined : found(value, at, Buffer.byteLength(value.slice(0, at)));
	}
	if (ref.previewComplete && span.encoding === "json-string" && !fold(value).includes(needle)) return;
	// Carry a short decoded suffix across archive chunks. Keep its original byte start:
	// measuring the re-encoded display text would lose the width of JSON escapes.
	const read = source.read(item.header);
	let suffix = "",
		suffixOffset = 0,
		previous = "";
	for (let cursor = 0; cursor < ref.byteLength; ) {
		source.check();
		const chunks: Uint8Array[] = [];
		const page = await readPreviewContent(
			item,
			ref,
			{ offset: cursor, length: 65536 },
			async (offset, length) => {
				const data = await read(offset, length);
				chunks.push(data);
				return data;
			},
		);
		if (page.nextOffset <= cursor) throw Error("Transcript range stalled");
		const encoded =
			span.encoding === "json-string"
				? Buffer.concat(chunks, page.nextOffset - cursor).toString("utf8")
				: undefined;
		const bytesBefore = (units: number) =>
			encoded === undefined ? Buffer.byteLength(page.text.slice(0, units)) : sourceOffset(encoded, units);
		const text = suffix + page.text;
		const at = fold(text).indexOf(needle);
		if (at >= 0) {
			// A crossing hit starts in the short suffix. Its encoded suffix retains the exact original escapes.
			if (at < suffix.length)
				return found(
					text,
					at,
					suffixOffset +
						(span.encoding === "json-string"
							? sourceOffset(previous, at)
							: Buffer.byteLength(suffix.slice(0, at))),
				);
			return found(text, at, cursor + bytesBefore(at - suffix.length));
		}
		if (page.complete) break;
		let start = Math.max(0, page.text.length - needle.length - 64);
		if (start && /[\uDC00-\uDFFF]/.test(page.text[start]!)) start--;
		suffix = page.text.slice(start);
		const distance = bytesBefore(start);
		suffixOffset = cursor + distance;
		previous = encoded === undefined ? suffix : Buffer.from(encoded).subarray(distance).toString("utf8");
		cursor = page.nextOffset;
		await yieldTurn();
	}
}

async function load(source: Source, h: Header) {
	source.check();
	if (h.byteLength > maxRecord) return;
	try {
		return await source.load(h);
	} catch (e) {
		if (!(e instanceof PreviewCapacityError)) throw e;
		return;
	}
}

type Search = Extract<TranscriptRequest, { kind: "search" }>;
async function search(
	source: Source,
	query: Search,
	version: string,
	limit: number,
): Promise<TranscriptResult> {
	const hits: TranscriptHit[] = [];
	let scanned = 0,
		gaps = 0,
		budget = bytesPerPage;
	const page = (next?: TranscriptPosition): TranscriptResult => ({
		kind: "search",
		version,
		hits,
		gaps,
		scanned,
		coverage: next || gaps ? "partial" : "complete",
		...(next ? { next } : {}),
	});
	const needle = fold(query.query);
	const position = query.position;
	const headers = await source.scan("descending", position ? Number(position.entryId) : undefined, 129);
	for (const [at, h] of headers.entries()) {
		const entryId = String(h.id);
		const start = at === 0 && position?.entryId === entryId ? position.field : 0;
		if (at === 128 || hits.length >= limit || (at > 0 && h.byteLength <= maxRecord && h.byteLength > budget))
			return page({ entryId, field: start });
		if (at % 8 === 0) await yieldTurn();
		if (!start) scanned++;
		if (h.byteLength <= maxRecord) budget -= h.byteLength;
		const indexed = await load(source, h);
		if (!indexed) {
			gaps++;
			continue;
		}
		let field = 0;
		for (const value of fields(indexed.entry)) {
			if (field < start) {
				field++;
				continue;
			}
			if (hits.length >= limit) return page({ entryId, field });
			source.check();
			const hit = await match(indexed, value, needle, source);
			if (hit) hits.push(hit);
			field++;
		}
	}
	return page();
}

type Window = Extract<TranscriptRequest, { kind: "window" }>;
async function windowPage(
	source: Source,
	query: Window,
	version: string,
	limit: number,
): Promise<TranscriptResult> {
	const direction = query.direction ?? "around",
		anchor = query.anchor ? await source.header(Number(query.anchor)) : undefined;
	if (query.anchor && !anchor)
		return {
			kind: "window",
			version,
			status: "missing",
			entries: [],
			times: [],
			older: false,
			newer: false,
			gaps: 0,
		};
	source.check();
	const left =
		direction === "newer" || anchor?.id === 1
			? []
			: await source.scan("descending", anchor ? Number(anchor.id) - 1 : undefined, limit + 1);
	const right =
		direction === "older" || !anchor || Number(anchor.id) === Number.MAX_SAFE_INTEGER
			? []
			: await source.scan("ascending", Number(anchor.id) + 1, limit + 1);
	const center = direction === "around" ? anchor : undefined;
	const entries: Entry[] = [],
		times: (number | null)[] = [];
	let bytes = 0,
		work = 0,
		gaps = 0,
		lo = 0,
		hi = 0;
	while (entries.length < limit) {
		const middle = center && !entries.length;
		const prev = !middle && lo < left.length && (hi >= right.length || lo <= hi);
		const row = middle ? center : prev ? left[lo] : right[hi];
		if (!row) break;
		if (entries.length && row.byteLength <= maxRecord && work + row.byteLength > bytesPerPage) break;
		if (entries.length % 8 === 0) await yieldTurn();
		const data = await load(source, row);
		if (row.byteLength <= maxRecord) work += row.byteLength;
		const entry = data?.entry;
		const size = entry ? Buffer.byteLength(JSON.stringify(entry)) : 0;
		const gap =
			!entry ||
			size > 224 * 1024 ||
			entry.messages.length > 256 ||
			entry.messages.some((m) => Array.isArray(m.content) && m.content.length > 256);
		if (bytes + (gap ? 200 : size) > 224 * 1024) break;
		const item = gap
			? {
					id: String(row.id),
					kind: "pakka.preview-truncated",
					conversationId: source.identity[1]!,
					messages: [],
				}
			: entry;
		if (gap) gaps++;
		bytes += gap ? 200 : size;
		const timestamp = data?.times.find((t) => t !== null) ?? null;
		if (prev) {
			lo++;
			entries.unshift(item);
			times.unshift(timestamp);
		} else {
			if (!middle) hi++;
			entries.push(item);
			times.push(timestamp);
		}
	}
	return {
		kind: "window",
		version,
		status: "ok",
		entries,
		times,
		gaps,
		older: lo < left.length || (direction === "newer" && !!anchor),
		newer: hi < right.length || (direction === "older" && !!anchor),
	};
}

export async function readTranscriptPage(source: Source, q: TranscriptRequest): Promise<TranscriptResult> {
	source.check();
	const limit = q.limit ?? (q.kind === "search" ? 16 : 32);
	if (
		!Number.isInteger(limit) ||
		limit < 1 ||
		limit > (q.kind === "search" ? 32 : 64) ||
		(q.kind === "window"
			? (q.anchor !== undefined && !id(q.anchor)) ||
				(q.direction !== undefined && (!q.anchor || !["older", "newer", "around"].includes(q.direction)))
			: q.kind !== "search" ||
				typeof q.query !== "string" ||
				!q.query.trim() ||
				q.query.length > 128 ||
				/[\uD800-\uDFFF]/u.test(q.query) ||
				(q.position !== undefined &&
					(!id(q.position.entryId) ||
						!Number.isSafeInteger(q.position.field) ||
						q.position.field < 0 ||
						!q.version)))
	)
		throw Error("Invalid transcript page");
	const mark = async () => {
		source.check();
		const newest = (await source.scan("descending", undefined, 1))[0];
		source.check();
		return hash([...source.identity, String(newest?.id ?? 0), String(newest?.commitSeq ?? 0)]);
	};
	const changed = (version: string): TranscriptResult =>
		q.kind === "window"
			? {
					kind: "window",
					version,
					status: "changed",
					entries: [],
					times: [],
					older: false,
					newer: false,
					gaps: 0,
				}
			: { kind: "search", version, coverage: "changed", hits: [], scanned: 0, gaps: 0 };
	const version = await mark();
	if (q.version !== undefined && q.version !== version) return changed(version);
	const result = await (q.kind === "window"
		? windowPage(source, q, version, limit)
		: search(source, q, version, limit));
	const after = await mark();
	return version === after ? result : changed(after);
}
