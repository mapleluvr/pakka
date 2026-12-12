import { createHash } from "node:crypto";
import { isAbsolute, relative, resolve } from "node:path";
import type { ToolCaller, ToolReplayMode } from "./tool-contract.ts";

export interface ApprovedToolApproval {
	readonly name: string;
	readonly callers: readonly ToolCaller[];
	readonly replay: ToolReplayMode;
}

export interface ApprovedFacetApproval {
	readonly id: string;
	readonly defaultAdmission: "enabled" | "opt-in";
	readonly tools: readonly ApprovedToolApproval[];
}

export interface ApprovedContextSourceApproval {
	readonly id: string;
	readonly placement: "durable-prefix" | "ephemeral-tail";
	readonly refresh: "per-request" | "explicit";
}

export type ApprovedModelAccess =
	| { readonly mode: "native-v1" }
	| { readonly mode: "legacy-fixed"; readonly endpoint: string; readonly model: string };

export interface ProfileApprovalEntry {
	readonly cwd: string;
	readonly executionFingerprint: string | null;
	readonly modelAccess: ApprovedModelAccess;
	readonly inference: {
		readonly models: readonly Record<string, unknown>[];
		readonly policies: readonly Record<string, unknown>[];
		readonly configuredPolicies: readonly Record<string, unknown>[];
	};
	readonly tools: readonly ApprovedToolApproval[];
	readonly agentFacets: readonly ApprovedFacetApproval[];
	readonly codemode: {
		readonly enabled: boolean;
		readonly tempDiskWrite: boolean;
	};
	readonly contextSources: readonly ApprovedContextSourceApproval[];
}

export interface ProfileApprovalDescriptor {
	readonly schema: 1;
	readonly mode: "managed";
	readonly explicitCwdRoots: readonly string[] | null;
	readonly effectiveCwdRoots: readonly string[];
	readonly profiles: Readonly<Record<string, ProfileApprovalEntry>>;
}

export interface RuntimeEvolutionAuditEntry {
	readonly seq: number;
	readonly at: string;
	readonly kind: "declaration-evolved" | "legacy-upgraded" | "profile-migrated";
	readonly previousDeclarationDigest: string | null;
	readonly nextDeclarationDigest: string;
	readonly addedProfiles: readonly string[];
}

export interface ProfileApprovalBuildInput {
	readonly explicitCwdRoots: readonly string[] | null;
	readonly effectiveCwdRoots: readonly string[];
	readonly profiles: ReadonlyMap<
		string,
		{
			readonly cwd: string;
			readonly executionFingerprint: string | undefined;
			readonly hasNativeModels: boolean;
			readonly endpoint: string | undefined;
			readonly model: string | undefined;
			readonly systemPrompt: string | undefined;
			readonly inferenceModels: readonly Record<string, unknown>[];
			readonly inferencePolicies: readonly Record<string, unknown>[];
			readonly inferenceConfiguredPolicies: readonly Record<string, unknown>[];
			readonly tools: readonly {
				readonly name: string;
				readonly description: string;
				readonly parameters: Record<string, unknown>;
				readonly callers?: readonly ToolCaller[];
				readonly replay?: ToolReplayMode;
				readonly deferred?: boolean;
				readonly structuredOutputSchema?: Record<string, unknown>;
				readonly outputLimits?: Record<string, unknown>;
			}[];
			readonly agentFacets: readonly {
				readonly id: string;
				readonly version: string;
				readonly instructions?: string;
				readonly defaultAdmission?: "enabled" | "opt-in";
				readonly namespace?: string;
				readonly tools: readonly {
					readonly name: string;
					readonly description: string;
					readonly parameters: Record<string, unknown>;
					readonly callers?: readonly ToolCaller[];
					readonly replay?: ToolReplayMode;
					readonly deferred?: boolean;
					readonly structuredOutputSchema?: Record<string, unknown>;
					readonly outputLimits?: Record<string, unknown>;
				}[];
			}[];
			readonly contextSources: readonly {
				readonly id: string;
				readonly version: number;
				readonly placement?: "durable-prefix" | "ephemeral-tail";
				readonly refresh?: "per-request" | "explicit";
			}[];
			readonly codemodeEnabled?: boolean;
			readonly codemodeTempDiskWrite?: boolean;
		}
	>;
}

function canonicalize(value: unknown): unknown {
	if (Array.isArray(value)) return value.map(canonicalize);
	if (value && typeof value === "object") {
		return Object.fromEntries(
			Object.entries(value as Record<string, unknown>)
				.filter(([, v]) => v !== undefined)
				.sort(([a], [b]) => a.localeCompare(b))
				.map(([k, v]) => [k, canonicalize(v)]),
		);
	}
	return value;
}

