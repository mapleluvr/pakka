import { isRecord } from "@pakka/protocol/extensions";
import { isModelHeaderName, type ModelCredentialStatus } from "@pakka/protocol/webui";
import type { ModelFileSnapshot } from "./model-configuration-file.ts";
import { ensureBuiltinProviders, nativeProvider } from "./provider-routes.ts";
import { WebUiServiceRefusal } from "./service-refusal.ts";

type Document = ModelFileSnapshot["document"];
type Config = Readonly<Record<string, unknown>>;
export function providerConfig(doc: Document, id: string): Config | undefined {
	const providers = doc.providers;
	if (!isRecord(providers) || !Object.hasOwn(providers, id)) return;
	const config = providers[id];
	if (!isRecord(config)) throw new WebUiServiceRefusal("INVALID_REQUEST");
	return config;
}
export function credentialStatus(provider: string, config?: Config): ModelCredentialStatus {
	const headers = config?.headers;
	const names = isRecord(headers) ? Object.keys(headers) : [];
	const safe =
		names.length <= 64 &&
		names.every(isModelHeaderName) &&
		new Set(names.map((name) => name.toLowerCase())).size === names.length;
	return {
		provider,
		apiKey: !!config && Object.hasOwn(config, "apiKey"),
		headerNames: safe ? names : [],
		headersEditable: !nativeProvider(provider) && safe && (headers === undefined || isRecord(headers)),
	};
}

export async function credentialStatuses(doc: Document) {
	const builtins = await ensureBuiltinProviders();
	const ids = new Set([...builtins.keys(), ...Object.keys(doc.providers ?? {})]);
	return [...ids].map((id) => credentialStatus(id, providerConfig(doc, id)));
}

// Bind destinations to the provider and to each model identity. Membership in a
// provider-wide URL set would let a private model header move to a sibling's host.
function routeChanged(old: Config, next: Config) {
	const destination = (model: Config, provider: Config) =>
		JSON.stringify([
			model.baseUrl ?? provider.baseUrl,
			model.api ?? provider.api,
			provider.authHeader ?? false,
		]);
	const root = destination({}, old);
	if (root !== destination({}, next)) return true;
	const previous = new Map<string, string>();
	const models = (cfg: Config) => (Array.isArray(cfg.models) ? cfg.models.filter(isRecord) : []);
	const identity = (model: Config) => JSON.stringify([model.type ?? "chat", model.id]);
	const before = models(old);
	for (const model of before) previous.set(identity(model), destination(model, old));
	for (const [index, model] of models(next).entries()) {
		const id = identity(model);
		if (model.headers !== undefined && (!before[index] || identity(before[index]) !== id)) return true;
		if (destination(model, next) !== (previous.get(id) ?? root)) return true;
	}
	const overrides = isRecord(old.modelOverrides) ? old.modelOverrides : {};
	if (isRecord(next.modelOverrides)) {
		for (const [id, model] of Object.entries(next.modelOverrides)) {
			const previous = overrides[id];
			if (
				isRecord(model) &&
				destination(model, next) !== destination(isRecord(previous) ? previous : {}, old)
			)
				return true;
		}
	}
	return false;
}

/** Pi's own built-in route check runs separately. Custom IDs can have stored accounts even after deletion. */
export function changedCustomRoutes(before: Document, after: Document): string[] {
	const changed: string[] = [];
	for (const id of Object.keys(after.providers ?? {})) {
		if (nativeProvider(id)) continue;
		const old = providerConfig(before, id),
			next = providerConfig(after, id);
		if (!next) continue;
		if (!old || routeChanged(old, next)) changed.push(id);
	}
	return changed;
}
