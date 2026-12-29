import { createInferenceAccess } from "./inference-access.ts";
import { dormantProvider, ensureBuiltinProviders, untrustedProviders } from "./provider-routes.ts";
import { mkdir, readFile, rename, rm } from "node:fs/promises";
import { readModelFile } from "./model-configuration-file.ts";
import { privateDirectory, writePrivateText } from "./private-files.ts";
import { randomUUID } from "node:crypto";
import { join, resolve } from "node:path";
import type { ModelRuntime, SettingsManager } from "@earendil-works/pi-coding-agent";
import {
	createModels,
	InMemoryCredentialStore,
	getSupportedThinkingLevels,
	type Models,
	type ModelThinkingLevel,
} from "@earendil-works/pi-ai";
import type { ModelDTO } from "@pakka/agent";
import {
	createProductAuth,
	type ProductAuthControl,
	type ProductModelAuthority,
} from "./product-model-auth.ts";

export interface ProductModelDefaults {
	readonly model?: string;
	readonly thinkingLevel?: ModelThinkingLevel;
}
export interface ProductModelStatus {
	readonly sources: {
		readonly agentDir: string;
		readonly models: string;
		readonly auth: string;
		readonly settings: string;
	};
	readonly defaults: ProductModelDefaults;
	readonly issues: readonly { readonly source: "models" | "settings"; readonly code: "unavailable" }[];
}
export interface ProductModelQuery {
	readonly provider?: string;
	readonly query?: string;
	readonly availableOnly?: boolean;
	readonly offset?: number;
	readonly limit?: number;
	readonly revision?: string;
}
export interface ProductModelPage {
	readonly revision: string;
	readonly models: readonly ModelDTO[];
	readonly total: number;
	readonly nextOffset?: number;
}
export interface ProductModelControl {
	readonly auth: ProductAuthControl;
	status(): ProductModelStatus;
	catalog(query: ProductModelQuery): ProductModelPage;
	baseline(provider: string, model: string): Promise<{ contextWindow?: number; maxTokens?: number }>;
	refresh(): Promise<ProductModelStatus>;
}
export interface ProductModelSource {
	/** Trusted configuration adapter only; never publish this local path to browsers. */
	readonly configurationPath: string;
	/** Trusted bootstrap getter, never included in an operational DTO. */
	models(): Models;
	/** Bootstrap-only access generation. A pending refresh or provider login/logout has no send permit. */
	configuredInferenceRevision?(provider: string): string | undefined;
	/** Excludes account logins while moving a custom route; absent or unverified metadata denies the move. */
	holdUncredentialedRoutes?(ids: readonly string[]): Promise<(() => void) | undefined>;
	captureInference?: ReturnType<typeof createInferenceAccess>["capture"];
	refreshCatalog?: Models["refresh"];
	defaults(): ProductModelDefaults;
	/** Current readiness of the native model catalog ("preparing" | "ready" | "unavailable"). */
	readiness(): "preparing" | "ready" | "unavailable";
	/** Await completion of deferred native ModelRuntime initialization and return current readiness. */
	ensureReady(): Promise<"ready" | "unavailable">;
	/** Kick off background initialization without blocking startup readiness. */
	startWarmup?: () => void;
	bind(authority: ProductModelAuthority): ProductModelControl;
	close(): Promise<void>;
}

function frozen<T>(value: T): T {
	const result = structuredClone(value);
	function freeze(item: unknown): void {
		if (!item || typeof item !== "object") return;
		for (const child of Object.values(item)) freeze(child);
		Object.freeze(item);
	}
	freeze(result);
	return result;
}

const VALID_THINKING_LEVELS = new Set<string>(["off", "minimal", "low", "medium", "high", "xhigh"]);

