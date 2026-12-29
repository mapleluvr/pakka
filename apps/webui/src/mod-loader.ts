import { isAbsolute } from "node:path";
import { isExtensionFacet } from "@pakka/protocol/extension-rpc";
import type { ExtensionFacet, ModContract, ModOffer } from "@pakka/protocol/extensions";
import { decodeManifest, extensionId, frozen, isRecord } from "@pakka/protocol/extensions";
import { decodeModContract, decodeOffers } from "@pakka/protocol/extension-rpc";
import {
	file,
	hash,
	prepareFacets,
	facetKey,
	type ExtensionSource,
	type AcceptedFacet,
} from "./extension-source.ts";

export interface ModLock {
	readonly api: 1;
	readonly id: string;
	readonly version: string;
	readonly manifest: string;
	readonly descriptor: string;
	readonly facets: readonly { readonly facet: ExtensionFacet; readonly sha256: string }[];
}
export type ModSource = Omit<ExtensionSource, "facets"> & { readonly lock: ModLock };
export interface Modpack {
	readonly sources: readonly ModSource[];
	/** Resolve otherwise ambiguous providers explicitly. */
	readonly select?: Readonly<Record<string, string>>;
	readonly requirements?: readonly ModOffer[];
}
/** JSON can choose only pinned local assets. Agent implementations need a trusted binding. */
export function decodeModpack(value: unknown): Modpack {
	if (
		!isRecord(value) ||
		Object.keys(value).some((k) => !["sources", "select", "requirements"].includes(k)) ||
		!Array.isArray(value.sources) ||
		value.sources.length > 64
	)
		throw Error("Invalid local Mod selection");
	const digest = (s: unknown) => typeof s === "string" && /^[a-f0-9]{64}$/.test(s);
	const sources = value.sources.map((item) => {
		if (
			!isRecord(item) ||
			Object.keys(item).sort().join(",") !== "lock,root" ||
			typeof item.root !== "string" ||
			!isAbsolute(item.root) ||
			item.root.length > 8192
		)
			throw Error("Absolute local Mod source required");
		const lock = item.lock;
		if (
			!isRecord(lock) ||
			Object.keys(lock).sort().join(",") !== "api,descriptor,facets,id,manifest,version" ||
			lock.api !== 1 ||
			!extensionId(lock.id) ||
			typeof lock.version !== "string" ||
			!/^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(lock.version) ||
			!digest(lock.manifest) ||
			!digest(lock.descriptor) ||
			!Array.isArray(lock.facets) ||
			!lock.facets.length ||
			lock.facets.length > 4 ||
			lock.facets.some(
				(row) =>
					!isRecord(row) ||
					Object.keys(row).sort().join(",") !== "facet,sha256" ||
					!isExtensionFacet(row.facet) ||
					!digest(row.sha256),
			) ||
			new Set(lock.facets.map((row) => row.facet)).size !== lock.facets.length
		)
			throw Error("Invalid local Mod lock");
		// SAFETY: closed lock, digests and finite unique facet selections were checked above.
		return { root: item.root, lock: structuredClone(lock) as unknown as ModLock };
	});
	const select: Record<string, string> = Object.create(null);
	if ("select" in value) {
		if (!isRecord(value.select) || Object.keys(value.select).length > 128)
			throw Error("Invalid local provider choices");
		for (const [key, id] of Object.entries(value.select)) {
			decodeOffers([{ key, versions: [1] }]);
			if (!extensionId(id)) throw Error("Invalid local provider");
			select[key] = id;
		}
	}
	return frozen({
		sources,
		select,
		requirements: decodeOffers("requirements" in value ? value.requirements : []),
	});
}
export interface ModIssue {
	readonly extension: string;
	readonly facet?: ExtensionFacet;
	readonly key?: string;
	readonly reason: "artifact" | "duplicate" | "missing" | "ambiguous" | "cycle" | "unavailable";
	readonly optional?: boolean;
}
interface Selection {
	readonly key: string;
	readonly version: number;
	readonly consumer: string;
	readonly consumerFacet?: ExtensionFacet;
	readonly provider: string;
	readonly facet: ExtensionFacet;
	readonly optional: boolean;
}
export interface ModAssembly {
	readonly selections: readonly (Selection & { readonly ready: boolean })[];
	readonly locks: readonly ModLock[];
	readonly issues: readonly ModIssue[];
	readonly facets: readonly {
		readonly extension: string;
		readonly facet: ExtensionFacet;
		readonly phase: "ready" | "disabled" | "unknown";
		readonly generation: string;
	}[];
}
export interface PreparedMods {
	readonly entries: AcceptedFacet[];
	readonly selections: Selection[];
	readonly issues: ModIssue[];
	readonly locks: ModLock[];
}
async function descriptor(root: string) {
	const read = (name: string) => file(root, name, 131072);
	const [body, description] = await Promise.all([read("manifest.json"), read("mod.json")]);
	const parse = (bytes: Uint8Array) => JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
	const manifest = decodeManifest(parse(body));
	const contract = decodeModContract(parse(description), manifest);
	const identity = {
		api: 1 as const,
		id: manifest.id,
		version: manifest.version,
		manifest: hash(body),
		descriptor: hash(description),
	};
	return { manifest, contract, identity };
}
/** Only for an already trusted authoring directory. No JavaScript is executed to lock it. */
export async function lockMod(source: ExtensionSource): Promise<ModLock> {
	const { manifest, identity } = await descriptor(source.root);
	const entries = await prepareFacets(source, undefined, true);
	if (!entries.length || entries.some((e) => JSON.stringify(e.view.manifest) !== JSON.stringify(manifest)))
		throw Error("Changed Mod manifest");
	return frozen({ ...identity, facets: entries.map((e) => ({ facet: e.view.facet, sha256: e.hash })) });
}
const idOf = (e: AcceptedFacet) => facetKey(e.view.manifest.id, e.view.facet);
type Need = ModContract["requires"][number];
/** Build an inert plan. Affected facets are excluded before any Backend or Agent activation. */
export async function prepareMods(pack: Modpack = { sources: [] }): Promise<PreparedMods> {
	if (!Array.isArray(pack.sources) || pack.sources.length > 64) throw Error("Invalid local Mod selection");
	const issues: ModIssue[] = [],
		locks: ModLock[] = [],
		entries: AcceptedFacet[] = [];
	const candidates = new Map<string, AcceptedFacet>(),
		providers = new Map<string, AcceptedFacet[]>(),
		seen = new Set<string>();
	const selected = structuredClone(pack.select ?? {});
	const requires = decodeOffers(pack.requirements ?? []);
	if (!isRecord(selected) || Object.keys(selected).length > 128) throw Error("Invalid Mod provider choices");
	for (const key of Object.keys(selected)) {
		decodeOffers([{ key, versions: [1] }]);
		if (!extensionId(selected[key])) throw Error("Invalid selected provider");
	}
	const sources: ModSource[] = pack.sources.map(({ root, lock, agent }: ModSource) => ({
		root,
		lock: structuredClone(lock),
		agent,
	}));
	for (const { root, lock, agent } of sources) {
		const extension = extensionId(lock?.id) ? lock.id : "invalid";
		if (seen.has(extension)) continue;
		seen.add(extension);
		if (sources.filter((s) => s.lock?.id === extension).length !== 1) {
			issues.push({ extension, reason: "duplicate" });
			continue;
		}
		try {
			const { manifest, identity, contract } = await descriptor(root);
			if (
				!lock ||
				lock.api !== 1 ||
				lock.id !== identity.id ||
				lock.version !== identity.version ||
				lock.manifest !== identity.manifest ||
				lock.descriptor !== identity.descriptor ||
				!Array.isArray(lock.facets) ||
				!lock.facets.length ||
				lock.facets.length > 4 ||
				new Set(lock.facets.map((f) => f.facet)).size !== lock.facets.length ||
				lock.facets.some((f) => !Object.hasOwn(manifest.facets, f.facet))
			)
				throw Error("Invalid artifact lock");
			locks.push(frozen(lock));
			for (const { facet, sha256 } of lock.facets) {
				try {
					const [entry] = await prepareFacets(
						{ root, facets: [facet], ...(facet === "agent" ? { agent } : {}) },
						undefined,
						true,
					);
					if (
						!entry ||
						entry.hash !== sha256 ||
						JSON.stringify(entry.view.manifest) !== JSON.stringify(manifest)
					)
						throw Error("Changed facet");
					const candidate = { ...entry, mod: contract };
					candidates.set(idOf(candidate), candidate);
					for (const offer of contract.provides.filter((p) => p.facet === facet)) {
						const list = providers.get(offer.key) ?? [];
						list.push(candidate);
						providers.set(offer.key, list);
					}
				} catch {
					issues.push({ extension, facet, reason: "artifact" });
				}
			}
		} catch {
			issues.push({ extension, reason: "artifact" });
		}
	}
	const compatible = (offer: ModOffer) =>
		(providers.get(offer.key) ?? []).filter(
			(entry) =>
				(!Object.hasOwn(selected, offer.key) || selected[offer.key] === entry.view.manifest.id) &&
				entry.mod!.provides.some(
					(p) => p.facet === entry.view.facet && p.key === offer.key && offer.versions.includes(p.version),
				),
		);
	const selections: Selection[] = [];
	const choose = (
		need: ModOffer,
		provider: AcceptedFacet,
		consumer = "modpack",
		consumerFacet?: ExtensionFacet,
		optional = false,
	) => {
		const { facet, manifest } = provider.view;
		const { version } = provider.mod!.provides.find((p) => p.key === need.key && p.facet === facet)!;
		selections.push({
			key: need.key,
			version,
			consumer,
			consumerFacet,
			provider: manifest.id,
			facet,
			optional,
		});
	};
	const blocked = new Set<string>(),
		stack = new Set<string>(),
		ready = new Set<string>();
	function visit(entry: AcceptedFacet): boolean {
		const id = idOf(entry),
			extension = entry.view.manifest.id,
			facet = entry.view.facet;
		if (ready.has(id)) return true;
		if (blocked.has(id)) return false;
		if (stack.has(id)) {
			issues.push({ extension, facet, reason: "cycle" });
			return false;
		}
		stack.add(id);
		const dependencies: string[] = [];
		for (const need of entry.mod!.requires.filter((r: Need) => r.facet === facet)) {
			const choices = compatible(need);
			if (choices.length !== 1 || (!need.optional && !visit(choices[0]!))) {
				issues.push({
					extension,
					facet,
					key: need.key,
					reason: choices.length === 0 ? "missing" : choices.length > 1 ? "ambiguous" : "unavailable",
					...(need.optional ? { optional: true } : {}),
				});
				if (!need.optional) blocked.add(id);
			} else {
				choose(need, choices[0]!, extension, facet, !!need.optional);
				if (!need.optional) dependencies.push(idOf(choices[0]!));
			}
		}
		stack.delete(id);
		if (blocked.has(id)) return false;
		entries.push({ ...entry, dependencies });
		ready.add(id);
		return true;
	}
	for (const entry of candidates.values()) visit(entry);
	for (const need of requires) {
		const choices = compatible(need);
		if (choices.length !== 1 || !ready.has(idOf(choices[0]!)))
			issues.push({
				extension: "modpack",
				key: need.key,
				reason: choices.length > 1 ? "ambiguous" : choices.length ? "unavailable" : "missing",
			});
		else choose(need, choices[0]!);
	}
	return { entries, issues, locks, selections };
}
export function assemblyReport(pack: PreparedMods, actual: ReadonlyMap<string, AcceptedFacet>): ModAssembly {
	const issues = [...pack.issues];
	const facets = pack.entries.map((e) => {
		const { manifest, facet, generation, phase } = actual.get(idOf(e))!.view;
		if (phase !== "ready") issues.push({ extension: manifest.id, facet, reason: "unavailable" });
		return { extension: manifest.id, facet, generation, phase };
	});
	const selections = pack.selections.map((p) => {
		const ready = actual.get(facetKey(p.provider, p.facet))?.view.phase === "ready";
		if (!ready)
			issues.push({
				extension: p.consumer,
				facet: p.consumerFacet,
				key: p.key,
				optional: p.optional,
				reason: "unavailable",
			});
		return { ...p, ready };
	});
	return frozen({ locks: pack.locks, issues, facets, selections });
}
