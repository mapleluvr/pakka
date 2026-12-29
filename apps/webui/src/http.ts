import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { randomUUID, createHash } from "node:crypto";
import { isIP } from "node:net";
import { ConversationUnavailableError, ModelCatalogUnavailableError, type Runtime } from "@pakka/agent";
import type {
	PocketAuthority,
	PocketPeople,
	PocketPermission,
	PocketSession,
	PocketWorkspace,
} from "@pakka/server/pocket";
import {
	POCKET_VERSION,
	decodePocketRequest,
	decodePocketResponse,
	POCKET_MAX_BYTES,
} from "@pakka/protocol/pocket";
import { identity } from "@pakka/protocol";
import { WEBUI_NOTIFICATION_EVENT_PATH, decodeNotificationEvent } from "@pakka/protocol/webui";
import { decodeWebUiInlineStyleHashes } from "@pakka/protocol/webui-assets";
import { listenHttp } from "@pakka/server/http-listener";
import {
	DirectoryCreationRefused,
	PocketCollaborationConflict,
	PocketCredentialConflict,
	PocketMetadataConflict,
	PocketModelNotAllowedError,
	type PocketCollaboration,
	type PocketCredentials,
	type PocketNotifications,
} from "@pakka/server/pocket";
import type { PocketCommand, PocketErrorCode } from "@pakka/protocol/pocket";
import type { ExtensionHost } from "./backend.ts";
import {
	SessionCreationConflict,
	SessionCreationRefused,
	SessionReopenRefused,
	type ManagedSessions,
} from "./sessions.ts";
import { ExtensionRefusal } from "./extension-host.ts";
import { NavigationRefusal, type PersonalNavigation } from "./navigation.ts";
import {
	decodeExtensionRequest,
	decodeExtensionResponse,
	EXTENSION_VERSION,
} from "@pakka/protocol/extension-rpc";
import { decodeValue, publicPath } from "@pakka/protocol/extensions";
import type { ProductModelSource } from "./product-models.ts";
import type { WebUiServices } from "./webui-services.ts";
import { WebUiServiceRefusal } from "./service-refusal.ts";
import {
	ProtectedModelFieldError,
	decodeWebUiRequest,
	decodeWebUiResponse,
	WEBUI_SERVICE_PATH,
	WEBUI_CONTENT_DOWNLOAD_PATH,
	WEBUI_SERVICE_MAX_BYTES,
	WEBUI_SERVICE_API,
} from "@pakka/protocol/webui";
import { streamPocketObservation } from "./observation-stream.ts";
import { streamOriginalContent } from "./content-download.ts";
import { streamResourceDownload } from "./resource-download.ts";
import {
	decodeProductModelRequest,
	executeProductModelRequest,
	ProductModelRequestError,
} from "./product-model-rpc.ts";

import { nodeIdentity } from "./node-identity.ts";
import { startPairControl } from "./pair-control.ts";
import type { GuiRunningRelease } from "@pakka/protocol/gui";
import { NodePairs, nodeEndpoints } from "./node-pair.ts";
export interface PocketHttpOptions {
	/** Explicit OS enrollment; native grants derive from the current People login. */
	readonly hostManagement?: {
		readonly targetId: string;
		readonly endpoint: string;
		readonly certificateSha256?: string;
		readonly certificatePem?: string;
		issue(loginId: string, personId: string): string;
	};
	readonly dataDir?: string;
	readonly ownerId?: string;
	readonly displayName?: string;
	readonly localPairing?: {
		dataDir: string;
		ownerFile: string;
		redeem(): Promise<PocketSession>;
		stop?: () => void | Promise<void>;
		ready?: () => boolean;
		runningRelease?: GuiRunningRelease | null;
	};
	readonly runtime: Runtime;
	readonly people: PocketPeople;
	readonly workspace: PocketWorkspace;
	readonly sessions?: ManagedSessions;
	readonly navigation?: PersonalNavigation;
	readonly collaboration?: PocketCollaboration;
	readonly credentials?: PocketCredentials;
	readonly modelConfiguration?: ProductModelSource;
	readonly webuiServices?: WebUiServices;
	readonly notifications?: PocketNotifications;
	readonly host?: string;
	readonly port?: number;
	readonly publicOrigin?: string;
	readonly allowInsecureRemote?: boolean;
	readonly trustedProxyPeers?: readonly string[];
	readonly pollMs?: number;
	/** Short RPC/configuration/asset requests; observers use a separate pool. */
	readonly maxConnections?: number;
	readonly maxObservers?: number;
	/** Host-approved sources only; browser requests cannot supply modules or paths. */
	readonly extensions?: ExtensionHost;
	/** Trusted fixed-artifact hashes only. Never arbitrary policy text or browser input. */
	readonly inlineStyleHashes?: readonly string[];
	/** Worker URLs declared by the accepted artifact; only these scripts may claim root scope. */
	readonly workers?: readonly string[];
	/** Host-accepted fixed public bytes only, no provider/configuration files. */
	readonly assets?: ReadonlyMap<string, { readonly type: string; readonly body: string | Uint8Array }>;
}
export interface PocketHttp {
	readonly origin: string;
	readonly serverId: string;
	close(options?: { readonly deferControl?: boolean }): Promise<void>;
	closeControl?(options?: { readonly preserveRecord?: boolean }): Promise<void>;
}
class Refusal extends Error {
	readonly status: number;
	readonly code: PocketErrorCode;
	readonly confirmedNoEffect: boolean;
	constructor(status: number, code: PocketErrorCode, confirmedNoEffect = false) {
		super("WebUI request refused");
		this.status = status;
		this.code = code;
		this.confirmedNoEffect = confirmedNoEffect;
	}
}
const header = (req: IncomingMessage, name: string) =>
	typeof req.headers[name] === "string" ? (req.headers[name] as string) : "";
const secret = (v: string) => /^[A-Za-z0-9_-]{43}$/.test(v);
const local = (host: string) => ["127.0.0.1", "::1", "localhost"].includes(host);
const normalizePeer = (peer: string) => (peer.startsWith("::ffff:") ? peer.slice(7) : peer);
function guard(check: () => void, status = 403) {
	try {
		check();
	} catch {
		throw new Refusal(status, status === 401 ? "UNAUTHORIZED" : "FORBIDDEN");
	}
}
function cookie(req: IncomingMessage, key: string): string {
	const values = header(req, "cookie")
		.split(";")
		.map((v) => v.trim())
		.filter((v) => v.startsWith(key + "="));
	if (values.length !== 1) throw new Refusal(401, "UNAUTHORIZED");
	const value = values[0]!.slice(key.length + 1);
	if (!secret(value)) throw new Refusal(401, "UNAUTHORIZED");
	return value;
}
async function json(req: IncomingMessage, maxBytes = POCKET_MAX_BYTES): Promise<unknown> {
	if (
		header(req, "content-type").split(";")[0]?.trim() !== "application/json" ||
		header(req, "content-encoding")
	)
		throw new Refusal(400, "INVALID_REQUEST");
	const decoder = new TextDecoder("utf-8", { fatal: true });
	let bytes = 0,
		text = "";
	try {
		for await (const chunk of req) {
			bytes += chunk.length;
			if (bytes > maxBytes) throw new Refusal(413, "CAPACITY");
			text += decoder.decode(chunk, { stream: true });
		}
		text += decoder.decode();
		return JSON.parse(text) as unknown;
	} catch (error) {
		if (error instanceof Refusal) throw error;
		throw new Refusal(400, "INVALID_REQUEST");
	}
}
async function rawBody(req: IncomingMessage, maxBytes: number): Promise<Uint8Array> {
	if (header(req, "content-encoding")) throw new Refusal(400, "INVALID_REQUEST");
	const length = header(req, "content-length");
	if (length && (!/^[0-9]+$/.test(length) || Number(length) > maxBytes)) throw new Refusal(413, "CAPACITY");
	const chunks: Buffer[] = [];
	let bytes = 0;
	for await (const chunk of req.iterator({ destroyOnReturn: false })) {
		bytes += chunk.length;
		if (bytes > maxBytes) {
			req.resume();
			throw new Refusal(413, "CAPACITY");
		}
		chunks.push(Buffer.from(chunk));
	}
	return Buffer.concat(chunks, bytes);
}
function originValue(raw: string): URL {
	let url: URL;
	try {
		url = new URL(raw);
	} catch {
		throw new Error("Invalid explicit WebUI public origin");
	}
	if (
		!["http:", "https:"].includes(url.protocol) ||
		url.username ||
		url.password ||
		url.origin !== raw ||
		url.pathname !== "/" ||
		url.search ||
		url.hash
	)
		throw new Error("Invalid explicit WebUI public origin");
	return url;
}