export function stableDigest(value: unknown): string {
	return createHash("sha256").update(JSON.stringify(canonicalize(value))).digest("hex");
}

function normalizeCallers(callers?: readonly ToolCaller[]): readonly ToolCaller[] {
	if (!callers || !callers.length) return ["model", "tools"];
	return [...new Set(callers)].sort((a, b) => a.localeCompare(b));
}

function isWithinRoots(candidateCwd: string, roots: readonly string[]): boolean {
	const resolvedCandidate = resolve(candidateCwd);
	return roots.some((root) => {
		const rel = relative(resolve(root), resolvedCandidate);
		return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
	});
}

export function buildProfileApprovalDescriptor(input: ProfileApprovalBuildInput): ProfileApprovalDescriptor {
	const sortedEntries = [...input.profiles.entries()].sort(([a], [b]) => a.localeCompare(b));
	const profiles: Record<string, ProfileApprovalEntry> = {};
	for (const [id, profile] of sortedEntries) {
		const tools: ApprovedToolApproval[] = [...profile.tools]
			.map((tool) => ({
				name: tool.name,
				callers: normalizeCallers(tool.callers),
				replay: tool.replay ?? "unsafe",
			}))
			.sort((a, b) => a.name.localeCompare(b.name));
		const agentFacets: ApprovedFacetApproval[] = [...profile.agentFacets]
			.map((facet) => ({
				id: facet.id,
				defaultAdmission: facet.defaultAdmission ?? "enabled",
				tools: [...facet.tools]
					.map((tool) => ({
						name: tool.name,
						callers: normalizeCallers(tool.callers),
						replay: tool.replay ?? "unsafe",
					}))
					.sort((a, b) => a.name.localeCompare(b.name)),
			}))
			.sort((a, b) => a.id.localeCompare(b.id));
		const contextSources: ApprovedContextSourceApproval[] = [...profile.contextSources]
			.map((source) => ({
				id: source.id,
				placement: source.placement ?? "ephemeral-tail",
				refresh: source.refresh ?? "per-request",
			}))
			.sort((a, b) => a.id.localeCompare(b.id));

		profiles[id] = {
			cwd: resolve(profile.cwd),
			executionFingerprint: profile.executionFingerprint ?? null,
			modelAccess: profile.hasNativeModels
				? { mode: "native-v1" }
				: {
						mode: "legacy-fixed",
						endpoint: profile.endpoint ?? "",
						model: profile.model ?? "",
					},
			inference: {
				models: profile.inferenceModels.map((model) => canonicalize(model) as Record<string, unknown>),
				policies: profile.inferencePolicies.map((policy) => canonicalize(policy) as Record<string, unknown>),
				configuredPolicies: profile.inferenceConfiguredPolicies.map(
					(policy) => canonicalize(policy) as Record<string, unknown>,
				),
			},
			tools,
			agentFacets,
			codemode: {
				enabled: profile.codemodeEnabled === true,
				tempDiskWrite: profile.codemodeTempDiskWrite === true,
			},
			contextSources,
		};
	}

	return {
		schema: 1,
		mode: "managed",
		explicitCwdRoots: input.explicitCwdRoots ? [...input.explicitCwdRoots].sort((a, b) => a.localeCompare(b)) : null,
		effectiveCwdRoots: [...new Set(input.effectiveCwdRoots)].sort((a, b) => a.localeCompare(b)),
		profiles,
	};
}

export function computeDeclarationDigest(input: ProfileApprovalBuildInput): string {
	const sortedEntries = [...input.profiles.entries()].sort(([a], [b]) => a.localeCompare(b));
	const payload = Object.fromEntries(
		sortedEntries.map(([id, profile]) => [
			id,
			{
				systemPrompt: profile.systemPrompt ?? "",
				tools: [...profile.tools]
					.sort((a, b) => a.name.localeCompare(b.name))
					.map((tool) => ({
						name: tool.name,
						description: tool.description,
						parameters: tool.parameters,
						deferred: tool.deferred === true,
						structuredOutputSchema: tool.structuredOutputSchema ?? null,
						outputLimits: tool.outputLimits ?? null,
					})),
				agentFacets: [...profile.agentFacets]
					.sort((a, b) => a.id.localeCompare(b.id))
					.map((facet) => ({
						id: facet.id,
						version: facet.version,
						instructions: facet.instructions ?? "",
						namespace: facet.namespace ?? null,
						tools: [...facet.tools]
							.sort((a, b) => a.name.localeCompare(b.name))
							.map((tool) => ({
								name: tool.name,
								description: tool.description,
								parameters: tool.parameters,
								deferred: tool.deferred === true,
								structuredOutputSchema: tool.structuredOutputSchema ?? null,
								outputLimits: tool.outputLimits ?? null,
							})),
					})),
				contextSources: [...profile.contextSources]
					.sort((a, b) => a.id.localeCompare(b.id))
					.map((source) => ({ id: source.id, version: source.version })),
			},
		]),
	);
	return stableDigest({ schema: 1, declarations: payload });
}

