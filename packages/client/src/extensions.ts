import { deviceTransport, remoteTransportMode, validateTransportOptions } from "./device-transport.ts";
import { checkStart, PocketRemoteError, rpcAttempt } from "./rpc-attempt.ts";
import { identity } from "@pakka/protocol";
import type { PocketClientOptions, PocketRequestOptions } from "./pocket.ts";
import type { AgentRef } from "@pakka/protocol/pocket";
import { decodeValue, extensionId, publicPath } from "@pakka/protocol/extensions";
import type {
	ExtensionCall,
	ExtensionOperation,
	ExtensionOperationRequest,
	ExtensionRegistration,
	ExtensionFacetControl,
	ExtensionControlIdentity,
	ExtensionControlReceipt,
} from "@pakka/protocol/extensions";
import {
	decodeExtensionRequest,
	decodeExtensionResponse,
	EXTENSION_VERSION,
} from "@pakka/protocol/extension-rpc";
import type { ExtensionCommandEnvelope, ExtensionResult } from "@pakka/protocol/extension-rpc";

import type { ModOffer, ModAdmission } from "@pakka/protocol/extensions";
export type { ModOffer, ModAdmission, ModRequirement } from "@pakka/protocol/extensions";
import { materialClient, type MaterialClient } from "./materials.ts";
export type { MaterialClient } from "./materials.ts";
export type {
	MaterialPublish,
	MaterialHandle,
	MaterialLookup,
	MaterialOrigin,
	MaterialInfo,
	MaterialMode,
	MaterialSource,
	MaterialRange,
	MaterialChunk,
	MaterialLocator,
} from "@pakka/protocol/extensions";
export interface ExtensionClient {
	readonly materials?: MaterialClient;
	/** A new selection replaces this client’s proof for the exact target. No effect is retried. */
	admission?(
		target: AgentRef,
		offers: readonly ModOffer[],
		options?: PocketRequestOptions,
	): Promise<ModAdmission>;
	/** Exact public asset URL with complete Session/Conversation identity; no authority is granted. */
	assetUrl(
		extension: string,
		facet: "webui" | "client",
		generation: string,
		path: string,
		target?: Pick<AgentRef, "sessionId" | "conversationId">,
	): string;
	list(target?: AgentRef, options?: PocketRequestOptions): Promise<readonly ExtensionRegistration[]>;
	call(input: ExtensionCall, options?: PocketRequestOptions): Promise<ExtensionOperation>;
	operation(id: string, options?: PocketRequestOptions): Promise<ExtensionOperation>;
	operationByRequest(
		request: ExtensionOperationRequest,
		options?: PocketRequestOptions,
	): Promise<ExtensionOperation>;
	control(change: ExtensionFacetControl, options?: PocketRequestOptions): Promise<ExtensionControlReceipt>;
	/** Queries only: null/unknown never authorizes replay of a control. */
	controlByRequest(
		original: ExtensionControlIdentity,
		options?: PocketRequestOptions,
	): Promise<ExtensionControlReceipt | null>;
}
/** A Backend service binding, separate from UI instance operations and Client-facet module loading. */
export interface ExtensionServiceBinding {
	readonly extensionId: string;
	readonly personId: string;
	/** Current HTTP handshake identity; not a persistent business receipt identity. */
	readonly serverId: string;
	readonly target?: AgentRef;
	readonly signal: AbortSignal;
	/** Select an explicit Conversation for this extension. Authority remains with the server; UI lifetime is inherited. */
	forConversation(target: AgentRef, options?: Pick<PocketRequestOptions, "signal">): ExtensionServiceBinding;
	call(
		action: string,
		input?: import("@pakka/protocol/extensions").ExtensionJson,
		options?: PocketRequestOptions,
	): Promise<ExtensionOperation>;
	operation(id: string, options?: PocketRequestOptions): Promise<ExtensionOperation>;
	operationByRequest(requestId: string, options?: PocketRequestOptions): Promise<ExtensionOperation>;
}

