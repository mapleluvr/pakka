import { createHash } from "node:crypto";
import type { ContextSlot, RuntimeContextSource } from "../types.ts";
import {
	RequestPreparationBlockedError,
	runSyncContextCheck,
	validateContextSourceResult,
} from "./context-source.ts";

type Input = Parameters<RuntimeContextSource["render"]>[0];
type Snapshot = { text: string | null; check(): void; summary?: ContextSlot };
type Fill = { id: number; promise: Promise<Snapshot> };
type Slot = { key: string; epoch: number; fill?: Fill; ready?: Snapshot };

function unavailable(): never {
	throw new RequestPreparationBlockedError("Context source unavailable");
}

// Waiting on another caller's fill never transfers cancellation ownership.
function wait<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
	if (!signal) return promise;
	return new Promise((resolve, reject) => {
		const abort = () => reject(new RequestPreparationBlockedError("Context preparation aborted"));
		signal.addEventListener("abort", abort, { once: true });
		if (signal.aborted) abort();
		promise.then(resolve, reject).finally(() => signal.removeEventListener("abort", abort));
	});
}

async function render(source: RuntimeContextSource, input: Input): Promise<Snapshot> {
	const value = validateContextSourceResult(await source.render(input));
	const { text } = value;
	const summary =
		text === null
			? undefined
			: Object.freeze({
					sourceId: source.id,
					placement: source.placement ?? "ephemeral-tail",
					refresh: source.refresh ?? "per-request",
					utf16Length: text.length,
					fingerprint: createHash("sha256").update(text, "utf16le").digest("hex"),
				});
	return Object.freeze({ text, summary, check: value.check });
}

export class ContextSlots {
	#slots = new Map<string, Slot>();
	#epoch = 0;
	#fillId = 0;

	clear(): void {
		this.#slots.clear();
	}

	invalidate(sources: readonly RuntimeContextSource[]): void {
		for (const source of sources) this.#slots.delete(source.id);
	}

	// Slot identity is the epoch token. Each retry within an epoch has a distinct fill token.
	#slot(source: RuntimeContextSource, input: Input): Slot {
		const { sessionId, conversationId, incarnation } = input.target;
		const key = JSON.stringify([
			sessionId,
			conversationId,
			incarnation,
			input.cwd,
			input.skills ?? null,
			source.id,
		]);
		const current = this.#slots.get(source.id);
		if (current?.key === key) return current;
		const next = { key, epoch: ++this.#epoch };
		this.#slots.set(source.id, next);
		return next;
	}

	#fill(slot: Slot, source: RuntimeContextSource, input: Input, guard: () => void): Promise<Snapshot> {
		if (slot.ready) return Promise.resolve(slot.ready);
		if (slot.fill) return slot.fill.promise;
		const current = () => this.#slots.get(source.id) === slot && slot.fill === fill;
		const fill: Fill = {
			id: ++this.#fillId,
			promise: Promise.resolve()
				.then(async () => {
					guard();
					if (!current()) unavailable();
					const snapshot = await wait(render(source, input), input.signal);
					runSyncContextCheck(guard, snapshot.check);
					guard();
					if (!current()) unavailable();
					slot.ready = snapshot;
					return snapshot;
				})
				.finally(() => {
					if (current()) slot.fill = undefined;
				}),
		};
		slot.fill = fill;
		return fill.promise;
	}

	async mount(sources: readonly RuntimeContextSource[], input: Input, guard: () => void) {
		const prefix: Record<string, string> = {};
		const tail: Record<string, string> = {};
		const slots: ContextSlot[] = [];
		const checks: (() => void)[] = [];
		try {
			guard();
			// Acquire all explicit slots synchronously before yielding to another refresh.
			const mounted = await Promise.all(
				sources.map(async (source) => {
					const slot = source.refresh === "explicit" ? this.#slot(source, input) : undefined;
					const snapshot = await wait(
						slot ? this.#fill(slot, source, input, guard) : render(source, input),
						input.signal,
					);
					const check = () => {
						guard();
						if (slot && (this.#slots.get(source.id) !== slot || slot.ready !== snapshot)) unavailable();
						try {
							runSyncContextCheck(guard, snapshot.check);
						} catch (error) {
							if (slot && this.#slots.get(source.id) === slot && slot.ready === snapshot)
								this.#slots.delete(source.id);
							throw error;
						}
					};
					return { source, snapshot, check };
				}),
			);
			for (const { source, snapshot, check } of mounted) {
				checks.push(check);
				if (snapshot.summary && snapshot.text !== null) {
					slots.push(snapshot.summary);
					const sections = source.placement === "durable-prefix" ? prefix : tail;
					sections["pakka.context." + source.id] = snapshot.text;
				}
			}
			const check = () => {
				try {
					for (const verify of checks) verify();
					guard();
				} catch (error) {
					if (error instanceof RequestPreparationBlockedError) throw error;
					unavailable();
				}
			};
			check();
			return { prefix, tail, slots: Object.freeze(slots), check };
		} catch (error) {
			if (error instanceof RequestPreparationBlockedError) throw error;
			unavailable();
		}
	}
}
