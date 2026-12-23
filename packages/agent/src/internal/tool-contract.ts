import type { ConversationRef, JsonValue, ToolInvocationScope } from "../types.ts";

export type ToolReplayMode = "safe" | "unsafe";
export type ToolCaller = "model" | "tools";

export interface ToolOutputLimits {
	readonly textMaxUtf16: number;
	readonly textMaxUtf8Bytes: number;
	readonly mediaBlockMaxBytes: number;
	readonly mediaTotalMaxBytes: number;
	readonly structuredOutputMaxUtf8Bytes: number;
	readonly structuredOutputMaxDepth: number;
	readonly detailsMaxUtf8Bytes: number;
	readonly detailsMaxDepth: number;
}

export const TOOL_OUTPUT_LIMITS_V1: Readonly<ToolOutputLimits & { readonly version: "tool-output-limits-v1" }> =
	Object.freeze({
		version: "tool-output-limits-v1",
		textMaxUtf16: 65536,
		textMaxUtf8Bytes: 131072,
		mediaBlockMaxBytes: 5242880,
		mediaTotalMaxBytes: 10485760,
		structuredOutputMaxUtf8Bytes: 262144,
		structuredOutputMaxDepth: 32,
		detailsMaxUtf8Bytes: 131072,
		detailsMaxDepth: 16,
	});

export interface ToolTextBlock {
	readonly type: "text";
	readonly text: string;
}

export interface ToolMediaBlock {
	readonly type: "image";
	readonly mimeType: string;
	readonly data: string;
}

export type ToolContentBlock = ToolTextBlock | ToolMediaBlock;

export interface ToolResultEnvelope {
	readonly content?: string | readonly ToolContentBlock[];
	readonly structuredOutput?: JsonValue;
	readonly details?: JsonValue;
	readonly isError?: boolean;
}

export type ToolReturnValue = string | ToolResultEnvelope;

export interface FrozenToolInvocation {
	readonly target: ConversationRef;
	readonly sessionId: string;
	readonly conversationId: string;
	readonly callId: string;
}

export interface NormalizedToolExecutionPayload {
	readonly output: readonly ToolContentBlock[];
	readonly structuredOutput?: JsonValue;
	readonly details?: JsonValue;
	readonly isError?: boolean;
}

const invocationScopes = new WeakMap<ToolInvocationScope, FrozenToolInvocation>();

export function bindToolInvocation(scope: ToolInvocationScope, info: FrozenToolInvocation): void {
	const frozenRef: ConversationRef = Object.freeze({ ...info.target });
	invocationScopes.set(
		scope,
		Object.freeze({
			target: frozenRef,
			sessionId: info.sessionId,
			conversationId: info.conversationId,
			callId: info.callId,
		}),
	);
}

export function unbindToolInvocation(scope: ToolInvocationScope): void {
	invocationScopes.delete(scope);
}

export function invocationFor(scope: ToolInvocationScope): FrozenToolInvocation {
	const bound = scope && typeof scope === "object" ? invocationScopes.get(scope) : undefined;
	if (!bound) throw new Error("Tool invocation scope is not active");
	return bound;
}

export function resolveEffectiveToolOutputLimits(
	declared?: Partial<ToolOutputLimits>,
): Readonly<ToolOutputLimits> {
	if (declared === undefined) return TOOL_OUTPUT_LIMITS_V1;
	if (!declared || typeof declared !== "object" || Array.isArray(declared))
		throw new Error("Invalid tool outputLimits");
	const clamp = (key: keyof ToolOutputLimits): number => {
		const raw = declared[key];
		const ceiling = TOOL_OUTPUT_LIMITS_V1[key];
		if (raw === undefined) return ceiling;
		if (typeof raw !== "number" || !Number.isSafeInteger(raw) || raw < 0 || raw > ceiling)
			throw new Error(`Invalid tool outputLimits.${key}: must be an integer in [0, ${ceiling}]`);
		return raw;
	};
	return Object.freeze({
		textMaxUtf16: clamp("textMaxUtf16"),
		textMaxUtf8Bytes: clamp("textMaxUtf8Bytes"),
		mediaBlockMaxBytes: clamp("mediaBlockMaxBytes"),
		mediaTotalMaxBytes: clamp("mediaTotalMaxBytes"),
		structuredOutputMaxUtf8Bytes: clamp("structuredOutputMaxUtf8Bytes"),
		structuredOutputMaxDepth: clamp("structuredOutputMaxDepth"),
		detailsMaxUtf8Bytes: clamp("detailsMaxUtf8Bytes"),
		detailsMaxDepth: clamp("detailsMaxDepth"),
	});
}

