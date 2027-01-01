import type { Models, ModelThinkingLevel, Model, Api } from "@earendil-works/pi-ai";

export type Hook = "real_context.write" | "context_artifacts.write";
export type Grant = Hook | "input.submit" | "branch.control" | "model.infer";
export interface StorageMaintenanceWork {
	readonly pendingTasks: number;
	readonly queuedInputs: number;
	readonly pendingRecords: number;
	readonly fingerprint: string;
	readonly sample: readonly {
		readonly kind: "task" | "input" | "record";
		readonly id: string;
		readonly conversationId: string;
		readonly state: string;
		readonly definition?: string;
	}[];
	readonly sampleTruncated: boolean;
}
/** Trusted offline access. Does not construct a Harness, scheduler, model or tool. */
export interface StorageMaintenanceOptions {
	/** Test the candidate writer on a temporary consistent copy. Commit is disabled, backup preserves the original. */
	readonly inspection?: "isolated-snapshot";
	/** Reject an in-place writer if opening it would upgrade the source schema. */
	readonly preserveSchema?: boolean;
	readonly storageDir: string;
	readonly expectedSessionId?: string;
	readonly stores: readonly RuntimeStoreOptions[];
}
export interface StorageMaintenance {
	readonly identity: {
		readonly sessionId: string;
		readonly storageDir: string;
		readonly cwd?: string;
		readonly kind: "runtime" | "compresser";
	};
	snapshot(namespace: string): Promise<RuntimeStoreSnapshot>;
	work(): Promise<StorageMaintenanceWork>;
	commit(
		changes: readonly {
			readonly namespace: string;
			readonly expectedVersion: number;
			readonly data: JsonObject;
		}[],
	): Promise<void>;
	backup(destination: string): Promise<{ readonly sessionId: string; readonly file: string }>;
	close(): Promise<void>;
}
export interface WriterRecoveryOptions {
	readonly storageDir: string;
	readonly expectedClaim: { readonly pid: number; readonly nonce: string };
}
export interface WriterRecoveryReceipt {
	readonly status: "released";
	readonly storageFile: string;
	readonly pid: number;
	readonly nonce: string;
}
export interface CodemodeOptions {
	readonly enabled: boolean;
	readonly inlineBudget?: number;
}
export interface FacetAdmissionOptions {
	readonly facetId: string;
	readonly admitted: boolean;
}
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
export interface RuntimeProfileChange {
	readonly profile: string;
	readonly kind: "added" | "changed" | "removed";
	readonly previous: string | null;
	readonly next: string | null;
	readonly inUse: boolean;
	/** True when upgrading a legacy single-hash managed database whose prior structured fields are unprovable. */
	readonly legacyUnprovable?: boolean;
}
export interface BlockedConversationModelRebind {
	/** The saved binding could not be opened; no model is represented by an empty currentModel. */
	readonly reason: "model" | "directory" | "unverified";
	readonly key: string;
	readonly conversationId: string;
	readonly profile: string;
	readonly currentModel: string;
}
export interface RuntimeProfileMigrationOptions {
	readonly storageDir: string;
	readonly expectedSessionId: string;
	readonly runtime: RuntimeOptions;
	/** Omit for read-only zero-write preview. When set, must match the computed plan digest. */
	readonly confirmDigest?: string;
	/** Permit migration while pending tasks, queued inputs, or record work remain (default false). */
	readonly allowPendingWork?: boolean;
}
export interface RuntimeProfileMigrationResult {
	/** Activation decision independent of whether a stored declaration differs. */
	readonly reopen: "compatible" | "approval-required" | "blocked";
	/** Trusted offline comparison. Legacy hashes do not prove the previous structured approval. */
	readonly currentApproval: import("./internal/approval-descriptor.ts").ProfileApprovalDescriptor | null;
	readonly targetApproval: import("./internal/approval-descriptor.ts").ProfileApprovalDescriptor;
	readonly status: "unchanged" | "preview" | "migrated";
	readonly sessionId: string;
	readonly storageDir: string;
	readonly digest: string;
	readonly current: Readonly<Record<string, string>>;
	readonly target: Readonly<Record<string, string>>;
	readonly changes: readonly RuntimeProfileChange[];
	readonly legacyUnprovable: boolean;
	readonly blockedConversations: readonly BlockedConversationModelRebind[];
	readonly pendingTasks: number;
	readonly queuedInputs: number;
	readonly pendingRecords: number;
}
export type InputMode = "prompt" | "steer" | "followUp";
export type ReceiptState =
	| "reserved"
	| "queued"
	| "consumed"
	| "committed"
	| "handled"
	| "released"
	| "unknown";
export type Capability = object;
export interface Receipt {
	readonly id: string;
	readonly key: string;
	readonly principal: string;
	readonly sessionId: string;
	readonly branchId: string;
	readonly attempt: number;
	readonly state: ReceiptState;
	readonly entryId?: string;
	readonly reason?: string;
	/** Generation outcome is independent of whether this input was persisted. */
	readonly generation?: { readonly status: "blocked" | "failed"; readonly reason: string };
}
export interface View {
	/** Storage/provenance identity; sessionId keeps its legacy meaning. */
	readonly durableSessionId?: string;
	readonly conversationId?: string;
	/** Native pi.provider identity, independent for each Conversation/fork. */
	readonly providerSessionId?: string;
	readonly phase: "ready" | "transitioning" | "failed" | "disposed";
	readonly busy: boolean;
	readonly sessionId: string;
	readonly sessionFile: string;
	readonly branchId: string;
	readonly epoch: number;
	readonly generation: number;
	readonly leafId: string | null;
	/** False for a cold metadata view: entries/context are not a complete execution frame and leafId is unknown. */
	readonly historyLoaded?: boolean;
	readonly entries: readonly { id: string; type: string; role?: string; text?: string }[];
	readonly context: readonly { role: string; text: string }[];
	readonly autoCompaction: boolean;
	readonly lastError?: string;
	readonly effects: "not-assessed" | "unknown";
}
export type Proposal =
	| { type: "cut"; summary: string; firstKeptEntryId: string | null; tokensBefore: number }
	| { type: "edit"; targetId: string; text: string | null };
export type Decision =
	| { readonly status: "committed"; readonly entryId: string }
	| { readonly status: "denied"; readonly reason: string }
	| { readonly status: "unknown"; readonly reason: string };
export type Policy = (
	request: Readonly<{ principal: string; proposal: Proposal }>,
) => boolean | Promise<boolean>;
export interface Client {
	view(): View;
	capture(): Capability;
	activateStrategy(spec: { id: string; hooks: readonly Hook[] }): void;
	deactivateStrategy(id: string): void;
	bindStrategy(id: string): StrategyBinding;
	setPolicy(policy: Policy): void;
	commit(at: Capability, proposal: Proposal): Promise<Decision>;
	submit(input: { key: string; text: string; mode?: InputMode; at?: Capability }): Promise<Receipt>;
	receipt(id: string): Receipt | undefined;
	/** Requests withdrawal; returns unknown until Durable confirms no placement. Observe receipts for release. */
	cancelQueued(): readonly Receipt[];
	branch(at: Capability, entryId: string): void;
}
export type HostEvent =
	| { readonly type: "receipt"; readonly receipt: Receipt }
	| { readonly type: "state"; readonly phase: View["phase"] };
