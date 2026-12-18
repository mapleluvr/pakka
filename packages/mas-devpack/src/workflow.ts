import {
	createAuthority,
	createRuntime,
	type Authority,
	type AuthorityHandle,
	type CatalogOptions,
	type ConversationProfile,
	type ConversationRef,
	type HostOptions,
	type Runtime,
	type RuntimeCatalog,
	type RuntimeOptions,
	type RuntimeStore,
} from "@pakka/agent";
import {
	createMas,
	type Admission,
	type Mas,
	type MasGrant,
	type MasOptions,
	type Member,
	type MemberSpec,
} from "@pakka/mas";
import { createMasProfilePacks, validateRetainedMasRoots, type MasProfilePacks } from "./profiles.ts";
import type { MasTelegraphOptions } from "./telegraph.ts";

type HostTool = NonNullable<HostOptions["tools"]>[number];
type StoreOptions = Parameters<Runtime["store"]>[0];

export interface MasWorkflowRole extends Omit<ConversationProfile, "id" | "tools"> {
	/** MAS grants exposed via a MasDevPack for this role. Omit if this role should not receive MAS DevPack tools. */
	readonly grants?: readonly MasGrant[];
	/** Optional MAS Telegraph guidance for this role's DevPack. */
	readonly telegraph?: MasTelegraphOptions;
	/** Additional role-specific tools; may be a static array or a factory receiving the workflow handle. */
	readonly tools?: readonly HostTool[] | ((workflow: MasWorkflow) => readonly HostTool[]);
}

export interface MasWorkflowOptions {
	/** Runtime configuration (role profiles are generated automatically; extra static profiles may be provided). */
	readonly runtime: Omit<RuntimeOptions, "profiles"> & { readonly profiles?: RuntimeOptions["profiles"] };
	/** Single catalog configuration shared by both Runtime.catalog() and createMas(). */
	readonly catalog: CatalogOptions;
	/** Optional shared state store configuration bound to the workflow's authority. */
	readonly store?: StoreOptions;
	/** Optional DevPack operation timeout in milliseconds. */
	readonly operationTimeoutMs?: number;
	/** Named roles defining prompts, MAS grants, telegraph options, and custom tools. */
	readonly roles: Readonly<Record<string, MasWorkflowRole>>;
	/** Root members to bootstrap on creation or validate via validateRetainedMasRoots on reopen. */
	readonly members: readonly MemberSpec[];
	/** Optional passive inform-context options passed to createMas(). */
	readonly informContext?: MasOptions["informContext"];
	/** Optional admission policy installed on the MAS instance after activation. */
	readonly admission?: (request: Admission) => boolean | Promise<boolean>;
}

export interface MasWorkflow extends AsyncDisposable {
	readonly runtime: Runtime;
	readonly catalog: RuntimeCatalog;
	readonly store: RuntimeStore | undefined;
	readonly mas: Mas;
	readonly packs: MasProfilePacks;
	/** Scoped authority handle aborted automatically when close() is called. */
	readonly authority: AuthorityHandle;
	/** Validated/bootstrapped root members. */
	readonly members: readonly Member[];
	/** Convenience map of root member key -> ConversationRef. */
	readonly refs: Readonly<Record<string, ConversationRef>>;
	/** Whether close() has been initiated. */
	readonly closed: boolean;
	/** Connect a MAS client scoped to the workflow's authority (or a narrower child authority). */
	connect(spec: Parameters<Mas["connect"]>[0], authority?: Authority): ReturnType<Mas["connect"]>;
	/**
	 * Fail-closed serialized CAS update against `workflow.store`.
	 * Unconfirmed writes latch an error and are never auto-retried.
	 */
	update<T extends Record<string, unknown> = Record<string, unknown>>(
		change: (current: T) => T,
		authority?: Authority,
	): Promise<T>;
	/** Revoke all DevPacks, abort workflow authority, wait for pending store writes, and close the runtime. Idempotent. */
	close(): Promise<void>;
	[Symbol.asyncDispose](): Promise<void>;
}

/**
 * Single-step MAS workflow builder.
 *
 * Eliminates the circular `() => mas` thunk, duplicate `catalog` options, manual
 * `bootstrap()`/`activate()`/reopen-validation wiring, and manual DevPack revocation loops.
 */
