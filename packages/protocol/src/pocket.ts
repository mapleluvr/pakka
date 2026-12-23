/** The WebUI workbench wire is an explicit, browser-safe product protocol. Headless v1 stays in index.ts. */
import { identity } from "./index.ts";
import type { AgentRef } from "./index.ts";
export type { AgentRef } from "./index.ts";
export const POCKET_VERSION = 3 as const;
export const POCKET_MAX_BYTES = 2 * 1024 * 1024;
export interface PocketManagedSession {
	readonly id: string;
	readonly name: string;
	readonly cwd?: string;
	readonly status: "ready" | "unknown" | "unavailable";
	readonly problem?: {
		readonly kind: "open-failed" | "runtime-unavailable" | "cleanup-unconfirmed";
		readonly canReopen: boolean;
	};
}
export interface PocketSessionCreation {
	readonly requestId: string;
	readonly name: string;
	readonly cwd: string;
}
export interface PocketCreationDefaults {
	/** Approved execution/instruction presets, separate from the model directory. */
	readonly presets?: readonly string[];
	readonly profile: string;
	readonly model: string;
	readonly cwd: string;
	readonly choices: readonly { readonly id: string; readonly model: string }[];
}
export interface PocketPersonalNavigation {
	readonly version: number;
	readonly mode: "default" | "session";
	readonly folders: readonly { readonly id: string; readonly name: string }[];
	readonly assignments: Readonly<Record<string, string>>;
}
export type PocketNavigationAction =
	| { readonly kind: "mode"; readonly mode: "default" | "session" }
	| { readonly kind: "folder.create"; readonly name: string }
	| { readonly kind: "folder.rename"; readonly folderId: string; readonly name: string }
	| { readonly kind: "folder.delete"; readonly folderId: string }
	| { readonly kind: "assign"; readonly resourceId: string; readonly folderId: string | null };
export interface PocketNavigationUpdate {
	readonly requestId: string;
	readonly expectedVersion: number;
	readonly action: PocketNavigationAction;
}
export interface PocketNavigationReceipt {
	readonly requestId: string;
	readonly version: number;
	readonly folderId?: string;
}
export type PocketRole = "viewer" | "sender" | "driver" | "admin";
export type PocketResources = "*" | readonly string[];
export interface PocketPerson {
	readonly id: string;
	readonly name: string;
	readonly role: PocketRole;
	readonly resources: PocketResources;
	readonly active: boolean;
}
export interface PocketInvite {
	readonly id: string;
	readonly role: PocketRole;
	readonly resources: PocketResources;
	readonly expiresAt: number;
	readonly status: "pending" | "redeemed" | "revoked";
}
export interface PocketJsonObject {
	readonly [key: string]: PocketJson;
}
export type PocketJson = null | string | number | boolean | readonly PocketJson[] | PocketJsonObject;
/** Display locator only: current person/resource authority is checked separately for every range. */
export type PocketContentReference = PocketJsonObject & {
	readonly id: string;
	readonly source: "entry" | "live";
	readonly entryId?: string;
	readonly sourceConversationId?: string;
	readonly taskId?: string;
	readonly callId?: string;
	readonly revision: string;
	readonly path: string;
	readonly encoding: "text" | "json" | "base64";
	readonly byteLength: number;
	readonly previewComplete: boolean;
};
export interface PocketContentChunk {
	readonly reference: PocketContentReference;
	readonly text: string;
	readonly offset: number;
	readonly nextOffset: number;
	readonly complete: boolean;
}
export type PocketPart = (
	| { readonly type: "text"; readonly text: string }
	| { readonly type: "thinking"; readonly thinking: string }
	| { readonly type: "image"; readonly data: string; readonly mimeType: string }
	| {
			readonly type: "toolCall";
			readonly id: string;
			readonly name: string;
			readonly arguments: PocketJsonObject;
	  }
) & { readonly contentReference?: PocketContentReference };
export interface PocketModelCall {
	readonly model: string | null;
	readonly provider: string | null;
	readonly timestamp: number | null;
	readonly inherited: boolean;
	readonly usage: PocketSnapshot["usage"] | null;
}
export interface PocketMessage {
	readonly call?: PocketModelCall;
	readonly role: "user" | "assistant" | "toolResult";
	readonly content: string | readonly PocketPart[];
	readonly toolCallId?: string;
	readonly toolName?: string;
	readonly isError?: boolean;
	readonly stopReason?: string;
	/** Original assistant error reason, bounded like transcript text; no native provider object. */
	readonly errorMessage?: string;
	readonly contentReference?: PocketContentReference;
	readonly errorReference?: PocketContentReference;
}
export interface PocketDisplay {
	readonly namespace: string;
	readonly actorId: string;
	readonly requestId: string;
	readonly kind: "card" | "chat";
	readonly text: string;
	readonly contentReference?: PocketContentReference;
}
export interface PocketSnapshot {
	readonly ref: AgentRef;
	readonly entries: readonly {
		readonly id: string;
		readonly conversationId: string;
		/** Native fork attribution; never a target/resource grant. */
		readonly sourceConversationId?: string;
		readonly kind: string;
		readonly taskId?: string;
		readonly messages: readonly PocketMessage[];
		readonly display?: PocketDisplay;
	}[];
	readonly entriesTruncated: boolean;
	readonly olderBeforeId?: string;
	readonly live: {
		readonly busy: boolean;
		readonly message?: PocketMessage;
		readonly tools: readonly {
			readonly callId: string;
			readonly name: string;
			readonly status: "pending" | "running" | "done";
			readonly taskId?: string;
			readonly output?: string;
			readonly contentReference?: PocketContentReference;
			readonly droppedBytes?: number;
			readonly droppedLines?: number;
		}[];
	};
	readonly usage: {
		readonly input: number;
		readonly output: number;
		readonly cacheRead: number;
		readonly cacheWrite: number;
		readonly totalTokens: number;
		readonly cost: number | null;
	};
}
/** Changes to the last bounded hot snapshot, not deletions from the durable archive. */
export interface PocketSnapshotPatch {
	readonly ref: AgentRef;
	readonly baseSequence: number;
	readonly entries?: PocketSnapshot["entries"];
	readonly entryIds?: readonly string[];
	readonly entriesTruncated?: boolean;
	readonly olderBeforeId?: string | null;
	readonly live?: PocketSnapshot["live"];
	readonly usage?: PocketSnapshot["usage"];
}
export interface PocketDirectoryView {
	readonly path: string;
	readonly parent: string | null;
	readonly roots: readonly string[];
	readonly directories: readonly string[];
	readonly places: readonly string[];
	readonly truncated: boolean;
}
/** Native Pi thinking selectors carried as data, never an independent provider schema. */
export type PocketThinkingLevel = "off" | "minimal" | "low" | "medium" | "high" | "xhigh" | "max";
export interface PocketConfigurationChange {
	readonly model?: string;
	readonly cwd?: string;
	readonly thinkingLevel?: PocketThinkingLevel;
}
export interface PocketConfiguration {
	readonly ref: AgentRef;
	readonly current?: {
		readonly model: string;
		readonly cwd: string;
		readonly thinkingLevel?: PocketThinkingLevel;
	};
	readonly choices: readonly { readonly id: string; readonly model: string; readonly cwd?: string }[];
	readonly canConfigure: boolean;
	readonly usage: PocketSnapshot["usage"];
	readonly session: {
		readonly limits: {
			readonly maxConversations: number;
			readonly maxPrimaryAttempts: number;
			readonly maxAuxiliaryAttempts: number;
		};
		readonly budget: { readonly primaryAttempts: number; readonly auxiliaryAttempts: number };
	} | null;
}
export interface PocketNavigation {
	readonly ref: AgentRef;
	readonly name: string;
	readonly version: number;
	readonly archived: boolean;
	readonly resourceId?: string;
}
export interface PocketCredentialStatus {
	readonly version: number;
	readonly configured: boolean;
}
export interface PocketInputReceipt {
	readonly id: string;
	readonly requestId: string;
	readonly actorId: string;
	readonly target: AgentRef;
	readonly status: "queued" | "placed" | "done" | "unanswered" | "unknown";
	readonly entryId?: string;
	/** Bounded native/catalog reason, when that service provides one; never inferred by the browser. */
	readonly reason?: string;
}
export interface PocketChatMessage {
	readonly id: string;
	readonly requestId: string;
	readonly authorId: string;
	readonly authorName: string;
	readonly text: string;
	readonly createdAt: number;
	readonly quoteId: string | null;
	readonly mentions: readonly string[];
	readonly pinned: boolean;
	readonly reactions: readonly { readonly emoji: string; readonly people: readonly string[] }[];
}
export interface PocketCollaborationView {
	readonly conversationId: string;
	/** Child Sessions provide their native parent identity; legacy root responses remain valid. */
	readonly sessionId?: string;
	readonly version: number;
	readonly messages: readonly PocketChatMessage[];
	readonly note: {
		readonly version: number;
		readonly text: string;
		readonly authorId: string | null;
		readonly updatedAt: number | null;
	};
	readonly driver: {
		readonly version: number;
		readonly personId: string | null;
		readonly expiresAt: number | null;
	};
	readonly presence: readonly {
		readonly personId: string;
		readonly name: string;
		readonly state: "here" | "typing";
		readonly expiresAt: number;
	}[];
}
export type PocketCollaborationCommand =
	| { readonly op: "collaboration.read"; readonly target: AgentRef }
	| {
			readonly op: "collaboration.post";
			readonly target: AgentRef;
			readonly input: {
				readonly requestId: string;
				readonly text: string;
				readonly quoteId?: string;
				readonly mentions?: readonly string[];
			};
	  }
	| {
			readonly op: "collaboration.note";
			readonly target: AgentRef;
			readonly input: { readonly expectedVersion: number; readonly text: string };
	  }
	| {
			readonly op: "collaboration.react";
			readonly target: AgentRef;
			readonly input: { readonly messageId: string; readonly emoji: string; readonly active: boolean };
	  }
	| {
			readonly op: "collaboration.pin";
			readonly target: AgentRef;
			readonly input: { readonly messageId: string; readonly pinned: boolean };
	  }
	| {
			readonly op: "collaboration.driver";
			readonly target: AgentRef;
			readonly input: {
				readonly expectedVersion: number;
				readonly action: "claim" | "release" | "take";
				readonly ttlMs?: number;
			};
	  }
	| {
			readonly op: "collaboration.presence";
			readonly target: AgentRef;
			readonly input: { readonly state: "here" | "typing" | "away" | "leave" };
	  };