export interface Host {
	connect(id: string, grants: readonly Grant[]): Client;
	view(): View;
	subscribe(listener: (event: HostEvent) => void): () => void;
	waitForIdle(): Promise<View>;
	reload(): Promise<void>;
	newSession(): Promise<void>;
	dispose(): Promise<void>;
}
export type JsonValue = null | boolean | number | string | readonly JsonValue[] | JsonObject;
export interface JsonObject {
	readonly [key: string]: JsonValue | undefined;
}
/** Identity-only capabilities. Copies, serialization and persisted tokens carry no authority. */
export type FrameBasis = object;
export type JobScope = object;
export type ToolInvocationScope = object;
export type ArtifactScope = FrameBasis | JobScope;
export interface MessageDTO extends JsonObject {
	readonly role: string;
}
export interface RawEntryDTO {
	readonly id: string;
	readonly parentId: string | null;
	readonly type: string;
	readonly raw: JsonObject;
}
export interface ProjectedEntryDTO {
	readonly sourceEntryId: string;
	readonly messages: readonly MessageDTO[];
	readonly boundary: "system" | "host-summary" | null;
	/** Only an unedited mid-conversation pi.system may be crossed by a replacement. */
	readonly systemDelta?: boolean;
	readonly excluded: boolean;
	/** SHA-256 of exact source, effective messages and relevant edit identities. Not a capability. */
	readonly fingerprint: string;
}
export interface ModelDTO {
	readonly key: string;
	readonly provider?: string;
	readonly input?: readonly ("text" | "image")[];
	readonly cost?: Readonly<Model<Api>["cost"]>;
	readonly model: string;
	readonly name: string;
	readonly reasoning: boolean;
	readonly thinkingLevels?: readonly ModelThinkingLevel[];
	readonly contextWindow: number;
	readonly maxOutputTokens: number;
	readonly available: boolean;
}
export interface UsageDTO {
	readonly input: number;
	readonly output: number;
	readonly cacheRead: number;
	readonly cacheWrite: number;
	readonly totalTokens: number;
	/** null when bootstrap has not supplied authoritative pricing. */
	readonly cost: number | null;
}
export interface ArtifactSnapshot {
	readonly version: number;
	readonly records: readonly JsonValue[];
}
export interface ContextSlot {
	readonly sourceId: string;
	readonly placement: "durable-prefix" | "ephemeral-tail";
	readonly refresh: "per-request" | "explicit";
	readonly utf16Length: number;
	readonly fingerprint: string;
}
export interface ContextRefreshOptions {
	readonly check: () => void;
	readonly scope?: ToolInvocationScope;
	readonly sourceIds?: readonly string[];
	readonly eager?: boolean;
	readonly signal?: AbortSignal;
}
export type ContextRefreshResult =
	| {
			readonly status: "refreshed";
			readonly sourceIds: readonly string[];
			readonly slots: readonly ContextSlot[];
	  }
	| { readonly status: "failed"; readonly reason: "unavailable" };

export interface ContextFrame {
	/** Mounted request contributions. Absent outside request projection. */
	readonly contextSlots?: readonly ContextSlot[];
	readonly durableSessionId?: string;
	readonly conversationId?: string;
	readonly providerSessionId?: string;
	readonly basis: FrameBasis;
	readonly strategyId: string;
	readonly leaseId: string;
	readonly sessionId: string;
	readonly cwd: string;
	readonly leafId: string | null;
	readonly generation: number;
	readonly navigationId: string;
	readonly requestId: string | null;
	readonly entries: readonly RawEntryDTO[];
	readonly activeEntryIds: readonly string[];
	readonly projection: readonly ProjectedEntryDTO[];
	readonly model: ModelDTO;
	readonly usage: UsageDTO;
	readonly artifacts: ArtifactSnapshot;
}
export interface EntryMessagePatch {
	readonly sourceEntryId: string;
	readonly messageIndex: number;
	/** Only content changes. Native tool call IDs/names/arguments and non-text payloads stay exact. */
	readonly content: string | readonly JsonObject[];
}
export interface BashExecutionRenderPatch {
	/** Request-only display of an already-recorded execution, never an execution request. */
	readonly kind: "bashExecution";
	readonly sourceEntryId: string;
	readonly messageIndex: number;
	/** Exactly the fields consumed by Pi's public bashExecutionToText conversion. */
	readonly command: string;
	readonly output: string;
	readonly cancelled: boolean;
	readonly truncated: boolean;
	readonly fullOutputPath: string | null;
	readonly exitCode: number | null;
}
export interface SummaryRangeReplacement {
	readonly sourceEntryIds: readonly string[];
	/** null omits the complete checked range without emitting a replacement message. */
	readonly summary: string | null;
	/** Include when this summary was produced by a source-authorized job. Checked on every application. */
	readonly jobScope?: JobScope;
}
export interface PrimaryCapacity {
	readonly hardInputTokens?: number;
	readonly encoding?: "o200k_base" | "cl100k_base";
}
export interface PrimaryRoute {
	readonly provider: string;
	readonly model: string;
	readonly api: string;
	readonly baseUrl: string;
}
export interface ProjectionPreview {
	readonly requestId: string;
	readonly workId: string;
	readonly protectedEntryIds: readonly string[];
	readonly managed: boolean;
	readonly api: string;
	readonly hardInputTokens: number | null;
	readonly inputTokens: number | null;
	readonly lowerBound: number | null;
	readonly outputTokens: number | null;
	readonly trusted: boolean;
	readonly protocolComplete: boolean;
	readonly fingerprint: string;
	readonly cutTarget: number | null;
}
export type ProjectionPreviewer = (plan: ProjectionPlan) => Promise<ProjectionPreview>;
export type ProjectionPlan =
	| { readonly status: "disabled"; readonly basis: FrameBasis }
	| { readonly status: "blocked"; readonly basis: FrameBasis; readonly reason: string }
	| {
			readonly status: "apply";
			readonly basis: FrameBasis;
			/** Same-request digest obtained from the host preview. */
			readonly fingerprint?: string;
			readonly projectionReason?: string;
			readonly adoption?: { readonly transactionId: string; readonly records: readonly JsonValue[] };
			readonly patches?: readonly EntryMessagePatch[];
			readonly renderPatches?: readonly BashExecutionRenderPatch[];
			readonly replacements?: readonly SummaryRangeReplacement[];
	  };
export type Projector = (
	frame: ContextFrame,
	signal?: AbortSignal,
	preview?: ProjectionPreviewer,
) => ProjectionPlan | Promise<ProjectionPlan>;
export type ArtifactReceipt =
	| {
			readonly status: "committed";
			readonly version: number;
			readonly transactionId: string;
			readonly journalPath: string;
	  }
	| { readonly status: "conflict"; readonly version: number }
	| {
			readonly status: "unknown";
			readonly reason: string;
			readonly transactionId?: string;
			readonly journalPath?: string;
	  };
