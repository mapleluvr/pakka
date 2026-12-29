import { decodeOffers, modKey, modVersion } from "./mod.ts";
import type { ModOffer, ModAdmission } from "./mod.ts";
export { decodeOffers, decodeModContract, modKey, modVersion } from "./mod.ts";
import { identity } from "./index.ts";
import { POCKET_VERSION, decodePocketRequest } from "./pocket.ts";
import type { AgentRef, PocketFailure } from "./pocket.ts";
import { decodeManifest, frozen, isRecord, extensionId } from "./extensions.ts";
import type {
	ExtensionCall,
	ExtensionFacet,
	ExtensionJson,
	ExtensionOperation,
	ExtensionOperationRequest,
	ExtensionRegistration,
	ExtensionFacetControl,
	ExtensionControlIdentity,
	ExtensionControlReceipt,
} from "./extensions.ts";

import type {
	MaterialHandle,
	MaterialInfo,
	MaterialLookup,
	MaterialLocator,
	MaterialSource,
	MaterialRange,
} from "./material.ts";
export type MaterialCommand =
	| {
			readonly action: "head";
			readonly target: AgentRef;
			readonly source: Pick<MaterialSource, "extension" | "generation" | "resource">;
	  }
	| ({ readonly action: "publish"; readonly data: string; readonly previous: string | null } & MaterialInfo &
			MaterialLookup)
	| ({ readonly action: "lookup" } & MaterialLookup)
	| ({ readonly action: "revoke" } & MaterialLocator)
	| { readonly action: "check"; readonly handle: MaterialHandle }
	| ({ readonly action: "chunk"; readonly handle: MaterialHandle } & MaterialRange);
export type MaterialResult =
	| { readonly action: "head"; readonly previous: string }
	| {
			readonly action: "publish" | "lookup" | "check";
			readonly handle: MaterialHandle;
			readonly requestId: string;
	  }
	| {
			readonly action: "chunk";
			readonly id: string;
			readonly offset: number;
			readonly data: string;
			readonly nextOffset: number | null;
	  }
	| { readonly action: "revoke"; readonly id: string };

export const EXTENSION_VERSION = 3;

export type ExtensionCommandEnvelope =
	| { readonly op: "material"; readonly input: MaterialCommand }
	| { readonly op: "list"; readonly target?: AgentRef }
	| {
			readonly op: "admission";
			readonly target: AgentRef;
			readonly offers: readonly ModOffer[];
			readonly channel?: string;
	  }
	| { readonly op: "call"; readonly call: ExtensionCall; readonly proof?: string; readonly channel?: string }
	| { readonly op: "operation"; readonly id: string }
	| { readonly op: "operationByRequest"; readonly request: ExtensionOperationRequest }
	| { readonly op: "control"; readonly change: ExtensionFacetControl }
	| { readonly op: "controlByRequest"; readonly original: ExtensionControlIdentity };
export interface ExtensionRequest {
	readonly version: typeof EXTENSION_VERSION;
	readonly requestId: string;
	readonly command: ExtensionCommandEnvelope;
}
export type ExtensionResult =
	| { readonly kind: "material"; readonly value: MaterialResult }
	| { readonly kind: "admission"; readonly report: ModAdmission; readonly proof?: string }
	| { readonly kind: "registrations"; readonly registrations: readonly ExtensionRegistration[] }
	| { readonly kind: "operation"; readonly operation: ExtensionOperation }
	| { readonly kind: "control"; readonly receipt: ExtensionControlReceipt }
	| { readonly kind: "control-operation"; readonly receipt: ExtensionControlReceipt | null };
