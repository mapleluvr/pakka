import type { PocketClientOptions } from "./pocket.ts";
export function bearerMode(options: PocketClientOptions) {
	return options.bearerToken !== undefined || options.getBearerToken !== undefined;
}
export function externalAuthMode(options: PocketClientOptions) {
	return options.externalAuth === true;
}
export function remoteTransportMode(options: PocketClientOptions) {
	return bearerMode(options) || externalAuthMode(options);
}
export function validateTransportOptions(options: PocketClientOptions) {
	if (!externalAuthMode(options)) return;
	if (typeof options.fetch !== "function")
		throw Error("External auth transport requires an explicit fetch function");
	if (bearerMode(options) || options.csrf !== undefined)
		throw Error("External auth transport cannot be combined with bearerToken or csrf");
}
export function deviceTransport(options: PocketClientOptions) {
	validateTransportOptions(options);
	const headers: Record<string, string> = {};
	if (externalAuthMode(options)) return { credentials: "omit" as const, headers };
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
