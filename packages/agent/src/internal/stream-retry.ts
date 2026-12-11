export const DEFAULT_TRANSIENT_STREAM_MAX_RETRIES = 2;
export const DEFAULT_TRANSIENT_RETRY_BASE_DELAY_MS = 25;

const TRANSIENT_STATUS_OR_NETWORK_PATTERN =
	/\b(?:429|500|502|503|504|529)\b|rate[-\s]?limit|too many requests|overloaded|temporarily unavailable|service unavailable|bad gateway|gateway timeout|econnreset|etimedout|econnrefused|epipe|socket hang up|fetch failed|network error|connection reset/i;

const NON_RETRYABLE_PATTERN =
	/\b(?:400|401|402|403|404|422)\b|invalid api key|unauthorized|forbidden|context length|context window|maximum context|content_filter|invalid_request/i;

/**
 * Determines whether a provider stream failure (BEFORE any irreversible output has been emitted)
 * is a bounded transient network/rate-limit/5xx error eligible for per-retry gated re-dispatch.
 */
export function isTransientStreamErrorMessage(message: string | undefined): boolean {
	if (!message) return false;
	if (NON_RETRYABLE_PATTERN.test(message)) return false;
	return TRANSIENT_STATUS_OR_NETWORK_PATTERN.test(message);
}

export async function waitWithSignal(ms: number, signal?: AbortSignal): Promise<boolean> {
	if (signal?.aborted) return false;
	if (ms <= 0) return true;
	return await new Promise<boolean>((resolve) => {
		const onAbort = () => {
			clearTimeout(timer);
			resolve(false);
		};
		const timer = setTimeout(() => {
			signal?.removeEventListener("abort", onAbort);
			resolve(true);
		}, ms);
		signal?.addEventListener("abort", onAbort, { once: true });
	});
}