export interface SourceWorkCheckpoint {
	readonly stage: "ready" | "finished";
	readonly state?: JsonValue;
	readonly retryAtMs?: number;
}
export interface StrategyArtifacts {
	read(scope: ArtifactScope): ArtifactSnapshot;
	/** Lookup a confirmed commit in this scope; absence does not authorize external replay. */
	receipt(
		scope: ArtifactScope,
		transactionId: string,
	): Extract<ArtifactReceipt, { status: "committed" }> | undefined;
	append(
		scope: ArtifactScope,
		batch: {
			readonly expectedVersion: number;
			readonly records: readonly JsonValue[];
			readonly transactionId?: string;
			readonly attemptIds?: readonly string[];
			readonly checkpoint?: SourceWorkCheckpoint;
		},
	): Promise<ArtifactReceipt>;
}
export interface SourceJobSpec {
	readonly planId: string;
	readonly targetEntryIds: readonly string[];
	readonly contextEntryIds?: readonly string[];
	readonly maxCalls: number;
	/** Immutable domain configuration/read-set description; conveys no execution authority. */
	readonly metadata?: JsonValue;
	/** Compression jobs require an exact post-write adoption receipt before their artifact intent is cleared. */
	readonly requireArtifactReceipt?: boolean;
}
/** Declarative result channel; no tool execution authority is supplied. */
export interface InferenceOutputTool {
	readonly name: string;
	readonly description: string;
	readonly parameters: JsonObject;
}
export interface InferenceToolCall {
	readonly id: string;
	readonly name: string;
	readonly arguments: JsonObject;
}
export interface InferenceRequest {
	readonly modelKey: string;
	readonly systemPrompt?: string;
	readonly prompt: string;
	/** 0 means no extra caller cap; finite host and model limits still apply. */
	readonly maxOutputTokens?: number;
	readonly thinkingLevel?: "off" | "minimal" | "low" | "medium" | "high" | "xhigh" | "max";
	/** A completed response must contain exactly one matching, schema-valid call. */
	readonly outputTool?: InferenceOutputTool;
}
export interface CompresserReceipt {
	readonly sessionId: string;
	readonly conversationId: string;
	readonly attemptIds: readonly string[];
	/** Whether every attempt has authoritative usage; partial totals are not complete spend. */
	readonly usageStatus: "known" | "unknown";
	/** Sum of provider-reported usage only; unknown portions are never invented. */
	readonly reportedUsage: UsageDTO;
}
export interface InferenceResult {
	readonly status: "completed" | "failed" | "quarantined";
	readonly attemptId: string;
	readonly modelKey: string;
	readonly text?: string;
	readonly toolCall?: InferenceToolCall;
	/** Logical native Conversation receipt; the ordinary usage/attemptId still describe the final request. */
	readonly compresser?: CompresserReceipt;
	readonly reason?: string;
	readonly usageStatus: "known" | "unknown";
	readonly usage?: UsageDTO;
}
export interface InferenceAudit extends InferenceResult {
	readonly jobId: string;
	readonly planId: string;
	readonly maxOutputTokens: number;
}
export interface CompresserSessionOptions {
	readonly storageDir: string;
	readonly toolCallingTolerance: number;
	readonly unresolvedErrorTolerance: number;
}
export interface CompresserSnapshot {
	readonly sessionId: string;
	readonly status: "open" | "sealed";
	readonly toolCallingTolerance: number;
	readonly unresolvedErrorTolerance: number;
	/** Only a genuine shared-container fault; model-error accounting belongs to each Conversation. */
	readonly lastError: null | {
		readonly reason: string;
		readonly incidentId: string;
		readonly conversationId: string;
		readonly jobId: string;
	};
	readonly conversations: readonly {
		readonly conversationId: string;
		readonly jobId: string;
		readonly planId: string;
		readonly sourceSessionId: string;
		readonly sourceConversationId: string;
		readonly status: "running" | "completed" | "failed" | "quarantined";
		readonly sealed: boolean;
		readonly toolErrors: number;
		readonly unresolvedErrors: number;
		readonly lastError: CompresserSnapshot["lastError"];
	}[];
}
/** Bootstrap-only lifecycle facade. Native mutable objects never leave the adapter. */
export interface CompresserSession {
	snapshot(): Promise<CompresserSnapshot>;
	close(): Promise<void>;
}
/** Source/artifact validation only; receives a detached frozen DTO, never tool execution authority. */
export type InferenceCallValidator = (call: InferenceToolCall) => string | undefined;
export interface SourceWorkSnapshot {
	readonly address: string;
	readonly jobId: string;
	readonly planId: string;
	readonly stage: "planned" | "ready" | "reserved" | "resultStored" | "quarantined";
	readonly checkpoint: JsonValue | null;
	readonly retryAtMs: number | null;
	readonly sourceEntryIds: readonly string[];
	readonly targetEntryIds: readonly string[];
	readonly metadata: JsonValue;
	readonly attemptIds: readonly string[];
	readonly budget: { readonly reserved: number; readonly maxCalls: number };
	readonly hasSealedResult: boolean;
}
export interface SourceJob {
	readonly id: string;
	readonly scope: JobScope;
	readonly signal: AbortSignal;
	/** Confirm the fixed plan before external work begins. */
	prepare(): Promise<void>;
	check(): void;
	infer(request: InferenceRequest): Promise<InferenceResult>;
	converse(request: InferenceRequest, validateCall?: InferenceCallValidator): Promise<InferenceResult>;
	cancel(reason?: string): void;
}
export interface StrategyLifecycleEvent {
	readonly phase: View["phase"];
	readonly reason: "reload" | "newSession" | "navigation" | "deactivated" | "disposed" | "failed";
	readonly generation: number;
	readonly sessionId: string;
}
export interface StrategyBinding {
	readonly id: string;
	readFrame(invocation?: ToolInvocationScope): ContextFrame;
	installProjector(projector: Projector): () => void;
	readonly artifacts: StrategyArtifacts;
	models(): readonly ModelDTO[];
	createJob(basis: FrameBasis, spec: SourceJobSpec): SourceJob;
	pendingWork(): readonly SourceWorkSnapshot[];
	/** Reauthorize one persisted job; unknown effects never authorize another model request. */
	restoreJob(jobId: string): Promise<SourceJob>;
	/** Local recovery data only; its basis cannot create new jobs or project provider requests. */
	readWorkFrame(scope: JobScope): ContextFrame;
	audit(): readonly InferenceAudit[];
	subscribe(listener: (event: StrategyLifecycleEvent) => void): () => void;
}
/** Bootstrap-only definitions. Never supplied to a strategy. This slice supports OpenAI completions. */
export interface InferenceModelDefinition {
	readonly key: string;
	readonly model: string;
	readonly name?: string;
	readonly endpoint: string;
	readonly apiKey: string;
	readonly headers?: Readonly<Record<string, string>>;
	readonly reasoning?: boolean;
	readonly contextWindow: number;
	readonly maxTokens: number;
}
export interface InferencePolicy {
	readonly strategyId: string;
	/** null accepts configured models; an array is an explicit administrator restriction. */
	readonly modelKeys: readonly string[] | null;
	/** Durable lifetime limit per strategy+Session; zero leaves this dimension unlimited. */
	readonly maxCalls: number;
	readonly maxJobCalls: number;
	readonly maxOutputTokens: number;
	readonly timeoutMs: number;
}
/** Each ceiling is a non-negative safe integer; zero leaves that Session dimension unlimited. */
export interface RuntimeLimits {
	readonly maxConversations: number;
	/** Conservative, durable reservations; cancelled/unknown attempts are not refunded. */
	readonly maxPrimaryAttempts: number;
	readonly maxAuxiliaryAttempts: number;
}
export interface RuntimeBudgetSnapshot {
	readonly version: number;
	readonly limits: RuntimeLimits;
	readonly budget: { readonly primaryAttempts: number; readonly auxiliaryAttempts: number };
	readonly conversationCount: number;
}
export interface RuntimeBudgetChange {
	readonly actorId: string;
	readonly requestId: string;
	readonly expectedVersion: number;
	readonly limits: RuntimeLimits;
	readonly reason: string;
}
export interface RuntimeBudgetReceipt {
	readonly version: number;
	readonly source: "bootstrap" | "management";
	readonly actorId: string;
	readonly requestId: string;
	readonly reason: string;
	readonly at: number;
	readonly before: RuntimeLimits;
	readonly after: RuntimeLimits;
	readonly budget: RuntimeBudgetSnapshot["budget"];
	readonly conversationCount: number;
	readonly addedProfiles: readonly string[];
}
export interface RuntimeBudgetQuery {
	readonly beforeVersion?: number;
	readonly limit?: number;
}
export interface RuntimeBudgetPage {
	readonly items: readonly RuntimeBudgetReceipt[];
	readonly nextBeforeVersion?: number;
}
export interface ConversationProfile {
	readonly id: string;
	readonly execution?: import("./execution-types.ts").ExecutionConfiguration;
	/** Bootstrap-approved project directory; inherits HostOptions.cwd when omitted. */
	readonly cwd?: string;
	/** Native provider/model key (or legacy provider model ID); inherits the default when omitted. */
	readonly model?: string;
	readonly thinkingLevel?: ModelThinkingLevel;
	readonly systemPrompt?: string;
	readonly codemode?: CodemodeOptions;
	readonly tools?: HostOptions["tools"];
}
export interface RuntimeContextValue {
	/** Current text only; null explicitly omits this contribution for the next request. */
	readonly text: string | null;
	/** Revalidate captured state at actual provider dispatch, including after asynchronous credential resolution. */
	check(): void;
}
export interface RuntimeContextSource {
	readonly id: string;
	readonly version: number;
	/** Explicit approved profile selection; no implicit activation by a WebUI facet. */
	readonly profiles: readonly string[];
	readonly placement?: "durable-prefix" | "ephemeral-tail";
	readonly refresh?: "per-request" | "explicit";
	render(
		/** Current approved native Conversation cwd, including later directory changes. */
		input: Readonly<{
			target: ConversationRef;
			cwd: string;
			signal: AbortSignal | undefined;
			skills?: readonly string[] | null;
		}>,
	): RuntimeContextValue | Promise<RuntimeContextValue>;
	/** Discover selectable, data-only Skill identities in the same scope as render. */
	skillIds?(cwd: string): Promise<readonly string[]>;
}
export interface ConversationExecutionProfile {
	readonly model: string;
	readonly thinkingLevel: ModelThinkingLevel | null;
	readonly cwd: string | null;
	readonly instructions: string;
	readonly plugins: readonly string[] | null;
	readonly skills: readonly string[] | null;
}
export interface ConversationProfileWrite {
	readonly values: ConversationExecutionProfile;
	/** Durable consumer metadata, committed with the native configuration and original receipt. */
	readonly metadata: JsonObject;
}
export interface ConversationProfileSnapshot {
	readonly saved: ConversationProfileWrite | null;
	readonly effective: ConversationExecutionProfile;
	readonly plugins: readonly { readonly id: string; readonly available: boolean }[];
	readonly skills: readonly string[];
}
export interface ConversationConfiguration {
	readonly model: string;
	readonly cwd: string;
	readonly thinkingLevel?: ModelThinkingLevel;
}
export type ConversationConfigurationChange = {
	readonly model?: string;
	readonly cwd?: string;
	readonly thinkingLevel?: ModelThinkingLevel;
};
/** Trusted local reopen. The host must verify and preserve the exact retained claim in preview.
 * Both callbacks may veto. Neither can override the Runtime's own identity, liveness or approval checks. */