export type ExtensionResponse = {
	readonly version: typeof EXTENSION_VERSION;
	readonly requestId: string;
	readonly serverId: string;
} & ({ readonly result: ExtensionResult } | { readonly error: PocketFailure });
function shape(
	value: unknown,
	required: readonly string[],
	optional: readonly string[] = [],
): asserts value is Record<string, unknown> {
	if (
		!isRecord(value) ||
		required.some((key) => !Object.hasOwn(value, key)) ||
		Object.keys(value).some((key) => ![...required, ...optional].includes(key))
	)
		throw new Error("Invalid closed extension envelope");
}
export function decodeJson(value: unknown, depth = 0): ExtensionJson {
	if (depth > 16) throw new Error("Extension JSON depth exceeded");
	if (
		value === null ||
		typeof value === "boolean" ||
		(typeof value === "string" && value.length <= 262144) ||
		(typeof value === "number" && Number.isFinite(value))
	)
		return value;
	if (Array.isArray(value) && value.length <= 8192 && Object.keys(value).length === value.length)
		return frozen(value.map((item) => decodeJson(item, depth + 1)));
	if (
		isRecord(value) &&
		Object.keys(value).length <= 512 &&
		!Object.keys(value).some((key) => ["__proto__", "constructor", "prototype"].includes(key))
	)
		return frozen(
			Object.fromEntries(Object.entries(value).map(([key, child]) => [key, decodeJson(child, depth + 1)])),
		);
	throw new Error("Invalid bounded extension JSON");
}
export function decodeTarget(target: unknown): AgentRef {
	const request = decodePocketRequest({
		version: POCKET_VERSION,
		requestId: "extension-target",
		command: { op: "read", target },
	});
	if (request.command.op !== "read") throw new Error("Invalid extension target");
	return request.command.target;
}
export function isExtensionFacet(value: unknown): value is ExtensionFacet {
	return typeof value === "string" && ["agent", "backend", "webui", "client"].includes(value);
}
export function decodeRegistration(value: unknown): ExtensionRegistration {
	shape(value, ["manifest", "generation", "facet", "phase"]);
	const manifest = decodeManifest(value.manifest);
	if (
		!isExtensionFacet(value.facet) ||
		!manifest.facets[value.facet] ||
		!identity(value.generation) ||
		!["ready", "disabled", "unknown"].some((phase) => phase === value.phase)
	)
		throw Error("Invalid facet registration");
	// SAFETY: closed manifest, facet selection, generation and phase have all been validated.
	return frozen(structuredClone(value)) as unknown as ExtensionRegistration;
}
export function decodeControlIdentity(value: unknown): ExtensionControlIdentity {
	shape(value, ["extension", "facet", "requestId"]);
	if (!extensionId(value.extension) || !isExtensionFacet(value.facet) || !identity(value.requestId))
		throw Error("Invalid facet control identity");
	// SAFETY: every closed identity field was checked above.
	return frozen(structuredClone(value)) as unknown as ExtensionControlIdentity;
}
export function decodeFacetControl(value: unknown): ExtensionFacetControl {
	shape(value, ["extension", "facet", "action", "expectedGeneration", "requestId"]);
	decodeControlIdentity({ extension: value.extension, facet: value.facet, requestId: value.requestId });
	if (
		!identity(value.expectedGeneration) ||
		!["enable", "disable", "reload"].some((action) => action === value.action)
	)
		throw Error("Invalid facet control");
	// SAFETY: closed original identity, action and expected generation were checked above.
	return frozen(structuredClone(value)) as unknown as ExtensionFacetControl;
}
export function decodeControlReceipt(value: unknown): ExtensionControlReceipt {
	shape(
		value,
		["extension", "facet", "action", "expectedGeneration", "requestId", "actorId", "state"],
		["publication"],
	);
	decodeFacetControl({
		extension: value.extension,
		facet: value.facet,
		action: value.action,
		expectedGeneration: value.expectedGeneration,
		requestId: value.requestId,
	});
	if (!identity(value.actorId) || !["done", "unknown"].some((state) => state === value.state))
		throw Error("Invalid facet control receipt");
	if (value.state === "done") {
		const row = value.publication;
		shape(row, ["version", "generation", "phase"]);
		if (
			typeof row.version !== "string" ||
			!/^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(row.version) ||
			!identity(row.generation) ||
			!["ready", "disabled"].some((phase) => phase === row.phase)
		)
			throw Error("Invalid facet publication");
	} else if ("publication" in value) throw Error("Unconfirmed facet result");
	// SAFETY: closed receipt, original identity and matching publication were checked above.
	return frozen(structuredClone(value)) as unknown as ExtensionControlReceipt;
}
const materialId = (v: unknown): v is string => typeof v === "string" && /^[a-zA-Z0-9_.:-]{1,128}$/.test(v);
const whole = (v: unknown, max: number, min = 0): v is number =>
	typeof v === "number" && Number.isSafeInteger(v) && v >= min && v <= max;
