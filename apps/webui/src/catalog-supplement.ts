import { isRecord } from "@pakka/protocol/extensions";
import { nativeProvider } from "./provider-routes.ts";

// Chat definition from @earendil-works/pi-ai@1.10.0, builtinProviders().
// Only capability data crosses versions. Pi owns the route, credentials and request implementation.
const astra = {
	id: "gpt-6.3-astra",
	name: "GPT-6.3 Astra",
	api: "openai-responses",
	reasoning: true,
	input: ["text", "image"],
	contextWindow: 272000,
	maxTokens: 128000,
	cost: {
		input: 8,
		output: 40,
		cacheRead: 0.4,
		cacheWrite: 10,
		tiers: [{ inputTokensAbove: 272000, input: 16, output: 60, cacheRead: 0.8, cacheWrite: 20 }],
	},
	thinkingLevelMap: {
		off: null,
		minimal: null,
		low: "low",
		medium: "medium",
		high: "high",
		xhigh: "xhigh",
		max: "max",
	},
	compat: {
		supportsStrictMode: true,
		supportsOpenAIGrammarTools: true,
		supportsAdditionalTools: true,
		supportsToolSearch: true,
		supportsMidConvoSystemMessages: true,
		supportsExplicitPromptCacheMode: true,
		supportsMidConvoEffort: true,
	},
	inputLimits: {
		maxRequestBytes: 536870912,
		images: {
			maxPerRequest: 1500,
			resize: { maxWidth: 2000, maxHeight: 2000, maxBytes: 4718592, jpegQuality: 80 },
		},
	},
};

export function catalogSupplement(provider: string) {
	if (provider !== "openai") return;
	const chats = nativeProvider(provider)?.getModels();
	if (chats?.some((m) => m.api === astra.api) && !chats.some((m) => m.id === astra.id)) return astra;
}

/** Apply to the checked, private runtime snapshot only. Pi applies local modelOverrides last. */
export function supplementSnapshot(providers: Record<string, unknown>) {
	const extra = catalogSupplement("openai");
	if (!extra) return false;
	const config = providers.openai;
	if (config !== undefined && !isRecord(config)) return false;
	// Adding a model must not turn a malformed or empty provider declaration into a valid one.
	const models = config?.models === undefined ? [] : config.models;
	if (!Array.isArray(models) || models.some((m) => isRecord(m) && m.id === extra.id)) return false;
	if (
		config &&
		!models.length &&
		!config.baseUrl &&
		!config.apiKey &&
		!config.compat &&
		!(isRecord(config.modelOverrides) && Object.keys(config.modelOverrides).length)
	)
		return false;
	providers.openai = { ...config, models: [...models, extra] };
	return true;
}
