import type { GuiModpackEntry } from "@pakka/protocol/gui";
import { hash, type AcceptedFacet } from "./extension-source.ts";

export function modpackEntries(entries: Iterable<AcceptedFacet>): GuiModpackEntry[] {
	const groups = new Map<string, AcceptedFacet[]>();
	for (const entry of entries) {
		const id = entry.view.manifest.id;
		const group = groups.get(id) ?? [];
		group.push(entry);
		groups.set(id, group);
	}
	return [...groups.keys()].sort().map((id) => {
		const group = groups.get(id)!;
		const ui = group.find((e) => e.view.facet === "webui");
		const primary = ui ?? group[0]!;
		const { manifest, generation, phase: state } = primary.view;
		const facet = manifest.facets.webui;
		const assets =
			ui?.view.phase === "ready"
				? [...ui.assets.keys()].sort().map((path) => {
						const asset = ui.assets.get(path)!;
						const url = `/pakka-webui/ext-assets/${id}/${encodeURIComponent(manifest.version)}/${path}?sha256=${asset.hash}`;
						return { path, url, sha256: asset.hash, bytes: asset.body.byteLength, contentType: asset.type };
					})
				: [];
		return {
			id,
			version: manifest.version,
			generation,
			state,
			enabled: state !== "disabled",
			facets: {
				backend: group.some((e) => e.view.facet === "backend"),
				agent: group.some((e) => e.view.facet === "agent"),
				client: group.some((e) => e.view.facet === "client"),
				webui:
					ui && facet
						? {
								uiApi: facet.api ?? 0,
								runtime: facet.runtime ?? "unspecified",
								entryAsset: facet.entry,
								styleAssets: facet.styles ?? [],
								bundleSha256: hash(JSON.stringify([facet.entry, facet.styles ?? [], assets])),
								assets,
							}
						: null,
			},
			...(manifest.metadata ? { metadata: manifest.metadata } : {}),
			interfaces: ui ? manifest.interfaces : [],
		};
	});
}
