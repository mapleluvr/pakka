/**
 * Recoverable pre-reservation request preparation block (context source render/validation/check failure
 * or pre-reservation check refusal). Settles as blocked with zero attempt reservation and keeps Host ready.
 */
export class RequestPreparationBlockedError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "RequestPreparationBlockedError";
	}
}

export interface ValidatedContextSourceResult {
	readonly text: string | null;
	readonly check: () => unknown;
}

const DISALLOWED_CONTROL_CHARS = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/;

export function validateContextSourceResult(result: unknown): ValidatedContextSourceResult {
	if (!result || typeof result !== "object" || Array.isArray(result)) {
		throw new RequestPreparationBlockedError("Invalid context source result");
	}
	const value = result as Record<string, unknown>;
	if (
		Object.keys(value).some((key) => !["text", "check"].includes(key)) ||
		typeof value.check !== "function" ||
		(value.text !== null &&
			(typeof value.text !== "string" || DISALLOWED_CONTROL_CHARS.test(value.text)))
	) {
		throw new RequestPreparationBlockedError("Invalid bounded context source result");
	}
	return {
		text: value.text as string | null,
		check: value.check as () => unknown,
	};
}

export function runSyncContextCheck(guard: () => void, sourceCheck: () => unknown): void {
	guard();
	let checked: unknown;
	try {
		checked = sourceCheck();
	} catch {
		throw new RequestPreparationBlockedError("Context validity unavailable");
	}
	if (checked !== undefined) {
		// Consume a rejected async guard while refusing dispatch; a void callback is not an awaitable permission.
		void Promise.resolve(checked).catch(() => {});
		throw new RequestPreparationBlockedError("Context validity check must finish synchronously");
	}
}
