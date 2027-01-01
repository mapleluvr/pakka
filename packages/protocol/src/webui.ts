export type {
	ProviderAccount,
	ProviderCommand,
	ProviderFlow,
	ProviderResult,
} from "./webui-provider-auth.ts";
import { identity } from "./index.ts";
import {
	checkModelReferencePage,
	checkModelReferenceQuery,
	type ModelReferenceQuery,
	type ModelReferencePage,
} from "./webui-model-reference.ts";
export {
	MODEL_REFERENCE_FIELDS,
	checkModelReferenceItem,
	checkModelReferencePage,
	checkModelReferenceQuery,
} from "./webui-model-reference.ts";
export type {
	ModelReferenceField,
	ModelReferenceItem,
	ModelReferencePage,
	ModelReferenceQuery,
} from "./webui-model-reference.ts";
export * from "./webui-presets.ts";
import {
	checkPrimaryWorkRead,
	checkPrimaryWorkResult,
	type PrimaryWorkRead,
	type PrimaryWorkResult,
} from "./webui-primary-work.ts";
export {
	checkPrimaryWorkRead,
	matchesPrimaryWorkPage,
	PRIMARY_WORK_PAGE_SIZE,
} from "./webui-primary-work.ts";
export type * from "./webui-primary-work.ts";
import {
	checkGenerationRetryCommand,
	checkGenerationRetryResult,
	type GenerationRetryCommand,
	type GenerationRetryResults,
} from "./webui-generation-retry.ts";
export { checkGenerationRetryChange } from "./webui-generation-retry.ts";
export type * from "./webui-generation-retry.ts";
import {
	decodeProfileChange,
	decodePresetChange,
	checkPresetCatalog,
	checkConversationProfileView,
	checkProfileReceipt,
	type ProfileChange,
	type ProfileReceipt,
	type PresetCatalog,
	type PresetChange,
	type ConversationProfileView,
} from "./webui-presets.ts";
import {
	decodeConversationConfigurationView,
	decodeConversationConfigurationRequest,
	decodeConversationConfigurationReceipt,
	type ConversationConfigurationView,
	type ConversationConfigurationRequest,
	type ConversationConfigurationReceipt,
} from "./webui-configuration.ts";
export {
	decodeConversationConfigurationView,
	decodeConversationConfigurationRequest,
	decodeConversationConfigurationReceipt,
	matchesConversationConfigurationReceipt,
	sameConversationConfigurationRequest,
} from "./webui-configuration.ts";
export type {
	ConversationConfigurationView,
	ConversationConfigurationSelection,
	ConversationConfigurationRequest,
	ConversationConfigurationReceipt,
} from "./webui-configuration.ts";
import {
	isPocketEntries,
	isPocketActivity,
	isPocketUsage,
	isPocketSnapshot,
	isPocketContentReference,
	isPocketContentChunk,
	isPocketInputReceipt,
	isPocketInvite,
	decodePocketRequest,
	POCKET_VERSION,
	type PocketCommand,
	type PocketInputReceipt,
	type PocketInvite,
	type AgentRef,
	type PocketFailure,
	type PocketThinkingLevel,
	type PocketSnapshot,
	type PocketContentReference,
	type PocketContentChunk,
} from "./pocket.ts";
import { decodeJson, decodeTarget } from "./extension-rpc.ts";
import { frozen, isRecord, type ExtensionJson } from "./extensions.ts";
import {
	decodePeopleSettings,
	type PeopleSettings,
	decodePeopleChange,
	decodePeopleReceipt,
	type PeopleChange,
	type PeopleReceipt,
} from "./webui-people.ts";
export {
	decodePeopleChange,
	decodePeopleReceipt,
	peopleIntent,
	matchesPeopleReceipt,
} from "./webui-people.ts";
export type {
	PeopleChange,
	PeopleReceipt,
	PeopleAction,
	PeopleSettings,
	PeopleMode,
} from "./webui-people.ts";

import {
	decodeSessionBudgetChange,
	decodeSessionBudgetSnapshot,
	decodeSessionBudgetReceipt,
	decodeSessionBudgetPage,
	type SessionBudgetChange,
	type SessionBudgetSnapshot,
	type SessionBudgetReceipt,
	type SessionBudgetPage,
} from "./webui-budget.ts";
export {
	decodeSessionBudgetChange,
	decodeSessionBudgetSnapshot,
	decodeSessionBudgetReceipt,
	decodeSessionBudgetPage,
	matchesSessionBudgetReceipt,
} from "./webui-budget.ts";
export type {
	SessionBudgetLimits,
	SessionBudgetChange,
	SessionBudgetSnapshot,
	SessionBudgetReceipt,
	SessionBudgetPage,
} from "./webui-budget.ts";

import {
	decodeCollaborationRequest,
	decodeCollaborationReceipt,
	decodeCollaborationView,
	collaborationIntent,
	type CollaborationRequest,
	type CollaborationReceipt,
	type CollaborationView,
} from "./webui-collaboration.ts";
export {
	decodeCollaborationRequest,
	decodeCollaborationReceipt,
	decodeCollaborationOutcome,
	decodeCollaborationView,
	collaborationIntent,
	matchesCollaborationReceipt,
} from "./webui-collaboration.ts";
export type {
	CollaborationAction,
	CollaborationRequest,
	CollaborationReceipt,
	CollaborationOutcome,
	CollaborationView,
} from "./webui-collaboration.ts";

import {
	decodeNotificationRequest,
	decodeNotificationOperation,
	type NotificationRequest,
	type NotificationOperation,
} from "./webui-notifications.ts";
export {
	WEBUI_NOTIFICATION_EVENT_PATH,
	decodeNotificationRequest,
	decodeNotificationOperation,
	decodeNotificationWake,
	decodeNotificationEvent,
	notificationIntent,
} from "./webui-notifications.ts";
export type {
	NotificationRequest,
	NotificationOperation,
	NotificationWake,
	NotificationEvent,
} from "./webui-notifications.ts";

/** Service API, not the UI SDK/renderer version or an artifact identity. */
export const WEBUI_SERVICE_API = 7;
export const WEBUI_SERVICE_PATH = "/pakka-webui/services";
/** GET with one request query: an API-bound resource.content envelope; the server streams the complete original. */
export const WEBUI_CONTENT_DOWNLOAD_PATH = "/pakka-webui/resources/content/download";
export const WEBUI_SERVICE_MAX_BYTES = 2_097_152;

export interface ConversationReference {
	readonly kind: "conversation";
	readonly sessionId: string;
	readonly conversationId: string;
}
export type ConversationResolution =
	| { readonly status: "loaded"; readonly reference: ConversationReference; readonly target: AgentRef }
	| { readonly status: "unloaded"; readonly reference: ConversationReference; readonly history: "readable" }
	| {
			readonly status: "unavailable" | "forbidden" | "identity-mismatch";
			readonly reference: ConversationReference;
			readonly history: "unsupported";
			readonly reason?: "unsupported" | "invalid-source" | "busy";
	  };
export interface HistoryHit {
	readonly entryId: string;
	readonly messageIndex?: number;
	readonly partIndex?: number;
	readonly callId?: string;
	readonly field:
		| "text"
		| "thinking"
		| "arguments"
		| "toolName"
		| "toolCallId"
		| "error"
		| "display"
		| "stopReason";
	readonly snippet: string;
	/** UTF-16 half-open range within snippet. */
	readonly start: number;
	readonly end: number;
	/** Source byte cursor for resource.content; original encoded bytes count escapes. */
	readonly offset: number;
	readonly timestamp: number | null;
	readonly content?: PocketContentReference;
}
export interface HistorySearchResult {
	readonly kind: "resource-search";
	readonly reference: ConversationReference;
	readonly query: string;
	readonly version: string;
	readonly hits: readonly HistoryHit[];
	readonly coverage: "complete" | "partial" | "changed";
	readonly scanned: number;
	readonly gaps: number;
	readonly next?: string;
}
export interface HistoryWindowResult {
	readonly kind: "resource-window";
	readonly reference: ConversationReference;
	readonly version: string;
	readonly status: "ok" | "changed" | "missing";
	readonly entries: PocketSnapshot["entries"];
	readonly times: readonly (number | null)[];
	readonly older: boolean;
	readonly newer: boolean;
	readonly gaps: number;
}
export interface ConversationHistoryOptions {
	readonly limit?: number;
	readonly beforeEntryId?: string;
	readonly maxBytes?: number;
}
export interface StoredConversationPage {
	readonly reference: ConversationReference;
	/** The page's short read snapshot, not a lease on an arbitrary historical database version. */
	readonly sequence: string;
	readonly entries: PocketSnapshot["entries"];
	readonly entriesTruncated: boolean;
	readonly olderBeforeId?: string;
	/** Last saved activity, not a claim that its tasks are currently executing. */
	readonly saved: PocketSnapshot["live"];
	readonly usage: PocketSnapshot["usage"];
}
export type ConversationHistory =
	| { readonly status: "loaded"; readonly snapshot: PocketSnapshot }
	| { readonly status: "unloaded"; readonly page: StoredConversationPage };