export interface PocketNotificationStatus {
	readonly publicKey: string;
	readonly preferences: {
		readonly done: boolean;
		readonly approval: boolean;
		readonly chat: boolean;
		readonly mention: boolean;
	};
	readonly devices: readonly { readonly id: string; readonly subscriptionKey: string }[];
}
export type PocketNotificationCommand =
	| { readonly op: "notification.status"; readonly target: AgentRef }
	| {
			readonly op: "notification.subscribe";
			readonly target: AgentRef;
			readonly input: {
				readonly requestId: string;
				readonly subscription: {
					readonly endpoint: string;
					readonly keys: { readonly p256dh: string; readonly auth: string };
				};
			};
	  }
	| {
			readonly op: "notification.unsubscribe";
			readonly target: AgentRef;
			readonly input: { readonly requestId: string; readonly deviceId: string };
	  }
	| {
			readonly op: "notification.preferences";
			readonly target: AgentRef;
			readonly input: {
				readonly requestId: string;
				readonly preferences: Partial<PocketNotificationStatus["preferences"]>;
			};
	  };
export type PocketOriginalCommand =
	| {
			readonly op: "create";
			readonly sessionId?: string;
			readonly configuration?: PocketConfigurationChange;
			readonly requestId: string;
			readonly name: string;
			readonly profile: string;
			readonly inherit?: AgentRef;
	  }
	| {
			readonly op: "conversation.set";
			readonly target: AgentRef;
			readonly input: {
				readonly requestId: string;
				readonly expectedVersion: number;
				readonly name: string;
				readonly archived: boolean;
			};
	  }
	| {
			readonly op: "fork";
			readonly target: AgentRef;
			readonly requestId: string;
			readonly name: string;
			readonly profile: string;
			readonly entryId: string;
	  };
export type PocketDirectoryCreation = { readonly parent: string; readonly name: string };
export type PocketCommand =
	| { readonly op: "creation.directory.create"; readonly input: PocketDirectoryCreation }
	| { readonly op: "directory.create"; readonly target: AgentRef; readonly input: PocketDirectoryCreation }
	| { readonly op: "navigation.read" }
	| { readonly op: "navigation.update"; readonly input: PocketNavigationUpdate }
	| { readonly op: "navigation.lookup"; readonly original: PocketNavigationUpdate }
	| { readonly op: "session.list" }
	| { readonly op: "session.reopen"; readonly sessionId: string }
	| ({ readonly op: "session.create" } & PocketSessionCreation)
	| {
			readonly op: "session.lookup";
			readonly original: { readonly op: "session.create" } & PocketSessionCreation;
	  }
	| PocketNotificationCommand
	| PocketCollaborationCommand
	| { readonly op: "configuration"; readonly target: AgentRef }
	| { readonly op: "creation.directories"; readonly path?: string; readonly places?: readonly string[] }
	| { readonly op: "credential.status" }
	| {
			readonly op: "credential.replace";
			readonly input: {
				readonly requestId: string;
				readonly expectedVersion: number;
				readonly secret: string;
			};
	  }
	| {
			readonly op: "credential.clear";
			readonly input: { readonly requestId: string; readonly expectedVersion: number };
	  }
	| { readonly op: "hello" | "list" | "people" | "session.rotate" | "session.logout" }
	| PocketOriginalCommand
	| { readonly op: "conversation.lookup"; readonly original: PocketOriginalCommand }
	| { readonly op: "configure"; readonly target: AgentRef; readonly profile: string }
	| {
			readonly op: "configure.agent";
			readonly target: AgentRef;
			readonly change: PocketConfigurationChange;
	  }
	| {
			readonly op: "directory.list";
			readonly target: AgentRef;
			readonly path?: string;
			readonly places?: readonly string[];
	  }
	| {
			readonly op: "read";
			readonly target: AgentRef;
			readonly page?: { readonly limit?: number; readonly beforeEntryId?: string };
	  }
	| {
			readonly op: "preview";
			readonly target: AgentRef;
			readonly page?: {
				readonly limit?: number;
				readonly beforeEntryId?: string;
				readonly maxBytes?: number;
			};
	  }
	| {
			readonly op: "content.read";
			readonly target: AgentRef;
			readonly reference: PocketContentReference;
			readonly range: { readonly offset: number; readonly length: number };
	  }
	| {
			readonly op: "display";
			readonly target: AgentRef;
			readonly requestId: string;
			readonly kind: "card" | "chat";
			readonly text: string;
	  }
	| {
			readonly op: "submit";
			readonly target: AgentRef;
			readonly input: {
				readonly requestId: string;
				readonly text: string;
				readonly mode: "prompt" | "steer" | "followUp";
			};
	  }
	| { readonly op: "receipt" | "wait" | "withdraw"; readonly id: string; readonly sessionId?: string }
	| { readonly op: "abort"; readonly target: AgentRef }
	| {
			readonly op: "invite";
			readonly requestId: string;
			readonly personId?: string;
			readonly role: PocketRole;
			readonly resources: PocketResources;
			readonly ttlMs: number;
	  }
	| { readonly op: "invite.revoke" | "person.revoke"; readonly id: string }
	| {
			readonly op: "person.set";
			readonly personId: string;
			readonly role: PocketRole;
			readonly resources: PocketResources;
	  };