/** Bind an already checked client. New calls read the current Backend publication; receipt queries do not depend on its phase/generation. */
export function bindExtensionService(
	client: ExtensionClient,
	input: {
		readonly extensionId: string;
		readonly personId: string;
		readonly serverId: string;
		readonly target?: AgentRef;
		readonly signal: AbortSignal;
		readonly backend: () => ExtensionRegistration | undefined;
	},
): ExtensionServiceBinding {
	if (!extensionId(input.extensionId) || !identity(input.personId) || !identity(input.serverId))
		throw new Error("Invalid extension service identity");
	const extension = input.extensionId;
	let target: AgentRef | undefined;
	if (input.target) {
		const command = decodeExtensionRequest({
			version: EXTENSION_VERSION,
			requestId: "service-binding",
			command: { op: "list", target: input.target },
		}).command;
		if (command.op !== "list" || !command.target) throw new Error("Invalid Conversation binding");
		target = Object.freeze({ ...command.target });
	}
	const optionsFor = (options: PocketRequestOptions = {}): PocketRequestOptions => ({
		...options,
		signal: AbortSignal.any([input.signal, ...(options.signal ? [options.signal] : [])]),
	});
	async function correlated(result: Promise<ExtensionOperation>) {
		const operation = await result;
		if (operation.extension !== extension || operation.actorId !== input.personId)
			throw new PocketRemoteError("UNKNOWN", "unknown", operation.requestId);
		return operation;
	}
	return Object.freeze<ExtensionServiceBinding>({
		extensionId: extension,
		personId: input.personId,
		serverId: input.serverId,
		target,
		signal: input.signal,
		forConversation(ref, options = {}) {
			return bindExtensionService(client, {
				...input,
				target: ref,
				signal: optionsFor(options).signal!,
			});
		},
		async call(action, value = {}, options = {}) {
			const requestId = options.requestId ?? globalThis.crypto.randomUUID();
			checkStart("extension-rpc", requestId, input.signal.aborted ? input.signal : options.signal);
			const backend = input.backend();
			if (backend?.facet !== "backend" || backend.manifest.id !== extension || backend.phase !== "ready")
				return Promise.reject(new PocketRemoteError("UNSUPPORTED", "denied", requestId));
			return correlated(
				client.call(
					{
						extension,
						generation: backend.generation,
						action,
						input: value,
						requestId,
						...(target ? { target } : {}),
					},
					optionsFor({ ...options, requestId }),
				),
			);
		},
		operation(id, options) {
			return correlated(client.operation(id, optionsFor(options)));
		},
		operationByRequest(requestId, options) {
			return correlated(
				client.operationByRequest(
					{ extension, requestId, ...(target ? { target } : {}) },
					optionsFor(options),
				),
			);
		},
	});
}