export interface WebUiCapabilities {
	readonly services: typeof WEBUI_SERVICE_API;
	/** Advertised versions; consumers check compatibility for each protocol independently. */
	readonly workbench: number;
	readonly extensions: number;
	readonly features: readonly string[];
}
export interface ModelIdentity {
	readonly provider: string;
	readonly id: string;
}
/** Native JSON location, including numeric array indices; never a filesystem path. */
export type ModelConfigurationPath = readonly (string | number)[];
export type ModelConfigurationEdit =
	| { readonly path: ModelConfigurationPath; readonly value: ExtensionJson }
	| { readonly path: ModelConfigurationPath; readonly remove: true };
export type ModelCredentialEdit =
	| { readonly action: "keep" | "remove" }
	| { readonly action: "set"; readonly value: string };
export interface ModelCredentialChange {
	readonly provider: string;
	readonly apiKey?: ModelCredentialEdit;
	readonly headers?: readonly { readonly name: string; readonly edit: ModelCredentialEdit }[];
}
export interface ModelCredentialStatus {
	readonly provider: string;
	/** Presence in models.json only; the active Provider Auth may have higher priority. */
	readonly apiKey: boolean;
	readonly headerNames: readonly string[];
	readonly headersEditable: boolean;
}
export interface ModelConfigurationChange {
	readonly credentials?: ModelCredentialChange;
	readonly requestId: string;
	readonly expectedVersion: string;
	readonly edits: readonly ModelConfigurationEdit[];
}
/** Only these non-secret forms may be retained by a client or sent to lookup. */
export type ModelConfigurationOriginal =
	| Omit<ModelConfigurationChange, "credentials">
	| { readonly requestId: string; readonly lookupProof: string };
export interface ModelConfigurationView {
	readonly credentials?: readonly ModelCredentialStatus[];
	readonly version: string;
	readonly source: "models.json";
	/** Redacted native document. Missing protected values are not empty or deleted values. */
	readonly document: Readonly<Record<string, ExtensionJson>>;
	readonly protectedPaths: readonly ModelConfigurationPath[];
	readonly load: "ready" | "unavailable";
}
export interface ModelConfigurationReceipt {
	readonly requestId: string;
	readonly actorId: string;
	readonly state: "saved" | "unknown";
	readonly version: string;
	/** Persistence and native reload are separate effects. Never an inference/capability check. */
	readonly reload: "ready" | "unavailable" | "not-confirmed";
}
export interface ModelDefaults {
	readonly version: number;
	readonly model: ModelIdentity | null;
	readonly thinkingLevel: PocketThinkingLevel | null;
}
export interface ModelDefaultsChange {
	readonly requestId: string;
	readonly expectedVersion: number;
	readonly model: ModelIdentity | null;
	readonly thinkingLevel: PocketThinkingLevel | null;
}
export interface ModelDefaultsReceipt {
	readonly requestId: string;
	readonly actorId: string;
	readonly defaults: ModelDefaults;
}
export interface ModelCatalogQuery {
	readonly type?: "chat" | "image" | "classifier";
	readonly provider?: string;
	readonly query?: string;
	readonly offset?: number;
	readonly limit?: number;
	readonly revision?: string;
}
export interface ModelCatalogItem extends ModelIdentity {
	readonly name: string;
	readonly type: "chat" | "image" | "classifier";
	readonly api: string;
	readonly input: readonly string[];
	readonly thinkingLevels: readonly PocketThinkingLevel[];
	/** Provider configuration only; not model authorization or observed endpoint health. */
	readonly authentication: "configured" | "unconfigured" | "unknown";
	/** Native non-secret capability metadata, not observed endpoint capabilities. */
	readonly parameters: Readonly<Record<string, ExtensionJson>>;
}
export interface ModelCatalogPage {
	readonly revision: string;
	readonly status: "ready" | "unavailable";
	readonly models: readonly ModelCatalogItem[];
	readonly total: number;
	readonly nextOffset: number | null;
}
export type OriginalInvitation = Omit<Extract<PocketCommand, { op: "invite" }>, "op">;
export type OriginalConversationInput = Pick<Extract<PocketCommand, { op: "submit" }>, "target" | "input">;
export interface ConversationInputHistory {
	readonly items: readonly {
		readonly receipt: PocketInputReceipt;
		readonly mode: "prompt" | "steer" | "followUp";
		readonly preview: string;
		readonly truncated: boolean;
	}[];
	readonly nextCursor?: string;
}
export * from "./webui-notebook.ts";
import {
	checkNotebookCommand,
	checkNotebookResult,
	type NotebookCommand,
	type NotebookResults,
} from "./webui-notebook.ts";
export type AssistantTextResult = {
	readonly kind: "resource-assistant-text";
	readonly reference: ConversationReference;
} & (
	| { readonly status: "absent" }
	| {
			readonly status: "stored";
			readonly sourceId: string;
			readonly entryId: string;
			readonly messageIndex: 0;
	  }
	| {
			readonly status: "live";
			readonly sourceId: string;
			readonly partIndex: number;
			readonly offset: number;
			readonly text: string;
			readonly nextOffset: number;
			readonly more: boolean;
			readonly nextPartIndex?: number;
	  }
);
export type WebUiCommand =
	| {
			readonly op: "resource.assistant-text";
			readonly reference: ConversationReference;
			readonly sourceId?: string;
			readonly partIndex?: number;
			readonly offset?: number;
	  }
	| {
			readonly op: "resource.search";
			readonly reference: ConversationReference;
			readonly query: string;
			readonly cursor?: string;
			readonly limit?: number;
	  }
	| {
			readonly op: "resource.window";
			readonly reference: ConversationReference;
			readonly anchor?: string;
			readonly direction?: "around" | "older" | "newer";
			readonly version?: string;
			readonly limit?: number;
	  }
	| NotebookCommand
	| { readonly op: "notification.lookup"; readonly original: NotificationRequest }
	| { readonly op: "collaboration.read"; readonly target: AgentRef }
	| { readonly op: "collaboration.write"; readonly change: CollaborationRequest }
	| { readonly op: "collaboration.lookup"; readonly original: CollaborationRequest }
	| { readonly op: "conversation-configuration.read"; readonly target: AgentRef }
	| { readonly op: "conversation-configuration.write"; readonly change: ConversationConfigurationRequest }
	| { readonly op: "conversation-configuration.lookup"; readonly original: ConversationConfigurationRequest }
	| { readonly op: "conversation-profile.read"; readonly target: AgentRef }
	| { readonly op: "conversation-profile.write"; readonly change: ProfileChange }
	| { readonly op: "conversation-profile.lookup"; readonly original: ProfileChange }
	| { readonly op: "agent-presets.read" }
	| { readonly op: "agent-presets.write"; readonly change: PresetChange }
	| { readonly op: "agent-presets.lookup"; readonly original: PresetChange }
	| { readonly op: "people.settings" }
	| { readonly op: "people.write"; readonly change: PeopleChange }
	| { readonly op: "people.lookup"; readonly original: PeopleChange }
	| { readonly op: "people.invite.lookup"; readonly original: OriginalInvitation }
	| { readonly op: "session-budget.read"; readonly sessionId: string }
	| {
			readonly op: "session-budget.history";
			readonly sessionId: string;
			readonly limit?: number;
			readonly beforeVersion?: number;
	  }
	| { readonly op: "session-budget.write"; readonly sessionId: string; readonly change: SessionBudgetChange }
	| {
			readonly op: "session-budget.lookup";
			readonly sessionId: string;
			readonly original: SessionBudgetChange;
	  }
	| { readonly op: "capabilities" }
	| GenerationRetryCommand
	| PrimaryWorkRead
	| { readonly op: "input.lookup"; readonly original: OriginalConversationInput }
	| { readonly op: "input.history"; readonly target: AgentRef; readonly cursor?: string }
	| { readonly op: "resource.resolve"; readonly reference: ConversationReference }
	| {
			readonly op: "resource.history";
			readonly reference: ConversationReference;
			readonly options?: ConversationHistoryOptions;
	  }
	| {
			readonly op: "resource.content";
			readonly reference: ConversationReference;
			readonly content: PocketContentReference;
			readonly range: { readonly offset: number; readonly length: number };
	  }
	| { readonly op: "model-connections.read"; readonly credentials?: true }
	| { readonly op: "model-connections.reload" }
	| { readonly op: "model-connections.validate"; readonly change: ModelConfigurationChange }
	| { readonly op: "model-connections.write"; readonly change: ModelConfigurationChange }
	| { readonly op: "model-connections.lookup"; readonly original: ModelConfigurationOriginal }
	| { readonly op: "model-reference.read"; readonly query: ModelReferenceQuery }
	| { readonly op: "model-catalog.read"; readonly query: ModelCatalogQuery }
	| { readonly op: "provider-models.list"; readonly provider: string }
	| { readonly op: "model-catalog.refresh"; readonly provider?: string; readonly allowNetwork: boolean }
	| { readonly op: "model-defaults.read" }
	| { readonly op: "model-defaults.write"; readonly change: ModelDefaultsChange }
	| { readonly op: "model-defaults.lookup"; readonly original: ModelDefaultsChange };