function validData(v: unknown, limit: number) {
	if (
		typeof v !== "string" ||
		v.length === 0 ||
		v.length > Math.ceil(limit / 3) * 4 ||
		v.length % 4 !== 0 ||
		/[^a-zA-Z0-9+/]/.test(v.replace(/={1,2}$/, ""))
	)
		return false;
	return (v.length / 4) * 3 - (v.endsWith("==") ? 2 : v.endsWith("=") ? 1 : 0) <= limit;
}
function invalidMaterial(): never {
	throw new Error("Invalid material envelope");
}
function sourceFields(value: unknown, head: boolean, mediaType?: unknown) {
	shape(
		value,
		["extension", "generation", "resource", ...(head ? [] : ["revision"])],
		mediaType === "image/png" ? ["region"] : [],
	);
	if (
		!extensionId(value.extension) ||
		!identity(value.generation) ||
		!materialId(value.resource) ||
		(!head && !materialId(value.revision))
	)
		invalidMaterial();
	if (mediaType === "image/png") {
		const box = value.region;
		shape(box, ["x", "y", "width", "height"]);
		if (
			!whole(box.x, 1_000_000) ||
			!whole(box.y, 1_000_000) ||
			!whole(box.width, 4096, 1) ||
			!whole(box.height, 4096, 1) ||
			box.width * box.height > 1_048_576
		)
			invalidMaterial();
	}
}
function materialInfo(value: Record<string, unknown>) {
	decodeTarget(value.target);
	if (
		(value.mediaType !== "image/png" && value.mediaType !== "text/plain") ||
		(value.mode !== "snapshot" && value.mode !== "reference") ||
		typeof value.note !== "string" ||
		value.note.length > 512 ||
		/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(value.note)
	)
		invalidMaterial();
	sourceFields(value.source, false, value.mediaType);
}
const infoFields = ["target", "source", "mediaType", "mode", "note"];
function handleFields(value: unknown, serverId?: string) {
	shape(value, [...infoFields, "id", "serverId", "actorId", "sha256", "byteLength", "expiresAt"]);
	materialInfo(value);
	if (
		!identity(value.id) ||
		!identity(value.actorId) ||
		!identity(value.serverId) ||
		(serverId !== undefined && value.serverId !== serverId) ||
		typeof value.sha256 !== "string" ||
		!/^[a-f0-9]{64}$/.test(value.sha256) ||
		!whole(value.byteLength, 196608, 1) ||
		!whole(value.expiresAt, Number.MAX_SAFE_INTEGER, 1)
	)
		invalidMaterial();
}
export function decodeMaterialCommand(v: unknown): MaterialCommand {
	if (!isRecord(v)) invalidMaterial();
	switch (v.action) {
		case "head":
			shape(v, ["action", "target", "source"]);
			decodeTarget(v.target);
			sourceFields(v.source, true);
			break;
		case "publish":
			shape(v, ["action", ...infoFields, "data", "requestId", "previous"]);
			materialInfo(v);
			if (
				!materialId(v.requestId) ||
				(v.previous !== null && !identity(v.previous)) ||
				!validData(v.data, 196608)
			)
				invalidMaterial();
			break;
		case "lookup":
			shape(v, ["action", "target", "requestId"]);
			decodeTarget(v.target);
			if (!materialId(v.requestId)) invalidMaterial();
			break;
		case "revoke":
			shape(v, ["action", "target", "id"]);
			decodeTarget(v.target);
			if (!identity(v.id)) invalidMaterial();
			break;
		case "check":
			shape(v, ["action", "handle"]);
			handleFields(v.handle);
			break;
		case "chunk":
			shape(v, ["action", "handle", "offset", "length"]);
			handleFields(v.handle);
			if (!whole(v.offset, 196607) || !whole(v.length, 32768, 1)) invalidMaterial();
			break;
		default:
			invalidMaterial();
	}
	// SAFETY: each action and all nested closed values have been validated above.
	return frozen(structuredClone(v)) as MaterialCommand;
}
function materialResult(v: unknown, serverId: string) {
	if (!isRecord(v)) invalidMaterial();
	switch (v.action) {
		case "head":
			shape(v, ["action", "previous"]);
			if (!identity(v.previous)) invalidMaterial();
			break;
		case "publish":
		case "lookup":
		case "check":
			shape(v, ["action", "handle", "requestId"]);
			handleFields(v.handle, serverId);
			if (!materialId(v.requestId)) invalidMaterial();
			break;
		case "chunk":
			shape(v, ["action", "id", "offset", "data", "nextOffset"]);
			if (
				!identity(v.id) ||
				!whole(v.offset, 196607) ||
				!validData(v.data, 32768) ||
				(v.nextOffset !== null && !whole(v.nextOffset, 196607, 1))
			)
				invalidMaterial();
			break;
		case "revoke":
			shape(v, ["action", "id"]);
			if (!identity(v.id)) invalidMaterial();
			break;
		default:
			invalidMaterial();
	}
}

