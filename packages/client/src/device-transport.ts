import type { PocketClientOptions } from "./pocket.ts";
export function bearerMode(options: PocketClientOptions) {
	return options.bearerToken !== undefined || options.getBearerToken !== undefined;
}
export function deviceTransport(options: PocketClientOptions) {
	const headers: Record<string, string> = {};
	if (bearerMode(options)) {
		const token = options.getBearerToken ? options.getBearerToken() : options.bearerToken;
		if (typeof token !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(token))
			throw Error("Missing device session");
		headers.Authorization = "Bearer " + token;
		return { credentials: "omit" as const, headers };
	}
	const csrf = options.csrf?.() ?? null;
	if (csrf !== null && !/^[A-Za-z0-9_-]{43}$/.test(csrf)) throw Error("Invalid CSRF binding");
	if (csrf) headers["X-Pakka-CSRF"] = csrf;
	return { credentials: "same-origin" as const, headers };
}