export function validateToolDeclarationFields(tool: {
	readonly replay?: unknown;
	readonly callers?: unknown;
	readonly deferred?: unknown;
	readonly structuredOutputSchema?: unknown;
	readonly outputLimits?: unknown;
}): void {
	if (tool.replay !== undefined && tool.replay !== "safe" && tool.replay !== "unsafe")
		throw new Error("Invalid tool replay policy");
	if (tool.callers !== undefined) {
		if (
			!Array.isArray(tool.callers) ||
			!tool.callers.length ||
			new Set(tool.callers).size !== tool.callers.length ||
			tool.callers.some((caller) => caller !== "model" && caller !== "tools")
		)
			throw new Error("Invalid tool callers declaration");
	}
	if (tool.deferred !== undefined && typeof tool.deferred !== "boolean")
		throw new Error("Invalid tool deferred flag");
	if (
		tool.structuredOutputSchema !== undefined &&
		(!tool.structuredOutputSchema ||
			typeof tool.structuredOutputSchema !== "object" ||
			Array.isArray(tool.structuredOutputSchema))
	)
		throw new Error("Invalid tool structuredOutputSchema");
	if (tool.outputLimits !== undefined)
		resolveEffectiveToolOutputLimits(tool.outputLimits as Partial<ToolOutputLimits>);
}

function measureJsonDepth(value: unknown, currentDepth: number, maxAllowed: number): number {
	if (currentDepth > maxAllowed) return currentDepth;
	if (value === null || typeof value !== "object") return currentDepth;
	if (Array.isArray(value)) {
		let max = currentDepth;
		for (const item of value) {
			const child = measureJsonDepth(item, currentDepth + 1, maxAllowed);
			if (child > max) max = child;
			if (max > maxAllowed) return max;
		}
		return max;
	}
	let max = currentDepth;
	for (const item of Object.values(value)) {
		const child = measureJsonDepth(item, currentDepth + 1, maxAllowed);
		if (child > max) max = child;
		if (max > maxAllowed) return max;
	}
	return max;
}

function validateJsonSchemaValue(value: unknown, schema: Record<string, unknown>, path: string): string | null {
	if (Object.hasOwn(schema, "const")) {
		if (JSON.stringify(value) !== JSON.stringify(schema.const)) return `${path}: does not match const`;
	}
	if (Array.isArray(schema.enum)) {
		const serialized = JSON.stringify(value);
		if (!schema.enum.some((entry) => JSON.stringify(entry) === serialized))
			return `${path}: value not in enum`;
	}
	if (typeof schema.type === "string") {
		const expected = schema.type;
		const actualOk =
			(expected === "null" && value === null) ||
			(expected === "boolean" && typeof value === "boolean") ||
			(expected === "string" && typeof value === "string") ||
			(expected === "number" && typeof value === "number" && Number.isFinite(value)) ||
			(expected === "integer" && typeof value === "number" && Number.isInteger(value)) ||
			(expected === "array" && Array.isArray(value)) ||
			(expected === "object" && !!value && typeof value === "object" && !Array.isArray(value));
		if (!actualOk) return `${path}: expected ${expected}`;
	}
	if (typeof value === "string") {
		if (typeof schema.minLength === "number" && value.length < schema.minLength)
			return `${path}: shorter than minLength`;
		if (typeof schema.maxLength === "number" && value.length > schema.maxLength)
			return `${path}: exceeds maxLength`;
	}
	if (typeof value === "number") {
		if (typeof schema.minimum === "number" && value < schema.minimum) return `${path}: below minimum`;
		if (typeof schema.maximum === "number" && value > schema.maximum) return `${path}: exceeds maximum`;
	}
	if (Array.isArray(value) && schema.items && typeof schema.items === "object" && !Array.isArray(schema.items)) {
		for (let i = 0; i < value.length; i++) {
			const err = validateJsonSchemaValue(value[i], schema.items as Record<string, unknown>, `${path}[${i}]`);
			if (err) return err;
		}
	}
	if (value && typeof value === "object" && !Array.isArray(value)) {
		const record = value as Record<string, unknown>;
		if (Array.isArray(schema.required)) {
			for (const req of schema.required) {
				if (typeof req === "string" && !Object.hasOwn(record, req))
					return `${path}.${req}: missing required property`;
			}
		}
		const props =
			schema.properties && typeof schema.properties === "object" && !Array.isArray(schema.properties)
				? (schema.properties as Record<string, unknown>)
				: undefined;
		if (props) {
			for (const [k, v] of Object.entries(record)) {
				if (Object.hasOwn(props, k)) {
					const propSchema = props[k];
					if (propSchema && typeof propSchema === "object" && !Array.isArray(propSchema)) {
						const err = validateJsonSchemaValue(v, propSchema as Record<string, unknown>, `${path}.${k}`);
						if (err) return err;
					}
				} else if (schema.additionalProperties === false) {
					return `${path}.${k}: additional property not allowed`;
				}
			}
		}
	}
	if (Array.isArray(schema.anyOf)) {
		const matched = schema.anyOf.some(
			(branch) =>
				branch &&
				typeof branch === "object" &&
				!Array.isArray(branch) &&
				validateJsonSchemaValue(value, branch as Record<string, unknown>, path) === null,
		);
		if (!matched) return `${path}: does not match anyOf`;
	}
	return null;
}