export interface WebUiResults extends NotebookResults, GenerationRetryResults {
	"resource.window": HistoryWindowResult;
	"resource.assistant-text": AssistantTextResult;
	"resource.search": HistorySearchResult;
	"notification.lookup": NotificationOperation;
	"collaboration.read": { readonly kind: "collaboration"; readonly view: CollaborationView };
	"collaboration.write": { readonly kind: "collaboration-receipt"; readonly receipt: CollaborationReceipt };
	"collaboration.lookup": {
		readonly kind: "collaboration-operation";
		readonly actorId: string;
		readonly original: CollaborationRequest;
		readonly receipt: CollaborationReceipt | null;
	};
	"conversation-configuration.read": {
		readonly kind: "conversation-configuration";
		readonly view: ConversationConfigurationView;
	};
	"conversation-configuration.write": {
		readonly kind: "conversation-configuration-receipt";
		readonly receipt: ConversationConfigurationReceipt;
	};
	"conversation-configuration.lookup": {
		readonly kind: "conversation-configuration-operation";
		readonly actorId: string;
		readonly original: ConversationConfigurationRequest;
		readonly receipt: ConversationConfigurationReceipt | null;
	};
	"conversation-profile.read": {
		readonly kind: "conversation-profile";
		readonly view: ConversationProfileView;
	};
	"conversation-profile.write": {
		readonly kind: "conversation-profile-receipt";
		readonly receipt: ProfileReceipt;
	};
	"conversation-profile.lookup": {
		readonly kind: "conversation-profile-operation";
		readonly actorId: string;
		readonly original: ProfileChange;
		readonly receipt: ProfileReceipt | null;
	};
	"agent-presets.read": { readonly kind: "agent-presets"; readonly catalog: PresetCatalog };
	"agent-presets.write": {
		readonly kind: "agent-presets-receipt";
		readonly actorId: string;
		readonly original: PresetChange;
	};
	"agent-presets.lookup": {
		readonly kind: "agent-presets-operation";
		readonly actorId: string;
		readonly original: PresetChange;
		readonly committed: boolean;
	};
	"people.settings": { readonly kind: "people-settings"; readonly settings: PeopleSettings };
	"people.write": { readonly kind: "people-receipt"; readonly receipt: PeopleReceipt };
	"people.lookup": {
		readonly kind: "people-operation";
		readonly actorId: string;
		readonly requestId: string;
		readonly receipt: PeopleReceipt | null;
	};
	"people.invite.lookup": {
		readonly kind: "people-invitation";
		readonly issuerId: string;
		readonly requestId: string;
		readonly invite: PocketInvite | null;
	};
	"session-budget.read": {
		readonly kind: "session-budget";
		readonly sessionId: string;
		readonly policy: SessionBudgetSnapshot;
	};
	"session-budget.history": {
		readonly kind: "session-budget-history";
		readonly sessionId: string;
		readonly page: SessionBudgetPage;
	};
	"session-budget.write": {
		readonly kind: "session-budget-receipt";
		readonly sessionId: string;
		readonly receipt: SessionBudgetReceipt;
	};
	"session-budget.lookup": {
		readonly kind: "session-budget-operation";
		readonly sessionId: string;
		readonly receipt: SessionBudgetReceipt | null;
	};
	capabilities: { readonly kind: "capabilities"; readonly capabilities: WebUiCapabilities };
	"primary-work.read": PrimaryWorkResult;
	"input.lookup": {
		readonly kind: "input-operation";
		readonly target: AgentRef;
		readonly requestId: string;
		/** An absent record is an observation only, never a grant to repeat the input. */
		readonly receipt: PocketInputReceipt | null;
	};
	"input.history": {
		readonly kind: "input-history";
		readonly target: AgentRef;
		readonly page: ConversationInputHistory;
	};
	"resource.resolve": { readonly kind: "resource"; readonly resolution: ConversationResolution };
	"resource.history": { readonly kind: "resource-history"; readonly history: ConversationHistory };
	"resource.content": {
		readonly kind: "resource-content";
		readonly reference: ConversationReference;
		readonly chunk: PocketContentChunk;
	};
	"model-connections.read": {
		readonly kind: "model-configuration";
		readonly configuration: ModelConfigurationView;
	};
	"model-connections.reload": { readonly kind: "model-reload"; readonly load: "ready" | "unavailable" };
	"model-connections.validate": {
		readonly kind: "model-validation";
		readonly lookupProof?: string;
		readonly valid: boolean;
		/** Native loader validation may accept unrecognized properties; no per-field effect claim. */
		readonly validator: "pi-coding-agent-model-runtime";
	};
	"model-connections.write": {
		readonly kind: "model-configuration-receipt";
		readonly receipt: ModelConfigurationReceipt;
	};
	"model-connections.lookup": {
		readonly kind: "model-configuration-operation";
		readonly receipt: ModelConfigurationReceipt | null;
	};
	"model-reference.read": { readonly kind: "model-reference"; readonly page: ModelReferencePage };
	"model-catalog.read": { readonly kind: "model-catalog"; readonly page: ModelCatalogPage };
	"provider-models.list": {
		readonly kind: "provider-models";
		readonly provider: string;
		readonly ids: readonly string[];
	};
	"model-catalog.refresh": {
		readonly kind: "model-catalog-refresh";
		readonly status: "ready" | "unavailable";
	};
	"model-defaults.read": { readonly kind: "model-defaults"; readonly defaults: ModelDefaults };
	"model-defaults.write": { readonly kind: "model-defaults-receipt"; readonly receipt: ModelDefaultsReceipt };
	"model-defaults.lookup": {
		readonly kind: "model-defaults-operation";
		readonly receipt: ModelDefaultsReceipt | null;
	};
}
export type WebUiResult = WebUiResults[keyof WebUiResults];
export interface WebUiRequest {
	readonly api: typeof WEBUI_SERVICE_API;
	readonly requestId: string;
	/** Expected identity from the workbench handshake; checked before any service effect. */
	readonly binding: { readonly personId: string; readonly serverId: string };
	readonly command: WebUiCommand;
}
export type WebUiResponse = {
	readonly api: typeof WEBUI_SERVICE_API;
	readonly requestId: string;
	readonly serverId: string;
} & ({ readonly result: WebUiResult } | { readonly error: PocketFailure });