export async function createMasWorkflow(options: MasWorkflowOptions): Promise<MasWorkflow> {
	const controller = new AbortController();
	let closed = false;
	const authority = createAuthority({
		signal: controller.signal,
		verify: () => {
			if (closed || controller.signal.aborted) {
				throw new Error("Workflow authority revoked");
			}
		},
	});

	const grantProfiles: Record<string, readonly MasGrant[]> = {};
	const telegraphByProfile: Record<string, MasTelegraphOptions> = {};
	for (const [id, role] of Object.entries(options.roles)) {
		if (role.grants !== undefined) {
			grantProfiles[id] = [...role.grants];
			if (role.telegraph !== undefined) {
				telegraphByProfile[id] = role.telegraph;
			}
		} else if (role.telegraph !== undefined) {
			throw new Error(`Role "${id}" specifies telegraph options without MAS grants`);
		}
	}

	const packs = createMasProfilePacks({
		profiles: grantProfiles,
		...(options.operationTimeoutMs === undefined ? {} : { operationTimeoutMs: options.operationTimeoutMs }),
		...(Object.keys(telegraphByProfile).length > 0 ? { telegraphByProfile } : {}),
	});

	let runtime: Runtime | undefined;
	let catalog: RuntimeCatalog | undefined;
	let store: RuntimeStore | undefined;
	let mas: Mas | undefined;
	let rootMembers: readonly Member[] = Object.freeze([]);
	let rootRefs: Readonly<Record<string, ConversationRef>> = Object.freeze({});
	let closePromise: Promise<void> | undefined;
	let writes: Promise<unknown> = Promise.resolve();
	let storageError: unknown;

	const close = async () => {
		if (!closePromise) {
			closed = true;
			controller.abort(new Error("Workflow closed"));
			packs.revokeAll();
			closePromise = (async () => {
				await writes;
				if (runtime) {
					await runtime.close();
				}
			})();
		}
		await closePromise;
	};

	const ensureReady = <T>(value: T | undefined, name: string): T => {
		if (value === undefined) throw new Error(`Workflow ${name} not initialized yet`);
		return value;
	};

	const workflow: MasWorkflow = Object.freeze({
		get runtime() {
			return ensureReady(runtime, "runtime");
		},
		get catalog() {
			return ensureReady(catalog, "catalog");
		},
		get store() {
			return store;
		},
		get mas() {
			return ensureReady(mas, "mas");
		},
		packs,
		authority,
		get members() {
			return rootMembers;
		},
		get refs() {
			return rootRefs;
		},
		get closed() {
			return closed;
		},
		connect(spec: Parameters<Mas["connect"]>[0], extraAuthority?: Authority) {
			const client = ensureReady(mas, "mas").connect(spec).withAuthority(authority);
			return extraAuthority ? client.withAuthority(extraAuthority) : client;
		},
		update<T extends Record<string, unknown> = Record<string, unknown>>(
			change: (current: T) => T,
			extraAuthority?: Authority,
		): Promise<T> {
			const baseStore = ensureReady(store, "store");
			const scopedStore = extraAuthority ? baseStore.withAuthority(extraAuthority) : baseStore;
			const pending = writes.then(async () => {
				if (storageError) throw storageError;
				const saved = await scopedStore.snapshot();
				const next = change(structuredClone(saved.data) as T);
				try {
					const committed = await scopedStore.compareAndSet(
						saved.version,
						next as import("@pakka/agent").JsonObject,
					);
					return committed.data as T;
				} catch (error) {
					storageError = error;
					throw error;
				}
			});
			writes = pending.catch(() => {});
			return pending;
		},
		close,
		[Symbol.asyncDispose]: close,
	});

	const builtProfiles: ConversationProfile[] = [];
	for (const [id, role] of Object.entries(options.roles)) {
		const { grants: _grants, telegraph: _telegraph, tools, systemPrompt, ...rest } = role;
		const pack = packs.get(id);
		const customTools = typeof tools === "function" ? tools(workflow) : (tools ?? []);
		const mergedTools = [...(pack?.tools ?? []), ...customTools];
		const mergedPrompt = [systemPrompt, pack?.instructions].filter(Boolean).join("\n\n");
		builtProfiles.push({
			...rest,
			id,
			tools: mergedTools,
			...(mergedPrompt ? { systemPrompt: mergedPrompt } : {}),
		});
	}
	if (options.runtime.profiles?.length) {
		builtProfiles.push(...options.runtime.profiles);
	}

	try {
		runtime = await createRuntime({
			...options.runtime,
			profiles: builtProfiles,
		});
		if (runtime.view().phase !== "ready") {
			throw new Error(`Workflow runtime not ready: ${runtime.view().phase}`);
		}
		catalog = runtime.catalog(options.catalog).withAuthority(authority);
		if (options.store) {
			store = runtime.store(options.store).withAuthority(authority);
		}
		mas = await createMas({
			...options.catalog,
			runtime,
			...(options.informContext ? { informContext: options.informContext } : {}),
		});
		packs.bind(mas);

		const saved = (await mas.view()).members;
		if (options.runtime.reopenSessionFile || saved.length > 0) {
			validateRetainedMasRoots(saved, options.members);
		} else {
			await mas.bootstrap(options.members);
		}
		await mas.activate();
		if (options.admission) {
			mas.setAdmission(options.admission);
		}
		const refreshed = (await mas.view()).members;
		const expectedKeys = new Set(options.members.map((m) => m.key));
		const activeRoots = refreshed.filter((m) => expectedKeys.has(m.key));
		rootMembers = Object.freeze(activeRoots);
		rootRefs = Object.freeze(Object.fromEntries(activeRoots.map((m) => [m.key, m.ref])));
		return workflow;
	} catch (error) {
		await close().catch(() => {});
		throw error;
	}
}
