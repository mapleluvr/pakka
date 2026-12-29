import { InMemoryCredentialStore, type Provider } from "@earendil-works/pi-ai";

let natives: Map<string, Provider> | undefined;
let loading: Promise<Map<string, Provider>> | undefined;

export async function ensureBuiltinProviders(): Promise<Map<string, Provider>> {
	if (natives) return natives;
	// Match the product's Pi application catalog, including app-registered subscriptions.
	// Local overrides and credentials must never define the trusted baseline.
	loading ??= import("@earendil-works/pi-coding-agent").then(async ({ ModelRuntime }) => {
		const baseline = await ModelRuntime.create({
			modelsPath: null,
			credentials: new InMemoryCredentialStore(),
			refreshOnCreate: false,
			allowModelNetwork: false,
		});
		return new Map(baseline.getProviders().map((provider) => [provider.id, provider]));
	});
	try {
		natives = await loading;
		return natives;
	} finally {
		loading = undefined;
	}
}

export const nativeProvider = (id: string) => natives?.get(id);
const object = (v: unknown): Record<string, unknown> =>
	v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
const same = (value: unknown, expected?: string) =>
	value === undefined ||
	(typeof value === "string" &&
		expected !== undefined &&
		value.replace(/\/$/u, "") === expected.replace(/\/$/u, ""));
/** OAuth-capable built-ins keep native dispatch and auth/catalog endpoints. A proxy has its own ID. */
export async function untrustedProviders(doc: Readonly<Record<string, unknown>>): Promise<string[]> {
	const providers = Object.entries(object(doc.providers));
	if (!providers.length) return [];
	const catalog = await ensureBuiltinProviders();
	return providers.filter(([id, cfg]) => !trustedRoute(catalog, id, object(cfg))).map(([id]) => id);
}
function trustedRoute(catalog: Map<string, Provider>, id: string, cfg: Record<string, unknown>) {
	const p = catalog.get(id);
	if (!p) return true;
	const models = p.getAllModels?.() ?? p.getModels();
	if (cfg.oauth !== undefined || cfg.headers !== undefined || cfg.authHeader !== undefined) return false;
	if (
		cfg.baseUrl !== undefined &&
		(!same(cfg.baseUrl, p.baseUrl ?? models[0]?.baseUrl) || models.some((m) => !same(cfg.baseUrl, m.baseUrl)))
	)
		return false;
	const safeModel = (value: unknown, modelId: unknown) => {
		const m = object(value),
			native = models.find((x) => x.id === modelId && (x.type ?? "chat") === (m.type ?? "chat"));
		return (
			m.headers === undefined &&
			m.oauth === undefined &&
			m.authHeader === undefined &&
			same(m.baseUrl, native?.baseUrl) &&
			(m.api === undefined || m.api === native?.api)
		);
	};
	if (
		Array.isArray(cfg.models) &&
		cfg.models.some((m) => !safeModel(m, object(m).id) || !models.some((x) => x.id === object(m).id))
	)
		return false;
	if (cfg.api !== undefined && (!models.length || !models.some((m) => m.api === cfg.api))) return false;
	if (Object.entries(object(cfg.modelOverrides)).some(([key, m]) => !safeModel(m, key))) return false;
	return true;
}
/** Keep other providers available while an externally changed native route is being reviewed. */
export function dormantProvider(id: string) {
	const refuse = (): never => {
		throw Error("Provider connection requires review");
	};
	return {
		id,
		name: natives?.get(id)?.name ?? id,
		auth: { apiKey: { name: "Unavailable", resolve: async () => undefined } },
		getModels: () => [],
		stream: refuse,
		streamSimple: refuse,
	};
}
