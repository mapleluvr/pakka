import type {
	Authority,
	CatalogOptions,
	ConversationRef,
	DeliveryReceipt,
	InputMode,
	MemberLifetime,
	Runtime,
	ToolInvocationScope,
	ConversationCreation,
	ConversationConfigurationChange,
	CatalogDeliverySpec,
	CatalogHistoryQuery,
	CatalogHistoryPage,
	CatalogConfigurationRequest,
	CatalogConfigurationReceipt,
} from "@pakka/agent";
export type { ConversationRef as AgentRef, DeliveryReceipt, MemberLifetime } from "@pakka/agent";

export type MasGrant =
	| "discover"
	| "send"
	| "inform"
	| "reply"
	| "observe"
	| "spawn"
	| "steer"
	| "abort"
	| "retire"
	| "configure"
	| "fork";
export type MemberPhase =
	| "preparing"
	| "ready"
	| "active"
	| "stopping"
	| "retired"
	| "failed"
	| "unknown"
	| "ended";
export interface Member {
	readonly creation?: ConversationCreation;
	readonly key: string;
	readonly ref: ConversationRef;
	readonly owner: string;
	readonly lifetime: MemberLifetime;
	readonly phase: MemberPhase;
	readonly reason?: string;
}
export interface MasView {
	readonly namespace: string;
	readonly version: number;
	readonly phase: MemberPhase;
	readonly members: readonly Member[];
}
export interface MemberSpec {
	readonly key: string;
	readonly owner: string;
	readonly profile?: string;
	readonly lifetime?: MemberLifetime;
}
export interface SendSpec {
	readonly requestId: string;
	readonly text: string;
	readonly mode?: InputMode;
}
export interface MasInformSpec {
	readonly requestId: string;
	readonly text: string;
}
export interface MasInformReceipt {
	readonly id: string;
	readonly requestId: string;
	readonly principal: string;
	readonly source: ConversationRef | null;
	readonly target: ConversationRef;
	/** Persisted, still pending for at-least-once context projection; never proof of model consumption. */
	readonly status: "pending";
}
export type MasConfigurationRequest = Omit<CatalogConfigurationRequest, "principal">;
export interface MasClient {
	/** Serializable identity is descriptive only; the bound closures carry authority. */
	readonly identity: { readonly principal: string; readonly source: ConversationRef | null };
	/** Aborted immediately when this principal is revoked or a bound authority signal aborts. */
	readonly signal: AbortSignal;
	inbox(): Promise<readonly DeliveryReceipt[]>;
	/** Check an already-held grant without effects; this never grants new authority. */
	authorize(action: MasGrant): void;
	/** Narrow an existing lease; original checks survive every further binding. */
	withAuthority(authority: Authority): MasClient;
	discover(): readonly Member[];
	inspect(ref: ConversationRef): Promise<Member>;
	send(target: ConversationRef, input: SendSpec): Promise<DeliveryReceipt>;
	/** Queries this sender’s original request without admission or execution. */
	lookup(target: ConversationRef, input: SendSpec): Promise<DeliveryReceipt | null>;
	/** Persists a passive, bounded contribution without scheduling native input or a generation. */
	inform(target: ConversationRef, input: MasInformSpec): Promise<MasInformReceipt>;
	lookupInform(target: ConversationRef, input: MasInformSpec): Promise<MasInformReceipt | null>;
	reply(receiptId: string, input: SendSpec): Promise<DeliveryReceipt>;
	receipt(id: string): Promise<DeliveryReceipt>;
	wait(id: string, signal?: AbortSignal): Promise<DeliveryReceipt>;
	withdraw(id: string): Promise<DeliveryReceipt>;
	spawn(spec: Omit<MemberSpec, "owner">): Promise<Member>;
	abort(ref: ConversationRef): Promise<Member>;
	retire(ref: ConversationRef): Promise<Member>;
	/** Optional request identity is retained atomically; query it to recover instead of resubmitting. */
	configure(ref: ConversationRef, profile: string, requestId?: string): Promise<Member>;
	configureAgent(
		ref: ConversationRef,
		change: ConversationConfigurationChange,
		requestId?: string,
	): Promise<Member>;
	/** Reads this bound initiator's exact original under current owner authority, including historical bindings. */
	configurationReceipt(original: MasConfigurationRequest): Promise<CatalogConfigurationReceipt | null>;
	fork(ref: ConversationRef, spec: { readonly key: string; readonly entryId: string }): Promise<Member>;
	/** Exact live native invocation; copying/serialization or a peer scope never grants authority. */
	forInvocation(scope: ToolInvocationScope): MasClient;
}
export interface Admission {
	readonly principal: string;
	readonly source: ConversationRef | null;
	readonly target: Member;
	/** Present only for a passive inform; omitted by existing native send/request admission calls. */
	readonly intent?: "inform";
	readonly input: SendSpec;
}
export interface MasOptions extends CatalogOptions {
	readonly runtime: Runtime;
	readonly informContext?: import("./inform-context.ts").MasInformContext;
}
/** Trusted composition root; do not expose connect/revoke/activation to business tools. */
export interface Mas {
	withAuthority(authority: Authority): Mas;
	bootstrap(members: readonly MemberSpec[]): Promise<MasView>;
	activate(): Promise<MasView>;
	view(): Promise<MasView>;
	/** Trusted read port, separate from model-side observe grants. */
	history(
		query: CatalogHistoryQuery,
		accepts?: (spec: CatalogDeliverySpec) => boolean,
		signal?: AbortSignal,
	): Promise<CatalogHistoryPage>;
	lookupReceipt(id: string, signal?: AbortSignal): Promise<DeliveryReceipt | null>;
	connect(spec: {
		readonly principal: string;
		readonly source: ConversationRef | null;
		readonly grants: readonly MasGrant[];
		/** Trusted human/service attribution. Native tool invocations derive agent attribution internally. */
		readonly initiator?: { readonly kind: "human" | "service"; readonly id: string };
	}): MasClient;
	revoke(principal: string): void;
	setAdmission(policy: (request: Admission) => boolean | Promise<boolean>): void;
}
