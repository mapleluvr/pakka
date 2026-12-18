import { createHash } from "node:crypto";
import { MemoError } from "./contracts.ts";

export type PublicationVerifier = () => void | Promise<void>;

const MAX_DIGEST_ENTRIES = 256;

function canonicalize(value: unknown, seen: Set<object>): unknown {
	if (value === null || typeof value !== "object") {
		if (typeof value === "function" || typeof value === "symbol" || typeof value === "bigint") {
			return undefined;
		}
		return value;
	}
	if (seen.has(value)) {
		throw new MemoError("invalid", "Circular read result cannot be verified");
	}
	seen.add(value);
	try {
		if (Array.isArray(value)) {
			return value.map((item) => canonicalize(item, seen));
		}
		const proto = Object.getPrototypeOf(value);
		if (proto !== Object.prototype && proto !== null) {
			throw new MemoError("invalid", "Non-plain read result cannot be verified by value");
		}
		const out: Record<string, unknown> = {};
		for (const key of Object.keys(value).sort()) {
			const child = (value as Record<string, unknown>)[key];
			if (child !== undefined) {
				out[key] = canonicalize(child, seen);
			}
		}
		return out;
	} finally {
		seen.delete(value);
	}
}

function payloadDigest(value: unknown): string | undefined {
	if (value === null || typeof value !== "object") return undefined;
	try {
		const canonical = canonicalize(value, new Set());
		const serialized = JSON.stringify(canonical);
		if (serialized === undefined) return undefined;
		return createHash("sha256").update(serialized).digest("hex");
	} catch {
		return undefined;
	}
}

/**
 * Synchronous publication check helper for synchronous policy hooks (e.g. SourceProvider.check).
 */
export function checkPublicationSync(verify: () => unknown): void {
	let result: unknown;
	try {
		result = verify();
	} catch (error) {
		if (error instanceof MemoError) throw error;
		throw new MemoError("denied", "Source publication authority refused");
	}
	if (result !== undefined) {
		void Promise.resolve(result).catch(() => {});
		throw new MemoError("unavailable", "Synchronous source check cannot return a promise or value");
	}
}

/**
 * Supports both synchronous and asynchronous publication policy verifiers.
 * Wraps any non-MemoError failure as MemoError("denied", ...).
 */
export async function checkPublication(verify: PublicationVerifier): Promise<void> {
	try {
		const result = verify();
		if (result !== undefined) {
			if (typeof (result as PromiseLike<unknown>)?.then === "function") {
				const resolved = await result;
				if (resolved !== undefined) {
					throw new MemoError("unavailable", "Publication authorization verifier must resolve to undefined");
				}
			} else {
				throw new MemoError("unavailable", "Publication authorization verifier must return void or Promise<void>");
			}
		}
	} catch (error) {
		if (error instanceof MemoError) throw error;
		throw new MemoError("denied", "Source publication authority refused");
	}
}

/**
 * Per-client publication guard supporting both exact object identity (WeakMap fast path)
 * and cloned plain-data payloads via bounded canonical-JSON SHA-256 digests.
 * Never retains strong references to payload bodies and rejects foreign-client or forged payloads.
 */
export function readPublications() {
	const checks = new WeakMap<object, PublicationVerifier>();
	const digests = new Map<string, PublicationVerifier>();

	function recordDigest(digest: string, verify: PublicationVerifier) {
		if (digests.has(digest)) {
			digests.delete(digest);
		} else if (digests.size >= MAX_DIGEST_ENTRIES) {
			const oldest = digests.keys().next().value;
			if (oldest !== undefined) digests.delete(oldest);
		}
		digests.set(digest, verify);
	}

	return {
		async bind<T extends object>(value: T, verify: PublicationVerifier): Promise<T> {
			await checkPublication(verify);
			checks.set(value, verify);
			const digest = payloadDigest(value);
			if (digest !== undefined) {
				recordDigest(digest, verify);
			}
			return value;
		},
		capture(value: unknown): () => Promise<void> {
			let verify: PublicationVerifier | undefined;
			if (value !== null && typeof value === "object") {
				verify = checks.get(value);
				if (!verify) {
					const digest = payloadDigest(value);
					if (digest !== undefined) {
						verify = digests.get(digest);
					}
				}
			}
			if (!verify) throw new MemoError("invalid", "Read result does not belong to this Memo client");
			const bound = verify;
			return () => checkPublication(bound);
		},
	};
}