function usesOnlyLegacyDefaultPermissions(entry: ProfileApprovalEntry): boolean {
	if (entry.codemode.enabled || entry.codemode.tempDiskWrite) return false;
	if (entry.inference.configuredPolicies.length > 0) return false;
	for (const tool of entry.tools) {
		if (tool.replay !== "unsafe") return false;
		if (tool.callers.length !== 2 || tool.callers[0] !== "model" || tool.callers[1] !== "tools") return false;
	}
	for (const facet of entry.agentFacets) {
		if (facet.defaultAdmission !== "enabled") return false;
		for (const tool of facet.tools) {
			if (tool.replay !== "unsafe") return false;
			if (tool.callers.length !== 2 || tool.callers[0] !== "model" || tool.callers[1] !== "tools") return false;
		}
	}
	for (const source of entry.contextSources) {
		if (source.placement !== "ephemeral-tail" || source.refresh !== "per-request") return false;
	}
	return true;
}

export type ManagedReopenEvaluation =
	| {
			readonly ok: true;
			readonly upgradeLegacyDescriptor: boolean;
			readonly declarationEvolved: boolean;
			readonly addedProfiles: readonly string[];
	  }
	| {
			readonly ok: false;
			readonly reason: string;
	  };

export function evaluateManagedReopen(input: {
	readonly storedProfiles: Readonly<Record<string, string>>;
	readonly storedDescriptor: ProfileApprovalDescriptor | undefined;
	readonly storedDeclarationDigest: string | undefined;
	readonly inUseProfiles: ReadonlySet<string>;
	readonly currentLegacyHashes: Readonly<Record<string, string>>;
	readonly currentDescriptor: ProfileApprovalDescriptor;
	readonly currentDeclarationDigest: string;
}): ManagedReopenEvaluation {
	const {
		storedProfiles,
		storedDescriptor,
		storedDeclarationDigest,
		inUseProfiles,
		currentLegacyHashes,
		currentDescriptor,
		currentDeclarationDigest,
	} = input;

	if (!Object.hasOwn(storedProfiles, "default") || !Object.hasOwn(currentDescriptor.profiles, "default")) {
		return { ok: false, reason: "Managed runtime profile mismatch: default profile is missing" };
	}
	for (const profileId of inUseProfiles) {
		if (!Object.hasOwn(currentDescriptor.profiles, profileId)) {
			return {
				ok: false,
				reason: `Managed runtime profile mismatch: in-use profile '${profileId}' cannot be removed`,
			};
		}
	}

	if (storedDescriptor) {
		if (storedDescriptor.schema !== 1 || storedDescriptor.mode !== "managed") {
			return { ok: false, reason: "Unsupported stored ProfileApprovalDescriptor schema" };
		}
		if (stableDigest(storedDescriptor.explicitCwdRoots) !== stableDigest(currentDescriptor.explicitCwdRoots)) {
			return { ok: false, reason: "Managed runtime approval mismatch: explicit @cwdRoots changed" };
		}
		// Every retained registered profile (including currently unreferenced ones) must match its approved security boundary.
		for (const [profileId, prevEntry] of Object.entries(storedDescriptor.profiles)) {
			if (!Object.hasOwn(currentDescriptor.profiles, profileId)) {
				return {
					ok: false,
					reason: `Managed runtime approval mismatch: profile '${profileId}' removed; explicit migration required`,
				};
			}
			const nextEntry = currentDescriptor.profiles[profileId]!;
			if (stableDigest(prevEntry) !== stableDigest(nextEntry)) {
				return {
					ok: false,
					reason: `Managed runtime approval mismatch: profile '${profileId}' security boundary changed; explicit migration required`,
				};
			}
		}
		const addedProfiles: string[] = [];
		for (const [profileId, nextEntry] of Object.entries(currentDescriptor.profiles)) {
			if (Object.hasOwn(storedDescriptor.profiles, profileId)) continue;
			if (!isWithinRoots(nextEntry.cwd, storedDescriptor.effectiveCwdRoots)) {
				return {
					ok: false,
					reason: `Managed runtime approval mismatch: added profile '${profileId}' cwd escapes approved directory roots`,
				};
			}
			addedProfiles.push(profileId);
		}
		return {
			ok: true,
			upgradeLegacyDescriptor: false,
			declarationEvolved: storedDeclarationDigest !== currentDeclarationDigest,
			addedProfiles: addedProfiles.sort((a, b) => a.localeCompare(b)),
		};
	}

	// Legacy single-hash managed database: item-by-item provability rules.
	const storedCwdRootsHash = storedProfiles["@cwdRoots"] ?? null;
	const currentCwdRootsHash = currentLegacyHashes["@cwdRoots"] ?? null;
	if (!storedCwdRootsHash || storedCwdRootsHash !== currentCwdRootsHash) {
		return {
			ok: false,
			reason:
				"Legacy managed database lacks provable explicit @cwdRoots; explicit offline profile migration required",
		};
	}
	for (const [profileId, legacyHash] of Object.entries(storedProfiles)) {
		if (profileId === "@cwdRoots") continue;
		if (!Object.hasOwn(currentLegacyHashes, profileId)) {
			return {
				ok: false,
				reason: `Legacy managed database profile '${profileId}' removed; explicit migration required`,
			};
		}
		if (currentLegacyHashes[profileId] !== legacyHash) {
			return {
				ok: false,
				reason: `Legacy managed database profile '${profileId}' hash mismatch; explicit migration required`,
			};
		}
	}
	for (const [profileId, entry] of Object.entries(currentDescriptor.profiles)) {
		if (!usesOnlyLegacyDefaultPermissions(entry)) {
			return {
				ok: false,
				reason: `Legacy managed database cannot prove extended permissions on profile '${profileId}'; explicit offline migration required`,
			};
		}
	}
	const addedProfiles = Object.keys(currentDescriptor.profiles)
		.filter((id) => !Object.hasOwn(storedProfiles, id))
		.sort((a, b) => a.localeCompare(b));
	return {
		ok: true,
		upgradeLegacyDescriptor: true,
		declarationEvolved: true,
		addedProfiles,
	};
}