async function readBootstrapDefaults(settingsPath: string): Promise<{
	defaults: ProductModelDefaults;
	unavailable: boolean;
}> {
	try {
		const raw = await readFile(settingsPath, "utf8");
		const parsed: unknown = JSON.parse(raw.replace(/^\uFEFF/, ""));
		if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
			return { defaults: frozen({}), unavailable: true };
		}
		const obj = parsed as Record<string, unknown>;
		const defaultProvider = typeof obj.defaultProvider === "string" ? obj.defaultProvider : undefined;
		const defaultModel = typeof obj.defaultModel === "string" ? obj.defaultModel : undefined;
		const defaultThinkingLevel =
			typeof obj.defaultThinkingLevel === "string" && VALID_THINKING_LEVELS.has(obj.defaultThinkingLevel)
				? (obj.defaultThinkingLevel as ModelThinkingLevel)
				: undefined;
		return {
			defaults: frozen({
				...(defaultProvider && defaultModel
					? { model: `${encodeURIComponent(defaultProvider)}/${defaultModel}` }
					: {}),
				...(defaultThinkingLevel ? { thinkingLevel: defaultThinkingLevel } : {}),
			}),
			unavailable: false,
		};
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ENOENT") {
			return { defaults: frozen({}), unavailable: false };
		}
		return { defaults: frozen({}), unavailable: true };
	}
}