export interface RuntimeReopenGuard {
	readonly check: () => void;
	readonly validate: (phase: "preview" | "claimed") => Promise<void>;
	readonly retained?: { readonly pid: number; readonly nonce: string; readonly original: string };
}
export interface RuntimeOptions extends HostOptions {
	/** Explicit original only; ordinary opens never release a retained writer. */
	readonly reopenGuard?: RuntimeReopenGuard;
	/** Trusted composition before a new/reopened/configured Conversation is returned.
	 * Use the supplied Host; do not recursively request the same Conversation.
	 * The callback must undo partial installation when it throws. Cleanup runs on identity rotation and close. */
	readonly setupConversation?: (
		context: Readonly<{ runtime: Runtime; target: ConversationRef; host: Host }>,
	) => void | (() => void | Promise<void>) | Promise<void | (() => void | Promise<void>)>;
	/** Fixed, trusted Agent contributions; each explicitly selects its allowed profiles and starts disabled. */
	readonly agentFacets?: readonly import("./agent-facet.ts").AgentFacet[];
	/** Product cold browsing is opt-in; independent SDK hosts keep the existing eager frame behavior. */
	readonly observation?: "lazy" | "eager";
	/** Explicit server directory roots; defaults to the approved profiles' cwd trees. Not an OS sandbox. */
	readonly cwdRoots?: readonly string[];
	/** Omit to start without Session ceilings or to reopen with the persisted policy. A changed explicit bootstrap policy is audited. */
	readonly limits?: RuntimeLimits;
	/** Trusted UUID for create-once storage placement; an existing directory requires explicit reopen. */
	readonly reservedSessionId?: string;
	/** Additional bootstrap-approved profiles; default inherits HostOptions. */
	readonly profiles?: readonly ConversationProfile[];
	/** Trusted named/versioned context contributions; no native objects cross this callback. */
	readonly contextSources?: readonly RuntimeContextSource[];
	/** Trusted, named/versioned backend programs; native objects never leave the adapter. */
	readonly jobs?: readonly RuntimeJobDefinition[];
}
export interface ConversationRef {
	readonly key: string;
	readonly sessionId: string;
	readonly conversationId: string;
	readonly incarnation: string;
	readonly profile: string;
}
export interface RuntimeJobOptions {
	readonly namespace: string;
	readonly maxJobs: number;
	readonly maxBytes: number;
}
export interface RuntimeJobSpec {
	readonly requestId: string;
	readonly actorId: string;
	readonly target: ConversationRef;
	readonly definition: string;
	readonly payload: JsonObject;
}
export interface RuntimeJobReceipt extends RuntimeJobSpec {
	readonly id: string;
	readonly state: "queued" | "running" | "done" | "unknown";
	readonly checkpoint: JsonObject;
	readonly result?: JsonObject;
	/** Native scheduler fact only. Aborting never asserts rollback of external effects. */
	readonly nativeTerminal?: "completed" | "aborted";
}
export interface RuntimeJobContext {
	readonly job: RuntimeJobReceipt;
	readonly checkpoint: JsonObject;
	check(): void;
	/** Commit changed JSON recovery data; equivalent data is rejected. Return after a successful transition. */
	advance(checkpoint: JsonObject): Promise<void>;
	complete(result: JsonObject): Promise<void>;
	sleep(ms: number): Promise<void>;
}
export interface RuntimeJobDefinition {
	readonly id: string;
	readonly version: number;
	/** Rechecks the current person's scope and Conversation before any approved step. */
	authorize(actorId: string, target: ConversationRef): void;
	run(context: RuntimeJobContext): Promise<void>;
}
export interface RuntimeJobs {
	start(spec: RuntimeJobSpec, check: () => void): Promise<RuntimeJobReceipt>;
	receipt(id: string, check: () => void): Promise<RuntimeJobReceipt>;
	wait(id: string, check: () => void, signal?: AbortSignal): Promise<RuntimeJobReceipt>;
	abort(id: string, check: () => void): Promise<RuntimeJobReceipt>;
}
/** Bootstrap writes application display data; actor identity must be bound by the server, never the model. */
export interface DisplayWrite {
	readonly namespace: string;
	readonly actorId: string;
	readonly requestId: string;
	readonly kind: "card" | "chat";
	readonly text: string;
}
export interface DisplayReceipt {
	readonly ref: ConversationRef;
	readonly namespace: string;
	readonly actorId: string;
	readonly requestId: string;
	readonly entryId: string;
}
/** A source-bound display content reference; it grants no read authority. Offsets use source-encoded bytes. */
export type ConversationContentReference = JsonObject & {
	readonly id: string;
	readonly source: "entry" | "live";
	/** Required for committed entry content; absent for a current live value. */
	readonly entryId?: string;
	/** Attribution only. The product may omit an inherited owner that is outside the reader's resource scope. */
	readonly sourceConversationId?: string;
	readonly taskId?: string;
	readonly callId?: string;
	readonly revision: string;
	readonly path: string;
	readonly encoding: "text" | "json" | "base64";
	readonly byteLength: number;
	/** True only when the inline projection retains the complete semantic value. */
	readonly previewComplete: boolean;
};
export interface ConversationContentRange {
	readonly offset: number;
	readonly length: number;
}
export interface ConversationContentChunk {
	readonly reference: ConversationContentReference;
	readonly text: string;
	readonly offset: number;
	readonly nextOffset: number;
	readonly complete: boolean;
}
export interface TranscriptMessage {
	/** Committed provider-attempt metadata; absent on live previews and older transports. */
	readonly call?: import("./model-call-metadata.ts").ModelCallMetadata;
	readonly role: "user" | "assistant" | "toolResult";
	readonly content:
		| string
		| readonly (JsonObject & { readonly contentReference?: ConversationContentReference })[];
	readonly contentReference?: ConversationContentReference;
	readonly toolCallId?: string;
	readonly toolName?: string;
	readonly isError?: boolean;
	readonly stopReason?: string;
	/** Provider-reported error, retained verbatim rather than inferred from reply text. */
	readonly errorMessage?: string;
	readonly errorReference?: ConversationContentReference;
}
export interface ConversationReadOptions {
	readonly limit?: number;
	/** Exclusive committed entry boundary within this exact Conversation reference. */
	readonly beforeEntryId?: string;
}
export type ObservationEvent =
	| { readonly kind: "text" | "thinking"; readonly index: number; readonly delta: string }
	| {
			readonly kind: "tool";
			readonly callId: string;
			readonly name: string;
			readonly status: string;
			readonly parentCallId?: string;
			readonly outputPreview?: string;
	  }
	| { readonly kind: "changed" }
	| { readonly kind: "resyncRequired"; readonly observationRevision: number };