export function decodeExtensionRequest(value: unknown): ExtensionRequest {
	shape(value, ["version", "requestId", "command"]);
	if (value.version !== EXTENSION_VERSION || !identity(value.requestId))
		throw new Error("Invalid extension protocol version/request");
	const command = value.command;
	if (!isRecord(command)) throw new Error("Invalid extension command");
	switch (command.op) {
		case "material":
			shape(command, ["op", "input"]);
			decodeMaterialCommand(command.input);
			break;
		case "list":
			shape(command, ["op"], ["target"]);
			if (command.target !== undefined) decodeTarget(command.target);
			break;
		case "operationByRequest": {
			shape(command, ["op", "request"]);
			const request = command.request;
			shape(request, ["extension", "requestId"], ["target"]);
			if (!extensionId(request.extension) || !identity(request.requestId))
				throw new Error("Invalid original extension request");
			if (request.target !== undefined) decodeTarget(request.target);
			break;
		}
		case "operation":
			shape(command, ["op", "id"]);
			if (!identity(command.id)) throw new Error("Invalid extension operation id");
			break;
		case "control":
			shape(command, ["op", "change"]);
			decodeFacetControl(command.change);
			break;
		case "controlByRequest":
			shape(command, ["op", "original"]);
			decodeControlIdentity(command.original);
			break;
		case "admission":
			shape(command, ["op", "target", "offers"], ["channel"]);
			if ("channel" in command && !identity(command.channel)) throw Error("Invalid admission channel");
			decodeTarget(command.target);
			decodeOffers(command.offers);
			break;
		case "call": {
			shape(command, ["op", "call"], ["proof", "channel"]);
			if ("channel" in command && (!identity(command.channel) || !("proof" in command)))
				throw Error("Invalid admission channel");
			if ("proof" in command && !identity(command.proof)) throw Error("Invalid admission proof");
			const call = command.call;
			shape(call, ["extension", "generation", "action", "requestId", "input"], ["target"]);
			if (
				!extensionId(call.extension) ||
				!extensionId(call.action) ||
				!identity(call.requestId) ||
				typeof call.generation !== "string" ||
				!/^[A-Za-z0-9_.:-]{1,256}$/.test(call.generation)
			)
				throw new Error("Invalid extension call identity");
			decodeJson(call.input);
			if (call.target !== undefined) decodeTarget(call.target);
			break;
		}
		default:
			throw new Error("Unsupported extension command");
	}
	// SAFETY: every closed command variant and nested call/target/finite JSON input was validated above.
	return frozen(structuredClone(value)) as unknown as ExtensionRequest;
}
export function decodeOperation(value: unknown): ExtensionOperation {
	shape(value, ["id", "extension", "action", "actorId", "requestId", "state"], ["value"]);
	if (
		![value.id, value.actorId, value.requestId].every(identity) ||
		!extensionId(value.extension) ||
		!extensionId(value.action) ||
		!["done", "unknown"].some((state) => state === value.state)
	)
		throw new Error("Invalid extension operation");
	if (value.state === "done") decodeJson(value.value);
	else if (value.value !== undefined) throw new Error("Unconfirmed extension value");
	// SAFETY: closed row identity, state and optional result obey the validated operation vocabulary.
	return frozen(structuredClone(value)) as unknown as ExtensionOperation;
}
function validateAdmission(report: unknown, serverId: string) {
	shape(report, ["api", "serverId", "actorId", "target", "revision", "actions", "session"]);
	if (
		report.api !== 1 ||
		report.serverId !== serverId ||
		!identity(report.actorId) ||
		!identity(report.revision) ||
		!Array.isArray(report.actions) ||
		report.actions.length > 512
	)
		throw Error("Invalid admission report");
	const target = decodeTarget(report.target),
		session = report.session;
	shape(session, ["sessionId", "writer", "requirements"]);
	if (
		session.sessionId !== target.sessionId ||
		(session.writer !== "owned" && session.writer !== "unavailable") ||
		!Array.isArray(session.requirements) ||
		session.requirements.length > 256
	)
		throw Error("Invalid admission scope");
	const keys = new Set<string>();
	for (const r of session.requirements) {
		shape(r, ["extension", "key", "version", "read", "write", "resume", "pending"]);
		if (
			!extensionId(r.extension) ||
			!modKey(r.key) ||
			!modVersion(r.version) ||
			[r.read, r.write, r.resume, r.pending].some((b) => typeof b !== "boolean") ||
			keys.has(r.extension)
		)
			throw Error("Invalid Mod dependency");
		keys.add(r.extension);
	}
	keys.clear();
	for (const a of report.actions) {
		shape(a, ["extension", "action", "version", "generation", "allowed", "reason", "selected"], ["requires"]);
		const offers = "requires" in a ? decodeOffers([a.requires])[0] : undefined;
		if (
			!extensionId(a.extension) ||
			!extensionId(a.action) ||
			!identity(a.generation) ||
			!modVersion(a.version) ||
			keys.has(a.extension + ":" + a.action) ||
			!["protocol", "ready", "write", "read", "pending", "unavailable"].some((k) => k === a.reason) ||
			a.allowed !== (a.reason === "ready") ||
			(a.selected !== null && (!modVersion(a.selected) || !offers?.versions.includes(a.selected))) ||
			(a.allowed && (session.writer !== "owned" || !!offers !== (a.selected !== null)))
		)
			throw Error("Invalid Mod decision");
		keys.add(a.extension + ":" + a.action);
	}
}
export function decodeExtensionResponse(value: unknown, requestId: string): ExtensionResponse {
	if (
		!isRecord(value) ||
		!identity(value.serverId) ||
		value.version !== EXTENSION_VERSION ||
		value.requestId !== requestId
	)
		throw new Error("Uncorrelated extension response");
	if ("error" in value) {
		shape(value, ["version", "requestId", "serverId", "error"]);
		const error = value.error;
		shape(error, ["code", "outcome", "message"]);
		if (
			![
				"INVALID_REQUEST",
				"VERSION_MISMATCH",
				"UNAUTHORIZED",
				"FORBIDDEN",
				"CONFLICT",
				"CAPACITY",
				"UNKNOWN",
				"UNSUPPORTED",
			].some((code) => code === error.code) ||
			!["denied", "unknown"].some((outcome) => outcome === error.outcome) ||
			typeof error.message !== "string" ||
			error.message.length > 256
		)
			throw new Error("Invalid extension failure");
	} else {
		shape(value, ["version", "requestId", "serverId", "result"]);
		const result = value.result;
		if (!isRecord(result)) throw new Error("Invalid extension result");
		if (result.kind === "material") {
			shape(result, ["kind", "value"]);
			materialResult(result.value, value.serverId);
		} else if (result.kind === "admission") {
			shape(result, ["kind", "report"], ["proof"]);
			if ("proof" in result && !identity(result.proof)) throw Error("Invalid admission proof");
			validateAdmission(result.report, value.serverId);
		} else if (result.kind === "registrations") {
			shape(result, ["kind", "registrations"]);
			if (!Array.isArray(result.registrations) || result.registrations.length > 256)
				throw new Error("Invalid finite registration list");
			const keys = new Set<string>();
			for (const item of result.registrations) {
				const row = decodeRegistration(item),
					key = row.manifest.id + ":" + row.facet;
				if (keys.has(key)) throw Error("Duplicate facet registration");
				keys.add(key);
			}
		} else if (result.kind === "operation") {
			shape(result, ["kind", "operation"]);
			decodeOperation(result.operation);
		} else if (result.kind === "control" || result.kind === "control-operation") {
			shape(result, ["kind", "receipt"]);
			if (result.kind === "control" || result.receipt !== null) decodeControlReceipt(result.receipt);
		} else throw new Error("Unsupported extension result");
	}
	// SAFETY: correlated envelope and the complete finite result/failure variant were decoded above.
	return frozen(structuredClone(value)) as unknown as ExtensionResponse;
}
