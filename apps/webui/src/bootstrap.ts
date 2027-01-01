import { createHash } from "node:crypto";
import { join, dirname, basename } from "node:path";
import {
	createRuntime,
	readStoredConversation,
	readStoredRuntimeMetadata,
	type Runtime,
	type ConversationRef,
	type RuntimeOptions,
	type JsonObject,
} from "@pakka/agent";
import {
	createPocketPeople,
	resolveDirectory,
	directoryWithin,
	createPocketWorkspace,
	createPocketCollaboration,
	createPocketCredentials,
	createPocketNotifications,
	type PocketNotifications,
	type PocketNotificationsOptions,
	type PocketCredentials,
	type PocketSession,
	type PocketLoginAuthority,
	type HostLoginAuthority,
} from "@pakka/server/pocket";
import { createPocketHttp, type PocketHttpOptions } from "./http.ts";
import { createPersonalNavigation } from "./navigation.ts";
import { createExtensionHost, type ExtensionSource } from "./extension-host.ts";
import type { ExtensionHost, ExtensionService, PocketServiceContext } from "./backend.ts";
import { createManagedSessions, decodeSessionRegistrations, type ManagedSessions } from "./sessions.ts";
import { observeNotifications } from "./notification-monitor.ts";
import type { ProductModelSource } from "./product-models.ts";
import { createWebUiServices, type WebUiServices } from "./webui-services.ts";
import { createPersonModelDefaults } from "./model-defaults.ts";
import { loadWebUiAssets, type WebUiArtifactSource } from "./assets.ts";
import { defaultWebUiArtifact } from "./default-frontend.ts";
import type { GuiRunningRelease } from "@pakka/protocol/gui";
export type { PocketServiceContext } from "./backend.ts";
export { openProductModels, type ProductModelSource } from "./product-models.ts";
async function childDirectoryRoots(cwd: string, roots: readonly string[]): Promise<readonly string[]> {
	const canonical = await resolveDirectory(cwd, null);
	// Legacy registrations did not store the fixed selection; Runtime must verify the original fingerprints.
	return directoryWithin(canonical, roots) ? roots : [...roots, canonical];
}
import { prepareMods, type Modpack } from "./mod-loader.ts";
import { inspectOriginal, openManagedOriginal } from "./mod-reopen.ts";
/** Trusted offline diagnostic. Never invokes a Backend, loads a Session-provided module or claims a writer. */
export async function inspectModSession(options: PocketProductOptions, childId?: string) {
	const pack = await prepareMods(options.modpack),
		ownerId = productBootstrap(options).ownerId;
	const root = await inspectOriginal({ runtime: options.runtime, pack, ownerId });
	if (childId === undefined || root.sessionId === childId) return root;
	const registry = await readStoredRuntimeMetadata({
		storageDir: dirname(options.runtime.reopenSessionFile!),
		expectedSessionId: root.sessionId,
		stores: [{ namespace: "pocket.sessions", maxBytes: 65536 }],
	});
	const snapshot = registry.stores["pocket.sessions"]!;
	const row = decodeSessionRegistrations(snapshot.data, snapshot.version).find(
		(r) => r.status === "ready" && r.id === childId,
	);
	if (!row?.bootstrap || basename(childId) !== childId) throw Error("Fixed child registration required");
	const runtime = {
		...options.runtime,
		...row.bootstrap,
		reservedSessionId: childId,
		reopenSessionFile: join(options.runtime.dataDir, "sessions", childId, "main.sqlite"),
	};
	return inspectOriginal({ runtime, pack, ownerId, controller: root.sessionId });
}
export { lockMod } from "./mod-loader.ts";
export { SessionReopenBlocked, SessionWriterUnavailable } from "./mod-reopen.ts";
export type { Modpack, ModSource, ModAssembly, ModLock, ModIssue } from "./mod-loader.ts";