export interface ObservationOptions {
	readonly check: () => void;
	readonly signal: AbortSignal;
	readonly capacity?: number;
}
export interface ConversationSnapshot {
	readonly ref: ConversationRef;
	/** A committed transcript page, at most 256 entries. No raw native objects or configuration. */
	readonly entries: readonly {
		readonly id: string;
		/** Scope of this authorized transcript view, including entries inherited by a native fork. */
		readonly conversationId: string;
		/** Original native entry owner when inherited; this is attribution, never read authority. */
		readonly sourceConversationId?: string;
		readonly kind: string;
		readonly taskId?: string;
		readonly messages: readonly TranscriptMessage[];
		readonly display?: DisplayWrite & { readonly contentReference?: ConversationContentReference };
	}[];
	readonly entriesTruncated: boolean;
	/** Present only when earlier entries remain; use as the next page's exclusive boundary. */
	readonly olderBeforeId?: string;
	readonly live: {
		readonly busy: boolean;
		readonly message?: TranscriptMessage;
		readonly tools: readonly {
			readonly callId: string;
			readonly name: string;
			readonly status: "pending" | "running" | "done";
			readonly taskId?: string;
			readonly output?: string;
			readonly contentReference?: ConversationContentReference;
			/** Native capture omissions, independent of display-preview clipping. */
			readonly droppedBytes?: number;
			readonly droppedLines?: number;
		}[];
	};
	readonly usage: UsageDTO;
}
export interface ConversationPreviewOptions extends ConversationReadOptions {
	/** At most 256 KiB; the reader stops at an entry boundary and supplies the next cursor. */
	readonly maxBytes?: number;
}
/** Stable persisted identity, without a current execution binding. */
export interface ConversationHistoryAddress {
	readonly sessionId: string;
	readonly conversationId: string;
}
export interface ConversationHistoryPage {
	readonly reference: ConversationHistoryAddress;
	/** Last committed native sequence visible in this page's short read snapshot. */
	readonly sequence: string;
	readonly entries: ConversationSnapshot["entries"];
	readonly entriesTruncated: boolean;
	readonly olderBeforeId?: string;
	/** Last saved presentation; does not assert that any task is currently running. */
	readonly saved: ConversationSnapshot["live"];
	readonly usage: UsageDTO;
}
/** Exact stable positions in committed transcript history. They never carry access. */
export type TranscriptPosition = { readonly entryId: string; readonly field: number };
export interface AssistantTextRequest {
	readonly sourceId?: string;
	readonly partIndex?: number;
	/** UTF-16 code units within this live text part. Stored references use their own source byte offsets. */
	readonly offset?: number;
}
export type AssistantTextResult =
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
	  };

export type TranscriptRequest =
	| {
			readonly kind: "window";
			readonly limit?: number;
			readonly anchor?: string;
			readonly direction?: "around" | "older" | "newer";
			readonly version?: string;
	  }
	| {
			readonly kind: "search";
			readonly limit?: number;
			readonly query: string;
			readonly position?: TranscriptPosition;
			readonly version?: string;
	  };
export type TranscriptHit = {
	readonly entryId: string;
	readonly field:
		| "text"
		| "thinking"
		| "arguments"
		| "toolName"
		| "toolCallId"
		| "error"
		| "display"
		| "stopReason";
	readonly messageIndex?: number;
	readonly partIndex?: number;
	readonly callId?: string;
	readonly timestamp: number | null;
	readonly snippet: string;
	readonly start: number;
	readonly end: number;
	readonly offset: number;
	readonly content?: ConversationContentReference;
};
export type TranscriptResult =
	| {
			readonly kind: "window";
			readonly version: string;
			readonly status: "ok" | "missing" | "changed";
			readonly entries: ConversationSnapshot["entries"];
			readonly times: readonly (number | null)[];
			readonly gaps: number;
			readonly older: boolean;
			readonly newer: boolean;
	  }
	| {
			readonly kind: "search";
			readonly version: string;
			readonly coverage: "complete" | "partial" | "changed";
			readonly hits: readonly TranscriptHit[];
			readonly gaps: number;
			readonly scanned: number;
			readonly next?: TranscriptPosition;
	  };

export type StoredConversationQuery =
	| TranscriptRequest
	| { readonly kind: "source" }
	| { readonly kind: "page"; readonly options?: ConversationPreviewOptions }
	| {
			readonly kind: "content";
			readonly content: ConversationContentReference;
			readonly range: ConversationContentRange;
	  };
export type StoredConversationResult =
	| TranscriptResult
	| { readonly kind: "source"; readonly reference: ConversationHistoryAddress; readonly sequence: string }
	| { readonly kind: "page"; readonly page: ConversationHistoryPage }
	| {
			readonly kind: "content";
			readonly reference: ConversationHistoryAddress;
			readonly chunk: ConversationContentChunk;
	  };
