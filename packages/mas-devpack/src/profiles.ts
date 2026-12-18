import { masAgentPrincipal } from "./ownership.ts";
import type { Mas, Member, MasGrant } from "@pakka/mas";
import { createMasDevPack, type MasDevPack } from "./index.ts";
import { validateMasTelegraph, type MasTelegraphOptions } from "./telegraph.ts";
export { createMasWorkflow, type MasWorkflow, type MasWorkflowOptions, type MasWorkflowRole } from "./workflow.ts";

export interface MasProfilePacks extends Map<string, MasDevPack> {
	/** Bind the MAS instance after creation, avoiding a circular `() => mas` thunk. */
	bind(mas: Mas): void;
	/** Revoke all DevPacks in this map. */
	revokeAll(): void;
}

export interface MasProfilePacksOptions {
	readonly profiles: Readonly<Record<string, readonly MasGrant[]>>;
	readonly operationTimeoutMs?: number;
	/** Only explicitly named DevPack profiles receive style guidance. */
	readonly telegraphByProfile?: Readonly<Record<string, MasTelegraphOptions>>;
}
/** Shared validation for host JSON presets and public profile composition. */
export function validateMasProfileTelegraph(
	value: unknown,
	profiles: Readonly<Record<string, unknown>>,
): asserts value is MasProfilePacksOptions["telegraphByProfile"] {
	if (value === undefined) return;
	if (!value || typeof value !== "object" || Array.isArray(value))
		throw new Error("Invalid MAS Telegraph profile selection");
	for (const [id, options] of Object.entries(value)) {
		if (!Object.hasOwn(profiles, id) || options === undefined)
			throw new Error("Unapproved MAS Telegraph profile: " + id);
		validateMasTelegraph(options);
	}
}
const principal = (member: Member) => masAgentPrincipal(member.ref);
/** Validate retained descendants against the trusted initial roots; owner data is never a new grant. */
export function validateRetainedMasRoots(
	members: readonly Member[],
	roots: readonly { readonly key: string; readonly owner: string; readonly profile?: string }[],
): readonly Member[] {
	const expected = new Map(roots.map((root) => [root.key, root]));
	const configured = members.filter((member) => expected.has(member.key));
	if (
		configured.length !== roots.length ||
		configured.some((member) => {
			const root = expected.get(member.key)!;
			return (
				member.owner !== root.owner ||
				member.ref.profile !== (root.profile ?? "default") ||
				member.lifetime !== "persistent" ||
				member.phase !== "active"
			);
		})
	)
		throw new Error("Product reopen roots conflict");
	const parents = new Map(members.map((member) => [principal(member), member]));
	for (const member of members) {
		if (["preparing", "ready", "stopping", "failed", "unknown"].includes(member.phase))
			throw new Error("Product reopen member state unconfirmed");
		let current = member;
		const seen = new Set<string>();
		while (!expected.has(current.key)) {
			if (seen.has(current.owner)) throw new Error("Product reopen ownership cycle");
			seen.add(current.owner);
			const parent = parents.get(current.owner);
			if (!parent) throw new Error("Product reopen descendant owner unknown");
			current = parent;
		}
	}
	return configured;
}
function effectiveGrants(
	member: Member,
	members: readonly Member[],
	profiles: MasProfilePacksOptions["profiles"],
): readonly MasGrant[] {
	const parents = new Map(members.map((candidate) => [principal(candidate), candidate]));
	let grants = [...(profiles[member.ref.profile] ?? [])],
		current = member;
	const seen = new Set<string>();
	while (current.owner.startsWith("worker-agent-")) {
		if (seen.has(current.owner)) throw new Error("DevPack grant ownership cycle");
		seen.add(current.owner);
		const parent = parents.get(current.owner);
		if (!parent) throw new Error("DevPack grant owner unknown");
		const ceiling = new Set(profiles[parent.ref.profile] ?? []);
		grants = grants.filter((grant) => ceiling.has(grant));
		current = parent;
	}
	return grants;
}
/** Explicit host-approved Agent contributions; every call rebinds to the actual native invocation and owner ancestry. */
export function createMasProfilePacks(
	config: MasProfilePacksOptions | undefined,
	getMas?: () => Mas | undefined,
): MasProfilePacks {
	validateMasProfileTelegraph(config?.telegraphByProfile, config?.profiles ?? {});
	const profiles = Object.fromEntries(
		Object.entries(config?.profiles ?? {}).map(([id, grants]) => [id, [...grants]]),
	);
	let boundMas: Mas | undefined;
	const packs = new Map<string, MasDevPack>(
		Object.keys(profiles).map(
			(id) =>
				[
					id,
					createMasDevPack({
						operationTimeoutMs: config?.operationTimeoutMs,
						telegraph: config?.telegraphByProfile?.[id],
						resolve: async (scope) => {
							const mas = boundMas ?? getMas?.();
							if (!mas) throw new Error("DevPack service not initialized");
							const members = (await mas.view()).members;
							for (const member of members) {
								if (member.ref.profile !== id) continue;
								try {
									return mas
										.connect({
											principal: principal(member),
											source: member.ref,
											grants: effectiveGrants(member, members, profiles),
										})
										.forInvocation(scope);
								} catch {
									continue;
								}
							}
							throw new Error("Foreign DevPack invocation");
						},
					}),
				] as const,
		),
	) as MasProfilePacks;
	packs.bind = (mas: Mas) => {
		if (boundMas && boundMas !== mas) throw new Error("DevPack packs already bound to a different MAS instance");
		boundMas = mas;
	};
	packs.revokeAll = () => {
		for (const pack of packs.values()) pack.revoke();
	};
	return packs;
}
