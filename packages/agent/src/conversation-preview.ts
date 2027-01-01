import { modelCallMetadata } from "./model-call-metadata.ts";
import { isDeepStrictEqual } from "node:util";
import type { EntryHeader } from "@earendil-works/pi-durable";
import { hash } from "./artifact-journal.ts";
import {
	decodeEntryStringRange,
	type EntryBytes,
	type EntryJsonIndex,
	type EntryContentSpan,
} from "./entry-preview.ts";
import type {
	ConversationContentReference,
	ConversationContentRange,
	ConversationContentChunk,
	ConversationRef,
	ConversationSnapshot,
	JsonObject,
	JsonValue,
	TranscriptMessage,
} from "./types.ts";

export type PreviewContent = {
	readonly reference: ConversationContentReference;
	readonly span: EntryContentSpan;
};
export type IndexedConversationEntry = {
	readonly header: EntryHeader;
	readonly entry: ConversationSnapshot["entries"][number];
	readonly contents: ReadonlyMap<string, PreviewContent>;
	readonly times: readonly (number | null)[];
};
const object = (value: unknown): value is JsonObject =>
	value !== null && typeof value === "object" && !Array.isArray(value);
const text = (value: unknown): value is string => typeof value === "string";

type SavedRows = Pick<ConversationSnapshot, "entries" | "entriesTruncated" | "olderBeforeId">;

/** One bounded, actor-neutral projection per managed archive. The byte cost of
 * the changing live envelope may shrink or widen the visible suffix. Reuse is
 * exact only between the cost of this page and that of its next omitted row. */