/** Configuration loading is trusted bootstrap work; native execution/storage stay in the agent adapter. */
export async function openProductModels(options: {
	agentDir: string;
	cwd: string;
	/** Defer importing pi-coding-agent and ModelRuntime until warmup or first model-dependent use. */
	defer?: boolean;
}): Promise<ProductModelSource> {
	const agentDir = resolve(options.agentDir);
	const resolvedCwd = resolve(options.cwd);
	const sources = frozen({
		agentDir,
		models: join(agentDir, "models.json"),
		auth: join(agentDir, "auth.json"),
		settings: join(agentDir, "settings.json"),
	});
	// Pi may reread its modelsPath on catalog refresh and login. Give every native operation
	// the exact checked bytes, including while an external editor replaces the source file.
	const staging = join(agentDir, ".pakka-webui-model-edits"),
		snapshot = join(staging, "runtime-" + randomUUID() + ".json");
	let digest: string | undefined;
	let dormant = new Set<string>();
	let settings: SettingsManager | undefined;
	const empty = createModels();
	const lifetime = new AbortController();
	let runtime: ModelRuntime | undefined;
	let modelsUnavailable = false;
	let settingsUnavailable = false;
	let bootstrapDefaults: ProductModelDefaults = frozen({});
	let rows: readonly ModelDTO[] = [];
	let revision = randomUUID();
	const access = createInferenceAccess();
	let closed = false;
	let closing: Promise<void> | undefined;
	let pending = Promise.resolve();
	let initialized = false;
	let initializing: Promise<void> | undefined;
	function ready() {
		if (closed) throw new Error("Model configuration is closed");
	}
	function defaults(): ProductModelDefaults {
		ready();
		if (!settings) return bootstrapDefaults;
		const value = settings.getGlobalSettings();
		return frozen({
			...(value.defaultProvider && value.defaultModel
				? { model: `${encodeURIComponent(value.defaultProvider)}/${value.defaultModel}` }
				: {}),
			...(value.defaultThinkingLevel ? { thinkingLevel: value.defaultThinkingLevel } : {}),
		});
	}
	function publish() {
		const available = new Set(
			runtime?.getAvailableSnapshot().map((model) => `${encodeURIComponent(model.provider)}/${model.id}`),
		);
		rows = frozen(
			(runtime?.getModels() ?? [])
				.map((model): ModelDTO => {
					const key = `${encodeURIComponent(model.provider)}/${model.id}`;
					return {
						key,
						provider: model.provider,
						model: model.id,
						name: model.name,
						reasoning: model.reasoning,
						thinkingLevels: getSupportedThinkingLevels(model),
						input: [...model.input],
						contextWindow: model.contextWindow,
						maxOutputTokens: model.maxTokens,
						cost: {
							input: model.cost.input,
							output: model.cost.output,
							cacheRead: model.cost.cacheRead,
							cacheWrite: model.cost.cacheWrite,
						},
						available: available.has(key),
					};
				})
				.sort((a, b) => a.key.localeCompare(b.key)),
		);
		revision = randomUUID();
	}
	async function ensureSettings(): Promise<SettingsManager> {
		if (settings) return settings;
		const { SettingsManager: SettingsManagerCtor } = await import("@earendil-works/pi-coding-agent");
		if (!settings) {
			settings = SettingsManagerCtor.create(resolvedCwd, agentDir, { projectTrusted: false });
			settingsUnavailable = settings.drainErrors().length > 0;
		}
		return settings;
	}
	async function load() {
		const signal = AbortSignal.any([lifetime.signal, AbortSignal.timeout(10000)]);
		try {
			const [{ ModelRuntime: ModelRuntimeCtor }, file] = await Promise.all([
				import("@earendil-works/pi-coding-agent"),
				readModelFile(sources.models),
				ensureBuiltinProviders(),
			]);
			if (closed || lifetime.signal.aborted) return;
			const blocked = new Set(await untrustedProviders(file.document));
			const providers = { ...(file.document.providers as Record<string, unknown>) };
			for (const id of blocked) delete providers[id];
			if (file.digest !== digest) {
				await mkdir(agentDir, { recursive: true, mode: 0o700 });
				await privateDirectory(staging);
				const temporary = snapshot + ".next";
				try {
					await writePrivateText(
						temporary,
						blocked.size
							? JSON.stringify({ ...file.document, providers })
							: file.digest === "missing"
								? '{"providers":{}}'
								: file.content,
					);
					await rename(temporary, snapshot);
				} finally {
					await rm(temporary, { force: true });
				}
				digest = file.digest;
			}
			if (runtime) {
				const result = await runtime.refresh({ allowNetwork: false, signal });
				modelsUnavailable = result.aborted || result.errors.size > 0 || !!runtime.getError();
			} else {
				runtime = await ModelRuntimeCtor.create({
					authPath: sources.auth,
					modelsPath: snapshot,
					modelsStorePath: join(agentDir, "models-store.json"),
					allowModelNetwork: false,
					signal,
				});
				modelsUnavailable = signal.aborted || !!runtime.getError();
			}
			const native = runtime;
			for (const id of blocked) if (!dormant.has(id)) native.registerNativeProvider(dormantProvider(id));
			for (const id of dormant) if (!blocked.has(id)) native.unregisterProvider(id);
			dormant = blocked;
		} catch {
			// Upstream errors can contain configuration fragments or credential objects.
			modelsUnavailable = true;
		}
		publish();
	}
	function readiness(): "preparing" | "ready" | "unavailable" {
		if (closed) return "unavailable";
		if (!initialized) return "preparing";
		return modelsUnavailable ? "unavailable" : "ready";
	}
	async function ensureReady(): Promise<"ready" | "unavailable"> {
		if (closed) return "unavailable";
		if (!initialized) {
			if (!initializing) {
				const run = pending.then(async () => {
					if (initialized || closed) return;
					await ensureSettings();
					if (closed) return;
					await load();
					initialized = true;
				});
				pending = run.catch(() => {});
				initializing = run.finally(() => {
					initializing = undefined;
				});
			}
			await initializing;
		}
		return readiness() === "ready" ? "ready" : "unavailable";
	}
	function startWarmup(): void {
		if (initialized || closed || initializing) return;
		void ensureReady().catch(() => {});
	}
	function status(): ProductModelStatus {
		ready();
		return frozen({
			sources,
			defaults: defaults(),
			issues: [
				...(modelsUnavailable ? [{ source: "models" as const, code: "unavailable" as const }] : []),
				...(settingsUnavailable ? [{ source: "settings" as const, code: "unavailable" as const }] : []),
			],
		});
	}
	function catalog(query: ProductModelQuery): ProductModelPage {
		ready();
		const offset = query.offset ?? 0,
			limit = query.limit ?? 50;
		if (
			!Number.isSafeInteger(offset) ||
			offset < 0 ||
			!Number.isSafeInteger(limit) ||
			limit < 1 ||
			limit > 100 ||
			(query.query !== undefined && (typeof query.query !== "string" || query.query.length > 256)) ||
			(query.provider !== undefined && (typeof query.provider !== "string" || query.provider.length > 256))
		)
			throw new Error("Invalid model catalogue query");
		if (query.revision !== undefined && query.revision !== revision)
			throw new Error("Model catalogue changed; restart the search");
		const search = query.query?.trim().toLowerCase();
		const matches = rows.filter(
			(model) =>
				(!query.provider || model.provider === query.provider) &&
				(!query.availableOnly || model.available) &&
				(!search || `${model.key} ${model.name}`.toLowerCase().includes(search)),
		);
		return frozen({
			revision,
			total: matches.length,
			models: matches.slice(offset, offset + limit),
			...(offset + limit < matches.length ? { nextOffset: offset + limit } : {}),
		});
	}
	const auth = createProductAuth({
		blocked: (id) => dormant.has(id),
		runtime: () => runtime,
		signal: lifetime.signal,
		changing: (provider) => {
			const finish = access.changing(provider);
			return () => {
				finish();
				publish();
			};
		},
		getDeviceId: () => {
			if (!settings) throw new Error("Settings manager is not yet ready");
			return settings.getOrCreateDeviceId();
		},
	});
	if (options.defer) {
		const quick = await readBootstrapDefaults(sources.settings);
		bootstrapDefaults = quick.defaults;
		settingsUnavailable = quick.unavailable;
	} else {
		await ensureReady();
	}
	return Object.freeze({
		configurationPath: sources.models,
		holdUncredentialedRoutes: auth.holdUncredentialedRoutes,
		models: () => {
			ready();
			return runtime ?? empty;
		},
		defaults,
		readiness,
		ensureReady,
		configuredInferenceRevision: (provider: string) =>
			readiness() === "ready" ? access.revision(provider) : undefined,
		captureInference: access.capture,
		refreshCatalog: async (input?: Parameters<Models["refresh"]>[0]) => {
			ready();
			if (!runtime) throw new Error("Catalog not ready");
			const finish = access.changing(input?.providers?.length === 1 ? input.providers[0] : undefined);
			try {
				return await runtime.refresh(input);
			} finally {
				finish();
			}
		},
		startWarmup,
		bind: (authority: ProductModelAuthority): ProductModelControl => {
			const check = () => {
				ready();
				authority.check();
			};
			check();
			return Object.freeze({
				auth: auth.bind(authority),
				status: () => {
					check();
					return status();
				},
				catalog: (query: ProductModelQuery) => {
					check();
					return catalog(query);
				},
				baseline: async (provider: string, model: string) => {
					check();
					const signal = AbortSignal.any([
						lifetime.signal,
						AbortSignal.timeout(10000),
						...(authority.signal ? [authority.signal] : []),
					]);
					const { ModelRuntime: ModelRuntimeCtor } = await import("@earendil-works/pi-coding-agent");
					check();
					// Pi restores its own catalog cache, without loading local parameter overrides or credentials.
					const clean = await ModelRuntimeCtor.create({
						modelsPath: join(staging, `absent-${randomUUID()}.json`),
						modelsStorePath: join(agentDir, "models-store.json"),
						credentials: new InMemoryCredentialStore(),
						refreshOnCreate: false,
						allowModelNetwork: false,
						signal,
					});
					const result = await clean.refresh({ providers: [provider], allowNetwork: false, signal });
					check();
					if (result.aborted || result.errors.size) return {};
					const m = clean.getModel(provider, model);
					return { contextWindow: m?.contextWindow, maxTokens: m?.maxTokens };
				},
				refresh: async () => {
					check();
					const finish = access.changing();
					const update = pending.then(async () => {
						check();
						const currentSettings = await ensureSettings();
						await currentSettings.reload();
						settingsUnavailable = currentSettings.drainErrors().length > 0;
						check();
						await load();
						initialized = true;
						check();
					});
					pending = update.catch(() => {});
					try {
						await update;
						return status();
					} finally {
						finish();
					}
				},
			});
		},
		close: () => {
			if (closing) return closing;
			closed = true;
			// Publish the shutdown barrier before abort listeners can re-enter close().
			closing = Promise.resolve().then(async () => {
				await auth.close();
				await initializing?.catch(() => {});
				await pending;
				try {
					// Initialization may have published the runtime while close was waiting.
					await runtime?.dispose();
				} finally {
					await settings?.flush();
					await rm(snapshot, { force: true });
				}
			});
			lifetime.abort();
			return closing;
		},
	});
}