export interface PocketRequest {
	readonly version: typeof POCKET_VERSION;
	readonly requestId: string;
	readonly command: PocketCommand;
}
export type PocketHelloResponse = Extract<PocketResult, { kind: "hello" }>;
export type PocketResult =
	| { readonly kind: "navigation"; readonly view: PocketPersonalNavigation }
	| { readonly kind: "navigation.updated"; readonly receipt: PocketNavigationReceipt }
	| { readonly kind: "navigation.operation"; readonly receipt: PocketNavigationReceipt | null }
	| {
			readonly kind: "sessions";
			readonly sessions: readonly PocketManagedSession[];
			readonly canCreate: boolean;
			readonly defaults?: PocketCreationDefaults;
	  }
	| { readonly kind: "session.state"; readonly session: PocketManagedSession }
	| {
			readonly kind: "managed.session";
			readonly requestId: string;
			readonly session: PocketManagedSession | null;
	  }
	| {
			readonly kind: "hello";
			readonly nodeId?: string;
			readonly bootId?: string;
			readonly fingerprint?: string;
			readonly displayName?: string;
			readonly versions: readonly [typeof POCKET_VERSION];
			readonly person: PocketPerson;
			readonly sessionId: string;
			readonly nativeModels?: boolean;
	  }
	| {
			readonly kind: "list";
			readonly conversations: readonly AgentRef[];
			readonly titles?: Readonly<Record<string, string>>;
			readonly states?: Readonly<Record<string, { readonly version: number; readonly archived: boolean }>>;
			readonly navigation?: readonly PocketNavigation[];
	  }
	| { readonly kind: "metadata"; readonly requestId: string; readonly metadata: PocketNavigation }
	| {
			readonly kind: "conversation.operation";
			readonly command: "conversation.set";
			readonly requestId: string;
			readonly result: PocketNavigation | null;
	  }
	| {
			readonly kind: "conversation.operation";
			readonly command: "create" | "fork";
			readonly requestId: string;
			readonly result: AgentRef | null;
	  }
	| { readonly kind: "reference"; readonly ref: AgentRef }
	| { readonly kind: "configuration"; readonly configuration: PocketConfiguration }
	| { readonly kind: "directories"; readonly target: AgentRef; readonly view: PocketDirectoryView }
	| { readonly kind: "creation.directories"; readonly view: PocketDirectoryView }
	| { readonly kind: "directory.created"; readonly path: string; readonly target?: AgentRef }
	| { readonly kind: "notification"; readonly target: AgentRef; readonly status: PocketNotificationStatus }
	| { readonly kind: "credential"; readonly status: PocketCredentialStatus }
	| { readonly kind: "collaboration"; readonly snapshot: PocketCollaborationView }
	| { readonly kind: "conversation"; readonly snapshot: PocketSnapshot }
	| { readonly kind: "content"; readonly target: AgentRef; readonly chunk: PocketContentChunk }
	| {
			readonly kind: "people";
			readonly people: readonly PocketPerson[];
			readonly invites: readonly PocketInvite[];
	  }
	| {
			readonly kind: "invite";
			readonly invite: PocketInvite;
			readonly token: string | null;
			readonly qr?: string;
	  }
	| {
			readonly kind: "display";
			readonly receipt: {
				readonly ref: AgentRef;
				readonly namespace: string;
				readonly actorId: string;
				readonly requestId: string;
				readonly entryId: string;
			};
	  }
	| { readonly kind: "receipt"; readonly receipt: PocketInputReceipt }
	| { readonly kind: "session"; readonly person: PocketPerson; readonly expiresAt: number }
	| { readonly kind: "updated" };
export type PocketErrorCode =
	| "INVALID_REQUEST"
	| "VERSION_MISMATCH"
	| "UNAUTHORIZED"
	| "FORBIDDEN"
	| "CONFLICT"
	| "CONVERSATION_UNAVAILABLE"
	| "CAPACITY"
	| "UNKNOWN"
	| "UNSUPPORTED";
export interface PocketFailure {
	readonly code: PocketErrorCode;
	readonly outcome: "denied" | "unknown";
	readonly message: string;
}
export type PocketResponse = {
	readonly version: typeof POCKET_VERSION;
	readonly requestId: string;
	readonly serverId: string;
} & ({ readonly result: PocketResult } | { readonly error: PocketFailure });
export type PocketEvent = {
	readonly version: typeof POCKET_VERSION;
	readonly serverId: string;
	readonly streamId: string;
	readonly sequence: number;
} & (
	| { readonly kind: "conversation"; readonly snapshot: PocketSnapshot }
	| { readonly kind: "conversation.patch"; readonly patch: PocketSnapshotPatch }
	| { readonly kind: "collaboration"; readonly snapshot: PocketCollaborationView }
	| { readonly kind: "resnapshot" | "invalidated" }
);

function record(v: unknown): v is Record<string, unknown> {
	return !!v && typeof v === "object" && !Array.isArray(v);
}
function shape(
	v: unknown,
	required: readonly string[],
	optional: readonly string[] = [],
): v is Record<string, unknown> {
	return (
		record(v) &&
		required.every((key) => Object.hasOwn(v, key)) &&
		Object.keys(v).every((key) => required.includes(key) || optional.includes(key))
	);
}
const string = (v: unknown, max = 65536): v is string => typeof v === "string" && v.length <= max;
const integer = (v: unknown, min = 0, max = Number.MAX_SAFE_INTEGER): v is number =>
	Number.isSafeInteger(v) && (v as number) >= min && (v as number) <= max;
const role = (v: unknown): v is PocketRole => ["viewer", "sender", "driver", "admin"].includes(v as string);
const resources = (v: unknown): v is PocketResources =>
	v === "*" ||
	(Array.isArray(v) && v.length > 0 && v.length <= 128 && v.every(identity) && new Set(v).size === v.length);
const secret = (v: unknown): v is string => typeof v === "string" && /^[A-Za-z0-9_-]{43}$/.test(v);
const ref = (v: unknown): v is AgentRef =>
	shape(v, ["key", "sessionId", "conversationId", "incarnation", "profile"]) &&
	Object.values(v).every(identity);
const person = (v: unknown): v is PocketPerson =>
	shape(v, ["id", "name", "role", "resources", "active"]) &&
	identity(v.id) &&
	string(v.name, 80) &&
	!!v.name.trim() &&
	!/[\x00-\x1f\x7f]/.test(v.name) &&
	role(v.role) &&
	resources(v.resources) &&
	typeof v.active === "boolean";
const invite = (v: unknown): v is PocketInvite =>
	shape(v, ["id", "role", "resources", "expiresAt", "status"]) &&
	identity(v.id) &&
	role(v.role) &&
	resources(v.resources) &&
	integer(v.expiresAt, 1) &&
	["pending", "redeemed", "revoked"].includes(v.status as string);
export { invite as isPocketInvite };
const entryId = (v: unknown): v is string =>
	typeof v === "string" && v.length > 0 && v.length <= 256 && !/[\x00-\x1f\x7f]/.test(v);
const contentReference = (v: unknown): v is PocketContentReference =>
	shape(
		v,
		["id", "source", "revision", "path", "encoding", "byteLength", "previewComplete"],
		["entryId", "sourceConversationId", "taskId", "callId"],
	) &&
	typeof v.id === "string" &&
	/^[a-f0-9]{64}$/.test(v.id) &&
	["entry", "live"].includes(String(v.source)) &&
	(v.source === "entry" ? entryId(v.entryId) : v.entryId === undefined) &&
	(v.sourceConversationId === undefined || identity(v.sourceConversationId)) &&
	(v.taskId === undefined || entryId(v.taskId)) &&
	(v.callId === undefined || entryId(v.callId)) &&
	identity(v.revision) &&
	string(v.path, 1024) &&
	v.path.startsWith("/") &&
	!/[\x00-\x1f\x7f]/.test(v.path) &&
	["text", "json", "base64"].includes(String(v.encoding)) &&
	integer(v.byteLength) &&
	typeof v.previewComplete === "boolean";
const contentChunk = (v: unknown): v is PocketContentChunk =>
	shape(v, ["reference", "text", "offset", "nextOffset", "complete"]) &&
	contentReference(v.reference) &&
	string(v.text, 65536) &&
	integer(v.offset, 0, v.reference.byteLength) &&
	integer(v.nextOffset, v.offset, Math.min(v.reference.byteLength, v.offset + 65536)) &&
	typeof v.complete === "boolean" &&
	v.complete === (v.nextOffset === v.reference.byteLength) &&
	(v.nextOffset > v.offset || v.complete);
const part = (v: unknown): v is PocketPart => {
	if (!record(v) || (v.contentReference !== undefined && !contentReference(v.contentReference))) return false;
	switch (v.type) {
		case "text":
			return shape(v, ["type", "text"], ["contentReference"]) && string(v.text);
		case "thinking":
			return shape(v, ["type", "thinking"], ["contentReference"]) && string(v.thinking);
		case "image":
			return (
				shape(v, ["type", "data", "mimeType"], ["contentReference"]) &&
				string(v.data, 1024 * 1024) &&
				string(v.mimeType, 100) &&
				/^image\/[a-zA-Z0-9.+-]+$/.test(v.mimeType)
			);
		case "toolCall":
			return (
				shape(v, ["type", "id", "name", "arguments"], ["contentReference"]) &&
				entryId(v.id) &&
				entryId(v.name) &&
				record(v.arguments)
			);
		default:
			return false;
	}
};
const modelCall = (v: unknown): v is PocketModelCall =>
	shape(v, ["model", "provider", "timestamp", "inherited", "usage"]) &&
	(v.model === null || string(v.model, 512)) &&
	(v.provider === null || string(v.provider, 512)) &&
	(v.timestamp === null ||
		(typeof v.timestamp === "number" && Number.isFinite(v.timestamp) && v.timestamp >= 0)) &&
	typeof v.inherited === "boolean" &&
	(v.usage === null || isPocketUsage(v.usage));