function shape(
	value: unknown,
	required: readonly string[],
	optional: readonly string[] = [],
): asserts value is Record<string, unknown> {
	if (
		!isRecord(value) ||
		required.some((key) => !Object.hasOwn(value, key)) ||
		Object.keys(value).some((key) => !required.includes(key) && !optional.includes(key))
	)
		throw new Error("Invalid closed WebUI service value");
}
function text(value: unknown, maximum = 256): value is string {
	return (
		typeof value === "string" && value.length > 0 && value.length <= maximum && !/[\x00-\x1f\x7f]/.test(value)
	);
}
function count(value: unknown, maximum = Number.MAX_SAFE_INTEGER): value is number {
	return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 && value <= maximum;
}
function member(value: unknown, choices: readonly string[]): boolean {
	return typeof value === "string" && choices.includes(value);
}
const thinking = ["off", "minimal", "low", "medium", "high", "xhigh", "max"];
function model(value: unknown): void {
	if (value === null) return;
	shape(value, ["provider", "id"]);
	if (!text(value.provider) || !text(value.id)) throw new Error("Invalid native model identity");
}
function configurationPath(value: unknown): asserts value is ModelConfigurationPath {
	if (
		!Array.isArray(value) ||
		value.length < 1 ||
		value.length > 16 ||
		!value.every(
			(part) =>
				(typeof part === "string" &&
					text(part, 512) &&
					!["__proto__", "constructor", "prototype"].includes(part)) ||
				count(part, 8191),
		)
	)
		throw new Error("Invalid model configuration path");
}
export function decodeConversationReference(value: unknown): ConversationReference {
	shape(value, ["kind", "sessionId", "conversationId"]);
	if (value.kind !== "conversation" || !identity(value.sessionId) || !identity(value.conversationId))
		throw new Error("Invalid stable Conversation reference");
	// SAFETY: The closed reference has the conversation discriminator and two validated persistent identities.
	return frozen(structuredClone(value)) as unknown as ConversationReference;
}
/** Pi treats leading ! and dollar templates as executable or environment-backed configuration. */
export function isModelCredentialValue(value: unknown): value is string {
	return (
		typeof value === "string" &&
		/^[\x20-\x7e]{1,8192}$/.test(value) &&
		value === value.trim() &&
		!value.startsWith("!") &&
		!value.includes("$")
	);
}
const reservedHeaders =
	/^(?:__proto__|prototype|constructor|host|connection|content-length|transfer-encoding|te|trailer|upgrade|expect|keep-alive|forwarded|via|x-real-ip|x-original-url|x-rewrite-url|x-http-method-override|proxy-.*|x-forwarded-.*|sec-.*)$/i;
