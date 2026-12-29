import { AsyncLocalStorage } from "node:async_hooks";

type Generation = { changed: number; pending: number };
type Admission = { at: number; active: boolean; signal: AbortSignal };

/** Only an upper bound on configured inference. Never grants access or retains a credential. */
export function createInferenceAccess() {
	const catalog: Generation = { changed: 0, pending: 0 };
	const providers = new Map<string, Generation>();
	const actions = new AsyncLocalStorage<Admission>();
	let sequence = 0;

	function changing(provider?: string) {
		const scope = provider === undefined ? catalog : (providers.get(provider) ?? { changed: 0, pending: 0 });
		if (provider !== undefined) providers.set(provider, scope);
		scope.changed = ++sequence;
		scope.pending++;
		return () => {
			// Also invalidate operations admitted inside the transition, including failed refreshes.
			scope.pending--;
			scope.changed = ++sequence;
		};
	}

	function revision(provider: string) {
		const local = providers.get(provider);
		if (catalog.pending || local?.pending) return undefined;
		const generation = Math.max(catalog.changed, local?.changed ?? 0);
		const action = actions.getStore();
		if (action?.active && (action.signal.aborted || generation > action.at)) return undefined;
		return String(generation);
	}

	// Capture before admission can yield. Only the winning handler enters this scope.
	// Source jobs retain their own ceiling; independent later work on a reused resource
	// must not inherit an already settled handler's admission.
	function capture() {
		const at = sequence;
		return async <T>(signal: AbortSignal, execute: () => T): Promise<Awaited<T>> => {
			const action = { at, signal, active: true };
			try {
				return await actions.run(action, execute);
			} finally {
				action.active = false;
			}
		};
	}

	return { changing, revision, capture };
}
