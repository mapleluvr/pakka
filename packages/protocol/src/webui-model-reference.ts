import { decodeJson } from "./extension-rpc.ts";
import { isRecord, type ExtensionJson } from "./extensions.ts";

/** Public model metadata only. Identity, transport and credentials stay with the target. */
export const MODEL_REFERENCE_FIELDS = [
	"name",
	"reasoning",
	"input",
	"contextWindow",
	"maxTokens",
	"inputLimits",
	"promptCache",
	"thinkingLevelMap",
	"samplingParams",
	"samplingParamsByThinkingLevel",
	"compat",
	"cost",
] as const;
export type ModelReferenceField = (typeof MODEL_REFERENCE_FIELDS)[number];
export interface ModelReferenceItem {
	readonly provider: string;
	readonly id: string;
	readonly api: string;
	readonly fields: Readonly<Partial<Record<ModelReferenceField, ExtensionJson>>>;
}
export interface ModelReferenceQuery {
	readonly query?: string;
	readonly provider?: string;
	readonly offset?: number;
	readonly revision?: string;
	readonly refresh?: boolean;
}
export interface ModelReferencePage {
	readonly status: "ready" | "stale" | "unavailable";
	readonly revision: string;
	readonly fetchedAt: number;
	readonly piVersion: string;
	readonly query: string;
	readonly provider: string;
	readonly offset: number;
	readonly models: readonly ModelReferenceItem[];
	readonly providers: readonly string[];
	readonly total: number;
	readonly nextOffset: number | null;
}
const text = (v: unknown, max = 256): v is string =>
	typeof v === "string" && v.length > 0 && v.length <= max && !/[\x00-\x1f\x7f]/u.test(v);
const count = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) >= 0;
export function checkModelReferenceQuery(value: unknown): asserts value is ModelReferenceQuery {
	if (
		!isRecord(value) ||
		Object.keys(value).some((k) => !["query", "provider", "offset", "revision", "refresh"].includes(k)) ||
		(value.query !== undefined && (typeof value.query !== "string" || value.query.length > 256)) ||
		(value.provider !== undefined && !text(value.provider)) ||
		(value.revision !== undefined && !text(value.revision)) ||
		(value.offset !== undefined && !count(value.offset)) ||
		(value.refresh !== undefined && typeof value.refresh !== "boolean")
	)
		throw Error("Invalid model reference query");
}
export function checkModelReferenceItem(value: unknown): asserts value is ModelReferenceItem {
	if (
		!isRecord(value) ||
		Object.keys(value).sort().join() !== "api,fields,id,provider" ||
		!text(value.provider) ||
		!text(value.id) ||
		!text(value.api) ||
		!isRecord(value.fields) ||
		Object.keys(value.fields).some((k) => !(MODEL_REFERENCE_FIELDS as readonly string[]).includes(k))
	)
		throw Error("Invalid model reference item");
	decodeJson(value.fields);
	const fields = value.fields;
	if (
		!text(fields.name, 512) ||
		typeof fields.reasoning !== "boolean" ||
		!Array.isArray(fields.input) ||
		!fields.input.length ||
		fields.input.length > 8 ||
		!fields.input.every((v) => ["text", "image"].includes(v as string)) ||
		!count(fields.contextWindow) ||
		fields.contextWindow < 1 ||
		!count(fields.maxTokens) ||
		fields.maxTokens < 1 ||
		!isRecord(fields.cost)
	)
		throw Error("Invalid model reference metadata");
	// No private/native payload data may cross this public projection, including inside metadata objects.
	function inspect(v: unknown, depth: number) {
		if (depth > 12) throw Error("Model reference too deep");
		if (v && typeof v === "object")
			for (const [key, child] of Object.entries(v)) {
				if (
					/^(?:__proto__|prototype|constructor|headers|apiKey|authorization|cookie|credentials|baseUrl|extraPayload)$/iu.test(
						key,
					)
				)
					throw Error("Private model reference field");
				inspect(child, depth + 1);
			}
	}
	inspect(fields, 0);
	if (new TextEncoder().encode(JSON.stringify(value)).byteLength > 32768)
		throw Error("Model reference too large");
}
export function checkModelReferencePage(value: unknown): asserts value is ModelReferencePage {
	if (
		!isRecord(value) ||
		Object.keys(value).sort().join() !==
			"fetchedAt,models,nextOffset,offset,piVersion,provider,providers,query,revision,status,total" ||
		!["ready", "stale", "unavailable"].includes(value.status as string) ||
		!text(value.revision) ||
		!text(value.piVersion) ||
		!count(value.fetchedAt) ||
		typeof value.query !== "string" ||
		value.query.length > 256 ||
		typeof value.provider !== "string" ||
		value.provider.length > 256 ||
		!count(value.offset) ||
		!count(value.total) ||
		!Array.isArray(value.models) ||
		value.models.length > 40 ||
		!Array.isArray(value.providers) ||
		value.providers.length > 512 ||
		!value.providers.every((v) => text(v)) ||
		(value.nextOffset !== null &&
			(!count(value.nextOffset) || value.nextOffset <= value.offset || value.nextOffset >= value.total))
	)
		throw Error("Invalid model reference page");
	for (const row of value.models) checkModelReferenceItem(row);
}