export interface PocketProductOptions {
	/** Recovery launches retain existing claims in every managed storage domain. */
	readonly retainWriters?: boolean;
	readonly modpack?: Modpack;
	readonly runtime: RuntimeOptions;
	/** Trusted OS-enrolled authority shared with a separately running host controller. */
	readonly loginAuthority?: PocketLoginAuthority;
	readonly hostManagement?: {
		readonly authority: HostLoginAuthority;
		readonly targetId: string;
		readonly endpoint: string;
		readonly certificateSha256?: string;
		readonly certificatePem?: string;
	};
	/** Trusted native configuration service, never supplied through browser RPC. */
	readonly modelConfiguration?: ProductModelSource;
	/** Trusted fixed frontend override. Omitted uses the artifact bundled with this product. */
	readonly frontend?: WebUiArtifactSource;
	/** Set by the local launcher to publish per-boot CLI pairing control. */
	readonly pairOwnerFile?: string;
	/** Trusted launcher lifecycle hooks for the private loopback control listener. */
	readonly onLocalStop?: () => void | Promise<void>;
	readonly isLocalReady?: () => boolean;
	/** Captured by the trusted launcher before Runtime opens; never a live selection read. */
	readonly runningRelease?: GuiRunningRelease | null;
	readonly owner: string;
	readonly initial?: readonly { readonly name: string; readonly profile: string }[];
	readonly profiles?: readonly string[];
	readonly extensions?: readonly ExtensionSource[];
	/** Host-selected push destinations and TLS authority; browser device registration cannot extend them. */
	readonly notifications?: Omit<PocketNotificationsOptions, "runtime" | "people" | "namespace">;
	/** Trusted composition only. Never an action/RPC callback; handlers receive bound services instead. */
	readonly extensionServices?:
		| Readonly<Record<string, ExtensionService>>
		| ((
				context: PocketServiceContext,
		  ) => Readonly<Record<string, ExtensionService>> | Promise<Readonly<Record<string, ExtensionService>>>);
	readonly transport?: Omit<
		PocketHttpOptions,
		| "runtime"
		| "people"
		| "workspace"
		| "collaboration"
		| "credentials"
		| "modelConfiguration"
		| "webuiServices"
		| "localPairing"
		| "hostManagement"
		| "notifications"
		| "assets"
		| "workers"
		| "extensions"
	>;
}
export function productBootstrap(options: PocketProductOptions) {
	const initial = options.initial ?? [],
		profiles = [...(options.profiles ?? ["default"])];
	if (
		!options.owner.trim() ||
		initial.length > 64 ||
		!profiles.length ||
		profiles.length > 64 ||
		new Set(profiles).size !== profiles.length ||
		profiles.some(
			(profile) => !["default", ...(options.runtime.profiles?.map((p) => p.id) ?? [])].includes(profile),
		) ||
		initial.some((row) => !profiles.includes(row.profile))
	)
		throw new Error("Invalid approved WebUI product configuration");
	const fingerprint = createHash("sha256")
		.update(JSON.stringify({ owner: options.owner, initial, profiles }))
		.digest("hex");
	return {
		initial,
		profiles,
		fingerprint,
		ownerId(data: JsonObject, conversationIds: readonly string[]) {
			if (
				Object.keys(data).sort().join(",") !== "fingerprint,initial,ownerId,phase,schema" ||
				data.schema !== 2 ||
				typeof data.ownerId !== "string" ||
				!/^[a-zA-Z0-9][-a-zA-Z0-9._:]{0,127}$/.test(data.ownerId) ||
				data.phase !== "ready" ||
				data.fingerprint !== fingerprint ||
				!Array.isArray(data.initial) ||
				data.initial.length !== initial.length ||
				data.initial.some((id) => typeof id !== "string" || !conversationIds.includes(id))
			)
				throw new Error(
					"WebUI initialization unavailable or configuration conflict; explicit reconciliation required",
				);
			return data.ownerId;
		},
	};
}
export async function childRuntimeOptions(
	cwd: string,
	cwdRoots: readonly string[] | undefined,
	roots: readonly string[],
) {
	if (cwdRoots && (await resolveDirectory(cwd, cwdRoots)) !== cwd)
		throw Error("Fixed Session directory changed");
	return { cwd, cwdRoots: cwdRoots ?? (await childDirectoryRoots(cwd, roots)) };
}
/** Trusted composition entry. initialOwner is delivered to the local caller only, never an unauthenticated HTTP response. */
export async function startPocket(options: PocketProductOptions) {
	const prepared = await prepareMods(options.modpack);
	const bootstrap = productBootstrap(options),
		{ initial, profiles, fingerprint } = bootstrap;
	const frontend = await loadWebUiAssets(options.frontend ?? defaultWebUiArtifact());
	if (frontend.manifest.entry !== "/")
		throw new Error("The product requires a declared frontend HTML entry at /");
	const assets = frontend.assets;
	const bootstrapCredential =
		options.runtime.resolveApiKey ??
		(() => {
			if (!options.runtime.apiKey) throw new Error("Legacy provider credential is unavailable");
			return options.runtime.apiKey;
		});
	let credentials: PocketCredentials | undefined;
	const openRuntime = (config: RuntimeOptions, controller?: string, check?: () => void) =>
		options.modpack
			? openManagedOriginal({
					runtime: config,
					controller,
					check,
					pack: prepared,
					retainWriters: options.retainWriters,
					ownerId: bootstrap.ownerId,
				})
			: createRuntime(config);
	const runtime = await openRuntime({
		...options.runtime,
		observation: options.runtime.observation ?? "lazy",
		resolveApiKey: async () => {
			if (!credentials) throw new Error("Private configuration is not yet bound");
			return credentials.resolve();
		},
	});
	let sessions: ManagedSessions | undefined;
	const runtimeFor = (ref: Pick<ConversationRef, "sessionId">): Runtime => {
		if (ref.sessionId === runtime.view().sessionId) return runtime;
		if (!sessions) throw Error("Managed Session directory unavailable");
		return sessions.runtimeFor(ref);
	};
	let http: Awaited<ReturnType<typeof createPocketHttp>> | undefined,
		notifications: PocketNotifications | undefined,
		webuiServices: WebUiServices | undefined,
		extensions: ExtensionHost | undefined,
		services: Readonly<Record<string, ExtensionService>> | undefined,
		servicesDisposed = false;
	const monitors = new Map<string, { close(): Promise<void> }>();
	async function releaseServices() {
		if (servicesDisposed) return;
		servicesDisposed = true;
		let failed = false;
		try {
			await extensions?.close();
		} catch {
			failed = true;
		}
		try {
			await webuiServices?.close();
		} catch {
			failed = true;
		}
		for (const monitor of monitors.values()) {
			try {
				await monitor.close();
			} catch {
				failed = true;
			}
		}
		try {
			await notifications?.dispose();
		} catch {
			failed = true;
		}
		for (const service of [...new Set(Object.values(services ?? {}))].reverse()) {
			try {
				await service.dispose?.();
			} catch {
				failed = true;
			}
		}
		try {
			await sessions?.close();
		} catch {
			failed = true;
		}
		if (failed) throw Error("WebUI service shutdown unconfirmed");
	}
	try {
		let issueLocalDevice: ((ownerId: string) => Promise<PocketSession>) | undefined;
		if (
			options.hostManagement &&
			options.loginAuthority &&
			options.loginAuthority !== options.hostManagement.authority
		)
			throw new Error("Host management must share the login authority");
		const people = await createPocketPeople({
			loginAuthority: options.hostManagement?.authority ?? options.loginAuthority,
			bindLocalDeviceIssuer: options.pairOwnerFile
				? (issue) => {
						issueLocalDevice = issue;
					}
				: undefined,
			runtime,
			namespace: "pocket.people",
			resources: () => (sessions?.runtimes() ?? [runtime]).flatMap((value) => value.view().conversations),
		});
		const store = runtime.store({ namespace: "pocket.bootstrap", maxBytes: 65536 });
		const [collaboration, loadedCredentials, saved] = await Promise.all([
			createPocketCollaboration({
				runtime,
				runtimeFor,
				people,
				namespace: "pocket.collaboration",
			}),
			createPocketCredentials({
				runtime,
				people,
				namespace: "pocket.credentials",
				bootstrap: bootstrapCredential,
			}),
			store.snapshot(),
		]);
		credentials = loadedCredentials;
		const personDefaults = createPersonModelDefaults({ runtime, people });
		const selectionRoots = (ceiling: readonly string[] = profiles) =>
			runtime.directorySelectionRoots(ceiling);
		const retryDefaults = runtime.generationRetry;
		const workspaceFor = (runtime: Runtime) =>
			createPocketWorkspace({
				runtime,
				people,
				catalog: { namespace: "pocket.workspace", maxPending: 32 },
				retryDefaults,
				profileCeiling: () => profiles,
				directoryRoots: selectionRoots,
				creationDefaults: async (actor, input) => {
					if (input.profile !== "default" || input.configuration?.model !== undefined) return undefined;
					const value = await personDefaults.read(actor);
					if (value.model === null && value.thinkingLevel === null) return undefined;
					return {
						...(value.model
							? { model: `${encodeURIComponent(value.model.provider)}/${value.model.id}` }
							: {}),
						...(value.thinkingLevel === null ? {} : { thinkingLevel: value.thinkingLevel }),
					};
				},
				beforeInput: (actor, ref) => collaboration.checkInput(actor, ref),
				// Native jobs retain the creator, not a browser session; enforce the same current driver lease.
				beforeScheduledInput: (actorId, ref) => collaboration.checkScheduledInput(actorId, ref),
			});
		const rootWorkspace = workspaceFor(runtime);
		let workspace = rootWorkspace;
		let initialOwner: PocketSession | null = null;
		let ownerId: string;
		const ready = () => {
			if (runtime.view().phase !== "ready") throw new Error("WebUI runtime unavailable");
		};
		if (saved.version === 0) {
			if (options.runtime.reopenSessionFile)
				throw new Error("Reopened storage has no confirmed WebUI product identity");
			await store.compareAndSet(0, { schema: 1, phase: "initializing", fingerprint }, ready);
			initialOwner = await people.initializeOwner(options.owner);
			ownerId = initialOwner.person.id;
			const actor = await people.authenticate(initialOwner.token),
				client = workspace.bind(actor),
				ids: string[] = [];
			for (let index = 0; index < initial.length; index++) {
				const ref = await client.create({ requestId: `initial.${index}`, ...initial[index]! });
				ids.push(ref.conversationId);
			}
			const current = await store.snapshot();
			await store.compareAndSet(
				current.version,
				{ schema: 2, phase: "ready", fingerprint, initial: ids, ownerId },
				ready,
			);
		} else {
			const data: JsonObject = saved.data;
			ownerId = bootstrap.ownerId(
				data,
				runtime.view().conversations.map((ref) => ref.conversationId),
			);
		}
		sessions = await createManagedSessions({
			runtime,
			people,
			workspace: rootWorkspace,
			workspaceFor,
			profiles,
			readStored: (reference, query, check, signal) =>
				readStoredConversation(
					{
						sessionFile: join(options.runtime.dataDir, "sessions", reference.sessionId, "main.sqlite"),
						reference: { sessionId: reference.sessionId, conversationId: reference.conversationId },
						check,
						signal,
					},
					query,
				),
			open: async ({ id, cwd, cwdRoots, reopen, check }) => {
				const child = await openRuntime(
					{
						...options.runtime,
						observation: options.runtime.observation ?? "lazy",
						dataDir: options.runtime.dataDir,
						...(await childRuntimeOptions(cwd, cwdRoots, runtime.directoryRoots(profiles))),
						reservedSessionId: id,
						reopenSessionFile: reopen
							? join(options.runtime.dataDir, "sessions", id, "main.sqlite")
							: undefined,
						resolveApiKey: () => credentials!.resolve(),
					},
					runtime.view().sessionId,
					check,
				);
				if (notifications) {
					try {
						await monitors.get(id)?.close();
						monitors.set(id, await observeNotifications(child, notifications));
					} catch (failure) {
						await child.close();
						throw failure;
					}
				}
				return child;
			},
		});
		workspace = sessions.workspace;
		notifications = await createPocketNotifications({
			endpointOrigins: [
				"https://fcm.googleapis.com",
				"https://updates.push.services.mozilla.com",
				"https://web.push.apple.com",
			],
			...options.notifications,
			runtime,
			runtimeFor,
			people,
			namespace: "pocket.notifications",
		});
		const monitorResults = await Promise.allSettled(
			sessions.runtimes().map(async (source) => {
				const monitor = await observeNotifications(source, notifications!);
				monitors.set(source.view().sessionId, monitor);
			}),
		);
		const monitorFailure = monitorResults.find((result) => result.status === "rejected");
		if (monitorFailure?.status === "rejected") throw monitorFailure.reason;
		services =
			typeof options.extensionServices === "function"
				? await options.extensionServices(
						Object.freeze({ runtime, runtimeFor, people, workspace, notifications, ownerId }),
					)
				: options.extensionServices;
		ready();
		for (const service of Object.values(services ?? {})) {
			if (service.conversations) {
				if (!workspace.registerResources) throw Error("Workspace cannot register Conversation sources");
				workspace.registerResources(service.conversations);
			}
		}
		const [extResult, svcResult] = await Promise.allSettled([
			createExtensionHost({
				runtime,
				runtimeFor,
				people,
				workspace,
				sources: options.extensions ?? [],
				prepared,
				captureInference: options.modelConfiguration?.captureInference,
				services,
			}).then((value) => (extensions = value)),
			createWebUiServices({
				materialApi: 1,
				runtime,
				people,
				workspace,
				collaboration,
				notifications,
				sessions,
				models: options.modelConfiguration,
				defaults: personDefaults,
			}).then((value) => (webuiServices = value)),
		]);
		if (extResult.status === "rejected") throw extResult.reason;
		if (svcResult.status === "rejected") throw svcResult.reason;
		const resolvedExtensions = extResult.value;
		const resolvedWebUiServices = svcResult.value;
		extensions = resolvedExtensions;
		webuiServices = resolvedWebUiServices;
		http = await createPocketHttp({
			...options.transport,
			hostManagement: options.hostManagement && {
				targetId: options.hostManagement.targetId,
				endpoint: options.hostManagement.endpoint,
				certificateSha256: options.hostManagement.certificateSha256,
				certificatePem: options.hostManagement.certificatePem,
				issue: (loginId, personId) => options.hostManagement!.authority.issue(loginId, personId),
			},
			dataDir: options.runtime.dataDir,
			localPairing:
				options.pairOwnerFile && issueLocalDevice
					? {
							dataDir: options.runtime.dataDir,
							ownerFile: options.pairOwnerFile,
							redeem: () => issueLocalDevice!(ownerId),
							stop: options.onLocalStop,
							ready: options.isLocalReady,
							runningRelease: options.runningRelease,
						}
					: undefined,
			ownerId,
			runtime,
			people,
			workspace,
			sessions,
			navigation: createPersonalNavigation({ runtime, people, workspace }),
			collaboration,
			credentials,
			modelConfiguration: options.modelConfiguration,
			webuiServices: resolvedWebUiServices,
			notifications,
			extensions: resolvedExtensions,
			assets,
			inlineStyleHashes: frontend.manifest.inlineStyleHashes,
			workers: frontend.manifest.workers,
		});
		let closed = false;
		return Object.freeze({
			runtime,
			people,
			workspace,
			sessions,
			collaboration,
			extensions: resolvedExtensions,
			assembly: () => resolvedExtensions.assembly!(),
			http,
			initialOwner,
			close: async () => {
				if (closed) return;
				closed = true;
				let failure: unknown;
				let failed = false;
				const recordFailure = (error: unknown) => {
					if (!failed) {
						failed = true;
						failure = error;
					}
				};
				try {
					await http?.close({ deferControl: true });
				} catch (error) {
					recordFailure(error);
				}
				try {
					await releaseServices();
				} catch (error) {
					recordFailure(error);
				}
				try {
					await runtime.close();
				} catch (error) {
					recordFailure(error);
				}
				try {
					await http?.closeControl?.({ preserveRecord: failed });
				} catch (error) {
					recordFailure(error);
				}
				if (failed) throw failure;
			},
		});
	} catch (error) {
		try {
			await http?.close({ deferControl: true });
		} finally {
			try {
				await releaseServices();
			} finally {
				try {
					await runtime.close();
				} finally {
					await http?.closeControl?.({ preserveRecord: true });
				}
			}
		}
		throw error;
	}
}
