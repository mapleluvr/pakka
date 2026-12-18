/** Error thrown when an operation is refused due to revoked or aborted authority, or invalid mutation. */
export class MutationDenied extends Error {}

/**
 * Scoped authority handle that enforces revocation and invocation validity at
 * entry, pre-commit, and publication boundaries.
 */
export interface AuthorityHandle {
	/** Optional AbortSignal; when aborted, authority is immediately revoked. */
	readonly signal?: AbortSignal;
	/** Synchronous validity check invoked at entry and pre-commit boundaries. */
	verify(): void;
}

/** A bound authority handle or standard AbortSignal. */
export type Authority = AbortSignal | AuthorityHandle;

export function isAbortSignal(value: unknown): value is AbortSignal {
	return (
		typeof value === "object" &&
		value !== null &&
		"aborted" in value &&
		typeof (value as AbortSignal).aborted === "boolean" &&
		typeof (value as AbortSignal).throwIfAborted === "function"
	);
}

export function isAuthorityHandle(value: unknown): value is AuthorityHandle {
	return (
		typeof value === "object" &&
		value !== null &&
		"verify" in value &&
		typeof (value as AuthorityHandle).verify === "function"
	);
}

export function combineSignals(a?: AbortSignal, b?: AbortSignal): AbortSignal | undefined {
	if (a && b) return a === b ? a : AbortSignal.any([a, b]);
	return a ?? b;
}

/** Normalizes an AbortSignal or AuthorityHandle into a frozen AuthorityHandle. */
export function toAuthority(value: Authority): AuthorityHandle {
	if (isAbortSignal(value)) {
		return Object.freeze({
			signal: value,
			verify() {
				value.throwIfAborted();
			},
		});
	}
	if (isAuthorityHandle(value)) {
		const signal = value.signal;
		if (signal !== undefined && !isAbortSignal(signal)) {
			throw new TypeError("Invalid authority signal");
		}
		return Object.freeze({
			...(signal ? { signal } : {}),
			verify() {
				signal?.throwIfAborted();
				value.verify();
			},
		});
	}
	throw new TypeError("Invalid authority handle");
}

/** Creates a frozen AuthorityHandle from an AbortSignal, verifier function, or options object. */
export function createAuthority(
	input?: AbortSignal | (() => void) | { readonly signal?: AbortSignal; readonly verify?: () => void },
): AuthorityHandle {
	if (input === undefined) {
		return Object.freeze({
			verify() {},
		});
	}
	if (isAbortSignal(input)) return toAuthority(input);
	if (typeof input === "function") {
		return Object.freeze({
			verify() {
				input();
			},
		});
	}
	if (input && typeof input === "object") {
		const { signal, verify } = input;
		if (signal !== undefined && !isAbortSignal(signal)) throw new TypeError("Invalid authority signal");
		if (verify !== undefined && typeof verify !== "function") throw new TypeError("Invalid authority verifier");
		return Object.freeze({
			...(signal ? { signal } : {}),
			verify() {
				signal?.throwIfAborted();
				verify?.();
			},
		});
	}
	throw new TypeError("Invalid authority specification");
}

/** Composes multiple authorities (handles or AbortSignals) into a single frozen AuthorityHandle. */
export function composeAuthority(...authorities: readonly (Authority | undefined)[]): AuthorityHandle {
	const handles = authorities.filter((item): item is Authority => item !== undefined).map(toAuthority);
	const signals = handles.map((h) => h.signal).filter((s): s is AbortSignal => s !== undefined);
	const signal = signals.length === 0 ? undefined : signals.length === 1 ? signals[0] : AbortSignal.any(signals);
	return Object.freeze({
		...(signal ? { signal } : {}),
		verify() {
			signal?.throwIfAborted();
			for (const handle of handles) handle.verify();
		},
	});
}

/** Verifies an optional bound Authority and optional per-call AbortSignal. */
export function verifyAuthority(authority: Authority | undefined, signal?: AbortSignal): void {
	signal?.throwIfAborted();
	if (authority === undefined) return;
	if (isAbortSignal(authority)) {
		authority.throwIfAborted();
		return;
	}
	if (isAuthorityHandle(authority)) {
		authority.signal?.throwIfAborted();
		authority.verify();
		return;
	}
	throw new TypeError("Invalid authority handle");
}
