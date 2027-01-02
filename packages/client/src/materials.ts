import type {
	MaterialPublish,
	MaterialHandle,
	MaterialLookup,
	MaterialOrigin,
	MaterialRange,
	MaterialLocator,
	MaterialInfo,
	MaterialChunk,
} from "@pakka/protocol/extensions";
import type {
	MaterialCommand,
	MaterialResult,
	ExtensionCommandEnvelope,
	ExtensionResult,
} from "@pakka/protocol/extension-rpc";
import { PocketRemoteError, type PocketRequestOptions } from "./pocket.ts";

/** A receipt identifies an earlier publication. Only read/check authorize consumption. */
export interface MaterialClient {
	head(input: MaterialOrigin, options?: PocketRequestOptions): Promise<string | null>;
	publish(input: MaterialPublish, options?: PocketRequestOptions): Promise<MaterialHandle>;
	lookup(input: MaterialLookup, options?: PocketRequestOptions): Promise<MaterialHandle>;
	check(handle: MaterialHandle, options?: PocketRequestOptions): Promise<MaterialHandle>;
	chunk(handle: MaterialHandle, range: MaterialRange, options?: PocketRequestOptions): Promise<MaterialChunk>;
	read(handle: MaterialHandle, options?: PocketRequestOptions): Promise<Uint8Array>;
	revoke(input: MaterialLocator, options?: PocketRequestOptions): Promise<void>;
}

const targetKey = ({ target: t }: MaterialLocator | MaterialLookup | MaterialInfo) =>
	JSON.stringify([t.sessionId, t.conversationId, t.incarnation, t.profile, t.key]);
function infoKey(input: MaterialInfo) {
	const { source: s, mode, mediaType, note } = input,
		b = s.region;
	return JSON.stringify([
		targetKey(input),
		s.extension,
		s.generation,
		s.resource,
		s.revision,
		b && [b.x, b.y, b.width, b.height],
		mode,
		mediaType,
		note,
	]);
}
async function digest(bytes: Uint8Array) {
	const hash = await globalThis.crypto.subtle.digest("SHA-256", new Uint8Array(bytes));
	return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, "0")).join("");
}
function encode(bytes: Uint8Array) {
	let s = "";
	for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192));
	return btoa(s);
}
function unknown(options: PocketRequestOptions): never {
	throw new PocketRemoteError("UNKNOWN", "unknown", options.requestId ?? "unconfirmed");
}

export function materialClient(
	request: (command: ExtensionCommandEnvelope, input?: PocketRequestOptions) => Promise<ExtensionResult>,
	person: () => string | null,
): MaterialClient {
	const call = async (input: MaterialCommand, options: PocketRequestOptions): Promise<MaterialResult> => {
		const result = await request({ op: "material", input }, options);
		if (
			result.kind !== "material" ||
			result.value.action !== input.action ||
			(options.signal?.aborted && input.action !== "publish" && input.action !== "revoke")
		)
			unknown(options);
		const value = result.value;
		if ("handle" in value && person() !== null && value.handle.actorId !== person()) unknown(options);
		return value;
	};
	const check = async (handle: MaterialHandle, options: PocketRequestOptions = {}) => {
		const expected = structuredClone(handle);
		const value = await call({ action: "check", handle: expected }, options);
		if (value.action !== "check") unknown(options);
		const h = value.handle;
		if (
			h.id !== expected.id ||
			h.actorId !== expected.actorId ||
			h.serverId !== expected.serverId ||
			h.expiresAt !== expected.expiresAt ||
			h.sha256 !== expected.sha256 ||
			h.byteLength !== expected.byteLength ||
			infoKey(h) !== infoKey(expected)
		)
			unknown(options);
		return h;
	};
	const chunk = async (
		handle: MaterialHandle,
		{ offset, length }: MaterialRange,
		options: PocketRequestOptions = {},
	): Promise<MaterialChunk> => {
		const { id, byteLength } = handle;
		const value = await call({ action: "chunk", handle, offset, length }, options);
		const end = Math.min(byteLength, offset + length);
		if (
			value.action !== "chunk" ||
			value.id !== id ||
			value.offset !== offset ||
			value.nextOffset !== (end < byteLength ? end : null)
		)
			unknown(options);
		const bytes = Uint8Array.from(atob(value.data), (c) => c.charCodeAt(0));
		if (bytes.byteLength !== end - offset || encode(bytes) !== value.data) unknown(options);
		return { bytes, nextOffset: value.nextOffset };
	};
	return Object.freeze<MaterialClient>({
		async head({ target, source: { extension, generation, resource } }, options = {}) {
			const value = await call(
				{ action: "head", target, source: { extension, generation, resource } },
				options,
			);
			if (value.action !== "head") unknown(options);
			return value.previous;
		},
		async publish(input, options = {}) {
			if (
				!(input.bytes instanceof Uint8Array) ||
				input.bytes.byteLength < 1 ||
				input.bytes.byteLength > 196608
			)
				throw new PocketRemoteError("INVALID_REQUEST", "denied", options.requestId ?? input.requestId);
			const { bytes, ...meta } = structuredClone(input);
			const data = encode(bytes);
			const hash = await digest(bytes);
			const value = await call({ action: "publish", ...meta, data }, options);
			if (
				value.action !== "publish" ||
				value.requestId !== meta.requestId ||
				infoKey(value.handle) !== infoKey(meta) ||
				value.handle.sha256 !== hash ||
				value.handle.byteLength !== bytes.byteLength
			)
				unknown(options);
			return value.handle;
		},
		async lookup(input, options = {}) {
			const { requestId, target } = structuredClone(input);
			const value = await call({ action: "lookup", requestId, target }, options);
			if (
				value.action !== "lookup" ||
				value.requestId !== requestId ||
				targetKey(value.handle) !== targetKey({ requestId, target })
			)
				unknown(options);
			return value.handle;
		},
		check,
		chunk,
		async read(handle, options = {}) {
			const expected = structuredClone(handle);
			const valid = await check(expected, options);
			const bytes = new Uint8Array(valid.byteLength);
			let offset = 0;
			while (offset < bytes.length) {
				const part = await chunk(valid, { offset, length: 32768 }, options);
				bytes.set(part.bytes, offset);
				offset += part.bytes.length;
			}
			if ((await digest(bytes)) !== valid.sha256) unknown(options);
			await check(valid, options);
			return bytes;
		},
		async revoke({ target, id }, options = {}) {
			const value = await call({ action: "revoke", target, id }, options);
			if (value.action !== "revoke" || value.id !== id) unknown(options);
		},
	});
}
