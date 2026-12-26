import { createHash } from "node:crypto";
import { lstat, readFile } from "node:fs/promises";
import { applyEdits, getNodeValue, modify, parseTree, visit, type ParseError } from "jsonc-parser";
import { decodeJson } from "@pakka/protocol/extension-rpc";
import { isRecord, type ExtensionJson } from "@pakka/protocol/extensions";
import {
	isProtectedModelField,
	type ModelConfigurationChange,
	type ModelCredentialChange,
	type ModelConfigurationPath,
} from "@pakka/protocol/webui";
import { credentialStatus, providerConfig } from "./model-credentials.ts";
import { nativeProvider } from "./provider-routes.ts";
import { assertPlainPath } from "./private-files.ts";
import { WebUiServiceRefusal } from "./service-refusal.ts";

export interface ModelFileSnapshot {
	readonly content: string;
	readonly digest: string;
	readonly document: Readonly<Record<string, ExtensionJson>>;
}
const MAX_BYTES = 1_048_576;
export const modelFileDigest = (content: string) => createHash("sha256").update(content).digest("hex");
function document(content: string): Readonly<Record<string, ExtensionJson>> {
	if (Buffer.byteLength(content) > MAX_BYTES) throw new WebUiServiceRefusal("CAPACITY");
	const source = content.replace(/^\uFEFF/, "");
	const errors: ParseError[] = [];
	const node = parseTree(source, errors, { allowTrailingComma: false, allowEmptyContent: false });
	if (errors.length || !node || node.type !== "object") throw new WebUiServiceRefusal("INVALID_REQUEST");
	const properties = new Set<string>();
	visit(source, {
		onObjectProperty: (key, _offset, _length, _line, _character, path) => {
			const identity = JSON.stringify([...path(), key]);
			if (properties.has(identity)) throw new WebUiServiceRefusal("INVALID_REQUEST");
			properties.add(identity);
		},
		onLiteralValue: (value) => {
			if (typeof value === "number" && !Number.isFinite(value))
				throw new WebUiServiceRefusal("INVALID_REQUEST");
		},
	});
	// The public AST evaluator uses null-prototype objects and retains native private keys.
	// Public wire constraints apply only after redaction, not to opaque native subtrees.
	return getNodeValue(node) as Readonly<Record<string, ExtensionJson>>;
}
export async function readModelFile(path: string): Promise<ModelFileSnapshot> {
	let before;
	try {
		before = await lstat(path);
	} catch (error) {
		if (error instanceof Error && "code" in error && error.code === "ENOENT")
			return { content: "{}\n", digest: "missing", document: {} };
		throw error;
	}
	await assertPlainPath(path);
	if (!before.isFile() || before.nlink !== 1) throw new WebUiServiceRefusal("FORBIDDEN");
	if (before.size > MAX_BYTES) throw new WebUiServiceRefusal("CAPACITY");
	const bytes = await readFile(path);
	const after = await lstat(path);
	if (
		before.ino !== after.ino ||
		before.dev !== after.dev ||
		before.size !== after.size ||
		before.mtimeMs !== after.mtimeMs
	)
		throw new WebUiServiceRefusal("CONFLICT");
	const content = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
	return { content, digest: modelFileDigest(content), document: document(content) };
}
/** Preserve protected subtrees without exposing values, executable sources or raw parse errors. */
export function publicModelDocument(input: Readonly<Record<string, unknown>>) {
	const protectedValues = new Map<string, unknown>();
	const protectedPaths: ModelConfigurationPath[] = [];
	const walk = (value: unknown, path: ModelConfigurationPath): unknown => {
		if (Array.isArray(value)) return value.map((child, index) => walk(child, [...path, index]));
		if (!isRecord(value)) return value;
		const result: Record<string, unknown> = Object.create(null);
		for (const key of Object.keys(value)) {
			const location = [...path, key];
			if (isProtectedModelField(location, value[key])) {
				protectedValues.set(JSON.stringify(location), value[key]);
				protectedPaths.push(location);
			} else result[key] = walk(value[key], location);
		}
		return result;
	};
	const value = decodeJson(walk(input, []));
	if (!isRecord(value)) throw new Error("Invalid model document root");
	return { document: value, protectedPaths, protectedValues };
}
/** Applying public edits can never consume the separate permission to change credentials. */
function applyCredentials(
	content: string,
	doc: ModelFileSnapshot["document"],
	change: ModelCredentialChange,
): string {
	const { provider, apiKey, headers } = change;
	const config = providerConfig(doc, provider);
	if (!config && !nativeProvider(provider)) throw new WebUiServiceRefusal("INVALID_REQUEST");
	const parent = ["providers", provider];
	const put = (path: string[], value: string | undefined) => {
		content = applyEdits(content, modify(content, [...parent, ...path], value, {}));
	};
	if (apiKey?.action === "set") put(["apiKey"], apiKey.value);
	if (apiKey?.action === "remove" && config && Object.hasOwn(config, "apiKey")) put(["apiKey"], undefined);
	if (headers) {
		const status = credentialStatus(provider, config);
		if (!status.headersEditable) throw new WebUiServiceRefusal("FORBIDDEN");
		const names = new Map(status.headerNames.map((name) => [name.toLowerCase(), name]));
		for (const { name, edit } of headers) {
			const key = name.toLowerCase(),
				existing = names.get(key);
			if (edit.action === "set") {
				put(["headers", existing ?? name], edit.value);
				names.set(key, existing ?? name);
			} else if (edit.action === "remove" && existing) {
				put(["headers", existing], undefined);
				names.delete(key);
			}
		}
		if (names.size > 64) throw new WebUiServiceRefusal("CAPACITY");
		if (!names.size && status.headerNames.length) put(["headers"], undefined);
	}
	// Pi rejects an empty override. Removing the last field restores the native definition.
	const next = providerConfig(document(content), provider);
	if (next && !Object.keys(next).length) put([], undefined);
	return content;
}

export function editModelFile(
	previous: ModelFileSnapshot,
	change: ModelConfigurationChange,
): ModelFileSnapshot {
	const protectedBefore = publicModelDocument(previous.document).protectedValues;
	const bom = previous.content.startsWith("\uFEFF") ? "\uFEFF" : "";
	let content = previous.content.slice(bom.length);
	try {
		for (const edit of change.edits)
			content = applyEdits(
				content,
				modify(content, [...edit.path], "value" in edit ? edit.value : undefined, {}),
			);
	} catch {
		throw new WebUiServiceRefusal("INVALID_REQUEST");
	}
	content = bom + content;
	const next = document(content);
	const protectedAfter = publicModelDocument(next).protectedValues;
	if (
		protectedBefore.size !== protectedAfter.size ||
		[...protectedBefore].some(
			([path, value]) =>
				!protectedAfter.has(path) || JSON.stringify(protectedAfter.get(path)) !== JSON.stringify(value),
		)
	)
		throw new WebUiServiceRefusal("FORBIDDEN");
	if (!change.credentials) return { content, digest: modelFileDigest(content), document: next };
	try {
		content = bom + applyCredentials(content.slice(bom.length), next, change.credentials);
	} catch (error) {
		if (error instanceof WebUiServiceRefusal) throw error;
		throw new WebUiServiceRefusal("INVALID_REQUEST");
	}
	return { content, digest: modelFileDigest(content), document: document(content) };
}
