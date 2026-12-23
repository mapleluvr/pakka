import { createHash } from "node:crypto";
import {
	MODEL_REFERENCE_FIELDS,
	checkModelReferenceItem,
	checkModelReferenceQuery,
	type ModelReferenceItem,
	type ModelReferencePage,
	type ModelReferenceQuery,
} from "@pakka/protocol/webui";
import { WebUiServiceRefusal } from "./service-refusal.ts";

const MAX_BYTES = 8 * 1024 * 1024;
const object = (v: unknown): v is Record<string, unknown> =>
	v !== null && typeof v === "object" && !Array.isArray(v);
function compatible(minimum: string | null, current: string) {
	if (!minimum) return true;
	const parse = (s: string) => (/^\d+\.\d+\.\d+$/.test(s) ? s.split(".").map(Number) : null);
	const min = parse(minimum),
		host = parse(current);
	if (!min || !host) return false;
	for (let i = 0; i < 3; i++) {
		if (host[i] !== min[i]) return host[i]! > min[i]!;
	}
	return true;
}
export function createModelReference({
	piVersion,
	fetcher = fetch,
}: { piVersion?: string; fetcher?: typeof fetch } = {}) {
	let resolvedVersion = piVersion;
	async function currentPiVersion() {
		if (resolvedVersion !== undefined) return resolvedVersion;
		const { VERSION } = await import("@earendil-works/pi-coding-agent");
		resolvedVersion = VERSION;
		return resolvedVersion;
	}
	const lifetime = new AbortController();
	let rows: ModelReferenceItem[] = [],
		revision = "empty",
		fetchedAt = 0,
		lastAttempt = 0,
		stale = false;
	let pending: Promise<void> | null = null;
	async function refresh() {
		const version = await currentPiVersion();
		lastAttempt = Date.now();
		const response = await fetcher("https://pi.dev/api/models?pi-version=" + encodeURIComponent(version), {
			headers: { Accept: "application/json" },
			credentials: "omit",
			redirect: "error",
			signal: AbortSignal.any([lifetime.signal, AbortSignal.timeout(15000)]),
		});
		if (
			!response.ok ||
			!compatible(response.headers.get("x-pi-model-catalog-minimum-version"), version) ||
			Number(response.headers.get("content-length")) > MAX_BYTES
		) {
			await response.body?.cancel();
			throw Error("Unavailable model reference");
		}
		const reader = response.body?.getReader();
		if (!reader) throw Error("Missing reference body");
		const chunks: Uint8Array[] = [];
		let size = 0;
		try {
			for (;;) {
				const { done, value } = await reader.read();
				if (done) break;
				size += value.byteLength;
				if (size > MAX_BYTES) {
					await reader.cancel();
					throw Error("Reference capacity");
				}
				chunks.push(value);
			}
		} finally {
			reader.releaseLock();
		}
		const raw: unknown = JSON.parse(Buffer.concat(chunks, size).toString("utf8"));
		if (!object(raw)) throw Error("Invalid reference directory");
		const next: ModelReferenceItem[] = [];
		for (const [provider, shard] of Object.entries(raw)) {
			if (!object(shard)) continue;
			for (const [id, model] of Object.entries(shard)) {
				if (
					!object(model) ||
					model.id !== id ||
					(model.provider !== undefined && model.provider !== provider) ||
					(model.type !== undefined && model.type !== "chat")
				)
					continue;
				const candidate = {
					provider,
					id,
					api: model.api,
					fields: Object.fromEntries(
						MODEL_REFERENCE_FIELDS.filter((k) => Object.hasOwn(model, k)).map((k) => [k, model[k]]),
					),
				};
				try {
					checkModelReferenceItem(candidate);
					next.push(candidate);
				} catch {
					continue;
				}
			}
		}
		if (!next.length || next.length > 20000 || new Set(next.map((m) => m.provider)).size > 512)
			throw Error("Invalid reference size");
		next.sort((a, b) => a.provider.localeCompare(b.provider) || a.id.localeCompare(b.id));
		lifetime.signal.throwIfAborted();
		rows = next;
		revision = createHash("sha256").update(JSON.stringify(next)).digest("hex");
		fetchedAt = Date.now();
		stale = false;
	}
	return {
		async read(
			query: ModelReferenceQuery,
			check: () => void,
			signal?: AbortSignal,
		): Promise<ModelReferencePage> {
			checkModelReferenceQuery(query);
			check();
			signal?.throwIfAborted();
			lifetime.signal.throwIfAborted();
			if (
				pending ||
				query.refresh ||
				((!fetchedAt || (!query.revision && Date.now() - fetchedAt > 3600000)) &&
					Date.now() - lastAttempt > 30000)
			) {
				pending ??= refresh()
					.catch(() => {
						stale = true;
					})
					.finally(() => {
						pending = null;
					});
				await pending;
			}
			const version = await currentPiVersion();
			check();
			signal?.throwIfAborted();
			lifetime.signal.throwIfAborted();
			if (query.revision && query.revision !== revision) throw new WebUiServiceRefusal("CONFLICT");
			const words = (query.query ?? "").toLocaleLowerCase().split(/\s+/u).filter(Boolean);
			const found = rows.filter(
				(m) =>
					(!query.provider || query.provider === m.provider) &&
					words.every((w) => (m.provider + " " + m.id + " " + m.fields.name).toLocaleLowerCase().includes(w)),
			);
			const offset = query.offset ?? 0,
				models = found.slice(offset, offset + 40);
			return {
				status: !fetchedAt ? "unavailable" : stale ? "stale" : "ready",
				revision,
				fetchedAt,
				piVersion: version,
				query: query.query ?? "",
				provider: query.provider ?? "",
				offset,
				models,
				providers: [...new Set(rows.map((m) => m.provider))],
				total: found.length,
				nextOffset: offset + models.length < found.length ? offset + models.length : null,
			};
		},
		close() {
			lifetime.abort();
			rows = [];
		},
	};
}