/** Explicit same-origin capability client; reads no token/configuration at import and never retries a mutation. */
export function createExtensionClient(
	options: PocketClientOptions & {
		readonly personId?: () => string | null;
		readonly serverId?: () => string | null;
	},
): ExtensionClient {
	validateTransportOptions(options);
	let endpoint: URL;
	try {
		endpoint = new URL(options.endpoint);
	} catch {
		throw new Error("Invalid extension endpoint");
	}
	if (
		!["http:", "https:"].includes(endpoint.protocol) ||
		!["/pocket/extensions/rpc", "/pakka-webui/extensions/rpc"].includes(endpoint.pathname) ||
		endpoint.username ||
		endpoint.password ||
		endpoint.search ||
		endpoint.hash ||
		(!remoteTransportMode(options) &&
			typeof globalThis.location !== "undefined" &&
			globalThis.location.origin !== endpoint.origin)
	)
		throw new Error("Explicit same-origin extension endpoint required");
	const timeoutMs = options.timeoutMs ?? 10000;
	if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 60000)
		throw new Error("Invalid finite extension deadline");
	const url = endpoint.href;
	const independent = remoteTransportMode(options) || endpoint.pathname === "/pakka-webui/extensions/rpc";
	let serverId: string | undefined;
	const declarations = new Map<string, ExtensionRegistration>();
	// An opaque instance label, never a credential. Unnegotiated calls keep their existing wire shape.
	let channel: string | undefined;
	const selections = new Map<
		string,
		{ proof?: string; ready?: Promise<unknown>; actions?: ModAdmission["actions"] }
	>();
	const scope = (t: AgentRef) =>
		JSON.stringify([t.sessionId, t.conversationId, t.key, t.profile, t.incarnation]);
	async function request(
		command: ExtensionCommandEnvelope,
		input: PocketRequestOptions = {},
	): Promise<ExtensionResult> {
		const requestId = input.requestId ?? globalThis.crypto.randomUUID(),
			encoded = decodeExtensionRequest({ version: EXTENSION_VERSION, requestId, command });
		const rpc = rpcAttempt("extension-rpc", requestId, input.signal);
		const personId = options.personId?.() ?? null;
		const expectedServer = options.serverId?.() ?? serverId;
		if (independent && (!identity(personId) || !identity(expectedServer)))
			rpc.fail("prepare", "binding", "FORBIDDEN");
		try {
			const transport = deviceTransport(options);
			const { raw, ok } = await rpc.send(
				options.fetch ?? fetch,
				url,
				{
					method: "POST",
					headers: {
						"Content-Type": "application/json",
						...transport.headers,
						...(independent ? { "X-Pakka-Person": personId!, "X-Pakka-Server": expectedServer! } : {}),
					},
					body: JSON.stringify(encoded),
					credentials: transport.credentials,
					cache: "no-store",
					redirect: "error",
				},
				timeoutMs,
				2097152,
			);
			rpc.checkVersion(raw, EXTENSION_VERSION);
			const decoded = decodeExtensionResponse(raw, requestId);
			if (expectedServer && decoded.serverId !== expectedServer) rpc.fail("correlate", "identity");
			if (
				(options.personId && options.personId() !== personId) ||
				(options.serverId && options.serverId() !== expectedServer)
			)
				rpc.fail("correlate", "binding");
			rpc.match();
			if ("error" in decoded)
				return rpc.fail("service", "service", decoded.error.code, decoded.error.outcome);
			if (!ok) rpc.fail("correlate", "http");
			const op = encoded.command,
				result = decoded.result;
			if (!matches(op, result, personId)) rpc.fail("correlate", "result");
			if (
				op.op !== "call" &&
				op.op !== "control" &&
				!(op.op === "material" && (op.input.action === "publish" || op.input.action === "revoke"))
			)
				rpc.current("adopt");
			serverId = decoded.serverId;
			return decoded.result;
		} catch (error) {
			return rpc.failed(error);
		} finally {
			rpc.finish();
		}
	}
	function matches(command: ExtensionCommandEnvelope, result: ExtensionResult, actor: string | null) {
		if (result.kind === "operation" && actor && result.operation.actorId !== actor) return false;
		switch (command.op) {
			case "list":
				return result.kind === "registrations";
			case "admission":
				return result.kind === "admission";
			case "material":
				return result.kind === "material" && result.value.action === command.input.action;
			case "operation":
				return result.kind === "operation" && result.operation.id === command.id;
			case "operationByRequest":
				return (
					result.kind === "operation" &&
					result.operation.extension === command.request.extension &&
					result.operation.requestId === command.request.requestId
				);
			case "call": {
				const { call } = command;
				if (
					result.kind !== "operation" ||
					result.operation.extension !== call.extension ||
					result.operation.action !== call.action ||
					result.operation.requestId !== call.requestId
				)
					return false;
				const action = declarations
					.get(call.extension + ":" + call.generation)
					?.manifest.actions.find((row) => row.id === call.action);
				if (result.operation.state === "done" && action) decodeValue(action.output, result.operation.value);
				return true;
			}
			case "control":
			case "controlByRequest": {
				if (result.kind !== (command.op === "control" ? "control" : "control-operation")) return false;
				const row = result.receipt;
				if (!row) return command.op === "controlByRequest";
				const original = command.op === "control" ? command.change : command.original;
				return (
					row.extension === original.extension &&
					row.facet === original.facet &&
					row.requestId === original.requestId &&
					(!options.personId || row.actorId === actor) &&
					(command.op === "controlByRequest" ||
						(row.action === command.change.action &&
							row.expectedGeneration === command.change.expectedGeneration))
				);
			}
		}
	}
	const unknown = (requestId?: string): never => {
		throw new PocketRemoteError("UNKNOWN", "unknown", requestId ?? "unconfirmed");
	};
	const correlated = (operation: ExtensionOperation, input: PocketRequestOptions) => {
		const personId = options.personId?.();
		if (personId && operation.actorId !== personId) unknown(input.requestId);
		return operation;
	};
	return Object.freeze({
		materials: materialClient(request, () => options.personId?.() ?? null),
		admission: async (target: AgentRef, offers: readonly ModOffer[], input: PocketRequestOptions = {}) => {
			checkStart("extension-rpc", input.requestId ?? "unconfirmed", input.signal);
			const key = scope(target),
				previous = selections.get(key);
			const turn: { proof?: string; ready?: Promise<unknown>; actions?: ModAdmission["actions"] } = {};
			if (!previous && selections.size >= 256) selections.delete(selections.keys().next().value!);
			selections.set(key, turn);
			channel ??= globalThis.crypto.randomUUID();
			const command = structuredClone({ op: "admission" as const, target, offers, channel });
			const selection = async () => {
				if (previous?.ready) await previous.ready.catch(() => {});
				if (selections.get(key) !== turn) return unknown(input.requestId);
				const result = await request(command, input);
				if (
					result.kind !== "admission" ||
					selections.get(key) !== turn ||
					input.signal?.aborted ||
					scope(result.report.target) !== key ||
					(options.personId && result.report.actorId !== options.personId())
				)
					return unknown(input.requestId);
				for (const row of result.report.actions) {
					if (
						row.selected !== null &&
						!command.offers.some((o) => o.key === row.requires?.key && o.versions.includes(row.selected!))
					)
						return unknown(input.requestId);
					if (row.allowed && row.requires && !result.proof) return unknown(input.requestId);
				}
				turn.proof = result.proof;
				turn.actions = result.report.actions;
				return result.report;
			};
			const ready = selection();
			turn.ready = ready;
			try {
				return await ready;
			} finally {
				turn.ready = undefined;
			}
		},
		assetUrl: (
			extension: string,
			facet: "webui" | "client",
			generation: string,
			path: string,
			target?: Pick<AgentRef, "sessionId" | "conversationId">,
		) => {
			if (
				!extensionId(extension) ||
				(facet !== "webui" && facet !== "client") ||
				!identity(generation) ||
				!publicPath(path) ||
				(target && (!identity(target.sessionId) || !identity(target.conversationId)))
			)
				throw new Error("Invalid extension asset reference");
			const scope = independent
				? target
					? `conversation/${encodeURIComponent(target.sessionId)}/${encodeURIComponent(target.conversationId)}/`
					: "app/"
				: "";
			const asset = new URL(
				`${independent ? "/pakka-webui" : "/pocket"}/extensions/assets/${extension}/${facet}/${generation}/${scope}${path}`,
				endpoint,
			);
			if (target && !independent) {
				asset.searchParams.set("sessionId", target.sessionId);
				asset.searchParams.set("conversationId", target.conversationId);
			}
			return asset.href;
		},
		list: async (target?: AgentRef, input: PocketRequestOptions = {}) => {
			const result = await request({ op: "list", ...(target ? { target } : {}) }, input);
			if (result.kind !== "registrations") return unknown(input.requestId);
			declarations.clear();
			for (const item of result.registrations)
				if (item.facet === "backend") declarations.set(item.manifest.id + ":" + item.generation, item);
			return result.registrations;
		},
		call: async (call: ExtensionCall, input: PocketRequestOptions = {}) => {
			const selection = call.target && selections.get(scope(call.target));
			const proof = selection?.actions?.some(
				(a) =>
					a.allowed &&
					a.requires &&
					a.extension === call.extension &&
					a.action === call.action &&
					a.generation === call.generation,
			)
				? selection.proof
				: undefined;
			const result = await request({ op: "call", call, ...(proof ? { proof, channel } : {}) }, input);
			if (result.kind !== "operation") return unknown(input.requestId);
			return correlated(result.operation, input);
		},
		operation: async (id: string, input: PocketRequestOptions = {}) => {
			const result = await request({ op: "operation", id }, input);
			if (result.kind !== "operation") return unknown(input.requestId);
			return correlated(result.operation, input);
		},
		operationByRequest: async (original: ExtensionOperationRequest, input: PocketRequestOptions = {}) => {
			const result = await request({ op: "operationByRequest", request: original }, input);
			if (result.kind !== "operation") return unknown(input.requestId);
			return correlated(result.operation, input);
		},
		control: async (change: ExtensionFacetControl, input: PocketRequestOptions = {}) => {
			const result = await request(
				{ op: "control", change },
				{ ...input, requestId: input.requestId ?? change.requestId },
			);
			if (result.kind !== "control" || (options.personId && result.receipt.actorId !== options.personId()))
				return unknown(input.requestId ?? change.requestId);
			if (change.facet === "backend")
				for (const [key, row] of declarations)
					if (row.manifest.id === change.extension) declarations.delete(key);
			return result.receipt;
		},
		controlByRequest: async (original: ExtensionControlIdentity, input: PocketRequestOptions = {}) => {
			const result = await request({ op: "controlByRequest", original }, input);
			if (result.kind !== "control-operation") return unknown(input.requestId);
			const receipt = result.receipt;
			if (receipt && options.personId && receipt.actorId !== options.personId())
				return unknown(input.requestId);
			return receipt;
		},
	});
}
