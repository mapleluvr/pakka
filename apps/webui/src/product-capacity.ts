import { join } from "node:path";
import type { PrimaryCapacity, PrimaryRoute, RuntimeOptions } from "@pakka/agent";
import { isRecord } from "@pakka/protocol/extensions";
import { readModelFile } from "./model-configuration-file.ts";

const FILE = "pakka-primary-capacity.json";
const fields = new Set(["provider", "model", "api", "baseUrl", "encoding", "hardInputTokens"]);
const key = ({ provider, model, api, baseUrl }: PrimaryRoute) =>
	JSON.stringify([provider, model, api, baseUrl]);
const name = (s: unknown): s is string => typeof s === "string" && !!s && s.trim() === s;

function parse(routes: readonly unknown[]) {
	const table = new Map<string, PrimaryCapacity>();
	for (const row of routes) {
		if (!isRecord(row) || Object.keys(row).some((field) => !fields.has(field))) throw Error();
		const { provider, model, api, baseUrl, encoding, hardInputTokens } = row;
		if (
			!name(provider) ||
			!name(model) ||
			!name(baseUrl) ||
			(api !== "openai-completions" && api !== "openai-responses") ||
			(encoding !== "o200k_base" && encoding !== "cl100k_base") ||
			(hardInputTokens !== undefined &&
				(typeof hardInputTokens !== "number" ||
					!Number.isSafeInteger(hardInputTokens) ||
					hardInputTokens <= 0))
		)
			throw Error();
		const url = new URL(baseUrl);
		if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || url.search || url.hash)
			throw Error();
		const id = key({ provider, model, api, baseUrl });
		if (table.has(id)) throw Error();
		table.set(
			id,
			Object.freeze(hardInputTokens === undefined ? { encoding } : { encoding, hardInputTokens }),
		);
	}
	return (route: PrimaryRoute) => table.get(key(route));
}

/** Operator policy is immutable for this product lifetime. Model refresh may select a different route. */
export async function localPrimaryCapacity(agentDir: string): Promise<RuntimeOptions["primaryCapacity"]> {
	try {
		const { document, digest } = await readModelFile(join(agentDir, FILE));
		if (digest === "missing") return undefined;
		if (Object.keys(document).length !== 1 || !Array.isArray(document.routes)) throw Error();
		return parse(document.routes);
	} catch {
		// Keep the management surface available. Never silently drop an unreadable hard limit.
		process.emitWarning(`Invalid ${FILE}; fix the file and restart to enable primary requests.`, {
			code: "PAKKA_INVALID_PRIMARY_CAPACITY",
		});
		return () => {
			throw new Error(`Invalid ${FILE}`);
		};
	}
}
