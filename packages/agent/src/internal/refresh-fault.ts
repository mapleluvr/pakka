/** Fatal journal/source-work integrity error: MUST never be downgraded as a transient read failure. */
export class JournalIntegrityError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "JournalIntegrityError";
	}
}

/**
 * Classifies whether a read-only cache refresh error is a known transient read error
 * (which marks read cache stale instead of permanently sealing the Host) or a fatal integrity/storage error.
 */
export function isClassifiedTransientReadError(error: unknown): boolean {
	if (error instanceof JournalIntegrityError) return false;
	if (!(error instanceof Error)) return false;
	const code = (error as NodeJS.ErrnoException).code;
	if (code === "EBUSY" || code === "EAGAIN" || code === "ETIMEDOUT" || code === "SQLITE_BUSY" || code === "SQLITE_LOCKED") {
		return true;
	}
	const message = error.message.toLowerCase();
	if (
		message.includes("integrity failure") ||
		message.includes("corrupt") ||
		message.includes("regressed") ||
		message.includes("disappeared") ||
		message.includes("invalid/regressed") ||
		message.includes("missing/invalid") ||
		message.includes("invalid source-work") ||
		message.includes("storage_failed") ||
		message.includes("poisoned")
	) {
		return false;
	}
	return (
		message.includes("busy") ||
		message.includes("locked") ||
		message.includes("temporarily unavailable") ||
		message.includes("transient") ||
		message.includes("timeout")
	);
}
