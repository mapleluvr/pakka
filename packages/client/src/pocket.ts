import { deviceTransport, remoteTransportMode, validateTransportOptions } from "./device-transport.ts";
import {
	POCKET_VERSION,
	decodePocketRequest,
	decodePocketResponse,
	decodePocketEvent,
	POCKET_MAX_BYTES,
} from "@pakka/protocol/pocket";
import { identity } from "@pakka/protocol";
import type { AgentRef, PocketCommand, PocketResult, PocketSnapshot } from "@pakka/protocol/pocket";
export type * from "@pakka/protocol/pocket";
export interface PocketClientOptions {
	readonly endpoint: string;
	/** Instance-local transport, e.g. a terminal's cookie jar bound to this origin. */
	readonly fetch?: typeof fetch;
	readonly bearerToken?: string;
	readonly getBearerToken?: () => string | null | undefined;
	/** Host-managed external authentication transport (e.g. native IPC vault). Requires explicit `fetch`. */
	readonly externalAuth?: boolean;
	/** Supplied by the product's cookie binding; never discovers credentials or reads browser state at import. */
	readonly csrf?: () => string | null;
	readonly timeoutMs?: number;
}
export interface PocketRequestOptions {
	readonly requestId?: string;
	readonly signal?: AbortSignal;
}
export type PocketClientResult = PocketResult & { readonly serverId: string; readonly rpcRequestId: string };
export interface PocketClient {
	request(command: PocketCommand, options?: PocketRequestOptions): Promise<PocketClientResult>;
	/** Explicit fresh authorization read. Does not replay any earlier command. */
	reconnect(options?: PocketRequestOptions): Promise<Extract<PocketClientResult, { kind: "list" }>>;
}
import { PocketRemoteError, rpcAttempt } from "./rpc-attempt.ts";
export { PocketRemoteError, type PocketDiagnostic } from "./rpc-attempt.ts";
const sameRef = (a: AgentRef, b: AgentRef): boolean =>
	a.key === b.key &&
	a.sessionId === b.sessionId &&
	a.conversationId === b.conversationId &&
	a.incarnation === b.incarnation &&
	a.profile === b.profile;
