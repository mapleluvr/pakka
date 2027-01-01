import { DurableAdapter, type ManagedAdapterPort } from "./durable-adapter.ts";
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
	let runtime!: Runtime;
	const setups = new Map<
		string,
		{ incarnation: string; ready: Promise<void>; dispose?: () => void | Promise<void> }
	>();
	async function setup(ref: ConversationRef, host: Host) {
		if (!options.setupConversation) return;
		const previous = setups.get(ref.key);
		if (previous?.incarnation === ref.incarnation) return previous.ready;
		const entry: { incarnation: string; ready: Promise<void>; dispose?: () => void | Promise<void> } = {
			incarnation: ref.incarnation,
			ready: Promise.resolve(),
		};
		setups.set(ref.key, entry);
		entry.ready = (async () => {
			if (previous) {
				await previous.ready;
				await previous.dispose?.();
				previous.dispose = undefined;
			}
			port.validateReference(ref);
			const dispose = await options.setupConversation!({ runtime, target: Object.freeze({ ...ref }), host });
			if (dispose) entry.dispose = dispose;
			port.validateReference(ref);
		})();
		return entry.ready;
	}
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
			await setup(ref, existing.host);
			return existing.host;
		}
		const attaching = pending.get(ref.key);
		if (attaching) return attaching;
		const operation = createHostWithAdapter(
			await port.optionsFor(ref),
			(_opts, notify, control) => port.attach(ref, notify, control),
			2,
		)
			.then(async (host) => {
				hosts.set(ref.key, { incarnation: ref.incarnation, host });
				await setup(ref, host);
				return host;
			})
			.finally(() => {
				pending.delete(ref.key);
			});
		pending.set(ref.key, operation);
		return operation;
	}
	let closing: Promise<void> | undefined;
	runtime = Object.freeze({
		root: () => root,
		generationRetry: port.generationRetry,
		primaryWork: port.primaryWork,
		continuePrimary: port.continuePrimary,
		refreshContextSources: port.refreshContextSources,
		observeConversation: port.observeConversation,
		view: () => port.view(),
		budgetPolicy: (check: () => void) => port.budgetPolicy(check),
		changeBudget: (input: RuntimeBudgetChange, check: () => void) => port.changeBudget(input, check),
		budgetReceipt: (identity: Pick<RuntimeBudgetChange, "actorId" | "requestId">, check: () => void) =>
			port.budgetReceipt(identity, check),
		budgetHistory: (query: RuntimeBudgetQuery, check: () => void) => port.budgetHistory(query, check),
		profileChoices: () => port.profileChoices(),
		modelChoices: () => port.modelChoices(),
		modelCatalogReadiness: () => port.modelCatalogReadiness(),
		prepareModels: () => port.prepareModels(),
		modelAllowed: (selection: string) => port.modelAllowed(selection),
		configuration: (ref: ConversationRef) => port.configuration(ref),
		composedProfile: (ref: ConversationRef, check: () => void) => port.composedProfile(ref, check),
		directoryRoots: (profiles?: readonly string[]) => port.directoryRoots(profiles),
		directorySelectionRoots: (profiles?: readonly string[]) => port.directorySelectionRoots(profiles),
		conversation: attach,
		store: (options: RuntimeStoreOptions) => port.store(options),
		records: (options: RuntimeRecordsOptions) => port.records(options),
		artifactHistory: (ref: ConversationRef, strategyId: string, check: () => void) =>
			port.artifactHistory(ref, strategyId, check),
		historicalWork: (options: import("./historical-types.ts").HistoricalWorkOptions) =>
			port.historicalWork(options),
		readHistoricalEntry: (
			ref: ConversationRef,
			input: import("./types.ts").HistoricalEntryInput,
			check: () => void,
		) => port.readHistoricalEntry(ref, input, check),
		jobs: (options: RuntimeJobOptions) => port.jobs(options),
		readConversation: (ref: ConversationRef, check: () => void, options?: ConversationReadOptions) =>
			port.readConversation(ref, check, options),
		observationRevision: (ref: ConversationRef, check: () => void) => port.observationRevision(ref, check),
		prepareHistory: port.prepareHistory,
		prepareExecution: (ref: ConversationRef, check: () => void) => port.prepareExecution(ref, check),
		readAssistantText: (
			ref: ConversationRef,
			check: () => void,
			request: import("./types.ts").AssistantTextRequest,
		) => port.readAssistantText(ref, check, request),
		readTranscript: (
			ref: ConversationRef,
			check: () => void,
			request: import("./types.ts").TranscriptRequest,
			signal?: AbortSignal,
		) => port.readTranscript(ref, check, request, signal),
		previewConversation: (ref: ConversationRef, check: () => void, options?: ConversationPreviewOptions) =>
			port.previewConversation(ref, check, options),
		readContent: (
			ref: ConversationRef,
			reference: ConversationContentReference,
			range: ConversationContentRange,
			check: () => void,
		) => port.readContent(ref, reference, range, check),
		writeDisplay: (ref: ConversationRef, input: DisplayWrite, check: () => void) =>
			port.writeDisplay(ref, input, check),
		createConversation: async (spec: ConversationSpec) => {
			const ref = await port.createConversation(spec);
			await attach(ref);
			return ref;
		},
		catalog: (options: CatalogOptions): RuntimeCatalog => {
			const catalog = port.catalog(options);
			return Object.freeze({
				...catalog,
				configureProfile: async (...args: Parameters<RuntimeCatalog["configureProfile"]>) => {
					const member = await catalog.configureProfile(...args);
					await attach(member.ref);
					return member;
				},
				configureAgent: async (
					ref: ConversationRef,
					change: ConversationConfigurationChange,
					check: () => void,
					request?: CatalogConfigurationIdentity,
					expectedCwd?: string,
				) => {
					const member = await catalog.configureAgent(ref, change, check, request, expectedCwd);
					await attach(member.ref);
					return member;
				},
				configure: async (
					ref: ConversationRef,
					profile: string,
					check: () => void,
					request?: CatalogConfigurationIdentity,
					expectedCwd?: string,
				) => {
					const member = await catalog.configure(ref, profile, check, request, expectedCwd);
					await attach(member.ref);
					return member;
				},
				enroll: async (specs: readonly CatalogEnroll[], check: () => void) => {
					const members = await catalog.enroll(specs, check);
					for (const member of members) await attach(member.ref);
					check();
					return members;
				},
			});
		},
		admitFacet: (ref: ConversationRef, opts: Parameters<Runtime["admitFacet"]>[1], check: () => void) =>
			port.admitFacet(ref, opts, check),
		waitForIdle: () => port.waitForIdle(),
		close: () =>
			(closing ??= (async () => {
				port.closeObservations();
				await Promise.allSettled([...setups.values()].map((entry) => entry.ready));
				const cleanup = await Promise.allSettled([...setups.values()].map((entry) => entry.dispose?.()));
				const results = await Promise.allSettled([...hosts.values()].map(({ host }) => host.dispose()));
				await port.close();
				const failure = [...cleanup, ...results].find((result) => result.status === "rejected");
				if (failure?.status === "rejected") throw failure.reason;
			})()),
	});
	// Restore every approved authority before returning a progress-enabling facade.
	try {
		for (const ref of port.view().conversations) await attach(ref);
	} catch (error) {
		await runtime.close();
		throw error;
	}
	return runtime;
}