const message = (v: unknown): v is PocketMessage => {
	if (
		!record(v) ||
		(v.contentReference !== undefined && !contentReference(v.contentReference)) ||
		(v.errorReference !== undefined && !contentReference(v.errorReference))
	)
		return false;
	const content =
		string(v.content) || (Array.isArray(v.content) && v.content.length <= 256 && v.content.every(part));
	if (!content) return false;
	if (v.role === "user") return shape(v, ["role", "content"], ["contentReference"]);
	if (v.role === "assistant")
		return (
			shape(
				v,
				["role", "content"],
				["stopReason", "errorMessage", "contentReference", "errorReference", "call"],
			) &&
			(v.call === undefined || modelCall(v.call)) &&
			(v.errorMessage === undefined || string(v.errorMessage)) &&
			(v.stopReason === undefined ||
				["stop", "length", "toolUse", "error", "aborted"].includes(v.stopReason as string))
		);
	return (
		v.role === "toolResult" &&
		shape(v, ["role", "content", "toolCallId", "toolName", "isError"], ["contentReference"]) &&
		entryId(v.toolCallId) &&
		entryId(v.toolName) &&
		typeof v.isError === "boolean"
	);
};
const display = (v: unknown): v is PocketDisplay =>
	shape(v, ["namespace", "actorId", "requestId", "kind", "text"], ["contentReference"]) &&
	(v.contentReference === undefined || contentReference(v.contentReference)) &&
	identity(v.namespace) &&
	identity(v.actorId) &&
	identity(v.requestId) &&
	["chat", "card"].includes(v.kind as string) &&
	string(v.text, 16384);
function snapshotPatch(v: unknown): v is PocketSnapshotPatch {
	if (
		!shape(
			v,
			["ref", "baseSequence"],
			["entries", "entryIds", "entriesTruncated", "olderBeforeId", "live", "usage"],
		) ||
		!ref(v.ref) ||
		!integer(v.baseSequence, 1) ||
		Object.keys(v).length < 3 ||
		(v.entriesTruncated !== undefined && typeof v.entriesTruncated !== "boolean") ||
		(v.olderBeforeId !== undefined && v.olderBeforeId !== null && !entryId(v.olderBeforeId)) ||
		(v.entryIds !== undefined &&
			(!Array.isArray(v.entryIds) ||
				v.entryIds.length > 256 ||
				!v.entryIds.every(entryId) ||
				new Set(v.entryIds).size !== v.entryIds.length))
	)
		return false;
	const candidate = {
		ref: v.ref,
		entries: v.entries ?? [],
		entriesTruncated: v.entriesTruncated ?? typeof v.olderBeforeId === "string",
		...(typeof v.olderBeforeId === "string" ? { olderBeforeId: v.olderBeforeId } : {}),
		live: v.live ?? { busy: false, tools: [] },
		usage: v.usage ?? { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: 0 },
	};
	if (
		!snapshot(candidate) ||
		new Set(candidate.entries.map((entry) => entry.id)).size !== candidate.entries.length
	)
		return false;
	return (
		v.entryIds === undefined ||
		candidate.entries.every((entry) => (v.entryIds as readonly string[]).includes(entry.id))
	);
}
/** Shared transcript payload guards: stored history has no executable AgentRef. */
export function isPocketEntries(value: unknown, conversationId: string): value is PocketSnapshot["entries"] {
	return (
		Array.isArray(value) &&
		value.length <= 256 &&
		value.every(
			(entry) =>
				shape(
					entry,
					["id", "conversationId", "kind", "messages"],
					["taskId", "display", "sourceConversationId"],
				) &&
				entryId(entry.id) &&
				entry.conversationId === conversationId &&
				(entry.sourceConversationId === undefined ||
					(identity(entry.sourceConversationId) && entry.sourceConversationId !== conversationId)) &&
				entryId(entry.kind) &&
				(entry.taskId === undefined || entryId(entry.taskId)) &&
				Array.isArray(entry.messages) &&
				entry.messages.length <= 256 &&
				entry.messages.every(message) &&
				(entry.display === undefined || display(entry.display)),
		)
	);
}
export function isPocketActivity(value: unknown): value is PocketSnapshot["live"] {
	return (
		shape(value, ["busy", "tools"], ["message"]) &&
		typeof value.busy === "boolean" &&
		Array.isArray(value.tools) &&
		value.tools.length <= 256 &&
		(value.message === undefined || message(value.message)) &&
		value.tools.every(
			(tool) =>
				shape(
					tool,
					["callId", "name", "status"],
					["taskId", "output", "contentReference", "droppedBytes", "droppedLines"],
				) &&
				(tool.contentReference === undefined || contentReference(tool.contentReference)) &&
				(tool.droppedBytes === undefined || integer(tool.droppedBytes)) &&
				(tool.droppedLines === undefined || integer(tool.droppedLines)) &&
				entryId(tool.callId) &&
				entryId(tool.name) &&
				["pending", "running", "done"].includes(tool.status as string) &&
				(tool.taskId === undefined || entryId(tool.taskId)) &&
				(tool.output === undefined || string(tool.output)),
		)
	);
}
export function isPocketUsage(value: unknown): value is PocketSnapshot["usage"] {
	return (
		shape(value, ["input", "output", "cacheRead", "cacheWrite", "totalTokens", "cost"]) &&
		[value.input, value.output, value.cacheRead, value.cacheWrite, value.totalTokens].every((n) =>
			integer(n),
		) &&
		(value.cost === null ||
			(typeof value.cost === "number" && Number.isFinite(value.cost) && value.cost >= 0))
	);
}
function snapshot(v: unknown): v is PocketSnapshot {
	return (
		shape(v, ["ref", "entries", "entriesTruncated", "live", "usage"], ["olderBeforeId"]) &&
		ref(v.ref) &&
		isPocketEntries(v.entries, v.ref.conversationId) &&
		typeof v.entriesTruncated === "boolean" &&
		(v.olderBeforeId === undefined || (v.entriesTruncated && entryId(v.olderBeforeId))) &&
		isPocketActivity(v.live) &&
		isPocketUsage(v.usage)
	);
}
export {
	snapshot as isPocketSnapshot,
	contentReference as isPocketContentReference,
	contentChunk as isPocketContentChunk,
	receipt as isPocketInputReceipt,
	configuration as isPocketConfiguration,
};
const configurationText = (v: unknown, max: number): v is string =>
	string(v, max) && !!v && v.trim() === v && !/[\x00-\x1f\x7f]/.test(v);
const thinkingLevel = (v: unknown): v is PocketThinkingLevel =>
	typeof v === "string" && ["off", "minimal", "low", "medium", "high", "xhigh", "max"].includes(v);
function configurationChange(v: unknown): v is PocketConfigurationChange {
	return (
		shape(v, [], ["model", "cwd", "thinkingLevel"]) &&
		Object.keys(v).length > 0 &&
		(v.model === undefined || configurationText(v.model, 256)) &&
		(v.cwd === undefined || configurationText(v.cwd, 8192)) &&
		(v.thinkingLevel === undefined || thinkingLevel(v.thinkingLevel))
	);
}
const pathList = (v: unknown, max: number): v is string[] =>
	Array.isArray(v) && v.length <= max && v.every((row) => configurationText(row, 8192));
