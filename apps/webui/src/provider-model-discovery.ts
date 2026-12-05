import type { Models } from "@earendil-works/pi-ai";
import { WebUiServiceRefusal } from "./service-refusal.ts";

type CatalogFormat = "openai" | "anthropic" | "gemini" | "mistral";

function catalogFormat(api: string | undefined): CatalogFormat {
	switch (api) {
		case "openai-completions":
		case "openai-responses":
			return "openai";
		case "anthropic-messages":
			return "anthropic";
		case "google-generative-ai":
			return "gemini";
		case "mistral-conversations":
			return "mistral";
		default:
			throw new WebUiServiceRefusal("UNSUPPORTED");
	}
}

function catalogUrl(baseUrl: string, format: CatalogFormat): URL {
	const url = new URL(baseUrl);
	const loopback =
		url.hostname === "localhost" || url.hostname === "[::1]" || /^127\.\d+\.\d+\.\d+$/.test(url.hostname);
	if (
		!["https:", "http:"].includes(url.protocol) ||
		url.username ||
		url.password ||
		url.search ||
		url.hash ||
		(process.env.PI_OFFLINE !== undefined && !loopback)
	)
		throw new WebUiServiceRefusal("UNSUPPORTED");
	let path = url.pathname.replace(/\/+$/u, "");
	if ((format === "anthropic" || format === "mistral") && !path.endsWith("/v1")) path += "/v1";
	if (format === "gemini" && !path) path = "/v1beta";
	url.pathname = `${path}/models`;
	return url;
}

async function readPage(response: Response): Promise<Record<string, unknown>> {
	if (!response.ok || !response.body) {
		await response.body?.cancel();
		throw new WebUiServiceRefusal("UNSUPPORTED");
	}
	const reader = response.body.getReader();
	const chunks: Uint8Array[] = [];
	let bytes = 0;
	try {
		for (;;) {
			const { done, value } = await reader.read();
			if (done) break;
			bytes += value.length;
			if (bytes > 2 * 1024 * 1024) {
				await reader.cancel();
				throw new WebUiServiceRefusal("CAPACITY");
			}
			chunks.push(value);
		}
	} finally {
		reader.releaseLock();
	}
	const page: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8"));
	if (!page || typeof page !== "object" || Array.isArray(page)) throw new WebUiServiceRefusal("UNSUPPORTED");
	return page as Record<string, unknown>;
}

function collectIds(page: Record<string, unknown>, format: CatalogFormat, ids: Set<string>) {
	const entries = format === "gemini" ? page.models : page.data;
	if (!Array.isArray(entries)) throw new WebUiServiceRefusal("UNSUPPORTED");
	for (const entry of entries) {
		const id: unknown = format === "gemini" ? entry?.name?.replace(/^models\//u, "") : entry?.id;
		if (
			typeof id !== "string" ||
			!id ||
			id !== id.trim() ||
			id.length > 256 ||
			[...id].some((c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127)
		)
			throw new WebUiServiceRefusal("UNSUPPORTED");
		ids.add(id);
		if (ids.size > 2048) throw new WebUiServiceRefusal("CAPACITY");
	}
}

/** Read the configured provider's model index. Only model IDs are published to the client. */
export async function fetchProviderModelIds(
	models: Models,
	providerId: string,
	configuredApi: string | undefined,
	signal: AbortSignal,
	check: () => void,
): Promise<string[]> {
	const provider = models.getProvider(providerId);
	if (!provider?.baseUrl) throw new WebUiServiceRefusal("UNSUPPORTED");
	// Multi-protocol providers such as OpenRouter expose an OpenAI-compatible catalog.
	const routes = provider.getModels();
	const format = catalogFormat(
		configuredApi ?? routes.find((model) => model.api === "openai-completions")?.api ?? routes[0]?.api,
	);
	const url = catalogUrl(provider.baseUrl, format);
	check();
	const auth = (await models.getAuth(providerId, { signal }))?.auth;
	check();
	if (auth?.baseUrl && new URL(auth.baseUrl).origin !== url.origin) throw new WebUiServiceRefusal("CONFLICT");
	const headers = new Headers({ Accept: "application/json" });
	if (format === "anthropic") headers.set("anthropic-version", "2023-06-01");
	if (auth?.apiKey) {
		if (format === "anthropic") headers.set("x-api-key", auth.apiKey);
		else if (format === "gemini") headers.set("x-goog-api-key", auth.apiKey);
		else headers.set("authorization", `Bearer ${auth.apiKey}`);
	}
	for (const [name, value] of Object.entries({ ...provider.headers, ...auth?.headers })) {
		if (value === null) headers.delete(name);
		else headers.set(name, value);
	}
	const ids = new Set<string>();
	const cursors = new Set<string>();
	for (;;) {
		check();
		const page = await readPage(await fetch(url, { headers, signal, redirect: "error" }));
		check();
		collectIds(page, format, ids);
		if (format === "gemini" ? !page.nextPageToken : !page.has_more) return [...ids].sort();
		const next = format === "gemini" ? page.nextPageToken : page.last_id;
		if (typeof next !== "string" || !next || next.length > 2048 || cursors.has(next) || cursors.size >= 32)
			throw new WebUiServiceRefusal("CAPACITY");
		cursors.add(next);
		url.searchParams.set(
			format === "gemini" ? "pageToken" : format === "anthropic" ? "after_id" : "after",
			next,
		);
	}
}