export function evaluateSingleHostReopen(entry: ProfileApprovalEntry): { readonly ok: true } | { readonly ok: false; readonly reason: string } {
	if (entry.codemode.enabled || entry.codemode.tempDiskWrite) {
		return { ok: false, reason: "Single-Host reopen cannot enable codemode; create a new managed Session" };
	}
	for (const tool of entry.tools) {
		if (tool.replay !== "unsafe") {
			return { ok: false, reason: "Single-Host reopen cannot enable replay:'safe'; create a new Session" };
		}
		if (tool.callers.length !== 2 || tool.callers[0] !== "model" || tool.callers[1] !== "tools") {
			return { ok: false, reason: "Single-Host reopen cannot customize tool callers; create a new Session" };
		}
	}
	for (const facet of entry.agentFacets) {
		if (facet.defaultAdmission !== "enabled") {
			return { ok: false, reason: "Single-Host reopen cannot enable opt-in AgentFacet; create a new Session" };
		}
		for (const tool of facet.tools) {
			if (tool.replay !== "unsafe") {
				return { ok: false, reason: "Single-Host reopen cannot enable facet replay:'safe'; create a new Session" };
			}
		}
	}
	for (const source of entry.contextSources) {
		if (source.placement !== "ephemeral-tail" || source.refresh !== "per-request") {
			return {
				ok: false,
				reason: "Single-Host reopen cannot enable durable-prefix or explicit refresh; create a new Session",
			};
		}
	}
	// Note: legacy configured auxiliary inference policies remain permitted as current-bootstrap authority.
	return { ok: true };
}

export interface BlockedConversationModelRebind {
	readonly key: string;
	readonly conversationId: string;
	readonly profile: string;
	readonly currentModel: string;
}

export function evaluateConversationModelRebindability(
	conversations: readonly {
		readonly key: string;
		readonly conversationId: string;
		readonly profile: string;
		readonly currentModel: string | null;
	}[],
	targetProfiles: Readonly<Record<string, ProfileApprovalEntry>>,
): readonly BlockedConversationModelRebind[] {
	const retained = Object.values(targetProfiles);
	if (retained.some((entry) => entry.modelAccess.mode === "native-v1")) {
		return [];
	}
	const approvedModels = new Set(
		retained
			.filter((entry): entry is ProfileApprovalEntry & { modelAccess: { mode: "legacy-fixed"; endpoint: string; model: string } } => entry.modelAccess.mode === "legacy-fixed")
			.map((entry) => entry.modelAccess.model),
	);
	const blocked: BlockedConversationModelRebind[] = [];
	for (const conv of conversations) {
		if (!conv.currentModel) continue;
		// pi-durable model reference may be "provider/model" or bare model id.
		const bareId = conv.currentModel.includes("/")
			? conv.currentModel.slice(conv.currentModel.indexOf("/") + 1)
			: conv.currentModel;
		if (!approvedModels.has(conv.currentModel) && !approvedModels.has(bareId)) {
			blocked.push({
				key: conv.key,
				conversationId: conv.conversationId,
				profile: conv.profile,
				currentModel: conv.currentModel,
			});
		}
	}
	return blocked.sort((a, b) => a.key.localeCompare(b.key));
}
