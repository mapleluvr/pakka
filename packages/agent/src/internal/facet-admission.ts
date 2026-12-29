export interface DeferredToolCandidate {
	readonly name: string;
	readonly description: string;
	readonly facetId: string | null;
	readonly isOptInFacet: boolean;
	readonly capturedHostGeneration: string | null;
}

export interface FacetAdmissionState {
	readonly epoch: number;
	readonly admittedFacets: readonly string[];
}

export const MAX_DEFERRED_TOOLS_PER_SEARCH = 16;

export function updateAdmittedFacets(
	current: readonly string[],
	facetId: string,
	admitted: boolean,
): readonly string[] {
	const set = new Set(current);
	if (admitted) set.add(facetId);
	else set.delete(facetId);
	return [...set].sort((a, b) => a.localeCompare(b));
}

export function mergeModelToolsAdd(
	existing: string[] | { readonly add?: string[]; readonly remove?: string[] } | undefined,
	added: readonly string[],
	removed: readonly string[] = [],
): { add: string[]; remove?: string[] } | string[] {
	const removeSet = new Set(removed);
	if (Array.isArray(existing)) {
		const next = existing.filter((name) => !removeSet.has(name));
		for (const name of added) {
			if (!next.includes(name) && !removeSet.has(name)) next.push(name);
		}
		return next;
	}
	const currentAdd = existing?.add ? existing.add.filter((name) => !removeSet.has(name)) : [];
	for (const name of added) {
		if (!currentAdd.includes(name) && !removeSet.has(name)) currentAdd.push(name);
	}
	const result: { add: string[]; remove?: string[] } = { add: currentAdd };
	if (existing?.remove?.length) {
		result.remove = existing.remove.filter((name) => !added.includes(name));
	}
	return result;
}

export function searchDeferredToolCandidates(
	candidates: readonly DeferredToolCandidate[],
	query: string,
	limit = MAX_DEFERRED_TOOLS_PER_SEARCH,
): readonly DeferredToolCandidate[] {
	const boundedLimit = Math.max(1, Math.min(MAX_DEFERRED_TOOLS_PER_SEARCH, Math.floor(limit)));
	const terms = query
		.trim()
		.toLowerCase()
		.split(/\s+/)
		.filter(Boolean);
	if (!terms.length) return candidates.slice(0, boundedLimit);
	const scored = candidates
		.map((candidate) => {
			const hay = `${candidate.name} ${candidate.description}`.toLowerCase();
			let score = 0;
			for (const term of terms) {
				if (candidate.name.toLowerCase() === term) score += 10;
				else if (candidate.name.toLowerCase().includes(term)) score += 5;
				else if (hay.includes(term)) score += 2;
			}
			return { candidate, score };
		})
		.filter((entry) => entry.score > 0)
		.sort((a, b) => b.score - a.score || a.candidate.name.localeCompare(b.candidate.name));
	return scored.slice(0, boundedLimit).map((entry) => entry.candidate);
}

/**
 * Dual-layer CAS against both session-level facetAdmissionEpoch ABA
 * and host-level AgentFacet publication generation ABA (setEnabled(false) -> setEnabled(true)).
 */
export function validateDeferredToolAdmissionCas(input: {
	readonly capturedEpoch: number;
	readonly currentEpoch: number;
	readonly currentAdmittedFacets: ReadonlySet<string>;
	readonly candidates: readonly DeferredToolCandidate[];
	readonly liveHostFacetStatus: (facetId: string) => { readonly phase: string; readonly generation: string } | undefined;
}): { readonly ok: true; readonly verifiedNames: readonly string[] } | { readonly ok: false; readonly reason: string } {
	if (input.currentEpoch !== input.capturedEpoch) {
		return {
			ok: false,
			reason: "Tool search aborted: conversation facetAdmissionEpoch changed before commit",
		};
	}
	const verifiedNames: string[] = [];
	for (const candidate of input.candidates) {
		if (candidate.facetId !== null) {
			if (candidate.isOptInFacet && !input.currentAdmittedFacets.has(candidate.facetId)) {
				return {
					ok: false,
					reason: `Tool search aborted: opt-in facet '${candidate.facetId}' is no longer admitted`,
				};
			}
			const live = input.liveHostFacetStatus(candidate.facetId);
			if (!live || live.phase !== "ready" || live.generation !== candidate.capturedHostGeneration) {
				return {
					ok: false,
					reason: `Tool search aborted: host publication generation changed for facet '${candidate.facetId}'`,
				};
			}
		}
		verifiedNames.push(candidate.name);
	}
	return { ok: true, verifiedNames };
}