function directoryView(v: unknown): v is PocketDirectoryView {
	return (
		shape(v, ["path", "parent", "roots", "directories", "places", "truncated"]) &&
		configurationText(v.path, 8192) &&
		(v.parent === null || configurationText(v.parent, 8192)) &&
		pathList(v.roots, 64) &&
		pathList(v.directories, 128) &&
		pathList(v.places, 32) &&
		typeof v.truncated === "boolean"
	);
}
function configuration(v: unknown): v is PocketConfiguration {
	if (
		!shape(v, ["ref", "choices", "canConfigure", "usage", "session"], ["current"]) ||
		(v.current !== undefined &&
			(!shape(v.current, ["model", "cwd"], ["thinkingLevel"]) ||
				(v.current.thinkingLevel !== undefined && !thinkingLevel(v.current.thinkingLevel)) ||
				(v.current.model !== "" && !configurationText(v.current.model, 256)) ||
				!configurationText(v.current.cwd, 8192))) ||
		!ref(v.ref) ||
		typeof v.canConfigure !== "boolean" ||
		!Array.isArray(v.choices) ||
		v.choices.length > 65 ||
		!v.choices.every(
			(choice) =>
				shape(choice, ["id", "model"], ["cwd"]) &&
				(choice.cwd === undefined ||
					(string(choice.cwd, 8192) && !!choice.cwd && !/[\x00-\x1f\x7f]/.test(choice.cwd))) &&
				identity(choice.id) &&
				string(choice.model, 256) &&
				!!choice.model &&
				choice.model.trim() === choice.model &&
				!/[\x00-\x1f\x7f]/.test(choice.model),
		) ||
		new Set(v.choices.map((choice) => choice.id)).size !== v.choices.length ||
		!shape(v.usage, ["input", "output", "cacheRead", "cacheWrite", "totalTokens", "cost"]) ||
		![v.usage.input, v.usage.output, v.usage.cacheRead, v.usage.cacheWrite, v.usage.totalTokens].every((n) =>
			integer(n),
		) ||
		!(
			v.usage.cost === null ||
			(typeof v.usage.cost === "number" && Number.isFinite(v.usage.cost) && v.usage.cost >= 0)
		)
	)
		return false;
	if (v.session === null) return true;
	return (
		shape(v.session, ["limits", "budget"]) &&
		shape(v.session.limits, ["maxConversations", "maxPrimaryAttempts", "maxAuxiliaryAttempts"]) &&
		Object.values(v.session.limits).every((n) => integer(n)) &&
		shape(v.session.budget, ["primaryAttempts", "auxiliaryAttempts"]) &&
		Object.values(v.session.budget).every((n) => integer(n))
	);
}
const humanText = (v: unknown, max: number): v is string =>
	string(v, max) && !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(v);
const humanIds = (v: unknown, max: number): v is string[] =>
	Array.isArray(v) && v.length <= max && v.every(identity) && new Set(v).size === v.length;
const reactionEmoji = (v: unknown): boolean =>
	typeof v === "string" && ["👍", "👎", "❤️", "🎉", "👀", "✅"].includes(v);
function collaboration(v: unknown): v is PocketCollaborationView {
	if (
		!shape(v, ["conversationId", "version", "messages", "note", "driver", "presence"], ["sessionId"]) ||
		!identity(v.conversationId) ||
		(v.sessionId !== undefined && !identity(v.sessionId)) ||
		!integer(v.version)
	)
		return false;
	const { messages, note, driver, presence } = v;
	if (
		!Array.isArray(messages) ||
		messages.length > 256 ||
		!messages.every(
			(m) =>
				shape(m, [
					"id",
					"requestId",
					"authorId",
					"authorName",
					"text",
					"createdAt",
					"quoteId",
					"mentions",
					"pinned",
					"reactions",
				]) &&
				identity(m.id) &&
				identity(m.requestId) &&
				identity(m.authorId) &&
				humanText(m.authorName, 80) &&
				!!m.authorName.trim() &&
				humanText(m.text, 8192) &&
				!!m.text.trim() &&
				integer(m.createdAt) &&
				(m.quoteId === null || identity(m.quoteId)) &&
				humanIds(m.mentions, 16) &&
				typeof m.pinned === "boolean" &&
				Array.isArray(m.reactions) &&
				m.reactions.length <= 6 &&
				m.reactions.every(
					(r) => shape(r, ["emoji", "people"]) && reactionEmoji(r.emoji) && humanIds(r.people, 128),
				) &&
				new Set(m.reactions.map((r) => r.emoji)).size === m.reactions.length,
		)
	)
		return false;
	return (
		new Set(messages.map((m) => m.id)).size === messages.length &&
		messages.every((m, i) => m.quoteId === null || messages.slice(0, i).some((q) => q.id === m.quoteId)) &&
		shape(note, ["version", "text", "authorId", "updatedAt"]) &&
		integer(note.version) &&
		humanText(note.text, 32768) &&
		((note.version === 0 && note.text === "" && note.authorId === null && note.updatedAt === null) ||
			(note.version > 0 && identity(note.authorId) && integer(note.updatedAt))) &&
		shape(driver, ["version", "personId", "expiresAt"]) &&
		integer(driver.version) &&
		((driver.personId === null && driver.expiresAt === null) ||
			(identity(driver.personId) && integer(driver.expiresAt))) &&
		Array.isArray(presence) &&
		presence.length <= 128 &&
		presence.every(
			(p) =>
				shape(p, ["personId", "name", "state", "expiresAt"]) &&
				identity(p.personId) &&
				humanText(p.name, 80) &&
				!!p.name.trim() &&
				["here", "typing"].includes(p.state as string) &&
				integer(p.expiresAt),
		) &&
		new Set(presence.map((p) => p.personId)).size === presence.length
	);
}
export { collaboration as isPocketCollaborationView };