export interface PocketObservedSnapshot {
	readonly serverId: string;
	readonly streamId: string;
	/** Last Conversation frame, not the sequence of unrelated team/resource events. */
	readonly sequence: number;
	readonly snapshot: PocketSnapshot;
}
export class PocketObservationGap extends Error {
	constructor() {
		super("WebUI observation requires a fresh scoped snapshot");
		this.name = "PocketObservationGap";
	}
}
/** Pure bounded reconstruction. Missing bases/rows never become invented empty text or another resource. */
export function applyPocketObservation(
	previous: PocketObservedSnapshot | undefined,
	raw: unknown,
	expected: { readonly serverId: string; readonly target: AgentRef },
): PocketObservedSnapshot | undefined {
	const event = decodePocketEvent(raw);
	const gap = (): never => {
		throw new PocketObservationGap();
	};
	if (event.serverId !== expected.serverId) return gap();
	if (event.kind !== "conversation" && event.kind !== "conversation.patch") {
		if (event.kind === "collaboration") return previous;
		return gap();
	}
	const target = event.kind === "conversation" ? event.snapshot.ref : event.patch.ref;
	if (!sameRef(target, expected.target)) return gap();
	let snapshot: PocketSnapshot;
	if (event.kind === "conversation") {
		if (previous?.streamId === event.streamId && event.sequence <= previous.sequence) return gap();
		snapshot = event.snapshot;
	} else {
		if (
			!previous ||
			previous.serverId !== event.serverId ||
			previous.streamId !== event.streamId ||
			previous.sequence !== event.patch.baseSequence ||
			!sameRef(previous.snapshot.ref, target)
		)
			return gap();
		const patch = event.patch;
		const rows = new Map(previous.snapshot.entries.map((entry) => [entry.id, entry]));
		for (const entry of patch.entries ?? []) {
			if (patch.entryIds === undefined && !rows.has(entry.id)) return gap();
			rows.set(entry.id, entry);
		}
		const ids = patch.entryIds ?? previous.snapshot.entries.map((entry) => entry.id);
		const entries = ids.map((id) => rows.get(id) ?? gap());
		const { olderBeforeId: oldBoundary, ...prior } = previous.snapshot;
		const truncated = patch.entriesTruncated ?? prior.entriesTruncated;
		const boundary = patch.olderBeforeId === undefined ? oldBoundary : patch.olderBeforeId;
		snapshot = {
			...prior,
			entries,
			entriesTruncated: truncated,
			...(truncated && boundary !== null && boundary !== undefined ? { olderBeforeId: boundary } : {}),
			...(patch.live === undefined ? {} : { live: patch.live }),
			...(patch.usage === undefined ? {} : { usage: patch.usage }),
		};
	}
	// Validate the derived hot page with the same snapshot contract and detach/freeze it.
	const checked = decodePocketEvent({
		version: POCKET_VERSION,
		serverId: event.serverId,
		streamId: event.streamId,
		sequence: event.sequence,
		kind: "conversation",
		snapshot,
	});
	if (checked.kind !== "conversation") return gap();
	return Object.freeze({
		serverId: event.serverId,
		streamId: event.streamId,
		sequence: event.sequence,
		snapshot: checked.snapshot,
	});
}
function correlated(command: PocketCommand, result: PocketResult, personId?: string): boolean {
	switch (command.op) {
		case "hello":
			return result.kind === "hello";
		case "navigation.read":
			return result.kind === "navigation";
		case "navigation.update":
			return (
				result.kind === "navigation.updated" &&
				result.receipt.requestId === command.input.requestId &&
				result.receipt.version === command.input.expectedVersion + 1
			);
		case "navigation.lookup":
			return (
				result.kind === "navigation.operation" &&
				(result.receipt === null ||
					(result.receipt.requestId === command.original.requestId &&
						result.receipt.version === command.original.expectedVersion + 1))
			);
		case "session.list":
			return result.kind === "sessions";
		case "session.reopen":
			return result.kind === "session.state" && result.session.id === command.sessionId;
		case "session.create":
			return (
				result.kind === "managed.session" &&
				result.requestId === command.requestId &&
				result.session !== null &&
				result.session.name === command.name.trim()
			);
		case "session.lookup":
			return (
				result.kind === "managed.session" &&
				result.requestId === command.original.requestId &&
				(result.session === null || result.session.name === command.original.name.trim())
			);
		case "list":
			return result.kind === "list";
		case "notification.status":
		case "notification.subscribe":
		case "notification.unsubscribe":
		case "notification.preferences":
			return result.kind === "notification" && sameRef(command.target, result.target);
		case "configuration":
			return result.kind === "configuration" && sameRef(command.target, result.configuration.ref);
		case "creation.directory.create":
			return result.kind === "directory.created" && result.target === undefined;
		case "directory.create":
			return result.kind === "directory.created" && !!result.target && sameRef(command.target, result.target);
		case "creation.directories":
			return result.kind === "creation.directories";
		case "directory.list":
			return result.kind === "directories" && sameRef(command.target, result.target);
		case "configure.agent":
			return (
				result.kind === "reference" &&
				result.ref.key === command.target.key &&
				result.ref.sessionId === command.target.sessionId &&
				result.ref.conversationId === command.target.conversationId &&
				result.ref.profile === command.target.profile &&
				result.ref.incarnation !== command.target.incarnation
			);
		case "credential.status":
			return result.kind === "credential";
		case "credential.replace":
		case "credential.clear":
			return (
				result.kind === "credential" &&
				result.status.version === command.input.expectedVersion + 1 &&
				result.status.configured === (command.op === "credential.replace")
			);
		case "conversation.lookup": {
			const original = command.original;
			if (
				result.kind !== "conversation.operation" ||
				result.command !== original.op ||
				result.requestId !==
					(original.op === "conversation.set" ? original.input.requestId : original.requestId)
			)
				return false;
			if (result.result === null) return true;
			if (original.op === "conversation.set" && result.command === "conversation.set")
				return correlated(
					original,
					{ kind: "metadata", requestId: result.requestId, metadata: result.result },
					personId,
				);
			if (
				(original.op === "create" || original.op === "fork") &&
				(result.command === "create" || result.command === "fork")
			)
				return correlated(original, { kind: "reference", ref: result.result }, personId);
			return false;
		}
		case "conversation.set":
			return (
				result.kind === "metadata" &&
				result.requestId === command.input.requestId &&
				sameRef(command.target, result.metadata.ref) &&
				result.metadata.version === command.input.expectedVersion + 1 &&
				result.metadata.name === command.input.name.trim() &&
				result.metadata.archived === command.input.archived
			);
		case "create":
			return (
				result.kind === "reference" &&
				result.ref.profile === command.profile &&
				(command.sessionId === undefined || result.ref.sessionId === command.sessionId) &&
				(command.inherit === undefined || result.ref.sessionId === command.inherit.sessionId)
			);
		case "configure":
			return (
				result.kind === "reference" &&
				result.ref.key === command.target.key &&
				result.ref.sessionId === command.target.sessionId &&
				result.ref.conversationId === command.target.conversationId &&
				result.ref.profile === command.profile &&
				result.ref.incarnation !== command.target.incarnation
			);
		case "fork":
			return (
				result.kind === "reference" &&
				result.ref.sessionId === command.target.sessionId &&
				result.ref.conversationId !== command.target.conversationId &&
				result.ref.profile === command.profile
			);
		case "read":
			return result.kind === "conversation" && sameRef(command.target, result.snapshot.ref);
		case "preview":
			return (
				result.kind === "conversation" &&
				sameRef(command.target, result.snapshot.ref) &&
				new TextEncoder().encode(JSON.stringify(result.snapshot)).byteLength <=
					(command.page?.maxBytes ?? 256 * 1024)
			);
		case "content.read":
			return (
				result.kind === "content" &&
				sameRef(command.target, result.target) &&
				[
					"id",
					"source",
					"entryId",
					"sourceConversationId",
					"taskId",
					"callId",
					"revision",
					"path",
					"encoding",
					"byteLength",
					"previewComplete",
				].every((key) => command.reference[key] === result.chunk.reference[key]) &&
				result.chunk.offset === command.range.offset &&
				result.chunk.nextOffset <= command.range.offset + command.range.length
			);
		case "collaboration.read":
		case "collaboration.post":
		case "collaboration.note":
		case "collaboration.react":
		case "collaboration.pin":
		case "collaboration.driver":
		case "collaboration.presence":
			return (
				result.kind === "collaboration" &&
				result.snapshot.conversationId === command.target.conversationId &&
				(result.snapshot.sessionId === undefined || result.snapshot.sessionId === command.target.sessionId)
			);
		case "display":
			return (
				result.kind === "display" &&
				sameRef(command.target, result.receipt.ref) &&
				result.receipt.requestId === command.requestId &&
				(!personId || result.receipt.actorId === personId)
			);
		case "submit":
			return (
				result.kind === "receipt" &&
				sameRef(command.target, result.receipt.target) &&
				result.receipt.requestId === command.input.requestId &&
				(!personId || result.receipt.actorId === personId)
			);
		case "receipt":
		case "wait":
		case "withdraw":
			return (
				result.kind === "receipt" &&
				result.receipt.id === command.id &&
				(command.sessionId === undefined || result.receipt.target.sessionId === command.sessionId) &&
				(!personId || result.receipt.actorId === personId)
			);
		case "invite":
			return result.kind === "invite";
		case "people":
			return result.kind === "people";
		case "session.rotate":
			return result.kind === "session" && (!personId || result.person.id === personId);
		case "abort":
		case "person.set":
		case "person.revoke":
		case "invite.revoke":
		case "session.logout":
			return result.kind === "updated";
	}
}
// A valid receipt from an effectful request remains evidence even if the caller
// has left. A read (including a lookup) must still be wanted at adoption.
const effects: ReadonlySet<PocketCommand["op"]> = new Set([
	"navigation.update",
	"session.reopen",
	"session.create",
	"notification.subscribe",
	"notification.unsubscribe",
	"notification.preferences",
	"creation.directory.create",
	"directory.create",
	"configure.agent",
	"credential.replace",
	"credential.clear",
	"conversation.set",
	"create",
	"configure",
	"fork",
	"collaboration.post",
	"collaboration.note",
	"collaboration.react",
	"collaboration.pin",
	"collaboration.driver",
	"collaboration.presence",
	"display",
	"submit",
	"withdraw",
	"invite",
	"session.rotate",
	"abort",
	"person.set",
	"person.revoke",
	"invite.revoke",
	"session.logout",
]); /** Fetch-only, same-origin cookie client. No provider configuration, Node globals or automatic mutation replay. */
export function createPocketClient(options: PocketClientOptions): PocketClient {
	validateTransportOptions(options);
	let endpoint: URL;
	try {
		endpoint = new URL(options.endpoint);
	} catch {
		throw new Error("Invalid WebUI endpoint");
	}
	if (
		!["http:", "https:"].includes(endpoint.protocol) ||
		!["/pocket/rpc", "/pakka-webui/rpc"].includes(endpoint.pathname) ||
		endpoint.username ||
		endpoint.password ||
		endpoint.search ||
		endpoint.hash ||
		(!remoteTransportMode(options) &&
			typeof globalThis.location !== "undefined" &&
			globalThis.location.origin !== endpoint.origin)
	)
		throw new Error("Explicit same-origin WebUI endpoint required");
	const timeoutMs = options.timeoutMs ?? 10000;
	if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 60000)
		throw new Error("Invalid finite WebUI deadline");
	const url = endpoint.href;
	const independent = remoteTransportMode(options) || endpoint.pathname === "/pakka-webui/rpc";
	let serverId: string | undefined, personId: string | undefined;
	let bindingGeneration = 0;
	async function request(
		command: PocketCommand,
		input: PocketRequestOptions = {},
	): Promise<PocketClientResult> {
		const requestId = input.requestId ?? globalThis.crypto.randomUUID();
		if (!identity(requestId)) throw new Error("Invalid WebUI request identity");
		const encoded = decodePocketRequest({ version: POCKET_VERSION, requestId, command });
		const rpc = rpcAttempt("pocket", requestId, input.signal);
		if (independent && command.op !== "hello" && (!personId || !serverId))
			rpc.fail("prepare", "binding", "FORBIDDEN");
		try {
			const transport = deviceTransport(options);
			rpc.current("prepare");
			const generation = command.op === "hello" ? ++bindingGeneration : bindingGeneration;
			const { raw, ok } = await rpc.send(
				options.fetch ?? fetch,
				url,
				{
					method: "POST",
					headers: {
						"Content-Type": "application/json",
						...transport.headers,
						...(command.op === "hello" ? { "X-Pakka-Node": "1" } : {}),
						...(independent && command.op !== "hello"
							? { "X-Pakka-Person": personId!, "X-Pakka-Server": serverId! }
							: {}),
					},
					body: JSON.stringify(encoded),
					redirect: "error",
					credentials: transport.credentials,
					cache: "no-store",
				},
				timeoutMs,
				POCKET_MAX_BYTES,
			);
			rpc.checkVersion(raw, POCKET_VERSION);
			const decoded = decodePocketResponse(raw, requestId);
			if (independent && generation !== bindingGeneration) rpc.fail("correlate", "binding");
			if (command.op !== "hello" && serverId && decoded.serverId !== serverId)
				rpc.fail("correlate", "identity");
			rpc.match();
			if ("error" in decoded)
				return rpc.fail("service", "service", decoded.error.code, decoded.error.outcome);
			if (!ok) rpc.fail("correlate", "http");
			if (!correlated(encoded.command, decoded.result, personId)) rpc.fail("correlate", "result");
			if (!effects.has(encoded.command.op)) rpc.current("adopt");
			if (decoded.result.kind === "hello") {
				serverId = decoded.serverId;
				personId = decoded.result.person.id;
			}
			return Object.freeze({ ...decoded.result, serverId: decoded.serverId, rpcRequestId: requestId });
		} catch (error) {
			return rpc.failed(error);
		} finally {
			rpc.finish();
		}
	}
	return Object.freeze({
		request,
		reconnect: async (options: PocketRequestOptions = {}) => {
			const hello = await request({ op: "hello" }, options);
			if (hello.kind !== "hello")
				throw new PocketRemoteError("UNKNOWN", "unknown", options.requestId ?? "reconnect");
			const list = await request({ op: "list" }, options);
			if (
				list.kind !== "list" ||
				list.serverId !== hello.serverId ||
				new Set(list.conversations.map((ref) => JSON.stringify([ref.sessionId, ref.conversationId]))).size !==
					list.conversations.length
			)
				throw new PocketRemoteError("UNKNOWN", "unknown", options.requestId ?? "reconnect");
			return list;
		},
	});
}