/** Product listener. Both session transports authenticate with the same People authority. */
export async function createPocketHttp(options: PocketHttpOptions): Promise<PocketHttp> {
	const { runtime, people, workspace } = options,
		host = options.host ?? "127.0.0.1",
		port = options.port ?? 0;
	const external = options.publicOrigin ? originValue(options.publicOrigin) : undefined,
		peers = [...(options.trustedProxyPeers ?? [])];
	if (
		!Number.isSafeInteger(port) ||
		port < 0 ||
		port > 65535 ||
		(!local(host) && !isIP(host)) ||
		peers.length > 16 ||
		peers.some((p) => !isIP(p)) ||
		(peers.length && (!external || external.protocol !== "https:")) ||
		((!local(host) || (external && !local(external.hostname))) &&
			external?.protocol !== "https:" &&
			!options.allowInsecureRemote)
	)
		throw new Error("Explicit WebUI remote/TLS boundary required");
	const pollMs = options.pollMs ?? 333,
		capacity = options.maxConnections ?? 16,
		observerCapacity = options.maxObservers ?? 32;
	if (
		!Number.isSafeInteger(pollMs) ||
		pollMs < 20 ||
		pollMs > 5000 ||
		!Number.isSafeInteger(capacity) ||
		capacity < 1 ||
		capacity > 128 ||
		!Number.isSafeInteger(observerCapacity) ||
		observerCapacity < 1 ||
		observerCapacity > 128
	)
		throw new Error("Invalid finite WebUI transport options");
	const assets = new Map(
		[...(options.assets ?? [])].map(([path, value]) => [
			path,
			{
				type: value.type,
				body: typeof value.body === "string" ? Buffer.from(value.body) : Buffer.from(value.body),
			},
		]),
	);
	const workerUrls = options.workers ?? [];
	if (
		!Array.isArray(workerUrls) ||
		workerUrls.length > 32 ||
		new Set(workerUrls).size !== workerUrls.length ||
		workerUrls.some(
			(path) => typeof path !== "string" || assets.get(path)?.type !== "text/javascript; charset=utf-8",
		)
	)
		throw new Error("Invalid fixed frontend worker declaration");
	const workers = new Set(workerUrls);
	const importMap = assets
		.get("/")
		?.body.toString()
		.match(/<script type="importmap">([^<]+)<\/script>/)?.[1];
	const stylePolicy = decodeWebUiInlineStyleHashes(options.inlineStyleHashes ?? [])
		.map((hash) => " 'sha256-" + Buffer.from(hash, "hex").toString("base64") + "'")
		.join("");
	const mapPolicy = importMap
		? // HTML parsing normalizes CRLF and CR before CSP hashes the script text.
			" 'sha256-" + createHash("sha256").update(importMap.replace(/\r\n?/g, "\n")).digest("base64") + "'"
		: "";
	// Initialize once at boot. The existing cookie UI need not wait for platform key-file ACL checks.
	const nodeReady = nodeIdentity(options.dataDir, options.displayName);
	void nodeReady.catch(() => {}); // Remote operations await and propagate initialization failure.
	const pairs = new NodePairs();
	let endpoints: readonly string[] = [];
	const modelLifetime = new AbortController();
	const serverId = randomUUID(),
		notificationWork = new Set<Promise<unknown>>(),
		streams = new Set<ServerResponse>();
	function notifyEvent(input: Parameters<PocketNotifications["publish"]>[0]) {
		if (!options.notifications || closed) return;
		const task = Promise.resolve().then(() => options.notifications!.publish(input));
		notificationWork.add(task);
		void task.then(
			() => notificationWork.delete(task),
			() => notificationWork.delete(task),
		);
	}
	let origin = "",
		listeningHost = "",
		publicHost = "",
		busy = 0,
		observers = 0,
		closed = false;
	function boundary(req: IncomingMessage, requireOrigin: boolean, remote = false) {
		const forwarding = ["forwarded", "x-forwarded-host", "x-forwarded-proto", "x-forwarded-for"].some(
			(name) => !!req.headers[name],
		);
		const peer = normalizePeer(req.socket.remoteAddress ?? "");
		if (forwarding) {
			if (
				!external ||
				!peers.includes(peer) ||
				header(req, "forwarded") ||
				header(req, "x-forwarded-host") !== external.host ||
				header(req, "x-forwarded-proto") !== external.protocol.slice(0, -1) ||
				header(req, "x-forwarded-for").includes(",")
			)
				throw new Refusal(403, "FORBIDDEN");
		} else if (peers.length || external?.protocol === "https:") {
			throw new Refusal(403, "FORBIDDEN");
		}
		const actualHost = header(req, "host");
		if (
			actualHost !== listeningHost &&
			actualHost !== publicHost &&
			!(remote && endpoints.some((ep) => new URL(ep).host === actualHost))
		)
			throw new Refusal(403, "FORBIDDEN");
		if (remote) return;
		const sentOrigin = header(req, "origin");
		if (
			(requireOrigin && sentOrigin !== origin) ||
			(sentOrigin && sentOrigin !== origin) ||
			header(req, "sec-fetch-site") === "cross-site"
		)
			throw new Refusal(403, "FORBIDDEN");
	}
	async function actor(req: IncomingMessage, binding?: "hello" | "bound" | URLSearchParams) {
		let bound: PocketAuthority;
		try {
			const auth = req.headers.authorization;
			const token =
				auth === undefined ? cookie(req, "pakka_pocket") : /^Bearer ([A-Za-z0-9_-]{43})$/i.exec(auth)?.[1];
			if (!token) throw Error();
			bound = await people.authenticate(token);
		} catch {
			throw new Refusal(401, "UNAUTHORIZED");
		}
		if (req.headers.authorization !== undefined || binding === "bound") {
			const query = binding instanceof URLSearchParams ? binding : undefined;
			for (const [name, param, expected] of [
				["x-pakka-person", "expectedPersonId", people.current(bound).id],
				["x-pakka-server", "expectedServerId", serverId],
			] as const) {
				const value = req.headers[name];
				const alternate = query?.get(param) ?? null;
				if (
					(value !== undefined && value !== expected) ||
					(alternate !== null && alternate !== expected) ||
					(binding !== "hello" && value === undefined && alternate === null)
				)
					throw new Refusal(403, "FORBIDDEN");
			}
		}
		return bound;
	}
	function csrf(req: IncomingMessage, a: PocketAuthority) {
		if (req.headers.authorization === undefined) guard(() => a.verifyCsrf(header(req, "x-pakka-csrf")));
	}
	function owner(a: PocketAuthority) {
		guard(() => people.check(a, "invite"));
		const person = people.current(a);
		if (!options.ownerId || person.id !== options.ownerId) throw new Refusal(403, "FORBIDDEN");
		return person;
	}
	function cookies(res: ServerResponse, session?: PocketSession) {
		const security = external?.protocol === "https:" ? "; Secure" : "";
		const age = session ? Math.max(0, Math.floor((session.expiresAt - Date.now()) / 1000)) : 0;
		res.setHeader("Set-Cookie", [
			`pakka_pocket=${session?.token ?? ""}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${age}${security}`,
			`pakka_csrf=${session?.csrf ?? ""}; Path=/; SameSite=Strict; Max-Age=${age}${security}`,
		]);
	}
	function send(res: ServerResponse, status: number, value: unknown, headers: Record<string, string> = {}) {
		if (res.destroyed) return;
		res.writeHead(status, { ...headers, "Content-Type": "application/json; charset=utf-8" });
		res.end(JSON.stringify(value));
	}
	function preflight(a: PocketAuthority, command: PocketCommand) {
		if (command.op.startsWith("collaboration.") && people.mode().personal)
			throw new Refusal(403, "FORBIDDEN", true);
		if (command.op === "conversation.lookup") {
			preflight(a, command.original);
			return;
		}
		let permission: PocketPermission | undefined, resource: string | undefined;
		switch (command.op) {
			case "notification.status":
			case "notification.subscribe":
			case "notification.unsubscribe":
			case "notification.preferences":
			case "configuration":
			case "read":
			case "preview":
			case "content.read":
				permission = "read";
				resource = people.resourceId(command.target);
				break;
			case "collaboration.read":
			case "collaboration.post":
			case "collaboration.react":
			case "collaboration.presence":
				permission = "read";
				resource = people.resourceId(command.target);
				break;
			case "collaboration.note":
			case "collaboration.pin":
				permission = "send";
				resource = people.resourceId(command.target);
				break;
			case "collaboration.driver":
				permission = command.input.action === "take" ? "manage" : "steer";
				resource = people.resourceId(command.target);
				break;
			case "display":
				permission = "send";
				resource = people.resourceId(command.target);
				break;
			case "submit":
				permission = command.input.mode === "prompt" ? "send" : "steer";
				resource = people.resourceId(command.target);
				break;
			case "abort":
			case "conversation.set":
			case "configure":
			case "configure.agent":
			case "directory.create":
			case "directory.list":
				permission = "manage";
				resource = people.resourceId(command.target);
				break;
			case "creation.directory.create":
			case "creation.directories":
			case "session.create":
			case "session.lookup":
			case "session.reopen":
			case "create":
			case "fork":
				permission = "create";
				break;
			case "credential.status":
			case "credential.replace":
			case "credential.clear":
				permission = "extensions.install";
				break;
			case "invite":
			case "invite.revoke":
			case "person.revoke":
			case "person.set":
			case "people":
				permission = "invite";
				break;
		}
		guard(() => {
			people.current(a);
			if (permission) people.check(a, permission, resource);
			if (command.op === "fork") people.check(a, "manage", people.resourceId(command.target));
			if (command.op === "submit") options.collaboration?.checkInput(a, command.target);
		});
		if (command.op === "collaboration.note") throw new Refusal(400, "INVALID_REQUEST", true);
	}
	async function execute(
		a: PocketAuthority,
		command: PocketCommand,
		res: ServerResponse,
		signal: AbortSignal,
		device: boolean,
		nodeHello: boolean,
	): Promise<unknown> {
		const client = workspace.bind(a);
		if (
			command.op === "collaboration.read" ||
			command.op === "collaboration.post" ||
			command.op === "collaboration.note" ||
			command.op === "collaboration.react" ||
			command.op === "collaboration.pin" ||
			command.op === "collaboration.driver" ||
			command.op === "collaboration.presence"
		) {
			if (!options.collaboration) throw new Refusal(404, "UNSUPPORTED");
			const human = options.collaboration.bind(a);
			switch (command.op) {
				case "collaboration.read":
					break;
				case "collaboration.post": {
					const message = await human.post(command.target, command.input);
					notifyEvent({
						requestId: "chat." + message.id,
						target: command.target,
						kind: "chat",
						preview: "There is a new message in team chat.",
					});
					if (message.mentions.length)
						notifyEvent({
							requestId: "mention." + message.id,
							target: command.target,
							kind: "mention",
							preview: "You were mentioned in team chat.",
							recipientIds: message.mentions,
						});
					break;
				}
				case "collaboration.note":
					try {
						await human.editNote(command.target, command.input);
					} catch (failure) {
						if (failure instanceof PocketCollaborationConflict) throw new Refusal(409, "CONFLICT", true);
						throw failure;
					}
					break;
				case "collaboration.react":
					await human.react(command.target, command.input);
					break;
				case "collaboration.pin":
					await human.pin(command.target, command.input);
					break;
				case "collaboration.driver":
					await human.setDriver(command.target, command.input);
					break;
				case "collaboration.presence":
					await human.presence(command.target, command.input);
					break;
			}
			return { kind: "collaboration", snapshot: await human.snapshot(command.target) };
		}
		switch (command.op) {
			case "hello":
				return {
					kind: "hello",
					...(nodeHello ? (await nodeReady).fields : {}),
					versions: [POCKET_VERSION],
					person: people.current(a),
					sessionId: runtime.view().sessionId,
					...(options.modelConfiguration ? { nativeModels: true } : {}),
				};
			case "navigation.read":
			case "navigation.update":
			case "navigation.lookup": {
				if (!options.navigation) throw new Refusal(404, "UNSUPPORTED", true);
				try {
					if (command.op === "navigation.read")
						return { kind: "navigation", view: await options.navigation.read(a) };
					if (command.op === "navigation.lookup")
						return {
							kind: "navigation.operation",
							receipt: await options.navigation.lookup(a, command.original),
						};
					return { kind: "navigation.updated", receipt: await options.navigation.update(a, command.input) };
				} catch (error) {
					if (error instanceof NavigationRefusal)
						throw new Refusal(
							error.code === "CONFLICT" ? 409 : error.code === "FORBIDDEN" ? 403 : 400,
							error.code,
							true,
						);
					throw error;
				}
			}
			case "session.list": {
				if (!options.sessions) throw new Refusal(404, "UNSUPPORTED", true);
				const sessions = await options.sessions.list(a);
				let canCreate = true;
				try {
					people.check(a, "create");
				} catch {
					canCreate = false;
				}
				const defaults = canCreate ? await options.sessions.defaults(a) : undefined;
				guard(() => people.current(a));
				if (canCreate) guard(() => people.check(a, "create"));
				return { kind: "sessions", sessions, canCreate, ...(defaults ? { defaults } : {}) };
			}
			case "session.reopen": {
				if (!options.sessions) throw new Refusal(404, "UNSUPPORTED", true);
				try {
					const session = await options.sessions.reopen(a, command.sessionId, signal);
					guard(() => people.check(a, "create"));
					return { kind: "session.state", session };
				} catch (error) {
					if (error instanceof SessionReopenRefused) throw new Refusal(409, "CONFLICT", true);
					throw error;
				}
			}
			case "session.create":
			case "session.lookup": {
				if (!options.sessions) throw new Refusal(404, "UNSUPPORTED", true);
				const input = command.op === "session.create" ? command : command.original;
				const saved = { requestId: input.requestId, name: input.name, cwd: input.cwd };
				try {
					const session = await options.sessions[command.op === "session.create" ? "create" : "lookup"](
						a,
						saved,
					);
					return { kind: "managed.session", requestId: input.requestId, session };
				} catch (error) {
					if (error instanceof SessionCreationConflict) throw new Refusal(409, "CONFLICT", true);
					if (error instanceof SessionCreationRefused) throw new Refusal(403, "FORBIDDEN", true);
					throw error;
				}
			}
			case "list": {
				const rows = await client.navigation();
				const distinct = new Set(rows.map((row) => row.ref.conversationId)).size === rows.length;
				return {
					kind: "list",
					conversations: rows.map((row) => row.ref),
					navigation: rows.map((row) => ({
						ref: row.ref,
						name: row.name,
						version: row.version,
						archived: row.archived,
						...(row.resourceId === undefined ? {} : { resourceId: row.resourceId }),
					})),
					...(distinct
						? {
								titles: Object.fromEntries(rows.map((row) => [row.ref.conversationId, row.name])),
								states: Object.fromEntries(
									rows.map((row) => [
										row.ref.conversationId,
										{ version: row.version, archived: row.archived },
									]),
								),
							}
						: {}),
				};
			}
			case "notification.status":
			case "notification.subscribe":
			case "notification.unsubscribe":
			case "notification.preferences": {
				if (!options.notifications) throw new Refusal(404, "UNSUPPORTED", true);
				const bound = options.notifications.bind(a, () => {
					if (signal.aborted) throw Error("Notification request ended");
				});
				const status =
					command.op === "notification.status"
						? await bound.status(command.target)
						: command.op === "notification.subscribe"
							? await bound.subscribe(command.target, command.input)
							: command.op === "notification.unsubscribe"
								? await bound.unsubscribe(command.target, command.input)
								: await bound.preferences(command.target, command.input);
				return { kind: "notification", target: command.target, status };
			}
			case "conversation.lookup": {
				const original = command.original;
				try {
					if (original.op === "conversation.set")
						return {
							kind: "conversation.operation",
							command: original.op,
							requestId: original.input.requestId,
							result: await client.metadataReceipt(original.target, original.input),
						};
					const input = {
						requestId: original.requestId,
						name: original.name,
						profile: original.profile,
						...(original.op === "create" && original.sessionId !== undefined
							? { sessionId: original.sessionId }
							: {}),
						...(original.op === "create" && original.configuration !== undefined
							? { configuration: original.configuration }
							: {}),
						...(original.op === "fork" ? { entryId: original.entryId } : {}),
					};
					return {
						kind: "conversation.operation",
						command: original.op,
						requestId: original.requestId,
						result: await client.creationReceipt(
							input,
							original.op === "fork" ? { source: original.target, entryId: original.entryId } : undefined,
						),
					};
				} catch (failure) {
					if (failure instanceof PocketMetadataConflict) throw new Refusal(409, "CONFLICT", true);
					throw failure;
				}
			}
			case "conversation.set":
				try {
					return {
						kind: "metadata",
						requestId: command.input.requestId,
						metadata: await client.setMetadata(command.target, command.input),
					};
				} catch (failure) {
					if (failure instanceof PocketMetadataConflict) throw new Refusal(409, "CONFLICT", true);
					throw failure;
				}
			case "configuration":
				return { kind: "configuration", configuration: await client.configuration(command.target) };
			case "credential.status":
			case "credential.replace":
			case "credential.clear": {
				if (!options.credentials) throw new Refusal(404, "UNSUPPORTED", true);
				const privateClient = options.credentials.bind(a, () => {
					if (signal.aborted) throw new Error("Private configuration request ended");
				});
				try {
					const status =
						command.op === "credential.status"
							? await privateClient.status()
							: command.op === "credential.replace"
								? await privateClient.replace(command.input)
								: await privateClient.clear(command.input);
					return { kind: "credential", status };
				} catch (failure) {
					if (failure instanceof PocketCredentialConflict) throw new Refusal(409, "CONFLICT", true);
					throw failure;
				}
			}
			case "create":
				try {
					return {
						kind: "reference",
						ref: await client.create({
							requestId: command.requestId,
							name: command.name,
							profile: command.profile,
							...(command.sessionId === undefined ? {} : { sessionId: command.sessionId }),
							...(command.configuration === undefined ? {} : { configuration: command.configuration }),
							...(command.inherit ? { inherit: command.inherit } : {}),
						}),
					};
				} catch (failure) {
					if (failure instanceof ModelCatalogUnavailableError) throw new Refusal(503, "UNKNOWN", true);
					if (failure instanceof PocketModelNotAllowedError) throw new Refusal(400, "INVALID_REQUEST", true);
					throw failure;
				}
			case "creation.directory.create":
			case "directory.create": {
				try {
					if (command.op === "creation.directory.create" && !options.sessions)
						throw new Refusal(404, "UNSUPPORTED", true);
					const path =
						command.op === "directory.create"
							? await client.createDirectory(command.target, command.input)
							: await options.sessions!.createDirectory(a, command.input);
					return {
						kind: "directory.created",
						path,
						...(command.op === "directory.create" ? { target: command.target } : {}),
					};
				} catch (error) {
					if (error instanceof DirectoryCreationRefused)
						throw new Refusal(
							error.code === "CONFLICT" ? 409 : error.code === "FORBIDDEN" ? 403 : 400,
							error.code,
							true,
						);
					throw error;
				}
			}
			case "creation.directories":
				if (!options.sessions) throw new Refusal(404, "UNSUPPORTED");
				return {
					kind: "creation.directories",
					view: await options.sessions.directories(a, {
						...(command.path === undefined ? {} : { path: command.path }),
						...(command.places === undefined ? {} : { places: command.places }),
					}),
				};
			case "directory.list":
				return {
					kind: "directories",
					target: command.target,
					view: await client.directories(command.target, {
						...(command.path === undefined ? {} : { path: command.path }),
						...(command.places === undefined ? {} : { places: command.places }),
					}),
				};
			case "configure.agent":
				try {
					return { kind: "reference", ref: await client.configureAgent(command.target, command.change) };
				} catch (failure) {
					if (failure instanceof ModelCatalogUnavailableError) throw new Refusal(503, "UNKNOWN", true);
					if (failure instanceof PocketModelNotAllowedError) throw new Refusal(400, "INVALID_REQUEST", true);
					throw failure;
				}
			case "configure":
				return { kind: "reference", ref: await client.configure(command.target, command.profile) };
			case "fork":
				try {
					return {
						kind: "reference",
						ref: await client.fork(command.target, {
							requestId: command.requestId,
							name: command.name,
							profile: command.profile,
							entryId: command.entryId,
						}),
					};
				} catch (failure) {
					if (failure instanceof ModelCatalogUnavailableError) throw new Refusal(503, "UNKNOWN", true);
					if (failure instanceof PocketModelNotAllowedError) throw new Refusal(400, "INVALID_REQUEST", true);
					throw failure;
				}
			case "read":
				return { kind: "conversation", snapshot: await client.read(command.target, command.page) };
			case "preview":
				return {
					kind: "conversation",
					snapshot: await client.preview(command.target, command.page, () => {
						if (signal.aborted) throw new Refusal(403, "FORBIDDEN", true);
						preflight(a, command);
					}),
				};
			case "content.read":
				return {
					kind: "content",
					target: command.target,
					chunk: await client.readContent(command.target, command.reference, command.range, () => {
						if (signal.aborted) throw new Refusal(403, "FORBIDDEN", true);
						preflight(a, command);
					}),
				};
			case "display":
				return {
					kind: "display",
					receipt: await client.display(command.target, {
						requestId: command.requestId,
						kind: command.kind,
						text: command.text,
					}),
				};
			case "submit":
				try {
					return { kind: "receipt", receipt: await client.submit(command.target, command.input) };
				} catch (failure) {
					if (failure instanceof ConversationUnavailableError)
						throw new Refusal(409, "CONVERSATION_UNAVAILABLE", true);
					throw failure;
				}
			case "receipt":
				return { kind: "receipt", receipt: await client.receipt(command.id, command.sessionId) };
			case "wait":
				return { kind: "receipt", receipt: await client.wait(command.id, signal, command.sessionId) };
			case "withdraw":
				return { kind: "receipt", receipt: await client.withdraw(command.id, command.sessionId) };
			case "abort":
				await client.abort(command.target);
				return { kind: "updated" };
			case "people":
				return { kind: "people", ...(await people.list(a)) };
			case "invite": {
				const value = await people.invite(a, {
					requestId: command.requestId,
					role: command.role,
					resources: command.resources,
					ttlMs: command.ttlMs,
					...(command.personId ? { personId: command.personId } : {}),
				});
				const qr = value.token
					? await (
							await import("qrcode")
						).default.toDataURL(origin + "/#invite=" + value.token, {
							width: 256,
							margin: 2,
							errorCorrectionLevel: "M",
						})
					: undefined;
				return { kind: "invite", ...value, ...(qr ? { qr } : {}) };
			}
			case "invite.revoke":
				await people.revokeInvite(a, command.id);
				return { kind: "updated" };
			case "person.revoke":
				await people.revokePerson(a, command.id);
				return { kind: "updated" };
			case "person.set":
				await people.setPerson(a, command.personId, { role: command.role, resources: command.resources });
				return { kind: "updated" };
			case "session.rotate": {
				if (device) throw new Refusal(400, "UNSUPPORTED", true); // Device sessions rotate via token-exchange.
				const session = await people.rotate(a);
				cookies(res, session);
				return { kind: "session", person: session.person, expiresAt: session.expiresAt };
			}
			case "session.logout":
				await people.logout(a);
				if (!device) cookies(res);
				return { kind: "updated" };
		}
	}
	const server = createServer((req, res) => {
		res.setHeader("Cache-Control", "no-store");
		res.setHeader("X-Content-Type-Options", "nosniff");
		res.setHeader("Referrer-Policy", "no-referrer");
		res.setHeader(
			"Content-Security-Policy",
			"default-src 'self'; script-src 'self'" +
				mapPolicy +
				"; style-src 'self'" +
				stylePolicy +
				"; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; frame-src 'self' blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
		);
		const controller = new AbortController();
		res.once("close", () => controller.abort());
		let requestId = "invalid",
			dispatched = false,
			serviceRequest = false,
			extensionRequest = false,
			legacyModelRequest = false;
		void (async () => {
			if (closed) throw new Refusal(503, "CAPACITY");
			let url: URL;
			try {
				url = new URL(req.url ?? "", origin);
			} catch {
				throw new Refusal(400, "INVALID_REQUEST");
			}
			serviceRequest = url.pathname === WEBUI_SERVICE_PATH;
			const independent = url.pathname.startsWith("/pakka-webui/");
			// Shared handlers keep one authorization path; the legacy model transport is not exposed here.
			const routePath = independent ? "/pocket/" + url.pathname.slice("/pakka-webui/".length) : url.pathname;
			const accountRequest = url.pathname === "/pakka-webui/provider-auth";
			legacyModelRequest = accountRequest || (!independent && routePath === "/pocket/models/rpc");
			extensionRequest = routePath === "/pocket/extensions/rpc";
			const ping = req.method === "GET" && url.pathname === "/pakka-webui/ping" && !url.search;
			const exchange = url.pathname === "/pakka-webui/token-exchange" && !url.search;
			const api =
				routePath.startsWith("/pocket/") &&
				!routePath.startsWith("/pocket/ingress/") &&
				routePath !== "/pocket/exchange";
			const preflightRequest =
				api && req.method === "OPTIONS" && !!header(req, "access-control-request-method");
			const device = api && req.headers.authorization !== undefined;
			const remote = ping || exchange || preflightRequest || device;
			boundary(req, false, remote);
			if (!ping && remote && header(req, "origin")) {
				res.setHeader("Access-Control-Allow-Origin", header(req, "origin"));
				res.setHeader("Vary", "Origin");
				res.setHeader("Access-Control-Expose-Headers", "ETag, Content-Disposition");
			}
			if (preflightRequest) {
				res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
				res.setHeader(
					"Access-Control-Allow-Headers",
					"Authorization, Content-Type, If-None-Match, X-Pakka-Person, X-Pakka-Server, X-Pakka-Node",
				);
				res.writeHead(204);
				res.end();
				return;
			}
			const observing = req.method === "GET" && routePath === "/pocket/events";
			if (observing) {
				if (observers >= observerCapacity) throw new Refusal(503, "CAPACITY");
				observers++;
			} else {
				if (busy >= capacity) throw new Refusal(503, "CAPACITY");
				busy++;
			}
			try {
				if (req.method === "POST" && routePath.startsWith("/pocket/ingress/")) {
					if (url.search || url.hash || (req.url ?? "") !== url.pathname || !options.extensions)
						throw new Refusal(404, "UNSUPPORTED");
					const [extension, service, ...path] = routePath.slice("/pocket/ingress/".length).split("/");
					if (
						!extension ||
						!service ||
						!/^[a-z][a-z0-9-]{0,63}$/.test(extension) ||
						!/^[A-Za-z][A-Za-z0-9._-]{0,79}$/.test(service) ||
						path.length > 4 ||
						path.some((part) => !/^[A-Za-z0-9_-]{1,160}$/.test(part))
					)
						throw new Refusal(404, "UNSUPPORTED");
					let route;
					try {
						route = options.extensions.ingress(extension, service);
					} catch {
						throw new Refusal(404, "UNSUPPORTED");
					}
					const body = await rawBody(req, route.maxBytes);
					const headers: Record<string, string> = {};
					for (const [key, value] of Object.entries(req.headers))
						if (
							typeof value === "string" &&
							!["cookie", "x-pakka-csrf", "proxy-authorization", "authorization"].includes(key)
						)
							headers[key] = value;
					dispatched = true;
					const result = await route.handle({ path, headers, body, signal: controller.signal });
					send(res, result.status, result.value);
					return;
				}
				if (req.method !== "GET") boundary(req, true, remote);
				if (device) await nodeReady;
				if (ping) {
					send(
						res,
						200,
						(await nodeReady).ping({
							serverId,
							protocol: {
								pocketVersion: POCKET_VERSION,
								pocketMin: POCKET_VERSION,
								pocketMax: POCKET_VERSION,
								webuiServiceApi: WEBUI_SERVICE_API,
								extensionRpcApi: EXTENSION_VERSION,
								...(options.extensions?.admission ? { modAdmissionApi: 1 as const } : {}),
								...(options.extensions?.material ? { materialApi: 1 as const } : {}),
								uiApiSupported: [1, 2],
							},
							summary: {
								personalMode: people.mode().personal,
								extensionCount: options.extensions?.extensionCount ?? 0,
							},
						}),
						// Public signed discovery only; no cookies, bearer authorization or Allow-Credentials.
						{ "Access-Control-Allow-Origin": "*" },
					);
					return;
				}
				if (req.method === "POST" && url.pathname === "/pakka-webui/host-management/grant" && !url.search) {
					if (header(req, "origin") || header(req, "cookie") || !header(req, "authorization"))
						throw new Refusal(403, "FORBIDDEN");
					const a = await actor(req);
					const body = await json(req, 128);
					if (!body || typeof body !== "object" || Array.isArray(body) || Object.keys(body).length)
						throw new Refusal(400, "INVALID_REQUEST");
					const host = options.hostManagement;
					if (!host) throw new Refusal(404, "UNSUPPORTED");
					const endpoint = new URL(host.endpoint);
					if (
						endpoint.protocol !== "https:" ||
						endpoint.username ||
						endpoint.password ||
						endpoint.search ||
						endpoint.hash
					)
						throw new Refusal(503, "UNSUPPORTED");
					const lease = people.lease(a, "invite");
					try {
						lease.check();
						const token = host.issue(lease.id, people.current(a).id);
						lease.check();
						send(res, 200, {
							targetId: host.targetId,
							endpoint: host.endpoint,
							certificateSha256: host.certificateSha256,
							certificatePem: host.certificatePem,
							loginId: lease.id,
							token,
						});
					} finally {
						lease.close();
					}
					return;
				}
				if (req.method === "GET" && url.pathname === "/pakka-webui/modpack" && !url.search) {
					const a = await actor(req);
					const { nodeId, bootId } = (await nodeReady).fields;
					send(res, 200, {
						kind: "pakka.node.modpack",
						schema: 1,
						nodeId,
						bootId,
						serverId,
						extensions: options.extensions?.modpack(a) ?? [],
					});
					return;
				}
				if (req.method === "POST" && url.pathname === "/pakka-webui/pair" && !url.search) {
					const a = await actor(req);
					csrf(req, a);
					owner(a);
					const raw = await json(req, 1024);
					if (
						!raw ||
						typeof raw !== "object" ||
						Array.isArray(raw) ||
						Object.keys(raw).some((k) => k !== "ttlSeconds")
					)
						throw new Refusal(400, "INVALID_REQUEST");
					const ttl = "ttlSeconds" in raw ? raw.ttlSeconds : 300;
					if (typeof ttl !== "number" || !Number.isInteger(ttl) || ttl < 30 || ttl > 900)
						throw new Refusal(400, "INVALID_REQUEST");
					const redeem = async () => {
						const person = owner(a);
						const invite = await people.invite(a, {
							requestId: randomUUID(),
							personId: person.id,
							role: person.role,
							resources: person.resources,
							ttlMs: 30000,
						});
						if (!invite.token) throw Error();
						return people.redeem(invite.token);
					};
					const pair = await pairs.issue(redeem, ttl, (await nodeReady).fields, endpoints);
					if (!pair) throw new Refusal(429, "CAPACITY");
					owner(a);
					send(res, 200, pair);
					return;
				}
				if (req.method === "POST" && (exchange || routePath === "/pocket/exchange") && !url.search) {
					const input = await json(req);
					if (!input || typeof input !== "object" || Array.isArray(input))
						throw new Refusal(400, "INVALID_REQUEST");
					const v = input as Record<string, unknown>;
					if (
						Object.keys(v).some(
							(k) =>
								!(exchange ? ["kind", "token", "name", "deviceName"] : ["kind", "token", "name"]).includes(k),
						) ||
						typeof v.token !== "string" ||
						(!exchange && !secret(v.token)) ||
						!(exchange ? ["session", "invite", "pair"] : ["session", "invite"]).includes(v.kind as string) ||
						(v.deviceName !== undefined && (typeof v.deviceName !== "string" || v.deviceName.length > 80)) ||
						(v.name !== undefined && (typeof v.name !== "string" || v.name.length > 80))
					)
						throw new Refusal(400, "INVALID_REQUEST");
					const exchangeIdentity = exchange ? (await nodeReady).fields : undefined;
					let session: PocketSession;
					try {
						if (!secret(v.token)) throw new Refusal(401, "UNAUTHORIZED");
						if (v.kind === "pair") {
							const redeem = pairs.take(v.token);
							if (!redeem) throw new Refusal(401, "UNAUTHORIZED");
							dispatched = true;
							session = await redeem();
						} else if (v.kind === "invite") {
							dispatched = true;
							session = await people.redeem(v.token, v.name as string | undefined);
						} else {
							const a = await people.authenticate(v.token);
							dispatched = true;
							session = await people.rotate(a);
						}
					} catch {
						if (runtime.view().phase !== "ready") throw new Error("Unconfirmed exchange");
						throw new Refusal(401, "UNAUTHORIZED");
					}
					if (exchangeIdentity) {
						const { nodeId, bootId, fingerprint } = exchangeIdentity;
						send(res, 200, {
							kind: "pakka.token.issued",
							sessionToken: session.token,
							expiresAt: session.expiresAt,
							nodeId,
							bootId,
							fingerprint,
							serverId,
							person: session.person,
						});
						return;
					}
					cookies(res, session);
					send(res, 200, { version: POCKET_VERSION, person: session.person, expiresAt: session.expiresAt });
					return;
				}
				if (req.method === "POST" && serviceRequest && !url.search && !url.hash) {
					const raw = await json(req, WEBUI_SERVICE_MAX_BYTES);
					if (raw && typeof raw === "object" && "requestId" in raw && identity(raw.requestId))
						requestId = raw.requestId;
					const a = await actor(req);
					csrf(req, a);
					if (!options.webuiServices) throw new Refusal(404, "UNSUPPORTED");
					if (raw && typeof raw === "object" && "api" in raw && raw.api !== WEBUI_SERVICE_API)
						throw new Refusal(400, "VERSION_MISMATCH", true);
					let parsed;
					try {
						parsed = decodeWebUiRequest(raw);
					} catch (error) {
						if (error instanceof ProtectedModelFieldError) throw new Refusal(403, "FORBIDDEN");
						throw new Refusal(400, "INVALID_REQUEST");
					}
					if (parsed.binding.serverId !== serverId || parsed.binding.personId !== people.current(a).id)
						throw new Refusal(403, "FORBIDDEN");
					try {
						dispatched = true;
						const result = await options.webuiServices.execute(a, parsed.command, controller.signal);
						if (
							result.kind === "primary-work" ||
							result.kind === "notebook-page" ||
							result.kind === "notebook-note" ||
							result.kind === "notebook-receipt" ||
							result.kind === "notebook-operation"
						) {
							try {
								const target = "original" in result ? result.original.target : result.target;
								if (result.kind === "primary-work" && result.inspection.status === "unavailable")
									people.checkReadGrant(a, target);
								else people.check(a, "read", people.resourceId(target));
							} catch {
								throw new WebUiServiceRefusal(result.kind === "notebook-receipt" ? "UNKNOWN" : "FORBIDDEN");
							}
						}
						guard(() => people.current(a));
						if (parsed.command.op.startsWith("model-connections."))
							guard(() => people.check(a, "extensions.install"));
						if (
							(parsed.command.op === "collaboration.read" || parsed.command.op === "collaboration.write") &&
							people.mode().personal
						)
							throw new WebUiServiceRefusal(
								parsed.command.op === "collaboration.write" ? "UNKNOWN" : "FORBIDDEN",
							);
						if (
							parsed.command.op === "collaboration.write" &&
							parsed.command.change.action.kind === "post" &&
							result.kind === "collaboration-receipt" &&
							result.receipt.result.kind === "post"
						) {
							const messageId = result.receipt.result.messageId,
								target = parsed.command.change.target;
							notifyEvent({
								requestId: "chat." + messageId,
								target,
								kind: "chat",
								preview: "There is a new message in team chat.",
							});
							const mentions = parsed.command.change.action.mentions;
							if (mentions?.length)
								notifyEvent({
									requestId: "mention." + messageId,
									target,
									kind: "mention",
									preview: "You were mentioned in team chat.",
									recipientIds: mentions,
								});
						}
						send(
							res,
							200,
							decodeWebUiResponse({ api: WEBUI_SERVICE_API, requestId, serverId, result }, requestId),
						);
					} catch (error) {
						if (error instanceof WebUiServiceRefusal) {
							const statuses: Partial<Record<PocketErrorCode, number>> = {
								FORBIDDEN: 403,
								INVALID_REQUEST: 400,
								CONFLICT: 409,
								CAPACITY: 413,
								UNSUPPORTED: 404,
								UNKNOWN: error.confirmedNoEffect ? 503 : 500,
							};
							throw new Refusal(statuses[error.code] ?? 500, error.code, error.confirmedNoEffect);
						}
						throw error;
					}
					return;
				}
				if (legacyModelRequest && req.method === "POST" && !url.search) {
					const raw = await json(req);
					if (raw && typeof raw === "object" && "requestId" in raw && identity(raw.requestId))
						requestId = raw.requestId;
					const a = await actor(req, accountRequest ? "bound" : undefined);
					csrf(req, a);
					try {
						const parsed = decodeProductModelRequest(raw);
						if (
							accountRequest &&
							!["providers", "defaults"].includes(parsed.command.op) &&
							!parsed.command.op.startsWith("auth.")
						)
							throw new Refusal(400, "INVALID_REQUEST");
						if (!options.modelConfiguration && !parsed.command.op.startsWith("budget."))
							throw new Refusal(404, "UNSUPPORTED", true);
						dispatched = true;
						const result = await executeProductModelRequest(
							{
								source: options.modelConfiguration,
								people,
								actor: a,
								signal: modelLifetime.signal,
								runtimeFor: (sessionId) => {
									if (sessionId === runtime.view().sessionId) return runtime;
									if (!options.sessions) throw new Error("Managed Session unavailable");
									return options.sessions.runtimeFor({ sessionId });
								},
							},
							parsed,
						);
						guard(() => people.current(a));
						if (accountRequest) guard(() => people.check(a, "extensions.install"));
						if (Buffer.byteLength(JSON.stringify(result), "utf8") > POCKET_MAX_BYTES)
							throw new Error("Configuration response exceeds transport capacity");
						send(res, 200, { version: parsed.version, requestId, serverId, result });
					} catch (error) {
						if (error instanceof ProductModelRequestError) {
							const status = { FORBIDDEN: 403, INVALID_REQUEST: 400, CONFLICT: 409 }[error.code];
							throw new Refusal(status, error.code, true);
						}
						throw error;
					}
					return;
				}
				if (req.method === "POST" && routePath === "/pocket/extensions/rpc" && !url.search) {
					if (!options.extensions) throw new Refusal(404, "UNSUPPORTED");
					const raw = await json(req);
					if (raw && typeof raw === "object" && "requestId" in raw && identity(raw.requestId))
						requestId = raw.requestId;
					if (raw && typeof raw === "object" && "version" in raw && raw.version !== EXTENSION_VERSION)
						throw new Refusal(400, "VERSION_MISMATCH");
					let parsed;
					try {
						parsed = decodeExtensionRequest(raw);
					} catch {
						throw new Refusal(400, "INVALID_REQUEST");
					}
					const a = await actor(req, independent ? "bound" : undefined);
					csrf(req, a);
					const command = parsed.command,
						extensions = options.extensions;
					let result;
					try {
						switch (command.op) {
							case "list":
								result = { kind: "registrations", registrations: extensions.list(a, command.target) };
								break;
							case "material":
								if (!extensions.material) throw new Refusal(404, "UNSUPPORTED");
								result = { kind: "material", value: extensions.material(a, command.input, serverId) };
								break;
							case "admission":
								if (!extensions.admission) throw new Refusal(404, "UNSUPPORTED");
								result = {
									kind: "admission",
									...(await extensions.admission(a, command.target, command.offers, serverId, command.channel)),
								};
								break;
							case "operationByRequest":
								result = {
									kind: "operation",
									operation: await extensions.operationByRequest(a, command.request),
								};
								break;
							case "operation":
								result = { kind: "operation", operation: await extensions.operation(a, command.id) };
								break;
							case "call": {
								const call = command.call,
									registration = extensions
										.list(a, call.target)
										.find(
											(row) =>
												row.manifest.id === call.extension &&
												row.facet === "backend" &&
												row.generation === call.generation &&
												row.phase === "ready",
										);
								const action = registration?.manifest.actions.find((row) => row.id === call.action);
								if (!action) throw new Refusal(403, "FORBIDDEN");
								try {
									decodeValue(action.input, call.input);
								} catch {
									throw new Refusal(400, "INVALID_REQUEST");
								}
								dispatched = true;
								result = {
									kind: "operation",
									operation: await extensions.call(a, call, controller.signal, {
										serverId,
										proof: command.proof,
										channel: command.channel,
									}),
								};
								break;
							}
							case "control":
								guard(() => people.check(a, "extensions.install"));
								dispatched = true;
								result = { kind: "control", receipt: await extensions.control(a, command.change) };
								break;
							case "controlByRequest":
								result = {
									kind: "control-operation",
									receipt: await extensions.controlByRequest(a, command.original),
								};
								break;
						}
					} catch (error) {
						if (error instanceof ExtensionRefusal)
							throw new Refusal(
								error.code === "INVALID_REQUEST" ? 400 : error.code === "CONFLICT" ? 409 : 403,
								error.code,
								error.outcome === "denied",
							);
						throw error;
					}
					guard(() => people.current(a));
					send(
						res,
						200,
						decodeExtensionResponse({ version: EXTENSION_VERSION, requestId, serverId, result }, requestId),
					);
					return;
				}
				if (req.method === "GET" && url.pathname.startsWith("/pakka-webui/ext-assets/")) {
					const a = await actor(req);
					const [id, version, ...segments] = url.pathname.slice("/pakka-webui/ext-assets/".length).split("/");
					const path = segments.join("/");
					const pin = url.searchParams.get("sha256");
					if (
						!id ||
						!version ||
						!publicPath(path) ||
						req.url !== url.pathname + url.search ||
						(pin === null
							? url.searchParams.size !== 0
							: url.searchParams.size !== 1 || !/^[a-f0-9]{64}$/.test(pin))
					)
						throw new Refusal(404, "UNSUPPORTED");
					const asset = options.extensions?.versionedAsset(a, id, version, path);
					if (!asset || (pin !== null && asset.hash !== pin)) throw new Refusal(404, "UNSUPPORTED");
					const etag = '"sha256-' + asset.hash + '"';
					res.setHeader("ETag", etag);
					res.setHeader(
						"Cache-Control",
						pin === null ? "private, no-cache" : "private, max-age=31536000, immutable",
					);
					res.setHeader("Vary", "Origin, Authorization, Cookie, X-Pakka-Person, X-Pakka-Server");
					if (
						header(req, "if-none-match")
							.split(",")
							.some((tag) => ["*", etag, "W/" + etag].includes(tag.trim()))
					) {
						res.writeHead(304).end();
						return;
					}
					res.writeHead(200, { "Content-Type": asset.type }).end(asset.body);
					return;
				}
				if (req.method === "GET" && routePath.startsWith("/pocket/extensions/assets/")) {
					if (!options.extensions) throw new Refusal(404, "UNSUPPORTED");
					const a = await actor(req),
						parts = routePath.slice("/pocket/extensions/assets/".length).split("/");
					const [id, facet, generation, ...path] = parts;
					let resource = url.searchParams.get("conversationId"),
						sessionId = url.searchParams.get("sessionId");
					if (independent) {
						// Scope belongs in the directory: sibling JS/CSS imports must not lose it as query parameters do.
						if (url.search) throw new Refusal(400, "INVALID_REQUEST");
						const scope = path.shift();
						if (scope === "conversation") {
							try {
								sessionId = decodeURIComponent(path.shift() ?? "");
								resource = decodeURIComponent(path.shift() ?? "");
							} catch {
								throw new Refusal(400, "INVALID_REQUEST");
							}
						} else if (scope !== "app") throw new Refusal(400, "INVALID_REQUEST");
					}
					if (
						!id ||
						(facet !== "webui" && facet !== "client") ||
						!generation ||
						!publicPath(path.join("/")) ||
						[...url.searchParams.keys()].some((key) => !["conversationId", "sessionId"].includes(key)) ||
						url.searchParams.getAll("conversationId").length > 1 ||
						url.searchParams.getAll("sessionId").length > 1 ||
						(resource !== null && !identity(resource)) ||
						(sessionId !== null && !identity(sessionId)) ||
						(sessionId !== null && resource === null) ||
						(independent && resource !== null && sessionId === null)
					)
						throw new Refusal(400, "INVALID_REQUEST");
					const target = resource
						? (options.sessions?.runtimes() ?? [runtime])
								.flatMap((value) => value.view().conversations)
								.find(
									(ref) =>
										ref.sessionId === (sessionId ?? runtime.view().sessionId) &&
										ref.conversationId === resource,
								)
						: undefined;
					if (resource && !target) throw new Refusal(403, "FORBIDDEN");
					try {
						const asset = await options.extensions.asset(a, id, facet, generation, path.join("/"), target);
						guard(() => people.current(a));
						res.writeHead(200, {
							"Content-Type": asset.type,
							ETag: '"' + createHash("sha256").update(asset.body).digest("hex") + '"',
						});
						res.end(asset.body);
					} catch (error) {
						if (error instanceof ExtensionRefusal) throw new Refusal(403, error.code);
						throw error;
					}
					return;
				}
				if (req.method === "GET" && url.pathname === WEBUI_CONTENT_DOWNLOAD_PATH && !url.hash) {
					serviceRequest = true;
					if (!options.webuiServices) throw new Refusal(404, "UNSUPPORTED");
					const a = await actor(req);
					try {
						await streamResourceDownload({
							query: url.searchParams,
							actor: a,
							people,
							serverId,
							services: options.webuiServices,
							response: res,
							signal: controller.signal,
						});
					} catch (error) {
						if (error instanceof WebUiServiceRefusal) {
							const statuses: Partial<Record<PocketErrorCode, number>> = {
								INVALID_REQUEST: 400,
								FORBIDDEN: 403,
								UNSUPPORTED: 404,
								CAPACITY: 413,
							};
							throw new Refusal(statuses[error.code] ?? 500, error.code);
						}
						throw error;
					}
					return;
				}
				if (req.method === "GET" && routePath === "/pocket/content/download") {
					if (
						url.searchParams.size !== 2 ||
						url.searchParams.getAll("target").length !== 1 ||
						url.searchParams.getAll("reference").length !== 1 ||
						(url.searchParams.get("target")?.length ?? 0) > 2048 ||
						(url.searchParams.get("reference")?.length ?? 0) > 4096
					)
						throw new Refusal(400, "INVALID_REQUEST");
					let parsed;
					try {
						parsed = decodePocketRequest({
							version: POCKET_VERSION,
							requestId: "original-download",
							command: {
								op: "content.read",
								target: JSON.parse(url.searchParams.get("target")!),
								reference: JSON.parse(url.searchParams.get("reference")!),
								range: { offset: 0, length: 65536 },
							},
						});
					} catch {
						throw new Refusal(400, "INVALID_REQUEST");
					}
					const command = parsed.command;
					if (command.op !== "content.read") throw new Refusal(400, "INVALID_REQUEST");
					const a = await actor(req);
					preflight(a, command);
					await streamOriginalContent({
						response: res,
						signal: controller.signal,
						read: (offset, check) =>
							workspace
								.bind(a)
								.readContent(command.target, command.reference, { offset, length: 65536 }, check),
						reference: command.reference,
						check: () => preflight(a, command),
					});
					return;
				}
				if (req.method === "POST" && routePath === "/pocket/rpc" && !url.search) {
					const raw = await json(req);
					if (raw && typeof raw === "object" && "requestId" in raw && identity(raw.requestId))
						requestId = raw.requestId;
					if (raw && typeof raw === "object" && "version" in raw && raw.version !== POCKET_VERSION)
						throw new Refusal(400, "VERSION_MISMATCH", true);
					let parsed;
					try {
						parsed = decodePocketRequest(raw);
					} catch {
						throw new Refusal(400, "INVALID_REQUEST");
					}
					const binding = parsed.command.op === "hello" ? "hello" : independent ? "bound" : undefined;
					const a = await actor(req, binding);
					csrf(req, a);
					requestId = parsed.requestId;
					preflight(a, parsed.command);
					dispatched = true;
					const result = await execute(
						a,
						parsed.command,
						res,
						controller.signal,
						device,
						device || header(req, "x-pakka-node") === "1",
					);
					if (parsed.command.op.startsWith("collaboration.") && people.mode().personal)
						throw new Refusal(403, "FORBIDDEN");
					if (!["session.rotate", "session.logout"].includes(parsed.command.op))
						guard(() => people.current(a));
					const response = decodePocketResponse(
						{ version: POCKET_VERSION, serverId, requestId, result },
						requestId,
					);
					send(res, 200, response);
					return;
				}
				if (req.method === "GET" && url.pathname === WEBUI_NOTIFICATION_EVENT_PATH) {
					if (!options.notifications) throw new Refusal(404, "UNSUPPORTED");
					const eventId = url.searchParams.get("eventId"),
						deviceId = url.searchParams.get("deviceId");
					if (
						!eventId ||
						!/^[a-f0-9]{64}$/.test(eventId) ||
						!deviceId ||
						!identity(deviceId) ||
						url.searchParams.size !== 2 ||
						url.searchParams.getAll("eventId").length !== 1 ||
						url.searchParams.getAll("deviceId").length !== 1
					)
						throw new Refusal(400, "INVALID_REQUEST");
					const a = await actor(req);
					let entry;
					try {
						entry = decodeNotificationEvent(await options.notifications.bind(a).event(eventId, deviceId));
					} catch {
						throw new Refusal(403, "FORBIDDEN");
					}
					guard(() => people.check(a, "read", people.resourceId(entry.target)));
					send(res, 200, entry);
					return;
				}
				if (req.method === "GET" && routePath === "/pocket/events") {
					const a = await actor(req, url.searchParams);
					const mode = url.searchParams.get("mode");
					if (
						(mode !== null && mode !== "preview") ||
						url.searchParams.getAll("mode").length > 1 ||
						[...url.searchParams.keys()].some(
							(key) =>
								![
									"conversationId",
									"sessionId",
									"mode",
									"targets",
									"expectedPersonId",
									"expectedServerId",
								].includes(key),
						)
					)
						throw new Refusal(400, "INVALID_REQUEST");
					for (const key of ["expectedPersonId", "expectedServerId"]) {
						const value = url.searchParams.get(key);
						if (url.searchParams.getAll(key).length > 1 || (value !== null && !identity(value)))
							throw new Refusal(400, "INVALID_REQUEST");
					}
					if (
						(url.searchParams.has("expectedPersonId") &&
							url.searchParams.get("expectedPersonId") !== people.current(a).id) ||
						(url.searchParams.has("expectedServerId") &&
							url.searchParams.get("expectedServerId") !== serverId)
					)
						throw new Refusal(403, "FORBIDDEN");
					const selected: { sessionId: string; conversationId: string }[] = [];
					const rawTargets = url.searchParams.get("targets");
					if (rawTargets !== null) {
						if (
							mode !== "preview" ||
							rawTargets.length > 8192 ||
							url.searchParams.getAll("targets").length !== 1 ||
							url.searchParams.has("sessionId") ||
							url.searchParams.has("conversationId")
						)
							throw new Refusal(400, "INVALID_REQUEST");
						let rows: unknown;
						try {
							rows = JSON.parse(rawTargets);
						} catch {
							throw new Refusal(400, "INVALID_REQUEST");
						}
						if (!Array.isArray(rows) || rows.length < 1 || rows.length > 16)
							throw new Refusal(400, "INVALID_REQUEST");
						for (const row of rows) {
							if (
								!row ||
								typeof row !== "object" ||
								Array.isArray(row) ||
								Object.keys(row).length !== 2 ||
								Object.keys(row).some((key) => !["sessionId", "conversationId"].includes(key)) ||
								!("sessionId" in row) ||
								!("conversationId" in row) ||
								!identity(row.sessionId) ||
								!identity(row.conversationId)
							)
								throw new Refusal(400, "INVALID_REQUEST");
							selected.push({ sessionId: row.sessionId, conversationId: row.conversationId });
						}
					} else {
						const conversationId = url.searchParams.get("conversationId"),
							sessionId = url.searchParams.get("sessionId") ?? runtime.view().sessionId;
						if (
							!identity(conversationId) ||
							!identity(sessionId) ||
							url.searchParams.getAll("conversationId").length !== 1 ||
							url.searchParams.getAll("sessionId").length > 1
						)
							throw new Refusal(400, "INVALID_REQUEST");
						selected.push({ sessionId, conversationId });
					}
					if (
						new Set(selected.map((row) => JSON.stringify([row.sessionId, row.conversationId]))).size !==
						selected.length
					)
						throw new Refusal(400, "INVALID_REQUEST");
					const available = (options.sessions?.runtimes() ?? [runtime]).flatMap(
						(value) => value.view().conversations,
					);
					const refs = selected.map((row) => {
						const ref = available.find(
							(ref) => ref.sessionId === row.sessionId && ref.conversationId === row.conversationId,
						);
						if (!ref) throw new Refusal(403, "FORBIDDEN");
						guard(() => people.check(a, "read", people.resourceId(ref)));
						return ref;
					});
					streams.add(res);
					res.once("close", () => streams.delete(res));
					try {
						await streamPocketObservation({
							response: res,
							signal: controller.signal,
							serverId,
							people,
							actor: a,
							workspace,
							collaboration: options.collaboration,
							refs,
							pollMs,
							preview: mode === "preview",
							reconnected: !!header(req, "last-event-id"),
						});
					} finally {
						streams.delete(res);
					}
					return;
				}
				if (req.method === "GET" && !url.search) {
					const asset = assets.get(url.pathname);
					if (asset) {
						if (workers.has(url.pathname)) res.setHeader("Service-Worker-Allowed", "/");
						res.writeHead(200, { "Content-Type": asset.type });
						res.end(asset.body);
						return;
					}
				}
				throw new Refusal(404, "UNSUPPORTED");
			} finally {
				if (observing) observers--;
				else busy--;
			}
		})().catch((error) => {
			if (res.headersSent) {
				res.end();
				return;
			}
			const refusal = error instanceof Refusal,
				status = refusal ? error.status : 500;
			send(res, status, {
				...(serviceRequest
					? { api: WEBUI_SERVICE_API }
					: { version: extensionRequest ? EXTENSION_VERSION : legacyModelRequest ? 2 : POCKET_VERSION }),
				requestId,
				serverId,
				error: {
					code: refusal ? error.code : "UNKNOWN",
					outcome: refusal && (!dispatched || error.confirmedNoEffect) ? "denied" : "unknown",
					message: refusal ? "WebUI request refused" : "WebUI operation outcome unconfirmed",
				},
			});
		});
	});
	server.requestTimeout = 15000;
	server.headersTimeout = 10000;
	server.keepAliveTimeout = 5000;
	const address = await listenHttp(server, { host, port });
	listeningHost = `${host.includes(":") ? `[${host}]` : host}:${address.port}`;
	publicHost = external?.host ?? listeningHost;
	origin = external?.origin ?? `http://${listeningHost}`;
	endpoints = nodeEndpoints(origin, host, address.port, !!external);
	const pairing = options.localPairing;
	const initialSessionId = runtime.view().sessionId;
	let stopControl: Awaited<ReturnType<typeof startPairControl>> | undefined;
	if (pairing) {
		try {
			stopControl = await startPairControl(
				pairing,
				async () => {
					const fields = (await nodeReady).fields;
					if (closed || !options.ownerId) throw new Refusal(403, "FORBIDDEN");
					people.authorizePerson(options.ownerId, "invite");
					return pairs.issue(pairing.redeem, 300, fields, endpoints);
				},
				{
					status: async () => {
						const { nodeId, bootId, fingerprint } = (await nodeReady).fields;
						let sessionId = initialSessionId;
						try {
							sessionId = runtime.view().sessionId;
						} catch {
							/* Keep initial Session identity readable while runtime is closing. */
						}
						return {
							pid: process.pid,
							nodeId,
							bootId,
							fingerprint,
							serverId,
							origin,
							endpoints,
							sessionId,
							runningRelease: pairing.runningRelease ?? null,
						};
					},
					onStop: pairing.stop,
					ready: pairing.ready,
				},
			);
		} catch (error) {
			await new Promise<void>((done) => {
				server.close(() => done());
				server.closeAllConnections();
			});
			throw error;
		}
	}
	const closeControl = async (options?: { readonly preserveRecord?: boolean }) => {
		await stopControl?.(options);
	};
	return Object.freeze({
		origin,
		serverId,
		closeControl,
		close: async (closeOptions?: { readonly deferControl?: boolean }) => {
			if (!closed) {
				closed = true;
				stopControl?.markStopping();
				modelLifetime.abort();
				for (const stream of streams) stream.end();
				await new Promise<void>((resolve, reject) => {
					server.close((error) => (error ? reject(error) : resolve()));
					server.closeAllConnections();
				});
				await Promise.allSettled([nodeReady, ...notificationWork]);
			}
			if (!closeOptions?.deferControl) await closeControl();
		},
	});
}
