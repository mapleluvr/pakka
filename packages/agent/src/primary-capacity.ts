import { isDeepStrictEqual } from "node:util";
import type { Tokenizer } from "ai-tokenizer";
import { copy, hash } from "./artifact-journal.ts";
import type { PrimaryCapacity, ProjectionPreview, MessageDTO, JsonObject } from "./types.ts";

type Encoding = NonNullable<PrimaryCapacity["encoding"]>;
const encoders = new Map<Encoding, Promise<Tokenizer>>();
function tokenizer(name: Encoding): Promise<Tokenizer> {
	let value = encoders.get(name);
	if (!value) {
		value = Promise.all([
			import("ai-tokenizer"),
			name === "o200k_base"
				? import("ai-tokenizer/encoding/o200k_base")
				: import("ai-tokenizer/encoding/cl100k_base"),
		]).then(([{ Tokenizer }, data]) => new Tokenizer(data));
		encoders.set(name, value);
	}
	return value;
}
export type RequestScope = Pick<
	ProjectionPreview,
	"workId" | "protectedEntryIds" | "managed" | "cutTarget" | "requestId" | "api"
>;
const row = (value: unknown): value is Record<string, unknown> =>
	!!value && typeof value === "object" && !Array.isArray(value);
const positive = (n: unknown): n is number => typeof n === "number" && Number.isSafeInteger(n) && n > 0;
export function capacity(value: PrimaryCapacity | undefined): PrimaryCapacity {
	if (value === undefined) return {};
	if (
		!row(value) ||
		Object.getPrototypeOf(value) !== Object.prototype ||
		Object.keys(value).some((k) => k !== "hardInputTokens" && k !== "encoding") ||
		(value.encoding !== undefined && value.encoding !== "o200k_base" && value.encoding !== "cl100k_base")
	)
		throw Error("Invalid primary capacity policy");
	if (value.hardInputTokens !== undefined && !positive(value.hardInputTokens))
		throw Error("Invalid input limit");
	return copy({ hardInputTokens: value.hardInputTokens, encoding: value.encoding });
}
export function outputField(payload: Record<string, unknown>): string | undefined {
	const fields = ["max_tokens", "max_completion_tokens", "max_output_tokens"].filter(
		(key) => payload[key] != null,
	);
	return fields.length === 1 && positive(payload[fields[0]!]) ? fields[0] : undefined;
}
function paired(items: unknown[], messages: readonly MessageDTO[], responses: boolean): boolean {
	const expected = messages.flatMap((m) =>
		m.role === "assistant" && Array.isArray(m.content)
			? m.content.filter((b: JsonObject) => b.type === "toolCall")
			: [],
	);
	const ids = new Set<string>(),
		pending = new Set<string>();
	let index = 0;
	const call = (id: unknown, name: unknown, args: unknown) => {
		const original = expected[index++] as JsonObject | undefined;
		if (
			!original ||
			typeof id !== "string" ||
			!id ||
			ids.has(id) ||
			name !== original.name ||
			typeof args !== "string"
		)
			return false;
		try {
			if (!isDeepStrictEqual(JSON.parse(args), original.arguments)) return false;
		} catch {
			return false;
		}
		ids.add(id);
		pending.add(id);
		return true;
	};
	for (const item of items) {
		if (!row(item)) return false;
		if (responses && item.type === "function_call") {
			if (!call(item.call_id, item.name, item.arguments)) return false;
		} else if (!responses && item.role === "assistant" && Array.isArray(item.tool_calls)) {
			if (pending.size) return false;
			for (const c of item.tool_calls)
				if (!row(c) || !row(c.function) || !call(c.id, c.function.name, c.function.arguments)) return false;
		} else if (responses ? item.type === "function_call_output" : item.role === "tool") {
			const id = responses ? item.call_id : item.tool_call_id;
			if (typeof id !== "string" || !pending.delete(id)) return false;
		} else if (
			item.type === "custom_tool_call" ||
			item.type === "custom_tool_call_output" ||
			(pending.size && item.role === "user")
		)
			return false;
	}
	return !pending.size && index === expected.length;
}

// One independently encoded line per history item / fixed input field, as in
// the full-history admission contract. Output controls do not consume input.
export async function measure(
	scope: RequestScope,
	policy: PrimaryCapacity,
	payload: unknown,
	messages: readonly MessageDTO[],
): Promise<ProjectionPreview> {
	const responses = scope.api === "openai-responses";
	const body: Record<string, unknown> = row(payload) ? JSON.parse(JSON.stringify(payload)) : {};
	const items = responses ? body.input : body.messages;
	const protocolComplete =
		!body.previous_response_id &&
		!body.conversation &&
		!body.thread &&
		!body.container &&
		!body.cachedContent &&
		!(row(body.config) && body.config.cachedContent) &&
		(responses || scope.api === "openai-completions") &&
		Array.isArray(items) &&
		paired(items, messages, responses);
	const field = outputField(body);
	const base: ProjectionPreview = {
		...scope,
		hardInputTokens: policy.hardInputTokens ?? null,
		outputTokens: field ? (body[field] as number) : null,
		inputTokens: null,
		lowerBound: null,
		trusted: false,
		protocolComplete,
		fingerprint: hash([scope.requestId, scope.api, body]),
	};
	if (
		!protocolComplete ||
		!Array.isArray(items) ||
		!["o200k_base", "cl100k_base"].includes(policy.encoding ?? "")
	)
		return copy(base);
	const visible = (value: unknown) =>
		value == null ||
		typeof value === "string" ||
		(Array.isArray(value) &&
			value.every(
				(block) =>
					row(block) &&
					!block.encrypted_content &&
					["text", "input_text", "output_text", "refusal"].includes(String(block.type)),
			));
	for (const item of items) {
		if (
			!row(item) ||
			item.encrypted_content ||
			item.audio ||
			item.reasoning_details ||
			(item.type != null &&
				!["message", "function_call", "function_call_output"].includes(String(item.type))) ||
			!visible(item.content) ||
			!visible(item.output)
		)
			return copy(base);
	}
	if (!visible(body.instructions)) return copy(base);
	try {
		const encoder = await tokenizer(policy.encoding!);
		const line = (v: unknown) => encoder.count(JSON.stringify(v) + "\n");
		let inputTokens = 0;
		for (const field of [
			"tools",
			"tool_choice",
			"response_format",
			"text",
			"instructions",
			"output_config",
			"toolConfig",
			"systemInstruction",
		])
			if (body[field] !== undefined) inputTokens += line([field, body[field]]);
		for (const item of items) inputTokens += line(item);
		if (!Number.isSafeInteger(inputTokens) || inputTokens <= 0) return copy(base);
		return copy({ ...base, trusted: true, inputTokens, lowerBound: inputTokens });
	} catch {
		return copy(base);
	}
}
export function limitReason(p: ProjectionPreview): "capacity" | "protocol" | "unavailable" | null {
	if (p.hardInputTokens === null && p.cutTarget === null) return null;
	if (!p.protocolComplete) return "protocol";
	if (!p.trusted || p.inputTokens === null) return "unavailable";
	return p.inputTokens > Math.min(p.hardInputTokens ?? Infinity, p.cutTarget ?? Infinity) ? "capacity" : null;
}
