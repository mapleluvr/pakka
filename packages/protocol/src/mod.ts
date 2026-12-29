import { extensionId, frozen, isRecord } from "./extensions.ts";
import type { ExtensionManifest, ExtensionFacet } from "./extensions.ts";
import type { AgentRef } from "./pocket.ts";

export interface ModOffer {
	readonly key: string;
	readonly versions: readonly number[];
}
export interface ModContract {
	readonly api: 1;
	readonly id: string;
	readonly version: string;
	readonly provides: readonly {
		readonly key: string;
		readonly version: number;
		readonly facet: ExtensionFacet;
	}[];
	readonly requires: readonly (ModOffer & { readonly facet: ExtensionFacet; readonly optional?: boolean })[];
	readonly state?: {
		readonly key: string;
		readonly version: number;
		readonly read: readonly number[];
		readonly write: readonly number[];
		readonly resume: readonly number[];
	};
	readonly actions: readonly {
		readonly action: string;
		readonly version: number;
		readonly requires?: ModOffer;
	}[];
}
export interface ModRequirement {
	readonly extension: string;
	readonly key: string;
	readonly version: number;
	readonly read: boolean;
	readonly write: boolean;
	readonly resume: boolean;
	readonly pending: boolean;
}
export interface ModAdmission {
	readonly api: 1;
	readonly serverId: string;
	readonly actorId: string;
	readonly target: AgentRef;
	readonly revision: string;
	readonly actions: readonly {
		readonly extension: string;
		readonly action: string;
		readonly version: number;
		readonly generation: string;
		readonly requires?: ModOffer;
		readonly selected: number | null;
		readonly allowed: boolean;
		readonly reason: "ready" | "protocol" | "unavailable" | "read" | "write" | "pending";
	}[];
	readonly session: {
		readonly sessionId: string;
		readonly writer: "owned" | "unavailable";
		readonly requirements: readonly ModRequirement[];
	};
}

function invalid(): never {
	throw Error("Invalid Mod declaration or selection");
}
export function modKey(v: unknown): v is string {
	return typeof v === "string" && v.length <= 120 && /^[a-z][a-z0-9.-]*(?:\/[a-z][a-z0-9.-]*)+$/.test(v);
}
export function modVersion(v: unknown): v is number {
	return typeof v === "number" && Number.isSafeInteger(v) && v > 0;
}
function exact(
	o: unknown,
	required: string[],
	optional: string[] = [],
): asserts o is Record<string, unknown> {
	if (
		!isRecord(o) ||
		required.some((k) => !Object.hasOwn(o, k)) ||
		Object.keys(o).some((k) => !required.includes(k) && !optional.includes(k))
	)
		invalid();
}
function versions(v: unknown, empty = false) {
	if (
		!Array.isArray(v) ||
		(!empty && !v.length) ||
		v.length > 32 ||
		!v.every(modVersion) ||
		new Set(v).size !== v.length
	)
		invalid();
}
export function decodeOffers(raw: unknown): readonly ModOffer[] {
	if (!Array.isArray(raw) || raw.length > 128) invalid();
	const keys = new Set<string>();
	for (const o of raw) {
		exact(o, ["key", "versions"]);
		if (!modKey(o.key) || keys.has(o.key)) invalid();
		keys.add(o.key);
		versions(o.versions);
	}
	// SAFETY: unique closed declarations with bounded ranges were checked above.
	return frozen(structuredClone(raw)) as readonly ModOffer[];
}

/** A sidecar only. Never interpret arbitrary fields on a legacy ExtensionManifest. */
export function decodeModContract(raw: unknown, manifest: ExtensionManifest): ModContract {
	exact(raw, ["api", "id", "version", "provides", "requires", "actions"], ["state"]);
	if (
		raw.api !== 1 ||
		raw.id !== manifest.id ||
		raw.version !== manifest.version ||
		manifest.services?.length ||
		manifest.jobs?.length
	)
		invalid();
	for (const field of ["provides", "requires"]) {
		const rows = raw[field];
		if (!Array.isArray(rows) || rows.length > 64) invalid();
		const seen = new Set<string>();
		for (const row of rows) {
			const provides = field === "provides";
			if (provides) exact(row, ["key", "facet", "version"]);
			else exact(row, ["key", "facet", "versions"], ["optional"]);
			if (
				!modKey(row.key) ||
				typeof row.facet !== "string" ||
				!Object.hasOwn(manifest.facets, row.facet) ||
				seen.has(row.facet + ":" + row.key)
			)
				invalid();
			seen.add(row.facet + ":" + row.key);
			if (provides) {
				if (!modVersion(row.version)) invalid();
			} else {
				versions(row.versions);
				if ("optional" in row && typeof row.optional !== "boolean") invalid();
			}
		}
	}
	if ("state" in raw) {
		const state = raw.state;
		exact(state, ["key", "version", "read", "write", "resume"]);
		if (!manifest.facets.backend || !modKey(state.key) || !modVersion(state.version)) invalid();
		for (const k of ["read", "write", "resume"]) versions(state[k], true);
	}
	if (
		!Array.isArray(raw.actions) ||
		raw.actions.length !== manifest.actions.length ||
		raw.actions.length > 128
	)
		invalid();
	const names = new Set<string>();
	for (const row of raw.actions) {
		exact(row, ["action", "version"], ["requires"]);
		const action = manifest.actions.find((a) => a.id === row.action);
		if (
			!action ||
			!extensionId(row.action) ||
			names.has(row.action) ||
			action.version !== row.version ||
			action.scope !== "conversation" ||
			action.effect === "model" ||
			!raw.state ||
			(action.effect === "write" && action.permission === "read")
		)
			invalid();
		names.add(row.action);
		if ("requires" in row) decodeOffers([row.requires]);
	}
	// SAFETY: fields, action and provider identities have been cross-checked with the original manifest.
	return frozen(structuredClone(raw)) as unknown as ModContract;
}