export interface StoredConversationOptions {
	/** Trusted server-selected existing Pakka source; never accept this path from a browser. */
	readonly sessionFile: string;
	readonly reference: ConversationHistoryAddress;
	/** Synchronous current read-authority check, repeated after asynchronous work and cleanup. */
	readonly check: () => void;
	readonly signal?: AbortSignal;
}
export interface ConversationSpec {
	readonly key: string;
	readonly profile?: string;
}
export interface RuntimeView {
	readonly sessionId: string;
	readonly sessionFile: string;
	readonly phase: "ready" | "failed" | "closed";
	readonly conversations: readonly ConversationRef[];
	readonly limits: RuntimeLimits;
	readonly budget: { readonly primaryAttempts: number; readonly auxiliaryAttempts: number };
	readonly lastError?: string;
}
/** Bootstrap-owned catalog. Data never grants authority and commands never expose native handles. */
export interface CatalogOptions {
	readonly namespace: string;
	/** @deprecated Ignored compatibility input. Retained deliveries have no cumulative count limit. */
	readonly maxDeliveries?: number;
	/** Maximum queued/placed deliveries per recipient, independent of retained history. */
	readonly maxPending: number;
	/** Trusted host admission may select any accessible cwd; caller checks still authorize each mutation.
	 * Accepted directories are retained with the Conversation and survive reopening. Default: runtime roots. */
	readonly directoryScope?: "host";
}
export type MemberLifetime = "persistent" | "temporary" | "task-bound" | "background";
export interface ConversationCreation {
	readonly source: ConversationRef | null;
	readonly kind: "create" | "fork";
	readonly at: number;
	/** A fork's history source is separate from its requesting Conversation. */
	readonly fork?: { readonly source: ConversationRef; readonly entryId: string };
}
export interface DeliveryInitiator {
	readonly kind: "agent" | "human" | "service";
	readonly id: string;
}
export interface CatalogMember {
	/** Absent for legacy records whose creation was not observed. */
	readonly creation?: ConversationCreation;
	readonly key: string;
	readonly ref: ConversationRef;
	readonly lifetime: MemberLifetime;
	readonly ownerTaskId?: string;
	readonly data: JsonObject;
}
export interface CatalogSnapshot {
	readonly version: number;
	readonly members: readonly CatalogMember[];
}
export interface CatalogEnroll extends ConversationSpec {
	/** Snapshot this creator’s personal retry policy on enrollment. */
	readonly initialRetryPolicy?: import("./generation-retry.ts").RetryPolicy;
	/** Optional precondition on the effective explicit, inherited or profile directory of this member. */
	readonly expectedCwd?: string;
	/** Initial model/cwd, committed with the new Conversation; does not replace the base preset. */
	readonly configuration?: ConversationConfigurationChange;
	/** Inherit model/cwd only, without changing the approved base profile's tools or instructions. */
	readonly inherit?: ConversationRef;
	readonly data: JsonObject;
	readonly lifetime?: MemberLifetime;
	readonly source?: ConversationRef;
	readonly invocation?: ToolInvocationScope;
	readonly fork?: { readonly source: ConversationRef; readonly entryId: string };
}
export interface CatalogDeliverySpec {
	readonly requestId: string;
	readonly principal: string;
	readonly source: ConversationRef | null;
	readonly target: ConversationRef;
	readonly text: string;
	readonly mode: InputMode;
	/** Supplied by trusted composition, never accepted from a model's SendSpec. */
	readonly initiator?: DeliveryInitiator;
	readonly replyTo?: string;
}
export interface CatalogDeliveryObservation {
	readonly receipt: DeliveryReceipt;
	readonly text: string;
	readonly mode: InputMode;
	/** Missing on legacy records; never replaced by the read time. */
	readonly at?: number;
	readonly initiator?: DeliveryInitiator;
	readonly replyTo?: string;
}
export interface CatalogHistoryQuery {
	readonly limit?: number;
	readonly cursor?: string;
}
export interface CatalogHistoryPage {
	readonly items: readonly CatalogDeliveryObservation[];
	readonly nextCursor?: string;
}
export interface DeliveryReceipt {
	readonly id: string;
	readonly requestId: string;
	readonly principal: string;
	readonly source: ConversationRef | null;
	readonly target: ConversationRef;
	readonly status: "queued" | "placed" | "done" | "unanswered" | "unknown";
	readonly entryId?: string;
	readonly reason?: string;
}
export type CatalogConfigurationSelection =
	| { readonly kind: "agent"; readonly change: ConversationConfigurationChange }
	| { readonly kind: "profile"; readonly profile: string }
	| { readonly kind: "composed-profile"; readonly change: ConversationProfileWrite };