export class SavedPreview {
	#epoch = 0;
	#slot?: { key: string; rows: SavedRows; min: number; next: number };
	get epoch() {
		return this.#epoch;
	}
	invalidate() {
		this.#epoch++;
		this.#slot = undefined;
	}
	remember(epoch: number, key: string, rows: SavedRows, min: number, next: number) {
		if (epoch === this.#epoch) this.#slot = { key, rows, min, next };
	}
	get(key: string, budget: number) {
		const s = this.#slot;
		return s && key === s.key && budget >= s.min && budget < s.next ? s.rows : undefined;
	}
}

type Entry = ConversationSnapshot["entries"][number];
const bytes = (value: unknown) => Buffer.byteLength(JSON.stringify(value));
const clipped = "[Truncated preview]";

export function minimalEntryPreview(entry: Entry, budget: number): Entry {
	const first = entry.messages[0];
	const part =
		first && typeof first.content !== "string"
			? (first.content.find((p) => p.type === "toolCall") ?? first.content[0])
			: undefined;
	const content =
		part?.type === "toolCall"
			? [
					{
						type: "toolCall",
						id: part.id,
						name: part.name,
						arguments: { preview: clipped },
						...(part.contentReference?.previewComplete === false
							? { contentReference: part.contentReference }
							: {}),
					},
				]
			: part?.type === "text" && part.contentReference?.previewComplete === false
				? [{ type: "text", text: clipped, contentReference: part.contentReference }]
				: clipped;
	const minimal: Entry = {
		...entry,
		messages: first
			? [
					{
						role: first.role,
						content,
						...(first.contentReference?.previewComplete === false
							? { contentReference: first.contentReference }
							: {}),
						...(first.role === "toolResult"
							? { toolCallId: first.toolCallId, toolName: first.toolName, isError: first.isError }
							: {}),
					},
				]
			: [],
		...(entry.display ? { display: { ...entry.display, text: clipped } } : {}),
	};
	if (bytes(minimal) <= budget) return minimal;
	return {
		id: entry.id,
		conversationId: entry.conversationId,
		kind: "pakka.preview-truncated",
		messages: [],
	};
}

export function fitLivePreview(
	live: ConversationSnapshot["live"],
	budget: number,
): ConversationSnapshot["live"] {
	if (bytes(live) <= budget) return live;
	const label = "[Live preview truncated]";
	const call =
		typeof live.message?.content === "object"
			? live.message.content.find((p) => p.type === "toolCall")
			: undefined;
	const message: TranscriptMessage = {
		role: "assistant",
		content: call
			? [{ type: "toolCall", id: call.id, name: call.name, arguments: { preview: label } }]
			: label,
	};
	const tools: ConversationSnapshot["live"]["tools"][number][] = [];
	const result = { busy: live.busy, message, tools };
	if (bytes(result) > budget)
		return { busy: live.busy, message: { role: "assistant", content: label }, tools };
	let remaining = budget - bytes(result);
	for (const tool of live.tools) {
		const item = { ...tool, output: label };
		remaining -= bytes(item) + 1;
		if (remaining < 0) break;
		tools.push(item);
	}
	return result;
}

/** Traverse a bounded live prefix; never stringify the complete in-flight argument object. */
export function previewLiveArguments<T extends JsonObject>(value: T): T | { readonly preview: string } {
	const parts: string[] = [];
	let remaining = 1920,
		nodes = 0,
		clipped = false,
		stopped = false;
	const emit = (part: string) => {
		if (stopped) return;
		const size = Buffer.byteLength(part, "utf8");
		if (size > remaining) {
			clipped = true;
			stopped = true;
			return;
		}
		parts.push(part);
		remaining -= size;
	};
	const quote = (input: string) => {
		if (input.length <= 256) return JSON.stringify(input);
		clipped = true;
		return JSON.stringify(input.slice(0, 128) + "\n… [live preview] …\n" + input.slice(-128));
	};
	const visit = (current: JsonValue, depth: number) => {
		if (stopped) return;
		if (++nodes > 64 || depth > 6) {
			clipped = true;
			emit('"[preview]"');
			return;
		}
		if (current === null) {
			emit("null");
			return;
		}
		if (typeof current === "string") {
			emit(quote(current));
			return;
		}
		if (typeof current === "number" || typeof current === "boolean") {
			emit(String(current));
			return;
		}
		if (Array.isArray(current)) {
			emit("[");
			for (let at = 0; at < current.length && !stopped; at++) {
				if (nodes >= 64) {
					clipped = true;
					break;
				}
				if (at) emit(",");
				visit(current[at]!, depth + 1);
			}
			emit("]");
			return;
		}
		if (object(current)) {
			emit("{");
			let count = 0;
			for (const key in current) {
				if (!Object.hasOwn(current, key)) continue;
				if (stopped || nodes >= 64) {
					clipped = true;
					break;
				}
				if (count++) emit(",");
				emit(quote(key));
				emit(":");
				if (!stopped) visit(current[key]!, depth + 1);
			}
			emit("}");
			return;
		}
		throw new Error("Invalid live argument value");
	};
	visit(value, 0);
	return clipped
		? { preview: parts.join("") + "\n[Live arguments preview; original references appear after publication]" }
		: value;
}

/** Only user-facing model parts produce references. Native data/configuration never becomes a content endpoint. */
export function projectConversationEntry(
	index: EntryJsonIndex,
	header: EntryHeader,
	ref: Pick<ConversationRef, "conversationId">,
): IndexedConversationEntry {
	const raw = index.value;
	if (
		!object(raw) ||
		raw.id !== Number(header.id) ||
		raw.conversationId !== Number(header.conversationId) ||
		!text(raw.kind)
	)
		throw new Error("Entry preview identity does not match the original header");
	const spans = new Map(index.spans.map((span) => [span.path, span]));
	const contents = new Map<string, PreviewContent>();
	const reference = (
		path: string,
		encoding: ConversationContentReference["encoding"],
		callId?: string,
	): ConversationContentReference => {
		const span = spans.get(path);
		if (!span) throw new Error("Entry preview original content span is missing");
		const body = {
			source: "entry" as const,
			entryId: String(header.id),
			revision: String(header.commitSeq),
			path,
			encoding,
			byteLength: span.byteLength,
			previewComplete:
				encoding !== "base64" &&
				!index.truncated.some((value) => value === path || value.startsWith(path + "/")),
		};
		// Owner attribution may be redacted by the product without exposing it through a guessable hash.
		const value = {
			id: hash(body),
			...body,
			...(callId ? { callId } : {}),
			sourceConversationId: String(header.conversationId),
		};
		contents.set(value.id, { reference: value, span });
		return value;
	};
	const message = (value: JsonValue | undefined, at: number): TranscriptMessage | undefined => {
		if (!object(value) || !["user", "assistant", "toolResult"].includes(String(value.role))) return undefined;
		const base = "/model/" + at;
		let content: TranscriptMessage["content"];
		let contentReference: ConversationContentReference | undefined;
		if (text(value.content)) {
			content = value.content;
			contentReference = reference(
				base + "/content",
				"text",
				value.role === "toolResult" ? String(value.toolCallId) : undefined,
			);
		} else if (Array.isArray(value.content)) {
			content = value.content.map((part, partAt) => {
				if (!object(part)) throw new Error("Invalid native entry content part");
				const location = base + "/content/" + partAt;
				switch (part.type) {
					case "text":
						if (!text(part.text)) throw new Error("Invalid entry text part");
						return {
							type: "text",
							text: part.text,
							contentReference: reference(
								location + "/text",
								"text",
								value.role === "toolResult" ? String(value.toolCallId) : undefined,
							),
						};
					case "thinking":
						if (!text(part.thinking)) throw new Error("Invalid entry thinking part");
						return {
							type: "thinking",
							thinking: part.thinking,
							contentReference: reference(location + "/thinking", "text"),
						};
					case "image":
						if (!text(part.data) || !text(part.mimeType)) throw new Error("Invalid entry image part");
						return {
							type: "image",
							data: "",
							mimeType: part.mimeType,
							contentReference: reference(location + "/data", "base64"),
						};
					case "toolCall":
						if (!text(part.id) || !text(part.name) || !object(part.arguments))
							throw new Error("Invalid entry tool call part");
						return {
							type: "toolCall",
							id: part.id,
							name: part.name,
							arguments: part.arguments,
							contentReference: reference(location + "/arguments", "json"),
						};
					default:
						throw new Error("Unsupported native preview content part");
				}
			});
		} else throw new Error("Invalid native entry message content");
		const role = value.role;
		if (
			role === "toolResult" &&
			(!text(value.toolCallId) || !text(value.toolName) || typeof value.isError !== "boolean")
		)
			throw new Error("Invalid native tool result identity");
		if (role !== "user" && role !== "assistant" && role !== "toolResult") return undefined;
		const assistant = role === "assistant";
		const result: TranscriptMessage = {
			role,
			content,
			...(assistant && raw.kind === "pi.assistant"
				? { call: modelCallMetadata(value, String(header.conversationId) !== ref.conversationId) }
				: {}),
			...(contentReference ? { contentReference } : {}),
			...(assistant && text(value.stopReason) && value.stopReason !== "pending"
				? { stopReason: value.stopReason }
				: {}),
			...(assistant && text(value.errorMessage)
				? {
						errorMessage: value.errorMessage,
						...(index.truncated.includes(base + "/errorMessage")
							? { errorReference: reference(base + "/errorMessage", "text") }
							: {}),
					}
				: {}),
			...(role === "toolResult"
				? {
						toolCallId: String(value.toolCallId),
						toolName: String(value.toolName),
						isError: value.isError === true,
					}
				: {}),
		};
		return result;
	};
	const times: (number | null)[] = [];
	const messages = Array.isArray(raw.model)
		? raw.model.flatMap((item, at) => {
				const value = message(item, at);
				if (value)
					times.push(
						object(item) &&
							typeof item.timestamp === "number" &&
							Number.isSafeInteger(item.timestamp) &&
							item.timestamp >= 0
							? item.timestamp
							: null,
					);
				return value ? [value] : [];
			})
		: [];
	const display = raw.kind === "pakka.display" && object(raw.data) ? raw.data : undefined;
	const entry: ConversationSnapshot["entries"][number] = {
		id: String(header.id),
		conversationId: ref.conversationId,
		...(String(header.conversationId) !== ref.conversationId
			? { sourceConversationId: String(header.conversationId) }
			: {}),
		kind: raw.kind,
		...(raw.byTaskId === undefined ? {} : { taskId: String(raw.byTaskId) }),
		messages,
		...(display &&
		text(display.namespace) &&
		text(display.actorId) &&
		text(display.requestId) &&
		(display.kind === "chat" || display.kind === "card") &&
		text(display.text)
			? {
					display: {
						namespace: display.namespace,
						actorId: display.actorId,
						requestId: display.requestId,
						kind: display.kind,
						text: display.text,
						...(index.truncated.includes("/data/text")
							? { contentReference: reference("/data/text", "text") }
							: {}),
					},
				}
			: {}),
	};
	return { header, entry, contents, times };
}

/** Read only a projected, source-bound display span; arbitrary native JSON paths are never public content. */
export async function readPreviewContent(
	indexed: IndexedConversationEntry,
	reference: ConversationContentReference,
	range: ConversationContentRange,
	read: EntryBytes,
): Promise<ConversationContentChunk> {
	const original = indexed.contents.get(reference.id);
	const normalized =
		original && reference.sourceConversationId === undefined
			? { ...reference, sourceConversationId: original.reference.sourceConversationId }
			: reference;
	if (
		!original ||
		!isDeepStrictEqual(
			original.reference,
			original.reference.callId && !normalized.callId
				? { ...normalized, callId: original.reference.callId }
				: normalized,
		) ||
		!range ||
		Object.keys(range).some((key) => !["offset", "length"].includes(key)) ||
		!Number.isSafeInteger(range.offset) ||
		range.offset < 0 ||
		range.offset > reference.byteLength ||
		!Number.isSafeInteger(range.length) ||
		range.length < 8 ||
		range.length > 65536
	)
		throw new Error("Unknown/altered original content reference or range");
	let text: string, nextOffset: number;
	if (original.span.encoding === "json-string") {
		const value = await decodeEntryStringRange(read, original.span, range.offset, range.length);
		text = value.text;
		nextOffset = value.nextOffset;
	} else {
		const size = Math.min(range.length, original.span.byteLength - range.offset);
		if (size === 0) {
			text = "";
			nextOffset = range.offset;
		} else {
			const bytes = await read(original.span.offset + range.offset, size);
			let end = bytes.length;
			for (; end > 0 && end < original.span.byteLength - range.offset && (bytes[end - 1]! & 192) === 128; )
				end--;
			if (end < bytes.length) {
				const lead = bytes[end - 1];
				const width = lead !== undefined && lead >= 240 ? 4 : lead !== undefined && lead >= 224 ? 3 : 2;
				if (bytes.length - end + 1 >= width) end = bytes.length;
				else end--;
			}
			if (end === bytes.length && end > 0 && bytes[end - 1]! >= 194) end--;
			if (end < 1) throw new Error("Original content range cannot make progress");
			text = Buffer.from(bytes.subarray(0, end)).toString("utf8");
			nextOffset = range.offset + end;
		}
	}
	return {
		reference: original.reference.callId ? { ...reference, callId: original.reference.callId } : reference,
		text,
		offset: range.offset,
		nextOffset,
		complete: nextOffset === reference.byteLength,
	};
}
