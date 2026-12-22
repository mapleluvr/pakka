import type { AssistantMessage } from "@earendil-works/pi-ai";
import type { PrimaryAttempt } from "./types.ts";
import { outputField } from "./primary-capacity.ts";

type Rejection = {
	reason: "input-limit" | "joint-limit";
	input: number;
	limit: number;
	fit?: { field: string; value: number };
};
const amount = String.raw`(?:[1-9]\d*)`;
const joint = new RegExp(
	`^(?:(?:This|The) model's )?maximum context length is (${amount}) tokens?\\. However, you requested (${amount}) tokens? \\((${amount}) in the messages?, (${amount}) in the completion\\)(?:\\.|\\. Please reduce [^0-9\\r\\n]*)?$`,
	"i",
);
const inputOnly =
	/^input length \(([1-9]\d*)\) exceeds (?:the )?model's maximum context length \(([1-9]\d*)\)\.?$/i;

export function emptyPrimaryError(attempt: PrimaryAttempt, message: AssistantMessage): boolean {
	const u = message.usage;
	return (
		message.role === "assistant" &&
		message.stopReason === "error" &&
		message.content.length === 0 &&
		message.api === attempt.api &&
		message.model === attempt.model &&
		message.provider === attempt.provider &&
		!!u &&
		[u.input, u.output, u.cacheWrite, u.cacheRead, u.totalTokens].every((v) => v === 0)
	);
}

// Only the terminal, non-streamed 400/422 for this exact dispatch can
// authorize a smaller output. Never match arbitrary content or diagnostics.
export function rejection(
	attempt: PrimaryAttempt,
	body: unknown,
	message: AssistantMessage,
	statuses: readonly number[],
): Rejection | undefined {
	if (
		attempt.status !== "possible-send" ||
		!attempt.fingerprint ||
		!body ||
		typeof body !== "object" ||
		!["openai-completions", "openai-responses"].includes(attempt.api) ||
		statuses.length !== 1 ||
		![400, 422].includes(statuses[0]!) ||
		!emptyPrimaryError(attempt, message)
	)
		return;
	const match = /^(?:[^\r\n]* API error \((400|422)\)|(400|422)): (\{.*\})$/s.exec(
		message.errorMessage ?? "",
	);
	if (!match || Number(match[1] ?? match[2]) !== statuses[0]) return;
	try {
		const parsed = JSON.parse(match[3]!);
		const e = parsed?.error ?? parsed;
		if (
			e?.type !== "invalid_request_error" ||
			e.code !== "context_length_exceeded" ||
			typeof e.message !== "string"
		)
			return;
		const input = inputOnly.exec(e.message.trim());
		if (input) {
			const n = Number(input[1]),
				limit = Number(input[2]);
			if (Number.isSafeInteger(n) && Number.isSafeInteger(limit) && n > limit)
				return { reason: "input-limit", input: n, limit };
			return;
		}
		const values = joint.exec(e.message.trim());
		const field = outputField(body as Record<string, unknown>);
		if (!values || !field || (field === "max_output_tokens") !== (attempt.api === "openai-responses")) return;
		const limit = Number(values[1]),
			total = Number(values[2]),
			n = Number(values[3]),
			requested = Number(values[4]);
		if (
			![limit, total, n, requested].every(Number.isSafeInteger) ||
			requested !== attempt.outputTokens ||
			total !== n + requested ||
			total <= limit
		)
			return;
		if (n > limit) return { reason: "input-limit", input: n, limit };
		const available = limit - n;
		return {
			reason: "joint-limit",
			input: n,
			limit,
			...(available >= 4096 && attempt.retryOf === null ? { fit: { field, value: available } } : {}),
		};
	} catch {
		return;
	}
}