export interface CatalogConfigurationIdentity {
	readonly requestId: string;
	readonly principal: string;
}
export interface CatalogConfigurationRequest extends CatalogConfigurationIdentity {
	readonly target: ConversationRef;
	readonly selection: CatalogConfigurationSelection;
}
export interface CatalogConfigurationReceipt {
	readonly original: CatalogConfigurationRequest;
	/** Historical resulting binding, not a promise that it is still the current binding. */
	readonly ref: ConversationRef;
	readonly at: number;
}
export interface RuntimeCatalog {
	/** Read-only observation. The trusted synchronous predicate is evaluated before body/status publication. */
	history(
		query: CatalogHistoryQuery,
		check: () => void,
		accepts?: (spec: CatalogDeliverySpec) => boolean,
	): Promise<CatalogHistoryPage>;
	/** Missing originals are returned as null; this never enters admission. */
	lookupReceipt(id: string, check: () => void): Promise<DeliveryReceipt | null>;
	/** Pure exact-request observation; no admission hook, input placement or execution. */
	lookupRequest(spec: CatalogDeliverySpec, check: () => void): Promise<DeliveryReceipt | null>;
	/** Recipient-only delivery metadata; no peer transcript or payload body. */
	received(ref: ConversationRef, check: () => void): Promise<readonly DeliveryReceipt[]>;
	checkInvocation(ref: ConversationRef, scope: ToolInvocationScope): void;
	snapshot(): Promise<CatalogSnapshot>;
	enroll(specs: readonly CatalogEnroll[], check: () => void): Promise<readonly CatalogMember[]>;
	update(key: string, data: JsonObject, expectedVersion: number, check: () => void): Promise<CatalogSnapshot>;
	updateMany(
		changes: readonly { readonly key: string; readonly data: JsonObject }[],
		expectedVersion: number,
		check: () => void,
	): Promise<CatalogSnapshot>;
	/** Optional request identity retains a receipt atomically with native configuration. Never retry to recover. */
	configure(
		ref: ConversationRef,
		profile: string,
		check: () => void,
		request?: CatalogConfigurationIdentity,
		expectedCwd?: string,
	): Promise<CatalogMember>;
	configureAgent(
		ref: ConversationRef,
		change: ConversationConfigurationChange,
		check: () => void,
		request?: CatalogConfigurationIdentity,
		/** Canonical directory approved by the caller, independent of original request identity. */
		expectedCwd?: string,
	): Promise<CatalogMember>;
	configureProfile(
		ref: ConversationRef,
		change: ConversationProfileWrite,
		check: () => void,
		request: CatalogConfigurationIdentity,
		expectedCwd?: string,
	): Promise<CatalogMember>;
	/** Exact original read; accepts its historical binding and never applies a configuration. */
	configurationReceipt(
		original: CatalogConfigurationRequest,
		check: () => void,
	): Promise<CatalogConfigurationReceipt | null>;
	deliver(spec: CatalogDeliverySpec, check: () => void): Promise<DeliveryReceipt>;
	receipt(id: string, check: () => void): Promise<DeliveryReceipt>;
	wait(id: string, check: () => void, signal?: AbortSignal): Promise<DeliveryReceipt>;
	withdraw(id: string, check: () => void): Promise<DeliveryReceipt>;
	stop(ref: ConversationRef, check: () => void): Promise<void>;
	readiness(
		ref: ConversationRef,
	): Promise<{ readonly phase: "ready" | "failed" | "ended"; readonly reason?: string }>;
}
export interface RuntimeStoreOptions {
	readonly namespace: string;
	readonly maxBytes: number;
}
export interface RuntimeStoreSnapshot {
	readonly version: number;
	readonly data: JsonObject;
}
/** Bootstrap-only JSON coordinator state, not model authority or arbitrary native transactions. */
export interface RuntimeStore {
	snapshot(): Promise<RuntimeStoreSnapshot>;
	compareAndSet(expectedVersion: number, data: JsonObject, check: () => void): Promise<RuntimeStoreSnapshot>;
}
/** Namespace-scoped bootstrap storage. Each operation revalidates current host authority. */
export interface RuntimeRecordsOptions {
	readonly namespace: string;
}
export interface RuntimeRecord {
	readonly key: string;
	readonly version: number;
	readonly data: JsonObject | null;
}
export interface RuntimeRecordsCommit {
	readonly requestId: string;
	readonly reads: readonly { readonly key: string; readonly version: number }[];
	readonly writes: readonly { readonly key: string; readonly data: JsonObject }[];
	readonly append: readonly { readonly stream: string; readonly data: JsonObject }[];
	/** Active responsibilities, updated atomically with their exact-key writes. null retires one. */
	readonly work?: readonly { readonly key: string; readonly state: string | null }[];
	/** Permanently freeze this namespace’s legacy RuntimeStore at the exact version for migration. */
	readonly freezeLegacy?: { readonly expectedVersion: number; readonly maxBytes: number };
}
export interface RuntimeRecordsReceipt {
	readonly requestId: string;
	readonly sequence: number;
	readonly fingerprint: string;
}
export interface RuntimeRecordsQuery {
	readonly stream: string;
	readonly cursor?: string;
	readonly limit?: number;
	readonly maxBytes?: number;
}
export interface RuntimeRecordsPage {
	/** Cursor before the first item, for projections whose decoded byte budget is smaller. */
	readonly startCursor: string | null;
	readonly items: readonly { readonly position: number; readonly data: JsonObject }[];
	readonly cursor: string | null;
}
/** Finite multi-record transactions and append-only streams in the owning Session. */
export interface RuntimeRecords {
	get(key: string, check: () => void): Promise<RuntimeRecord>;
	receipt(requestId: string, check: () => void): Promise<RuntimeRecordsReceipt | null>;
	commit(input: RuntimeRecordsCommit, check: () => void): Promise<RuntimeRecordsReceipt>;
	page(query: RuntimeRecordsQuery, check: () => void): Promise<RuntimeRecordsPage>;
	/** Small stream revision; no item bodies are materialized. */
	revision(stream: string, check: () => void): Promise<number>;
}
/** Trusted bootstrap/control plane, not an agent-facing permission grant. */
export interface ArtifactHistoryReference {
	readonly sessionId: string;
	readonly conversationId: string;
	readonly strategyId: string;
	readonly version: number;
	readonly ordinal: number;
	readonly digest: string;
}
export interface ArtifactHistoryItem {
	readonly ref: ArtifactHistoryReference;
	readonly kind: string;
	readonly bytes: number;
}
export interface ArtifactHistoryQuery {
	readonly afterVersion?: number;
	readonly through?: number;
	readonly cursor?: string;
	readonly limit?: number;
	readonly maxBytes?: number;
}
export interface ArtifactHistoryPage {
	readonly through: number;
	readonly items: readonly ArtifactHistoryItem[];
	readonly startCursor: string | null;
	readonly cursor: string | null;
}
export interface ArtifactHistory {
	head(): Promise<number>;
	page(query?: ArtifactHistoryQuery): Promise<ArtifactHistoryPage>;
	read(reference: ArtifactHistoryReference, maxBytes?: number): Promise<JsonValue>;
}
export interface HistoricalEntryInput {
	readonly entryId: string;
	readonly contentVersion: string;
	readonly offset?: number;
	readonly limit?: number;
}
export interface HistoricalEntryContent {
	readonly entryId: string;
	readonly contentVersion: string;
	readonly text: string;
	readonly offset: number;
	readonly nextOffset: number | null;
}
/** Generic model catalog readiness state; never exposes configuration paths, fragments, or credentials. */
export type ModelCatalogReadiness = "preparing" | "ready" | "unavailable";
export interface PrimaryAttempt {
	readonly projectionReason?: string;
	readonly attemptId: string;
	readonly requestId: string;
	readonly taskId: string;
	readonly model: string;
	readonly provider: string;
	readonly api: string;
	readonly reserved: boolean;
	readonly status:
		| "preparing"
		| "local-refusal"
		| "possible-send"
		| "response"
		| "provider-refusal"
		| "unknown";
	readonly reason:
		| "projection"
		| "budget"
		| "authority"
		| "source"
		| "capacity"
		| "protocol"
		| "unavailable"
		| "input-limit"
		| "joint-limit"
		| "inconsistent"
		| "transport"
		| null;
	readonly fingerprint: string | null;
	readonly inputTokens: number | null;
	readonly lowerBound: number | null;
	readonly hardInputTokens: number | null;
	readonly outputTokens: number | null;
	readonly providerInputTokens: number | null;
	readonly providerLimit: number | null;
	readonly artifactVersion: number | null;
	readonly adoptionId: string | null;
	readonly continuationId: string | null;
	readonly retryOf: string | null;
}
export interface PrimaryWork {
	readonly workId: string;
	readonly revision: string;
	readonly inputs: readonly {
		readonly entryId: string;
		readonly submissionId: string;
		readonly receiptId: string | null;
	}[];
	readonly toolGroups: readonly {
		readonly entryId: string;
		readonly resultEntryIds: readonly string[];
		readonly complete: boolean;
	}[];
	readonly attempts: readonly PrimaryAttempt[];
	readonly continuations: readonly {
		readonly continuationId: string;
		readonly cut: boolean;
		readonly status: "placed" | "done" | "unanswered" | "unknown";
	}[];
	readonly unresolved: boolean;
	readonly eligibility: {
		readonly status: "continue" | "cut" | "denied";
		readonly reason:
			| "local-refusal"
			| "input-limit"
			| "route-changed"
			| "unresolved"
			| "queue"
			| "active"
			| "stale"
			| "incomplete"
			| "settled"
			| "unavailable";
	};
}
export interface PrimaryWorkQuery {
	readonly workId?: string;
	readonly continuationId?: string;
	readonly receiptId?: string;
}
export interface PrimaryContinuation {
	readonly workId: string;
	readonly revision: string;
	readonly continuationId: string;
	readonly principal: string;
	readonly cut?: true;
}
export interface PrimaryWorkPort {
	readonly generationRetry: import("./generation-retry.ts").RetryPort;
	primaryWork(
		target: ConversationRef,
		query: PrimaryWorkQuery,
		check: () => void,
	): Promise<PrimaryWork | null>;
	continuePrimary(
		target: ConversationRef,
		input: PrimaryContinuation,
		check: () => void,
	): Promise<PrimaryWork>;
}