function collaborationCommand(v: Record<string, unknown>): boolean {
	if (v.op === "collaboration.read") return shape(v, ["op", "target"]) && ref(v.target);
	if (!shape(v, ["op", "target", "input"]) || !ref(v.target)) return false;
	const i = v.input;
	switch (v.op) {
		case "collaboration.post":
			return (
				shape(i, ["requestId", "text"], ["quoteId", "mentions"]) &&
				identity(i.requestId) &&
				humanText(i.text, 8192) &&
				!!i.text.trim() &&
				(i.quoteId === undefined || identity(i.quoteId)) &&
				(i.mentions === undefined || humanIds(i.mentions, 16))
			);
		case "collaboration.note":
			return shape(i, ["expectedVersion", "text"]) && integer(i.expectedVersion) && humanText(i.text, 32768);
		case "collaboration.react":
			return (
				shape(i, ["messageId", "emoji", "active"]) &&
				identity(i.messageId) &&
				reactionEmoji(i.emoji) &&
				typeof i.active === "boolean"
			);
		case "collaboration.pin":
			return shape(i, ["messageId", "pinned"]) && identity(i.messageId) && typeof i.pinned === "boolean";
		case "collaboration.driver":
			return (
				shape(i, ["expectedVersion", "action"], ["ttlMs"]) &&
				integer(i.expectedVersion) &&
				(i.action === "release"
					? i.ttlMs === undefined
					: (i.action === "claim" || i.action === "take") && integer(i.ttlMs, 1000, 300000))
			);
		case "collaboration.presence":
			return (
				shape(i, ["state"]) &&
				typeof i.state === "string" &&
				["here", "typing", "away", "leave"].includes(i.state)
			);
		default:
			return false;
	}
}
export function isPocketAgentRef(value: unknown): value is AgentRef {
	return ref(value);
}
export const isPocketNotificationStatus = notificationStatus;
export function isPocketNotificationCommand(value: unknown): value is PocketNotificationCommand {
	return record(value) && notificationCommand(value);
}
function notificationStatus(v: unknown): v is PocketNotificationStatus {
	return (
		shape(v, ["publicKey", "preferences", "devices"]) &&
		typeof v.publicKey === "string" &&
		/^[A-Za-z0-9_-]{87}$/.test(v.publicKey) &&
		shape(v.preferences, ["done", "approval", "chat", "mention"]) &&
		Object.values(v.preferences).every((value) => typeof value === "boolean") &&
		Array.isArray(v.devices) &&
		v.devices.length <= 10 &&
		v.devices.every(
			(row) =>
				shape(row, ["id", "subscriptionKey"]) &&
				identity(row.id) &&
				typeof row.subscriptionKey === "string" &&
				/^[a-f0-9]{64}$/.test(row.subscriptionKey),
		) &&
		new Set(v.devices.map((row) => row.id)).size === v.devices.length
	);
}
function notificationCommand(
	v: Record<string, unknown>,
): v is Record<string, unknown> & PocketNotificationCommand {
	if (v.op === "notification.status") return shape(v, ["op", "target"]) && ref(v.target);
	if (
		!shape(v, ["op", "target", "input"]) ||
		!ref(v.target) ||
		!record(v.input) ||
		!identity(v.input.requestId)
	)
		return false;
	if (v.op === "notification.unsubscribe")
		return shape(v.input, ["requestId", "deviceId"]) && identity(v.input.deviceId);
	if (v.op === "notification.preferences")
		return (
			shape(v.input, ["requestId", "preferences"]) &&
			record(v.input.preferences) &&
			Object.keys(v.input.preferences).length > 0 &&
			Object.entries(v.input.preferences).every(
				([field, value]) =>
					["done", "approval", "chat", "mention"].includes(field) && typeof value === "boolean",
			)
		);
	if (
		v.op !== "notification.subscribe" ||
		!shape(v.input, ["requestId", "subscription"]) ||
		!shape(v.input.subscription, ["endpoint", "keys"]) ||
		!shape(v.input.subscription.keys, ["p256dh", "auth"])
	)
		return false;
	const subscription = v.input.subscription;
	const keys = v.input.subscription.keys;
	if (
		typeof subscription.endpoint !== "string" ||
		subscription.endpoint.length > 4096 ||
		typeof keys.p256dh !== "string" ||
		!/^[A-Za-z0-9_-]{87}$/.test(keys.p256dh) ||
		typeof keys.auth !== "string" ||
		!/^[A-Za-z0-9_-]{22}$/.test(keys.auth)
	)
		return false;
	try {
		const url = new URL(subscription.endpoint);
		return (
			url.protocol === "https:" &&
			!url.username &&
			!url.password &&
			!url.hash &&
			url.href === subscription.endpoint
		);
	} catch {
		return false;
	}
}
function navigationName(v: unknown): v is string {
	return string(v, 80) && !!v.trim() && !/[\x00-\x1f\x7f]/.test(v);
}
function navigationUpdate(v: unknown): v is PocketNavigationUpdate {
	if (
		!shape(v, ["requestId", "expectedVersion", "action"]) ||
		!identity(v.requestId) ||
		!integer(v.expectedVersion, 0, Number.MAX_SAFE_INTEGER - 1) ||
		!record(v.action)
	)
		return false;
	const action = v.action;
	switch (action.kind) {
		case "mode":
			return shape(action, ["kind", "mode"]) && ["default", "session"].includes(String(action.mode));
		case "folder.create":
			return shape(action, ["kind", "name"]) && navigationName(action.name);
		case "folder.rename":
			return (
				shape(action, ["kind", "folderId", "name"]) &&
				identity(action.folderId) &&
				navigationName(action.name)
			);
		case "folder.delete":
			return shape(action, ["kind", "folderId"]) && identity(action.folderId);
		case "assign":
			return (
				shape(action, ["kind", "resourceId", "folderId"]) &&
				identity(action.resourceId) &&
				(action.folderId === null || identity(action.folderId))
			);
		default:
			return false;
	}
}
function personalNavigation(v: unknown): v is PocketPersonalNavigation {
	if (
		!shape(v, ["version", "mode", "folders", "assignments"]) ||
		!integer(v.version) ||
		!["default", "session"].includes(String(v.mode)) ||
		!Array.isArray(v.folders) ||
		v.folders.length > 32 ||
		!v.folders.every((row) => shape(row, ["id", "name"]) && identity(row.id) && navigationName(row.name)) ||
		!record(v.assignments) ||
		Object.keys(v.assignments).length > 256
	)
		return false;
	const ids = new Set(v.folders.map((row) => row.id));
	return (
		ids.size === v.folders.length &&
		Object.entries(v.assignments).every(
			([key, folder]) => identity(key) && typeof folder === "string" && ids.has(folder),
		)
	);
}
function navigationReceipt(v: unknown): v is PocketNavigationReceipt {
	return (
		shape(v, ["requestId", "version"], ["folderId"]) &&
		identity(v.requestId) &&
		integer(v.version, 1) &&
		(v.folderId === undefined || identity(v.folderId))
	);
}
function command(v: unknown): v is PocketCommand {
	if (!record(v)) return false;
	if (typeof v.op === "string" && v.op.startsWith("notification.")) return notificationCommand(v);
	if (typeof v.op === "string" && v.op.startsWith("collaboration.")) return collaborationCommand(v);
	switch (v.op) {
		case "conversation.lookup":
			return (
				shape(v, ["op", "original"]) &&
				record(v.original) &&
				["conversation.set", "create", "fork"].includes(String(v.original.op)) &&
				command(v.original)
			);
		case "navigation.read":
			return shape(v, ["op"]);
		case "navigation.update":
			return shape(v, ["op", "input"]) && navigationUpdate(v.input);
		case "navigation.lookup":
			return shape(v, ["op", "original"]) && navigationUpdate(v.original);
		case "session.reopen":
			return shape(v, ["op", "sessionId"]) && identity(v.sessionId);
		case "session.create":
			return (
				shape(v, ["op", "requestId", "name", "cwd"]) &&
				identity(v.requestId) &&
				string(v.name, 80) &&
				!!v.name.trim() &&
				!/[\x00-\x1f\x7f]/.test(v.name) &&
				configurationText(v.cwd, 8192)
			);
		case "session.lookup":
			return (
				shape(v, ["op", "original"]) &&
				record(v.original) &&
				v.original.op === "session.create" &&
				command(v.original)
			);
		case "hello":
		case "session.list":
		case "list":
		case "people":
		case "session.rotate":
		case "session.logout":
			return shape(v, ["op"]);
		case "create":
			return (
				shape(v, ["op", "requestId", "name", "profile"], ["inherit", "sessionId", "configuration"]) &&
				(v.sessionId === undefined || identity(v.sessionId)) &&
				(v.configuration === undefined || configurationChange(v.configuration)) &&
				(v.inherit === undefined || ref(v.inherit)) &&
				identity(v.requestId) &&
				identity(v.profile) &&
				string(v.name, 80) &&
				!!v.name.trim() &&
				!/[\x00-\x1f\x7f]/.test(v.name)
			);
		case "creation.directory.create":
		case "directory.create":
			return (
				shape(v, v.op === "directory.create" ? ["op", "target", "input"] : ["op", "input"]) &&
				(v.op !== "directory.create" || ref(v.target)) &&
				shape(v.input, ["parent", "name"]) &&
				configurationText(v.input.parent, 8192) &&
				configurationText(v.input.name, 255)
			);
		case "configure.agent":
			return shape(v, ["op", "target", "change"]) && ref(v.target) && configurationChange(v.change);
		case "creation.directories":
			return (
				shape(v, ["op"], ["path", "places"]) &&
				(v.path === undefined || configurationText(v.path, 8192)) &&
				(v.places === undefined ||
					(Array.isArray(v.places) &&
						v.places.length <= 32 &&
						v.places.every((path) => configurationText(path, 8192))))
			);
		case "directory.list":
			return (
				shape(v, ["op", "target"], ["path", "places"]) &&
				ref(v.target) &&
				(v.path === undefined || configurationText(v.path, 8192)) &&
				(v.places === undefined || pathList(v.places, 32))
			);
		case "configure":
			return shape(v, ["op", "target", "profile"]) && ref(v.target) && identity(v.profile);
		case "conversation.set":
			return (
				shape(v, ["op", "target", "input"]) &&
				ref(v.target) &&
				shape(v.input, ["requestId", "expectedVersion", "name", "archived"]) &&
				identity(v.input.requestId) &&
				integer(v.input.expectedVersion) &&
				string(v.input.name, 80) &&
				!!v.input.name.trim() &&
				!/[\x00-\x1f\x7f]/.test(v.input.name) &&
				typeof v.input.archived === "boolean"
			);
		case "fork":
			return (
				shape(v, ["op", "target", "requestId", "name", "profile", "entryId"]) &&
				ref(v.target) &&
				identity(v.requestId) &&
				identity(v.profile) &&
				string(v.name, 80) &&
				!!v.name.trim() &&
				!/[\x00-\x1f\x7f]/.test(v.name) &&
				entryId(v.entryId) &&
				/^[0-9]+$/.test(v.entryId)
			);
		case "credential.status":
			return shape(v, ["op"]);
		case "credential.replace":
			return (
				shape(v, ["op", "input"]) &&
				shape(v.input, ["requestId", "expectedVersion", "secret"]) &&
				identity(v.input.requestId) &&
				integer(v.input.expectedVersion) &&
				typeof v.input.secret === "string" &&
				v.input.secret.length > 0 &&
				v.input.secret.length <= 4096 &&
				v.input.secret.trim() === v.input.secret &&
				!/[\x00-\x1f\x7f]/.test(v.input.secret)
			);
		case "credential.clear":
			return (
				shape(v, ["op", "input"]) &&
				shape(v.input, ["requestId", "expectedVersion"]) &&
				identity(v.input.requestId) &&
				integer(v.input.expectedVersion)
			);
		case "configuration":
			return shape(v, ["op", "target"]) && ref(v.target);
		case "read":
			return (
				shape(v, ["op", "target"], ["page"]) &&
				ref(v.target) &&
				(v.page === undefined ||
					(shape(v.page, [], ["limit", "beforeEntryId"]) &&
						(v.page.limit === undefined || integer(v.page.limit, 1, 256)) &&
						(v.page.beforeEntryId === undefined || entryId(v.page.beforeEntryId))))
			);
		case "preview":
			return (
				shape(v, ["op", "target"], ["page"]) &&
				ref(v.target) &&
				(v.page === undefined ||
					(shape(v.page, [], ["limit", "beforeEntryId", "maxBytes"]) &&
						(v.page.limit === undefined || integer(v.page.limit, 1, 256)) &&
						(v.page.beforeEntryId === undefined || entryId(v.page.beforeEntryId)) &&
						(v.page.maxBytes === undefined || integer(v.page.maxBytes, 16384, 256 * 1024))))
			);
		case "content.read":
			return (
				shape(v, ["op", "target", "reference", "range"]) &&
				ref(v.target) &&
				contentReference(v.reference) &&
				shape(v.range, ["offset", "length"]) &&
				integer(v.range.offset, 0, v.reference.byteLength) &&
				integer(v.range.length, 8, 65536)
			);
		case "display":
			return (
				shape(v, ["op", "target", "requestId", "kind", "text"]) &&
				ref(v.target) &&
				identity(v.requestId) &&
				["card", "chat"].includes(v.kind as string) &&
				string(v.text, 16384)
			);
		case "submit":
			return (
				shape(v, ["op", "target", "input"]) &&
				ref(v.target) &&
				shape(v.input, ["requestId", "text", "mode"]) &&
				identity(v.input.requestId) &&
				typeof v.input.text === "string" &&
				!!v.input.text.trim() &&
				["prompt", "steer", "followUp"].includes(v.input.mode as string)
			);
		case "receipt":
		case "wait":
		case "withdraw":
			return (
				shape(v, ["op", "id"], ["sessionId"]) &&
				identity(v.id) &&
				(v.sessionId === undefined || identity(v.sessionId))
			);
		case "invite.revoke":
		case "person.revoke":
			return shape(v, ["op", "id"]) && identity(v.id);
		case "abort":
			return shape(v, ["op", "target"]) && ref(v.target);
		case "invite":
			return (
				shape(v, ["op", "requestId", "role", "resources", "ttlMs"], ["personId"]) &&
				identity(v.requestId) &&
				role(v.role) &&
				resources(v.resources) &&
				integer(v.ttlMs, 1, 604800000) &&
				(v.personId === undefined || identity(v.personId))
			);
		case "person.set":
			return (
				shape(v, ["op", "personId", "role", "resources"]) &&
				identity(v.personId) &&
				role(v.role) &&
				resources(v.resources)
			);
		default:
			return false;
	}
}
function receipt(v: unknown): v is PocketInputReceipt {
	return (
		shape(v, ["id", "requestId", "actorId", "target", "status"], ["entryId", "reason"]) &&
		identity(v.id) &&
		identity(v.requestId) &&
		identity(v.actorId) &&
		ref(v.target) &&
		["queued", "placed", "done", "unanswered", "unknown"].includes(v.status as string) &&
		(v.entryId === undefined || entryId(v.entryId)) &&
		(v.reason === undefined || string(v.reason, 16384))
	);
}
function navigation(v: unknown): v is PocketNavigation {
	return (
		shape(v, ["ref", "name", "version", "archived"], ["resourceId"]) &&
		ref(v.ref) &&
		string(v.name, 80) &&
		!!v.name.trim() &&
		!/[\x00-\x1f\x7f]/.test(v.name) &&
		integer(v.version, 0, 256) &&
		typeof v.archived === "boolean" &&
		(v.resourceId === undefined || identity(v.resourceId))
	);
}
function managedSession(v: unknown): v is PocketManagedSession {
	return (
		shape(v, ["id", "name", "status"], ["cwd", "problem"]) &&
		identity(v.id) &&
		string(v.name, 80) &&
		!!v.name.trim() &&
		!/[\x00-\x1f\x7f]/.test(v.name) &&
		["ready", "unknown", "unavailable"].includes(String(v.status)) &&
		(v.cwd === undefined || configurationText(v.cwd, 8192)) &&
		(v.problem === undefined ||
			(v.status === "unavailable" &&
				shape(v.problem, ["kind", "canReopen"]) &&
				["open-failed", "runtime-unavailable", "cleanup-unconfirmed"].includes(String(v.problem.kind)) &&
				v.problem.canReopen === (v.problem.kind === "open-failed")))
	);
}
function creationDefaults(v: unknown): v is PocketCreationDefaults {
	return (
		shape(v, ["profile", "model", "cwd", "choices"], ["presets"]) &&
		identity(v.profile) &&
		(v.presets === undefined ||
			(Array.isArray(v.presets) &&
				v.presets.length > 0 &&
				v.presets.length <= 64 &&
				v.presets.every(identity) &&
				new Set(v.presets).size === v.presets.length &&
				v.presets.includes(v.profile))) &&
		(v.model === "" || configurationText(v.model, 256)) &&
		configurationText(v.cwd, 8192) &&
		Array.isArray(v.choices) &&
		v.choices.length <= 65 &&
		v.choices.every(
			(row) => shape(row, ["id", "model"]) && identity(row.id) && configurationText(row.model, 256),
		) &&
		new Set(v.choices.map((row) => row.model)).size === v.choices.length
	);
}
function result(v: unknown): v is PocketResult {
	if (!record(v)) return false;
	switch (v.kind) {
		case "navigation":
			return shape(v, ["kind", "view"]) && personalNavigation(v.view);
		case "navigation.updated":
			return shape(v, ["kind", "receipt"]) && navigationReceipt(v.receipt);
		case "navigation.operation":
			return shape(v, ["kind", "receipt"]) && (v.receipt === null || navigationReceipt(v.receipt));
		case "sessions":
			return (
				shape(v, ["kind", "sessions", "canCreate"], ["defaults"]) &&
				Array.isArray(v.sessions) &&
				v.sessions.length <= 32 &&
				v.sessions.every(managedSession) &&
				new Set(v.sessions.map((row) => row.id)).size === v.sessions.length &&
				typeof v.canCreate === "boolean" &&
				(v.canCreate ? creationDefaults(v.defaults) : v.defaults === undefined)
			);
		case "session.state":
			return shape(v, ["kind", "session"]) && managedSession(v.session);
		case "managed.session":
			return (
				shape(v, ["kind", "requestId", "session"]) &&
				identity(v.requestId) &&
				(v.session === null || managedSession(v.session))
			);
		case "hello":
			return (
				shape(
					v,
					["kind", "versions", "person", "sessionId"],
					["nativeModels", "nodeId", "bootId", "fingerprint", "displayName"],
				) &&
				(v.nodeId === undefined ||
					(typeof v.nodeId === "string" && /^node_[A-Za-z0-9_-]{22}$/.test(v.nodeId))) &&
				(v.bootId === undefined || identity(v.bootId)) &&
				(v.fingerprint === undefined ||
					(typeof v.fingerprint === "string" && /^ed25519-sha256:[0-9a-f]{64}$/.test(v.fingerprint))) &&
				(v.displayName === undefined || (typeof v.displayName === "string" && v.displayName.length <= 128)) &&
				(v.nativeModels === undefined || typeof v.nativeModels === "boolean") &&
				Array.isArray(v.versions) &&
				v.versions.length === 1 &&
				v.versions[0] === POCKET_VERSION &&
				person(v.person) &&
				identity(v.sessionId)
			);
		case "list":
			return (
				shape(v, ["kind", "conversations"], ["titles", "states", "navigation"]) &&
				(v.navigation === undefined ||
					(Array.isArray(v.navigation) &&
						v.navigation.length <= 256 &&
						v.navigation.length === (Array.isArray(v.conversations) ? v.conversations.length : -1) &&
						v.navigation.every(navigation) &&
						v.navigation.every(
							(row, index) =>
								JSON.stringify(row.ref) === JSON.stringify((v.conversations as AgentRef[])[index]),
						))) &&
				Array.isArray(v.conversations) &&
				v.conversations.length <= 256 &&
				v.conversations.every(ref) &&
				(v.titles === undefined ||
					(record(v.titles) &&
						Object.keys(v.titles).length === v.conversations.length &&
						Object.entries(v.titles).every(
							([id, title]) =>
								identity(id) &&
								string(title, 80) &&
								!!title.trim() &&
								(v.conversations as AgentRef[]).some((row) => row.conversationId === id),
						))) &&
				(v.states === undefined ||
					(record(v.states) &&
						Object.keys(v.states).length === v.conversations.length &&
						Object.entries(v.states).every(
							([id, state]) =>
								identity(id) &&
								(v.conversations as AgentRef[]).some((row) => row.conversationId === id) &&
								shape(state, ["version", "archived"]) &&
								integer(state.version, 0, 256) &&
								typeof state.archived === "boolean",
						)))
			);
		case "conversation.operation":
			if (!shape(v, ["kind", "command", "requestId", "result"]) || !identity(v.requestId)) return false;
			if (v.command === "conversation.set")
				return v.result === null || result({ kind: "metadata", requestId: v.requestId, metadata: v.result });
			return ["create", "fork"].includes(String(v.command)) && (v.result === null || ref(v.result));
		case "metadata":
			return (
				shape(v, ["kind", "requestId", "metadata"]) &&
				identity(v.requestId) &&
				shape(v.metadata, ["ref", "name", "version", "archived"], ["resourceId"]) &&
				(v.metadata.resourceId === undefined || identity(v.metadata.resourceId)) &&
				ref(v.metadata.ref) &&
				string(v.metadata.name, 80) &&
				!!v.metadata.name.trim() &&
				!/[\x00-\x1f\x7f]/.test(v.metadata.name) &&
				integer(v.metadata.version, 1, 256) &&
				typeof v.metadata.archived === "boolean"
			);
		case "reference":
			return shape(v, ["kind", "ref"]) && ref(v.ref);
		case "notification":
			return shape(v, ["kind", "target", "status"]) && ref(v.target) && notificationStatus(v.status);
		case "credential":
			return (
				shape(v, ["kind", "status"]) &&
				shape(v.status, ["version", "configured"]) &&
				integer(v.status.version) &&
				typeof v.status.configured === "boolean"
			);
		case "directory.created":
			return (
				shape(v, ["kind", "path"], ["target"]) &&
				configurationText(v.path, 8192) &&
				(v.target === undefined || ref(v.target))
			);
		case "creation.directories":
			return shape(v, ["kind", "view"]) && directoryView(v.view);
		case "directories":
			return shape(v, ["kind", "target", "view"]) && ref(v.target) && directoryView(v.view);
		case "configuration":
			return shape(v, ["kind", "configuration"]) && configuration(v.configuration);
		case "conversation":
			return shape(v, ["kind", "snapshot"]) && snapshot(v.snapshot);
		case "content":
			return shape(v, ["kind", "target", "chunk"]) && ref(v.target) && contentChunk(v.chunk);
		case "collaboration":
			return shape(v, ["kind", "snapshot"]) && collaboration(v.snapshot);
		case "people":
			return (
				shape(v, ["kind", "people", "invites"]) &&
				Array.isArray(v.people) &&
				v.people.length <= 128 &&
				v.people.every(person) &&
				Array.isArray(v.invites) &&
				v.invites.length <= 512 &&
				v.invites.every(invite)
			);
		case "invite":
			return (
				shape(v, ["kind", "invite", "token"], ["qr"]) &&
				invite(v.invite) &&
				(v.token === null || secret(v.token)) &&
				(v.qr === undefined ||
					(secret(v.token) && string(v.qr, 131072) && /^data:image\/png;base64,[A-Za-z0-9+/]+=*$/.test(v.qr)))
			);
		case "display":
			return (
				shape(v, ["kind", "receipt"]) &&
				shape(v.receipt, ["ref", "namespace", "actorId", "requestId", "entryId"]) &&
				ref(v.receipt.ref) &&
				identity(v.receipt.namespace) &&
				identity(v.receipt.actorId) &&
				identity(v.receipt.requestId) &&
				entryId(v.receipt.entryId)
			);
		case "receipt":
			return shape(v, ["kind", "receipt"]) && receipt(v.receipt);
		case "session":
			return shape(v, ["kind", "person", "expiresAt"]) && person(v.person) && integer(v.expiresAt, 1);
		case "updated":
			return shape(v, ["kind"]);
		default:
			return false;
	}
}
function failure(v: unknown): v is PocketFailure {
	return (
		shape(v, ["code", "outcome", "message"]) &&
		[
			"INVALID_REQUEST",
			"VERSION_MISMATCH",
			"UNAUTHORIZED",
			"FORBIDDEN",
			"CONFLICT",
			"CONVERSATION_UNAVAILABLE",
			"CAPACITY",
			"UNKNOWN",
			"UNSUPPORTED",
		].includes(v.code as string) &&
		["denied", "unknown"].includes(v.outcome as string) &&
		string(v.message, 512)
	);
}
function finite(value: unknown, depth: number, budget: { nodes: number }): boolean {
	if (depth > 16 || --budget.nodes < 0) return false;
	if (value === null || typeof value === "boolean") return true;
	if (typeof value === "string") return value.length <= 1024 * 1024;
	if (typeof value === "number") return Number.isFinite(value);
	if (Array.isArray(value)) return value.length <= 8192 && value.every((v) => finite(v, depth + 1, budget));
	if (!record(value) || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) return false;
	return Object.entries(value).every(([key, child]) => key.length <= 256 && finite(child, depth + 1, budget));
}
function frozen<T>(value: T): T {
	if (value && typeof value === "object") {
		Object.values(value).forEach(frozen);
		Object.freeze(value);
	}
	return value;
}
function decode<T>(value: unknown, validate: (v: unknown) => v is T): T {
	if (!finite(value, 0, { nodes: 16384 }) || !validate(value))
		throw new Error("Invalid finite WebUI protocol");
	let encoded: string;
	try {
		encoded = JSON.stringify(value);
	} catch {
		throw new Error("Invalid WebUI JSON");
	}
	if (new TextEncoder().encode(encoded).byteLength > POCKET_MAX_BYTES)
		throw new Error("WebUI wire capacity exceeded");
	try {
		return frozen(JSON.parse(encoded) as T);
	} catch {
		throw new Error("Invalid WebUI JSON");
	}
}
export function decodePocketRequest(value: unknown): PocketRequest {
	return decode(
		value,
		(v): v is PocketRequest =>
			shape(v, ["version", "requestId", "command"]) &&
			v.version === POCKET_VERSION &&
			identity(v.requestId) &&
			command(v.command),
	);
}
export function decodePocketResponse(value: unknown, expectedRequestId: string): PocketResponse {
	return decode(
		value,
		(v): v is PocketResponse =>
			(shape(v, ["version", "requestId", "serverId", "result"]) &&
				v.version === POCKET_VERSION &&
				v.requestId === expectedRequestId &&
				identity(v.requestId) &&
				identity(v.serverId) &&
				result(v.result)) ||
			(shape(v, ["version", "requestId", "serverId", "error"]) &&
				v.version === POCKET_VERSION &&
				v.requestId === expectedRequestId &&
				identity(v.requestId) &&
				identity(v.serverId) &&
				failure(v.error)),
	);
}
export function decodePocketEvent(value: unknown): PocketEvent {
	return decode(
		value,
		(v): v is PocketEvent =>
			shape(v, ["version", "serverId", "streamId", "sequence", "kind"], ["snapshot", "patch"]) &&
			v.version === POCKET_VERSION &&
			identity(v.serverId) &&
			identity(v.streamId) &&
			integer(v.sequence) &&
			(v.kind === "conversation"
				? v.patch === undefined && snapshot(v.snapshot)
				: v.kind === "conversation.patch"
					? v.snapshot === undefined && snapshotPatch(v.patch) && v.patch.baseSequence < v.sequence
					: v.kind === "collaboration"
						? v.patch === undefined && collaboration(v.snapshot)
						: ["resnapshot", "invalidated"].includes(v.kind as string) &&
							v.snapshot === undefined &&
							v.patch === undefined),
	);
}