export function isModelHeaderName(value: unknown): value is string {
	return (
		typeof value === "string" &&
		/^[!#$%&'*+.^_`|~A-Za-z0-9-]{1,128}$/.test(value) &&
		!reservedHeaders.test(value)
	);
}
function credentialEdit(value: unknown) {
	if (isRecord(value) && value.action === "set") {
		shape(value, ["action", "value"]);
		if (!isModelCredentialValue(value.value)) throw new Error("Invalid literal credential");
	} else {
		shape(value, ["action"]);
		if (!member(value.action, ["keep", "remove"])) throw new Error("Invalid credential action");
	}
}
function credentialChange(value: unknown) {
	shape(value, ["provider"], ["apiKey", "headers"]);
	if (
		!text(value.provider) ||
		value.provider.trim() !== value.provider ||
		["__proto__", "constructor", "prototype"].includes(value.provider)
	)
		throw new Error("Invalid credential provider");
	if (Object.hasOwn(value, "apiKey")) credentialEdit(value.apiKey);
	if (Object.hasOwn(value, "headers")) {
		if (!Array.isArray(value.headers) || !value.headers.length || value.headers.length > 64)
			throw new Error("Invalid header changes");
		const names = new Set<string>();
		for (const row of value.headers) {
			shape(row, ["name", "edit"]);
			if (!isModelHeaderName(row.name) || names.has(row.name.toLowerCase()))
				throw new Error("Invalid header name");
			names.add(row.name.toLowerCase());
			credentialEdit(row.edit);
		}
	} else if (!Object.hasOwn(value, "apiKey")) throw new Error("Missing credential changes");
}
function credentialStatus(value: unknown) {
	if (!Array.isArray(value) || value.length > 8192) throw new Error("Invalid credential status");
	const seen = new Set<string>();
	for (const row of value) {
		shape(row, ["provider", "apiKey", "headerNames", "headersEditable"]);
		if (
			!text(row.provider) ||
			seen.has(row.provider) ||
			typeof row.apiKey !== "boolean" ||
			typeof row.headersEditable !== "boolean" ||
			!Array.isArray(row.headerNames) ||
			row.headerNames.length > 64 ||
			!row.headerNames.every(isModelHeaderName) ||
			new Set(row.headerNames.map((name) => name.toLowerCase())).size !== row.headerNames.length
		)
			throw new Error("Invalid provider credential status");
		seen.add(row.provider);
	}
}
function proof(value: unknown): value is string {
	return typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
}
export function decodeModelConfigurationOriginal(value: unknown): ModelConfigurationOriginal {
	if (isRecord(value) && Object.hasOwn(value, "lookupProof")) {
		shape(value, ["requestId", "lookupProof"]);
		if (!identity(value.requestId) || !proof(value.lookupProof))
			throw new Error("Invalid configuration lookup");
		return frozen({ requestId: value.requestId, lookupProof: value.lookupProof });
	}
	if (isRecord(value) && Object.hasOwn(value, "credentials"))
		throw new Error("Credentials forbidden in lookup");
	return decodeModelConfigurationChange(value);
}

export class ProtectedModelFieldError extends Error {}
/** Provider and model IDs are dictionary identities, not configuration field names. */
export function isProtectedModelField(path: ModelConfigurationPath, value: unknown): boolean {
	const key = path.at(-1);
	if (
		typeof key !== "string" ||
		(path[0] === "providers" && (path.length === 2 || (path.length === 4 && path[2] === "modelOverrides")))
	)
		return false;
	if (/^(?:apiKey|oauth|headers)$/i.test(key) || /(?:password|credential|secret|token)$/i.test(key))
		return true;
	if (key !== "baseUrl" || typeof value !== "string") return false;
	try {
		const url = new URL(value);
		return (
			!!url.username ||
			!!url.password ||
			[...url.searchParams.keys()].some((name) => /(?:key|auth|password|secret|token|signature)/i.test(name))
		);
	} catch {
		return true;
	}
}
function publicConfiguration(path: ModelConfigurationPath, value: unknown) {
	if (isProtectedModelField(path, value)) throw new ProtectedModelFieldError("Protected model field");
	if (Array.isArray(value)) value.forEach((item, index) => publicConfiguration([...path, index], item));
	else if (isRecord(value))
		for (const [key, child] of Object.entries(value)) publicConfiguration([...path, key], child);
}
export function decodeModelConfigurationChange(value: unknown): ModelConfigurationChange {
	shape(value, ["requestId", "expectedVersion", "edits"], ["credentials"]);
	if (Object.hasOwn(value, "credentials")) credentialChange(value.credentials);
	if (
		!identity(value.requestId) ||
		!text(value.expectedVersion) ||
		!Array.isArray(value.edits) ||
		(!value.edits.length && !value.credentials) ||
		value.edits.length > 64
	)
		throw new Error("Invalid model configuration change");
	for (const edit of value.edits) {
		if (!isRecord(edit)) throw new Error("Invalid configuration edit");
		if (Object.hasOwn(edit, "value")) {
			shape(edit, ["path", "value"]);
			decodeJson(edit.value);
		} else {
			shape(edit, ["path", "remove"]);
			if (edit.remove !== true) throw new Error("Invalid removal");
		}
		configurationPath(edit.path);
		if (edit.path[0] !== "providers") throw new Error("Only native provider configuration is editable");
		for (let i = 1; i < edit.path.length; i++)
			if (isProtectedModelField(edit.path.slice(0, i), undefined))
				throw new ProtectedModelFieldError("Protected model path");
		publicConfiguration(edit.path, edit.value);
	}
	// SAFETY: The closed change has a valid request/version and each bounded native JSON edit/path was checked.
	return frozen(structuredClone(value)) as unknown as ModelConfigurationChange;
}
export function decodeModelDefaults(value: unknown): ModelDefaults {
	shape(value, ["version", "model", "thinkingLevel"]);
	if (!count(value.version) || (value.thinkingLevel !== null && !member(value.thinkingLevel, thinking)))
		throw new Error("Invalid person model defaults");
	model(value.model);
	// SAFETY: The closed value has a bounded version, exact model identity or null, and a supported thinking level or null.
	return frozen(structuredClone(value)) as unknown as ModelDefaults;
}
export function decodeModelDefaultsChange(value: unknown): ModelDefaultsChange {
	shape(value, ["requestId", "expectedVersion", "model", "thinkingLevel"]);
	if (!identity(value.requestId)) throw new Error("Invalid original defaults request");
	decodeModelDefaults({
		version: value.expectedVersion,
		model: value.model,
		thinkingLevel: value.thinkingLevel,
	});
	// SAFETY: The closed original request and its complete defaults payload were checked.
	return frozen(structuredClone(value)) as unknown as ModelDefaultsChange;
}
export function decodeModelConfigurationReceipt(value: unknown): ModelConfigurationReceipt {
	shape(value, ["requestId", "actorId", "state", "version", "reload"]);
	if (
		!identity(value.requestId) ||
		!identity(value.actorId) ||
		!text(value.version) ||
		!member(value.state, ["saved", "unknown"]) ||
		!member(value.reload, ["ready", "unavailable", "not-confirmed"])
	)
		throw new Error("Invalid model configuration receipt");
	if (value.state === "unknown" && value.reload !== "not-confirmed")
		throw new Error("Unconfirmed persistence cannot claim a reload");
	// SAFETY: The closed receipt identities, version, persistence state and compatible reload state were checked.
	return frozen(structuredClone(value)) as unknown as ModelConfigurationReceipt;
}
export function decodeModelDefaultsReceipt(value: unknown): ModelDefaultsReceipt {
	shape(value, ["requestId", "actorId", "defaults"]);
	if (!identity(value.requestId) || !identity(value.actorId))
		throw new Error("Invalid defaults receipt identity");
	decodeModelDefaults(value.defaults);
	// SAFETY: The closed receipt identities and full nested defaults value were checked.
	return frozen(structuredClone(value)) as unknown as ModelDefaultsReceipt;
}
export function decodeOriginalInvitation(value: unknown): OriginalInvitation {
	shape(value, ["requestId", "role", "resources", "ttlMs"], ["personId"]);
	const checked = decodePocketRequest({
		version: POCKET_VERSION,
		requestId: "invitation-validation",
		command: { op: "invite", ...value },
	}).command;
	if (checked.op !== "invite") throw new Error("Invalid original invitation");
	return frozen({
		requestId: checked.requestId,
		role: checked.role,
		resources: checked.resources,
		ttlMs: checked.ttlMs,
		...(checked.personId === undefined ? {} : { personId: checked.personId }),
	});
}
export function decodeOriginalConversationInput(value: unknown): OriginalConversationInput {
	shape(value, ["target", "input"]);
	const checked = decodePocketRequest({
		version: POCKET_VERSION,
		requestId: "input-validation",
		command: { op: "submit", target: value.target, input: value.input },
	}).command;
	if (checked.op !== "submit") throw new Error("Invalid original input");
	return frozen({ target: checked.target, input: checked.input });
}
const historyId = (v: unknown): v is string =>
	typeof v === "string" && /^[1-9]\d*$/.test(v) && Number.isSafeInteger(Number(v));
const phrase = (v: unknown): v is string =>
	typeof v === "string" && v.length <= 128 && v.trim().length > 0 && !/[\uD800-\uDFFF]/u.test(v);
function decodeSearchHit(hit: unknown, query: string) {
	shape(
		hit,
		["entryId", "field", "snippet", "start", "end", "offset", "timestamp"],
		["messageIndex", "partIndex", "callId", "content"],
	);
	if (
		!historyId(hit.entryId) ||
		!member(hit.field, [
			"text",
			"thinking",
			"arguments",
			"toolName",
			"toolCallId",
			"error",
			"display",
			"stopReason",
		]) ||
		typeof hit.snippet !== "string" ||
		hit.snippet.length > 258 ||
		!count(hit.start) ||
		!count(hit.end, hit.snippet.length) ||
		hit.end - hit.start !== query.length ||
		!count(hit.offset) ||
		!(hit.timestamp === null || count(hit.timestamp)) ||
		(hit.messageIndex !== undefined && !count(hit.messageIndex, 16383)) ||
		(hit.partIndex !== undefined && (!count(hit.partIndex, 16383) || hit.messageIndex === undefined)) ||
		(hit.callId !== undefined && !text(hit.callId, 4096)) ||
		(hit.content !== undefined &&
			(!isPocketContentReference(hit.content) ||
				hit.content.source !== "entry" ||
				hit.content.entryId !== hit.entryId ||
				hit.content.encoding === "base64" ||
				hit.offset >= hit.content.byteLength ||
				(hit.content.callId !== undefined && hit.content.callId !== hit.callId)))
	)
		throw new Error("Invalid transcript hit");
	const fold = (s: string) => s.replace(/[A-Z]/g, (c) => c.toLowerCase());
	if (fold(hit.snippet.slice(hit.start, hit.end)) !== fold(query)) throw new Error("Wrong transcript match");
}

export function decodeWebUiCommand(command: unknown): WebUiCommand {
	if (!isRecord(command)) throw new Error("Invalid WebUI service command");
	switch (command.op) {
		case "notification.lookup":
			shape(command, ["op", "original"]);
			decodeNotificationRequest(command.original);
			break;
		case "notebook.list":
		case "notebook.note":
		case "notebook.write":
		case "notebook.lookup":
			checkNotebookCommand(command);
			break;
		case "collaboration.read":
			shape(command, ["op", "target"]);
			decodeTarget(command.target);
			break;
		case "collaboration.write":
			shape(command, ["op", "change"]);
			decodeCollaborationRequest(command.change);
			break;
		case "collaboration.lookup":
			shape(command, ["op", "original"]);
			decodeCollaborationRequest(command.original);
			break;
		case "conversation-configuration.read":
			shape(command, ["op", "target"]);
			decodeTarget(command.target);
			break;
		case "conversation-configuration.write":
			shape(command, ["op", "change"]);
			decodeConversationConfigurationRequest(command.change);
			break;
		case "conversation-configuration.lookup":
			shape(command, ["op", "original"]);
			decodeConversationConfigurationRequest(command.original);
			break;
		case "conversation-profile.read":
			shape(command, ["op", "target"]);
			decodeTarget(command.target);
			break;
		case "conversation-profile.write":
		case "conversation-profile.lookup": {
			const key = command.op === "conversation-profile.write" ? "change" : "original";
			shape(command, ["op", key]);
			decodeProfileChange(command[key]);
			break;
		}
		case "agent-presets.read":
			shape(command, ["op"]);
			break;
		case "agent-presets.write":
		case "agent-presets.lookup": {
			const key = command.op === "agent-presets.write" ? "change" : "original";
			shape(command, ["op", key]);
			decodePresetChange(command[key]);
			break;
		}
		case "people.write":
			shape(command, ["op", "change"]);
			decodePeopleChange(command.change);
			break;
		case "people.lookup":
			shape(command, ["op", "original"]);
			decodePeopleChange(command.original);
			break;
		case "people.invite.lookup":
			shape(command, ["op", "original"]);
			decodeOriginalInvitation(command.original);
			break;
		case "session-budget.read":
			shape(command, ["op", "sessionId"]);
			if (!identity(command.sessionId)) throw new Error("Invalid budget Session identity");
			break;
		case "session-budget.history":
			shape(command, ["op", "sessionId"], ["limit", "beforeVersion"]);
			if (
				!identity(command.sessionId) ||
				(command.limit !== undefined && (!count(command.limit, 100) || command.limit < 1)) ||
				(command.beforeVersion !== undefined && (!count(command.beforeVersion) || command.beforeVersion < 1))
			)
				throw new Error("Invalid bounded budget history");
			break;
		case "session-budget.write":
		case "session-budget.lookup":
			shape(command, ["op", "sessionId", command.op === "session-budget.write" ? "change" : "original"]);
			if (!identity(command.sessionId)) throw new Error("Invalid budget Session identity");
			decodeSessionBudgetChange(command.op === "session-budget.write" ? command.change : command.original);
			break;
		case "generation-retry.settings":
		case "generation-retry.read":
		case "generation-retry.write":
		case "generation-retry.lookup":
			checkGenerationRetryCommand(command);
			break;
		case "primary-work.read":
			checkPrimaryWorkRead(command);
			break;
		case "input.history":
			shape(command, ["op", "target"], ["cursor"]);
			decodeTarget(command.target);
			if (command.cursor !== undefined && !identity(command.cursor))
				throw new Error("Invalid input history cursor");
			break;
		case "input.lookup":
			shape(command, ["op", "original"]);
			decodeOriginalConversationInput(command.original);
			break;
		case "model-connections.read":
			shape(command, ["op"], ["credentials"]);
			if (Object.hasOwn(command, "credentials") && command.credentials !== true)
				throw new Error("Invalid credential query");
			break;
		case "capabilities":
		case "people.settings":
		case "model-connections.reload":
		case "model-defaults.read":
			shape(command, ["op"]);
			break;
		case "resource.resolve":
			shape(command, ["op", "reference"]);
			decodeConversationReference(command.reference);
			break;
		case "resource.assistant-text":
			shape(command, ["op", "reference"], ["sourceId", "partIndex", "offset"]);
			decodeConversationReference(command.reference);
			if (
				(command.sourceId !== undefined && !text(command.sourceId, 128)) ||
				(command.partIndex !== undefined && (!count(command.partIndex, 255) || !command.sourceId)) ||
				(command.offset !== undefined && (!count(command.offset, 1048576) || command.partIndex === undefined))
			)
				throw new Error("Invalid assistant range");
			break;
		case "resource.search":
			shape(command, ["op", "reference", "query"], ["limit", "cursor"]);
			decodeConversationReference(command.reference);
			if (
				!phrase(command.query) ||
				(command.cursor !== undefined && !text(command.cursor, 128)) ||
				(command.limit !== undefined && (!count(command.limit, 32) || command.limit === 0))
			)
				throw new Error("Invalid history search");
			break;
		case "resource.window":
			shape(command, ["op", "reference"], ["anchor", "limit", "direction", "version"]);
			decodeConversationReference(command.reference);
			if (
				(command.anchor !== undefined && !historyId(command.anchor)) ||
				(command.direction !== undefined &&
					(!command.anchor || !member(command.direction, ["older", "newer", "around"]))) ||
				(command.version !== undefined && !text(command.version, 128)) ||
				(command.limit !== undefined && (!count(command.limit, 64) || command.limit === 0))
			)
				throw new Error("Invalid history window");
			break;
		case "resource.history": {
			shape(command, ["op", "reference"], ["options"]);
			decodeConversationReference(command.reference);
			if (command.options !== undefined) {
				const options = command.options;
				shape(options, [], ["limit", "beforeEntryId", "maxBytes"]);
				if (
					(options.limit !== undefined && (!count(options.limit, 256) || options.limit < 1)) ||
					(options.beforeEntryId !== undefined && !identity(options.beforeEntryId)) ||
					(options.maxBytes !== undefined && (!count(options.maxBytes, 262144) || options.maxBytes < 16384))
				)
					throw new Error("Invalid bounded history query");
			}
			break;
		}
		case "resource.content": {
			shape(command, ["op", "reference", "content", "range"]);
			decodeConversationReference(command.reference);
			shape(command.range, ["offset", "length"]);
			if (
				!isPocketContentReference(command.content) ||
				!count(command.range.offset) ||
				!count(command.range.length, 65536) ||
				command.range.length < 1
			)
				throw new Error("Invalid history content range");
			break;
		}
		case "model-connections.validate":
		case "model-connections.write":
			shape(command, ["op", "change"]);
			decodeModelConfigurationChange(command.change);
			break;
		case "model-connections.lookup":
			shape(command, ["op", "original"]);
			decodeModelConfigurationOriginal(command.original);
			break;
		case "model-defaults.write":
			shape(command, ["op", "change"]);
			decodeModelDefaultsChange(command.change);
			break;
		case "model-defaults.lookup":
			shape(command, ["op", "original"]);
			decodeModelDefaultsChange(command.original);
			break;
		case "model-reference.read":
			shape(command, ["op", "query"]);
			checkModelReferenceQuery(command.query);
			break;
		case "model-catalog.read": {
			shape(command, ["op", "query"]);
			const query = command.query;
			shape(query, [], ["type", "provider", "query", "offset", "limit", "revision"]);
			if (
				(query.type !== undefined && !member(query.type, ["chat", "image", "classifier"])) ||
				(query.provider !== undefined && !text(query.provider)) ||
				(query.query !== undefined && (typeof query.query !== "string" || query.query.length > 256)) ||
				(query.offset !== undefined && !count(query.offset)) ||
				(query.limit !== undefined && (!count(query.limit, 100) || query.limit === 0)) ||
				(query.revision !== undefined && !text(query.revision))
			)
				throw new Error("Invalid bounded model catalog query");
			break;
		}
		case "provider-models.list":
			shape(command, ["op", "provider"]);
			if (!text(command.provider)) throw Error("Invalid provider ID");
			break;
		case "model-catalog.refresh":
			shape(command, ["op", "allowNetwork"], ["provider"]);
			if (
				typeof command.allowNetwork !== "boolean" ||
				(command.provider !== undefined && !text(command.provider))
			)
				throw new Error("Invalid catalog refresh");
			break;
		default:
			throw new Error("Unsupported WebUI service operation");
	}
	if (new TextEncoder().encode(JSON.stringify(command)).byteLength > WEBUI_SERVICE_MAX_BYTES)
		throw new Error("WebUI service capacity exceeded");
	// SAFETY: Every closed command variant, nested payload and overall byte bound were checked.
	return frozen(structuredClone(command)) as unknown as WebUiCommand;
}
export function decodeWebUiRequest(value: unknown): WebUiRequest {
	shape(value, ["api", "requestId", "binding", "command"]);
	if (value.api !== WEBUI_SERVICE_API || !identity(value.requestId))
		throw new Error("Invalid WebUI service version/request");
	shape(value.binding, ["personId", "serverId"]);
	if (!identity(value.binding.personId) || !identity(value.binding.serverId))
		throw new Error("Invalid expected service identity");
	decodeWebUiCommand(value.command);
	if (new TextEncoder().encode(JSON.stringify(value)).byteLength > WEBUI_SERVICE_MAX_BYTES)
		throw new Error("WebUI service capacity exceeded");
	// SAFETY: The closed envelope, expected identities, complete command and byte bound were checked.
	return frozen(structuredClone(value)) as unknown as WebUiRequest;
}
export function decodeConversationHistory(history: unknown): ConversationHistory {
	if (!isRecord(history)) throw new Error("Invalid resource history");
	if (history.status === "loaded") {
		shape(history, ["status", "snapshot"]);
		if (!isPocketSnapshot(history.snapshot)) throw new Error("Invalid loaded history");
	} else {
		shape(history, ["status", "page"]);
		if (history.status !== "unloaded") throw new Error("Invalid history mode");
		const page = history.page;
		shape(
			page,
			["reference", "sequence", "entries", "entriesTruncated", "saved", "usage"],
			["olderBeforeId"],
		);
		const reference = decodeConversationReference(page.reference);
		if (
			typeof page.sequence !== "string" ||
			!/^(0|[1-9][0-9]{0,18})$/.test(page.sequence) ||
			!isPocketEntries(page.entries, reference.conversationId) ||
			typeof page.entriesTruncated !== "boolean" ||
			(page.olderBeforeId !== undefined && (!page.entriesTruncated || !identity(page.olderBeforeId))) ||
			!isPocketActivity(page.saved) ||
			!isPocketUsage(page.usage)
		)
			throw new Error("Invalid saved history");
	}
	// SAFETY: Both closed variants, original identity, bounded transcript, activity and usage were checked.
	return frozen(structuredClone(history)) as unknown as ConversationHistory;
}
export function decodeWebUiResult(value: unknown): WebUiResult {
	if (!isRecord(value)) throw new Error("Invalid WebUI result");
	switch (value.kind) {
		case "notification-operation":
			decodeNotificationOperation(value);
			break;
		case "notebook-page":
		case "notebook-note":
		case "notebook-receipt":
		case "notebook-operation":
			checkNotebookResult(value);
			break;
		case "collaboration":
			shape(value, ["kind", "view"]);
			decodeCollaborationView(value.view);
			break;
		case "collaboration-receipt":
			shape(value, ["kind", "receipt"]);
			decodeCollaborationReceipt(value.receipt);
			break;
		case "collaboration-operation": {
			shape(value, ["kind", "actorId", "original", "receipt"]);
			if (!identity(value.actorId)) throw new Error("Invalid collaboration actor");
			const original = decodeCollaborationRequest(value.original);
			if (value.receipt !== null) {
				const receipt = decodeCollaborationReceipt(value.receipt);
				if (
					receipt.actorId !== value.actorId ||
					collaborationIntent(receipt.original) !== collaborationIntent(original)
				)
					throw new Error("Wrong original collaboration receipt");
			}
			break;
		}
		case "conversation-configuration":
			shape(value, ["kind", "view"]);
			decodeConversationConfigurationView(value.view);
			break;
		case "conversation-configuration-receipt":
			shape(value, ["kind", "receipt"]);
			decodeConversationConfigurationReceipt(value.receipt);
			break;
		case "conversation-configuration-operation":
			shape(value, ["kind", "actorId", "original", "receipt"]);
			if (!identity(value.actorId)) throw new Error("Invalid configuration actor");
			decodeConversationConfigurationRequest(value.original);
			if (value.receipt !== null) decodeConversationConfigurationReceipt(value.receipt);
			break;
		case "conversation-profile":
			shape(value, ["kind", "view"]);
			checkConversationProfileView(value.view);
			break;
		case "conversation-profile-receipt":
			shape(value, ["kind", "receipt"]);
			checkProfileReceipt(value.receipt);
			break;
		case "conversation-profile-operation":
			shape(value, ["kind", "actorId", "original", "receipt"]);
			if (!identity(value.actorId)) throw new Error("Invalid Profile actor");
			decodeProfileChange(value.original);
			if (value.receipt !== null) checkProfileReceipt(value.receipt);
			break;
		case "agent-presets":
			shape(value, ["kind", "catalog"]);
			checkPresetCatalog(value.catalog);
			break;
		case "agent-presets-receipt":
		case "agent-presets-operation":
			shape(
				value,
				value.kind === "agent-presets-receipt"
					? ["kind", "actorId", "original"]
					: ["kind", "actorId", "original", "committed"],
			);
			if (
				!identity(value.actorId) ||
				(value.kind === "agent-presets-operation" && typeof value.committed !== "boolean")
			)
				throw new Error("Invalid Preset operation");
			decodePresetChange(value.original);
			break;
		case "people-settings":
			shape(value, ["kind", "settings"]);
			decodePeopleSettings(value.settings);
			break;
		case "people-receipt":
			shape(value, ["kind", "receipt"]);
			decodePeopleReceipt(value.receipt);
			break;
		case "people-operation":
			shape(value, ["kind", "actorId", "requestId", "receipt"]);
			if (!identity(value.actorId) || !identity(value.requestId))
				throw new Error("Invalid people operation binding");
			if (value.receipt !== null) {
				const receipt = decodePeopleReceipt(value.receipt);
				if (receipt.actorId !== value.actorId || receipt.requestId !== value.requestId)
					throw new Error("Wrong people operation binding");
			}
			break;
		case "people-invitation":
			shape(value, ["kind", "issuerId", "requestId", "invite"]);
			if (
				!identity(value.issuerId) ||
				!identity(value.requestId) ||
				(value.invite !== null && !isPocketInvite(value.invite))
			)
				throw new Error("Invalid original invitation result");
			break;
		case "session-budget":
			shape(value, ["kind", "sessionId", "policy"]);
			if (!identity(value.sessionId)) throw new Error("Invalid budget Session identity");
			decodeSessionBudgetSnapshot(value.policy);
			break;
		case "session-budget-history":
			shape(value, ["kind", "sessionId", "page"]);
			if (!identity(value.sessionId)) throw new Error("Invalid budget Session identity");
			decodeSessionBudgetPage(value.page);
			break;
		case "session-budget-receipt":
		case "session-budget-operation":
			shape(value, ["kind", "sessionId", "receipt"]);
			if (!identity(value.sessionId)) throw new Error("Invalid budget Session identity");
			if (value.kind === "session-budget-receipt" || value.receipt !== null)
				decodeSessionBudgetReceipt(value.receipt);
			break;
		case "generation-retry-settings":
		case "generation-retry":
		case "generation-retry-receipt":
			checkGenerationRetryResult(value);
			break;
		case "primary-work":
			checkPrimaryWorkResult(value);
			break;
		case "input-history": {
			shape(value, ["kind", "target", "page"]);
			decodeTarget(value.target);
			const page = value.page;
			shape(page, ["items"], ["nextCursor"]);
			if (
				!Array.isArray(page.items) ||
				page.items.length > 16 ||
				(page.nextCursor !== undefined && (!identity(page.nextCursor) || !page.items.length))
			)
				throw new Error("Invalid bounded input history");
			for (const item of page.items) {
				shape(item, ["receipt", "mode", "preview", "truncated"]);
				if (
					!isPocketInputReceipt(item.receipt) ||
					!member(item.mode, ["prompt", "steer", "followUp"]) ||
					typeof item.preview !== "string" ||
					item.preview.length > 1024 ||
					typeof item.truncated !== "boolean"
				)
					throw new Error("Invalid input observation");
			}
			break;
		}
		case "input-operation": {
			shape(value, ["kind", "target", "requestId", "receipt"]);
			decodeTarget(value.target);
			if (!identity(value.requestId) || (value.receipt !== null && !isPocketInputReceipt(value.receipt)))
				throw new Error("Invalid input lookup receipt");
			break;
		}
		case "capabilities": {
			shape(value, ["kind", "capabilities"]);
			const caps = value.capabilities;
			shape(caps, ["services", "workbench", "extensions", "features"]);
			if (
				caps.services !== WEBUI_SERVICE_API ||
				!count(caps.workbench, 1000) ||
				caps.workbench < 1 ||
				!count(caps.extensions, 1000) ||
				caps.extensions < 1 ||
				!Array.isArray(caps.features) ||
				caps.features.length > 64 ||
				!caps.features.every((feature) => text(feature, 128)) ||
				new Set(caps.features).size !== caps.features.length
			)
				throw new Error("Unsupported service combination");
			break;
		}
		case "resource": {
			shape(value, ["kind", "resolution"]);
			const resolution = value.resolution;
			if (!isRecord(resolution)) throw new Error("Invalid resource resolution");
			const reference = decodeConversationReference(resolution.reference);
			if (resolution.status === "loaded") {
				shape(resolution, ["status", "reference", "target"]);
				const target = decodeTarget(resolution.target);
				if (target.sessionId !== reference.sessionId || target.conversationId !== reference.conversationId)
					throw new Error("Resource identity mismatch");
			} else if (resolution.status === "unloaded") {
				shape(resolution, ["status", "reference", "history"]);
				if (resolution.history !== "readable") throw new Error("Invalid stored resource");
			} else {
				shape(resolution, ["status", "reference", "history"], ["reason"]);
				if (
					!member(resolution.status, ["unavailable", "forbidden", "identity-mismatch"]) ||
					resolution.history !== "unsupported" ||
					(resolution.reason !== undefined &&
						(resolution.status !== "unavailable" ||
							!member(resolution.reason, ["unsupported", "invalid-source", "busy"])))
				)
					throw new Error("Invalid unavailable resource");
			}
			break;
		}
		case "resource-assistant-text": {
			const common = ["kind", "reference", "status"];
			decodeConversationReference(value.reference);
			if (value.status === "absent") {
				shape(value, common);
				break;
			}
			if (!text(value.sourceId, 128)) throw new Error("Missing text source");
			if (value.status === "stored") {
				shape(value, [...common, "sourceId", "entryId", "messageIndex"]);
				if (!historyId(value.entryId) || value.messageIndex !== 0) throw new Error("Invalid text entry");
				break;
			}
			shape(
				value,
				[...common, "sourceId", "partIndex", "text", "offset", "nextOffset", "more"],
				["nextPartIndex"],
			);
			if (
				value.status !== "live" ||
				!count(value.partIndex, 255) ||
				typeof value.text !== "string" ||
				value.text.length > 16384 ||
				/[\uD800-\uDFFF]/u.test(value.text) ||
				!count(value.offset, 1048576) ||
				!count(value.nextOffset, 1048576) ||
				value.nextOffset !== value.offset + value.text.length ||
				typeof value.more !== "boolean" ||
				(value.more && !value.text.length) ||
				(value.nextPartIndex !== undefined &&
					(!count(value.nextPartIndex, 255) || value.nextPartIndex <= value.partIndex))
			)
				throw new Error("Invalid assistant text");
			break;
		}
		case "resource-search": {
			shape(
				value,
				["kind", "reference", "query", "version", "hits", "scanned", "gaps", "coverage"],
				["next"],
			);
			decodeConversationReference(value.reference);
			if (
				!phrase(value.query) ||
				!text(value.version, 128) ||
				!Array.isArray(value.hits) ||
				value.hits.length > 32 ||
				!count(value.scanned, 128) ||
				!count(value.gaps, 128) ||
				!member(value.coverage, ["complete", "partial", "changed"]) ||
				(value.next !== undefined && (!text(value.next, 128) || value.coverage !== "partial")) ||
				(value.coverage === "complete" && value.gaps !== 0) ||
				(value.coverage === "changed" && (value.scanned || value.gaps || value.hits.length))
			)
				throw new Error("Invalid search coverage");
			for (const hit of value.hits) decodeSearchHit(hit, value.query);
			break;
		}
		case "resource-window": {
			shape(value, ["kind", "reference", "version", "entries", "times", "older", "newer", "gaps", "status"]);
			const ref = decodeConversationReference(value.reference);
			if (
				!text(value.version, 128) ||
				!member(value.status, ["ok", "missing", "changed"]) ||
				!isPocketEntries(value.entries, ref.conversationId) ||
				value.entries.length > 64 ||
				!Array.isArray(value.times) ||
				value.entries.length !== value.times.length ||
				!value.times.every((t) => t === null || count(t)) ||
				!count(value.gaps, value.entries.length) ||
				typeof value.older !== "boolean" ||
				typeof value.newer !== "boolean" ||
				(value.status !== "ok" && (value.entries.length || value.older || value.newer)) ||
				!value.entries.every(
					(e, i, all) => historyId(e.id) && (i === 0 || Number(e.id) > Number(all[i - 1]!.id)),
				)
			)
				throw new Error("Invalid history window");
			break;
		}
		case "resource-history":
			shape(value, ["kind", "history"]);
			decodeConversationHistory(value.history);
			break;
		case "resource-content":
			shape(value, ["kind", "reference", "chunk"]);
			decodeConversationReference(value.reference);
			if (!isPocketContentChunk(value.chunk)) throw new Error("Invalid resource content");
			break;
		case "model-configuration": {
			shape(value, ["kind", "configuration"]);
			const config = value.configuration;
			shape(config, ["version", "source", "document", "protectedPaths", "load"], ["credentials"]);
			if (Object.hasOwn(config, "credentials")) credentialStatus(config.credentials);
			if (
				!text(config.version) ||
				config.source !== "models.json" ||
				!isRecord(config.document) ||
				!Array.isArray(config.protectedPaths) ||
				config.protectedPaths.length > 8192 ||
				!member(config.load, ["ready", "unavailable"])
			)
				throw new Error("Invalid configuration view");
			decodeJson(config.document);
			publicConfiguration([], config.document);
			for (const path of config.protectedPaths) configurationPath(path);
			break;
		}
		case "model-validation":
			shape(value, ["kind", "valid", "validator"], ["lookupProof"]);
			if (Object.hasOwn(value, "lookupProof") && (!value.valid || !proof(value.lookupProof)))
				throw new Error("Invalid credential validation");
			if (typeof value.valid !== "boolean" || value.validator !== "pi-coding-agent-model-runtime")
				throw new Error("Invalid configuration validation");
			break;
		case "model-reload":
			shape(value, ["kind", "load"]);
			if (!member(value.load, ["ready", "unavailable"])) throw new Error("Invalid reload status");
			break;
		case "model-configuration-receipt":
		case "model-configuration-operation":
			shape(value, ["kind", "receipt"]);
			if (value.kind !== "model-configuration-operation" || value.receipt !== null)
				decodeModelConfigurationReceipt(value.receipt);
			break;
		case "model-defaults":
			shape(value, ["kind", "defaults"]);
			decodeModelDefaults(value.defaults);
			break;
		case "model-defaults-receipt":
		case "model-defaults-operation":
			shape(value, ["kind", "receipt"]);
			if (value.kind !== "model-defaults-operation" || value.receipt !== null)
				decodeModelDefaultsReceipt(value.receipt);
			break;
		case "provider-models":
			shape(value, ["kind", "provider", "ids"]);
			if (
				!text(value.provider) ||
				!Array.isArray(value.ids) ||
				value.ids.length > 2048 ||
				!value.ids.every((id) => text(id)) ||
				new Set(value.ids).size !== value.ids.length
			)
				throw Error("Invalid provider model list");
			break;
		case "model-catalog-refresh":
			shape(value, ["kind", "status"]);
			if (!member(value.status, ["ready", "unavailable"])) throw new Error("Invalid catalog refresh status");
			break;
		case "model-reference":
			shape(value, ["kind", "page"]);
			checkModelReferencePage(value.page);
			break;
		case "model-catalog": {
			shape(value, ["kind", "page"]);
			const page = value.page;
			shape(page, ["revision", "status", "models", "total", "nextOffset"]);
			if (
				!member(page.status, ["ready", "unavailable"]) ||
				!text(page.revision) ||
				!Array.isArray(page.models) ||
				page.models.length > 100 ||
				!count(page.total) ||
				(page.nextOffset !== null && (!count(page.nextOffset) || page.nextOffset >= page.total))
			)
				throw new Error("Invalid model catalog page");
			for (const item of page.models) {
				shape(item, [
					"provider",
					"id",
					"name",
					"type",
					"api",
					"input",
					"thinkingLevels",
					"authentication",
					"parameters",
				]);
				model({ provider: item.provider, id: item.id });
				if (
					!member(item.authentication, ["configured", "unconfigured", "unknown"]) ||
					!text(item.name, 512) ||
					!member(item.type, ["chat", "image", "classifier"]) ||
					!text(item.api) ||
					!Array.isArray(item.input) ||
					item.input.length > 16 ||
					!item.input.every((input) => text(input, 64)) ||
					!Array.isArray(item.thinkingLevels) ||
					item.thinkingLevels.length > 7 ||
					!item.thinkingLevels.every((level) => member(level, thinking)) ||
					!isRecord(item.parameters)
				)
					throw new Error("Invalid model catalog entry");
				decodeJson(item.parameters);
			}
			break;
		}
		default:
			throw new Error("Unsupported WebUI service result");
	}
	// SAFETY: Every closed result variant and its nested identity, bounded data and state fields were checked.
	return frozen(structuredClone(value)) as unknown as WebUiResult;
}
export function decodeWebUiResponse(value: unknown, requestId: string): WebUiResponse {
	if (!isRecord(value)) throw new Error("Invalid WebUI service response");
	if ("error" in value) {
		shape(value, ["api", "requestId", "serverId", "error"]);
		const error = value.error;
		shape(error, ["code", "outcome", "message"]);
		if (
			!member(error.code, [
				"INVALID_REQUEST",
				"VERSION_MISMATCH",
				"UNAUTHORIZED",
				"FORBIDDEN",
				"CONFLICT",
				"CAPACITY",
				"UNKNOWN",
				"UNSUPPORTED",
			]) ||
			!member(error.outcome, ["denied", "unknown"]) ||
			!text(error.message)
		)
			throw new Error("Invalid service failure");
	} else {
		shape(value, ["api", "requestId", "serverId", "result"]);
		decodeWebUiResult(value.result);
	}
	if (value.api !== WEBUI_SERVICE_API || value.requestId !== requestId || !identity(value.serverId))
		throw new Error("Uncorrelated WebUI service response");
	if (new TextEncoder().encode(JSON.stringify(value)).byteLength > WEBUI_SERVICE_MAX_BYTES)
		throw new Error("WebUI service capacity exceeded");
	// SAFETY: The complete closed result/failure, version, server/request correlation and byte bound were checked.
	return frozen(structuredClone(value)) as unknown as WebUiResponse;
}
