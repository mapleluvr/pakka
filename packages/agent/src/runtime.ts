import { DurableAdapter, type ManagedAdapterPort } from "./durable-adapter.ts";
import { composeAuthority, verifyAuthority, MutationDenied, type Authority } from "./authority.ts";
import { createHostWithAdapter } from "./host.ts";
import type {
	CatalogOptions,
	CatalogConfigurationIdentity,
	ConversationConfigurationChange,
	CatalogEnroll,
	RuntimeCatalog,
	ConversationRef,
	ConversationSpec,
	ConversationReadOptions,
	ConversationPreviewOptions,
	ConversationContentReference,
	ConversationContentRange,
	Host,
	Runtime,
	RuntimeOptions,
	RuntimeBudgetChange,
	RuntimeBudgetQuery,
	RuntimeStoreOptions,
	RuntimeRecordsOptions,
	RuntimeJobOptions,
	DisplayWrite,
} from "./types.ts";

/** Composition only: all Pi/storage mutable objects remain in DurableAdapter. */
export async function createRuntime(options: RuntimeOptions): Promise<Runtime> {
	if (Object.hasOwn(options, "migrateLegacy")) throw new Error("Unsupported runtime option: migrateLegacy");
	if (options.observation !== undefined && options.observation !== "lazy" && options.observation !== "eager")
		throw new Error("Unsupported runtime observation mode");
	if (options.backend !== undefined && options.backend !== "durable")
		throw new Error("Unsupported production backend");
	let port!: ManagedAdapterPort;
	const hosts = new Map<string, { incarnation: string; host: Host }>();
	const pending = new Map<string, Promise<Host>>();
	const root = await createHostWithAdapter(
		options,
		async (opts, notify, control) => {
			const opened = await DurableAdapter.createManaged({ ...options, ...opts }, notify, control);
			port = opened.port;
			return opened.adapter;
		},
		2,
	);
	const rootRef = port.view().conversations.find((ref) => ref.key === "root")!;
	hosts.set(rootRef.key, { incarnation: rootRef.incarnation, host: root });
	async function attach(ref: ConversationRef): Promise<Host> {
		port.validateReference(ref);
		const existing = hosts.get(ref.key);
		if (existing && existing.host.view().conversationId === ref.conversationId) {
			hosts.set(ref.key, { incarnation: ref.incarnation, host: existing.host });
			return existing.host;
		}
		const attaching = pending.get(ref.key);
		if (attaching) return attaching;
		const operation = createHostWithAdapter(
			await port.optionsFor(ref),
			(_opts, notify, control) => port.attach(ref, notify, control),
			2,
		)
			.then((host) => {
				hosts.set(ref.key, { incarnation: ref.incarnation, host });
				return host;
			})
			.finally(() => {
				pending.delete(ref.key);
			});
		pending.set(ref.key, operation);
		return operation;
	}
	// Restore every approved authority before any progress-enabling command.
	try {
		for (const ref of port.view().conversations) if (ref.key !== "root") await attach(ref);
	} catch (error) {
		await root.dispose();
		await port.close();
		throw error;
	}
	let closing: Promise<void> | undefined;
	const close = () =>
		(closing ??= (async () => {
			const results = await Promise.allSettled([...hosts.values()].map(({ host }) => host.dispose()));
			await port.close();
			const failure = results.find((result) => result.status === "rejected");
			if (failure?.status === "rejected") throw failure.reason;
		})());

	function wrapCatalog(base: RuntimeCatalog, bound?: Authority): RuntimeCatalog {
		const scoped = bound ? base.withAuthority(bound) : base;
		return Object.freeze({
			...scoped,
			withAuthority: (next: Authority) => wrapCatalog(base, composeAuthority(bound, next)),
			configureAgent: async (
				ref: ConversationRef,
				change: ConversationConfigurationChange,
				request?: CatalogConfigurationIdentity,
				signal?: AbortSignal,
			) => {
				const member = await scoped.configureAgent(ref, change, request, signal);
				await attach(member.ref);
				return member;
			},
			configure: async (
				ref: ConversationRef,
				profile: string,
				request?: CatalogConfigurationIdentity,
				signal?: AbortSignal,
			) => {
				const member = await scoped.configure(ref, profile, request, signal);
				await attach(member.ref);
				return member;
			},
			enroll: async (specs: readonly CatalogEnroll[], signal?: AbortSignal) => {
				const members = await scoped.enroll(specs, signal);
				for (const member of members) await attach(member.ref);
				try {
					verifyAuthority(bound, signal);
				} catch (error) {
					throw new MutationDenied(error instanceof Error ? error.message : String(error));
				}
				return members;
			},
		});
	}

	function createFacade(bound?: Authority): Runtime {
		const effective = (signal?: AbortSignal) => (signal ? composeAuthority(bound, signal) : bound);
		return Object.freeze({
			withAuthority: (next: Authority) => createFacade(composeAuthority(bound, next)),
			root: () => root,
			view: () => port.view(),
			budgetPolicy: (signal?: AbortSignal) => port.budgetPolicy(effective(signal)),
			changeBudget: (input: RuntimeBudgetChange, signal?: AbortSignal) =>
				port.changeBudget(input, effective(signal)),
			budgetReceipt: (identity: Pick<RuntimeBudgetChange, "actorId" | "requestId">, signal?: AbortSignal) =>
				port.budgetReceipt(identity, effective(signal)),
			budgetHistory: (query: RuntimeBudgetQuery, signal?: AbortSignal) =>
				port.budgetHistory(query, effective(signal)),
			profileChoices: () => port.profileChoices(),
			modelChoices: () => port.modelChoices(),
			modelAllowed: (selection: string) => port.modelAllowed(selection),
			configuration: (ref: ConversationRef) => port.configuration(ref),
			directoryRoots: (profiles?: readonly string[]) => port.directoryRoots(profiles),
			conversation: attach,
			store: (storeOptions: RuntimeStoreOptions) => {
				const s = port.store(storeOptions);
				return bound ? s.withAuthority(bound) : s;
			},
			records: (recordsOptions: RuntimeRecordsOptions) => {
				const r = port.records(recordsOptions);
				return bound ? r.withAuthority(bound) : r;
			},
			artifactHistory: (ref: ConversationRef, strategyId: string, signal?: AbortSignal) =>
				port.artifactHistory(ref, strategyId, effective(signal)),
			historicalWork: (workOptions: import("./historical-types.ts").HistoricalWorkOptions) => {
				const h = port.historicalWork(workOptions);
				return bound ? h.withAuthority(bound) : h;
			},
			readHistoricalEntry: (
				ref: ConversationRef,
				input: import("./types.ts").HistoricalEntryInput,
				signal?: AbortSignal,
			) => port.readHistoricalEntry(ref, input, effective(signal)),
			jobs: (jobOptions: RuntimeJobOptions) => {
				const j = port.jobs(jobOptions);
				return bound ? j.withAuthority(bound) : j;
			},
			readConversation: (
				ref: ConversationRef,
				readOptions?: ConversationReadOptions,
				signal?: AbortSignal,
			) => port.readConversation(ref, readOptions, effective(signal)),
			observationRevision: (ref: ConversationRef, signal?: AbortSignal) =>
				port.observationRevision(ref, effective(signal)),
			prepareExecution: (ref: ConversationRef, signal?: AbortSignal) =>
				port.prepareExecution(ref, effective(signal)),
			previewConversation: (
				ref: ConversationRef,
				previewOptions?: ConversationPreviewOptions,
				signal?: AbortSignal,
			) => port.previewConversation(ref, previewOptions, effective(signal)),
			readContent: (
				ref: ConversationRef,
				reference: ConversationContentReference,
				range: ConversationContentRange,
				signal?: AbortSignal,
			) => port.readContent(ref, reference, range, effective(signal)),
			writeDisplay: (ref: ConversationRef, input: DisplayWrite, signal?: AbortSignal) =>
				port.writeDisplay(ref, input, effective(signal)),
			createConversation: async (spec: ConversationSpec) => {
				const ref = await port.createConversation(spec);
				await attach(ref);
				return ref;
			},
			catalog: (catalogOptions: CatalogOptions): RuntimeCatalog =>
				wrapCatalog(port.catalog(catalogOptions), bound),
			waitForIdle: () => port.waitForIdle(),
			close,
		});
	}

	return createFacade();
}