export interface Runtime extends PrimaryWorkPort {
	observeConversation(
		ref: ConversationRef,
		options: ObservationOptions,
	): AsyncIterableIterator<ObservationEvent>;
	refreshContextSources(ref: ConversationRef, options: ContextRefreshOptions): Promise<ContextRefreshResult>;
	root(): Host;
	/** Exact archived messages, independent of current projection. Unrecoverable effective versions are refused. */
	readHistoricalEntry(
		ref: ConversationRef,
		input: HistoricalEntryInput,
		check: () => void,
	): Promise<HistoricalEntryContent>;
	historicalWork(
		options: import("./historical-types.ts").HistoricalWorkOptions,
	): import("./historical-types.ts").HistoricalWork;
	/** Passive exact-version access to one strategy's committed Conversation artifacts. */
	artifactHistory(ref: ConversationRef, strategyId: string, check: () => void): ArtifactHistory;
	view(): RuntimeView;
	budgetPolicy(check: () => void): Promise<RuntimeBudgetSnapshot>;
	changeBudget(input: RuntimeBudgetChange, check: () => void): Promise<RuntimeBudgetReceipt>;
	budgetReceipt(
		identity: Pick<RuntimeBudgetChange, "actorId" | "requestId">,
		check: () => void,
	): Promise<RuntimeBudgetReceipt | null>;
	budgetHistory(query: RuntimeBudgetQuery, check: () => void): Promise<RuntimeBudgetPage>;
	/** Host-only public metadata; contains no credentials, instructions or tool code. */
	profileChoices(): readonly { readonly id: string; readonly model: string; readonly cwd: string }[];
	/** Detached native catalog; never credentials, endpoints or mutable Models. */
	modelChoices(): Promise<readonly ModelDTO[]>;
	/** Current model catalog readiness without triggering preparation or disclosing private sources. */
	modelCatalogReadiness(): ModelCatalogReadiness;
	/** Complete deferred model catalog preparation before checking current model catalog eligibility.
	 * Returns "ready" (including a healthy empty catalog) or "unavailable" without disclosing raw errors. */
	prepareModels(): Promise<"ready" | "unavailable">;
	/** Current catalog membership only; this does not grant access or resolve credentials. */
	modelAllowed(selection: string): boolean;
	configuration(ref: ConversationRef): Promise<ConversationConfiguration>;
	composedProfile(ref: ConversationRef, check: () => void): Promise<ConversationProfileSnapshot>;
	directoryRoots(profiles?: readonly string[]): readonly string[];
	/** Native canonical selection roots fixed at startup, independent of legacy bootstrap spelling. */
	directorySelectionRoots(profiles?: readonly string[]): readonly string[];
	createConversation(spec: ConversationSpec): Promise<ConversationRef>;
	catalog(options: CatalogOptions): RuntimeCatalog;
	store(options: RuntimeStoreOptions): RuntimeStore;
	records(options: RuntimeRecordsOptions): RuntimeRecords;
	jobs(options: RuntimeJobOptions): RuntimeJobs;
	/** Passive scoped snapshot. The check runs before native acquisition and again before publishing. */
	readConversation(
		ref: ConversationRef,
		check: () => void,
		options?: ConversationReadOptions,
	): Promise<ConversationSnapshot>;
	/** Cheap process-local change marker; never a durable entry version or an authorization. */
	observationRevision(ref: ConversationRef, check: () => void): number;
	/** Read the full historical frame on demand, without preparing model access or starting work. */
	prepareHistory(ref: ConversationRef, check: () => void): Promise<void>;
	/** Materialize a read-only complete execution frame when explicitly needed; never resumes tasks by itself. */
	prepareExecution(ref: ConversationRef, check: () => void): Promise<void>;
	/** Bounded passive display projection, independent of the execution frame and complete archive. */
	/** Passive, bounded original transcript access. No live state, execution frame or writer effects. */
	readAssistantText(
		ref: ConversationRef,
		check: () => void,
		request: AssistantTextRequest,
	): AssistantTextResult;
	readTranscript(
		ref: ConversationRef,
		check: () => void,
		request: TranscriptRequest,
		signal?: AbortSignal,
	): Promise<TranscriptResult>;
	previewConversation(
		ref: ConversationRef,
		check: () => void,
		options?: ConversationPreviewOptions,
	): Promise<ConversationSnapshot>;
	/** Read the original published content range, under current authority and exact source revision. */
	readContent(
		ref: ConversationRef,
		reference: ConversationContentReference,
		range: ConversationContentRange,
		check: () => void,
	): Promise<ConversationContentChunk>;
	/** Durable display-only record, never a model input; retries require an identical actor/request/payload. */
	writeDisplay(ref: ConversationRef, input: DisplayWrite, check: () => void): Promise<DisplayReceipt>;
	conversation(ref: ConversationRef): Promise<Host>;
	admitFacet(
		ref: ConversationRef,
		options: FacetAdmissionOptions,
		check: () => void,
	): Promise<ConversationRef>;
	waitForIdle(): Promise<void>;
	close(): Promise<void>;
}
export interface HostOptions {
	/** Trusted, synchronous route policy; omission leaves input capacity to the provider. */
	primaryCapacity?: (route: PrimaryRoute) => PrimaryCapacity | undefined;
	/** Explicit environment ownership and native tool selection; omitted means no ambient execution fallback. */
	execution?: import("./execution-types.ts").ExecutionConfiguration;
	backend?: "durable";
	cwd: string;
	dataDir: string;
	/** Trusted native Models/configuration source. Read again for each use, as in Durable. */
	models?: Models | (() => Models);
	/** Optional asynchronous model catalog preparation hook invoked before model-dependent operations.
	 * Returning "unavailable" (or rejecting) marks the catalog unavailable rather than healthy-empty. */
	prepareModels?: () => Promise<void | "ready" | "unavailable">;
	/** Optional synchronous probe of current model catalog readiness ("preparing" | "ready" | "unavailable"). */
	modelCatalogReadiness?: () => ModelCatalogReadiness;
	/** Trusted synchronous generation of the configured auxiliary catalog and provider credentials.
	 * Return undefined during a transition. Change the token before changing access in place,
	 * even if the same registry, provider and model are restored. Never return a credential. */
	configuredInferenceRevision?: (provider: string) => string | undefined;
	/** Legacy compatibility only; not required when native Models are supplied. */
	endpoint?: string;
	/** Native provider/model key, or an empty string for an unselected native model. */
	model: string;
	apiKey?: string;
	thinkingLevel?: ModelThinkingLevel;
	/** Optional trusted host source. Called for each future primary credential resolution; no ambient credential discovery. */
	resolveApiKey?: () => string | Promise<string>;
	systemPrompt?: string;
	steeringMode?: "all" | "one-at-a-time";
	/** Explicit trusted reopen of a session created under this dataDir. Never falls back to new. */
	reopenSessionFile?: string;
	inference?: {
		readonly models: readonly InferenceModelDefinition[];
		readonly policies: readonly InferencePolicy[];
		/** Trusted current model access and policies, independent of historical profile identity.
		 * Like primary Models, this source is resolved again at request time. */
		readonly configured?: {
			readonly models: Models | (() => Models);
			readonly policies: readonly InferencePolicy[];
		};
		/** Explicit shared Compresser container; source jobs retain all inference authority/budgets. */
		readonly compresserSession?: CompresserSession;
	};
	prepareInput?: (
		input: Readonly<{ principal: string; text: string; mode: InputMode }>,
	) => Promise<{ action: "handled" } | { action: "text"; text: string }>;
	codemode?: CodemodeOptions;
	tools?: readonly {
		name: string;
		description: string;
		parameters: Record<string, unknown>;
		replay?: ToolReplayMode;
		callers?: readonly ToolCaller[];
		deferred?: boolean;
		structuredOutputSchema?: Record<string, unknown>;
		outputLimits?: Partial<ToolOutputLimits>;
		execute(
			args: Record<string, unknown>,
			signal: AbortSignal | undefined,
			scope: ToolInvocationScope,
		): Promise<ToolReturnValue>;
	}[];
}