function decodeBase64RawLength(data: string, maxRawBytes: number): number | null {
	if (typeof data !== "string" || !data.length) return null;
	// Base64 length bound check before decoding to avoid unbounded allocation.
	const maxBase64Len = Math.ceil(maxRawBytes / 3) * 4 + 4;
	if (data.length > maxBase64Len) return maxRawBytes + 1;
	if (!/^[A-Za-z0-9+/]*={0,2}$/.test(data) || data.length % 4 !== 0) return null;
	const buf = Buffer.from(data, "base64");
	return buf.byteLength;
}

function limitViolation(message: string): NormalizedToolExecutionPayload {
	return {
		isError: true,
		output: [{ type: "text", text: `Tool output rejected: ${message}` }],
	};
}

export function validateAndNormalizeToolResult(
	raw: unknown,
	options: {
		readonly limits?: Partial<ToolOutputLimits>;
		readonly structuredOutputSchema?: Record<string, unknown>;
	},
): NormalizedToolExecutionPayload {
	const limits = resolveEffectiveToolOutputLimits(options.limits);
	if (typeof raw === "string") {
		if (raw.length > limits.textMaxUtf16) {
			return limitViolation(`text length ${raw.length} exceeds UTF-16 limit ${limits.textMaxUtf16}`);
		}
		const utf8Bytes = Buffer.byteLength(raw, "utf8");
		if (utf8Bytes > limits.textMaxUtf8Bytes) {
			return limitViolation(`text UTF-8 size ${utf8Bytes} exceeds limit ${limits.textMaxUtf8Bytes}`);
		}
		if (options.structuredOutputSchema) {
			return limitViolation("tool declares structuredOutputSchema but returned plain string");
		}
		return { output: [{ type: "text", text: raw }] };
	}

	if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
		return limitViolation("tool returned invalid result envelope");
	}
	const envelope = raw as Record<string, unknown>;
	const allowedKeys = new Set(["content", "structuredOutput", "details", "isError"]);
	for (const key of Object.keys(envelope)) {
		if (!allowedKeys.has(key)) return limitViolation(`unexpected result field '${key}'`);
	}
	if (envelope.isError !== undefined && typeof envelope.isError !== "boolean") {
		return limitViolation("invalid isError flag");
	}
	const isError = envelope.isError === true;

	const outputBlocks: ToolContentBlock[] = [];
	let totalTextUtf16 = 0;
	let totalTextUtf8 = 0;
	let totalMediaBytes = 0;

	if (envelope.content !== undefined) {
		if (typeof envelope.content === "string") {
			totalTextUtf16 += envelope.content.length;
			totalTextUtf8 += Buffer.byteLength(envelope.content, "utf8");
			outputBlocks.push({ type: "text", text: envelope.content });
		} else if (Array.isArray(envelope.content)) {
			for (const block of envelope.content) {
				if (!block || typeof block !== "object" || Array.isArray(block)) {
					return limitViolation("invalid content block");
				}
				const typed = block as Record<string, unknown>;
				if (typed.type === "text") {
					if (typeof typed.text !== "string") return limitViolation("invalid text block");
					totalTextUtf16 += typed.text.length;
					totalTextUtf8 += Buffer.byteLength(typed.text, "utf8");
					outputBlocks.push({ type: "text", text: typed.text });
				} else if (typed.type === "image") {
					if (
						typeof typed.mimeType !== "string" ||
						!/^image\/[a-zA-Z0-9.+-]+$/.test(typed.mimeType) ||
						typeof typed.data !== "string"
					) {
						return limitViolation("invalid image media block");
					}
					const rawBytes = decodeBase64RawLength(typed.data, limits.mediaBlockMaxBytes);
					if (rawBytes === null) return limitViolation("invalid base64 payload in media block");
					if (rawBytes > limits.mediaBlockMaxBytes) {
						return limitViolation(
							`media block raw bytes ${rawBytes} exceeds single-block limit ${limits.mediaBlockMaxBytes}`,
						);
					}
					totalMediaBytes += rawBytes;
					if (totalMediaBytes > limits.mediaTotalMaxBytes) {
						return limitViolation(
							`total media raw bytes ${totalMediaBytes} exceeds total limit ${limits.mediaTotalMaxBytes}`,
						);
					}
					outputBlocks.push({ type: "image", mimeType: typed.mimeType, data: typed.data });
				} else {
					return limitViolation("unsupported content block type");
				}
			}
		} else {
			return limitViolation("invalid content field");
		}
	}

	if (totalTextUtf16 > limits.textMaxUtf16) {
		return limitViolation(`text length ${totalTextUtf16} exceeds UTF-16 limit ${limits.textMaxUtf16}`);
	}
	if (totalTextUtf8 > limits.textMaxUtf8Bytes) {
		return limitViolation(`text UTF-8 size ${totalTextUtf8} exceeds limit ${limits.textMaxUtf8Bytes}`);
	}

	let normalizedStructured: JsonValue | undefined;
	if (envelope.structuredOutput !== undefined) {
		if (!options.structuredOutputSchema) {
			return limitViolation("structuredOutput returned without declared structuredOutputSchema");
		}
		let serialized: string;
		try {
			serialized = JSON.stringify(envelope.structuredOutput);
		} catch {
			return limitViolation("structuredOutput is not JSON-serializable");
		}
		if (serialized === undefined) return limitViolation("structuredOutput is not JSON-serializable");
		const bytes = Buffer.byteLength(serialized, "utf8");
		if (bytes > limits.structuredOutputMaxUtf8Bytes) {
			return limitViolation(
				`structuredOutput UTF-8 bytes ${bytes} exceeds limit ${limits.structuredOutputMaxUtf8Bytes}`,
			);
		}
		const depth = measureJsonDepth(envelope.structuredOutput, 0, limits.structuredOutputMaxDepth);
		if (depth > limits.structuredOutputMaxDepth) {
			return limitViolation(
				`structuredOutput JSON depth ${depth} exceeds limit ${limits.structuredOutputMaxDepth}`,
			);
		}
		const schemaErr = validateJsonSchemaValue(
			envelope.structuredOutput,
			options.structuredOutputSchema,
			"$",
		);
		if (schemaErr) return limitViolation(`structuredOutput schema mismatch (${schemaErr})`);
		normalizedStructured = JSON.parse(serialized) as JsonValue;
	} else if (options.structuredOutputSchema && !isError) {
		return limitViolation("tool declares structuredOutputSchema but omitted structuredOutput");
	}

	let normalizedDetails: JsonValue | undefined;
	if (envelope.details !== undefined) {
		let serialized: string;
		try {
			serialized = JSON.stringify(envelope.details);
		} catch {
			return limitViolation("details is not JSON-serializable");
		}
		if (serialized === undefined) return limitViolation("details is not JSON-serializable");
		const bytes = Buffer.byteLength(serialized, "utf8");
		if (bytes > limits.detailsMaxUtf8Bytes) {
			return limitViolation(`details UTF-8 bytes ${bytes} exceeds limit ${limits.detailsMaxUtf8Bytes}`);
		}
		const depth = measureJsonDepth(envelope.details, 0, limits.detailsMaxDepth);
		if (depth > limits.detailsMaxDepth) {
			return limitViolation(`details JSON depth ${depth} exceeds limit ${limits.detailsMaxDepth}`);
		}
		normalizedDetails = JSON.parse(serialized) as JsonValue;
	}

	return {
		output: outputBlocks.length ? outputBlocks : [{ type: "text", text: "" }],
		...(normalizedStructured !== undefined ? { structuredOutput: normalizedStructured } : {}),
		...(normalizedDetails !== undefined ? { details: normalizedDetails } : {}),
		...(isError ? { isError: true } : {}),
	};
}
