import type { ObservationEvent, ObservationOptions } from "../types.ts";

type Subscription = { push(event: ObservationEvent): void; close(): void };
type Result = IteratorResult<ObservationEvent>;
const done: Result = Object.freeze({ done: true, value: undefined });

/** Never call consumer code on the native document/commit observer stack. */
export class ObservationFeed {
	#readers = new Set<Subscription>();
	#parts = new Map<number, string>();
	#tools = new Map<string, string>();

	open(
		{ check, signal, capacity = 64 }: ObservationOptions,
		revision: () => number,
	): AsyncIterableIterator<ObservationEvent> {
		if (!Number.isSafeInteger(capacity) || capacity < 1 || capacity > 256 || this.#readers.size >= 128)
			throw new Error("Invalid observation capacity");
		signal.throwIfAborted();
		check();
		let closed = false,
			overflow = false;
		const queue: ObservationEvent[] = [];
		let resolve: ((r: Result) => void) | undefined;
		const deliver = () => {
			if (!resolve || (!overflow && !queue.length)) return;
			try {
				check();
				if (closed || signal.aborted) return close();
				const value = overflow
					? Object.freeze({ kind: "resyncRequired" as const, observationRevision: revision() })
					: queue.shift()!;
				overflow = false;
				const finish = resolve;
				resolve = undefined;
				finish({ done: false, value });
			} catch {
				close();
			}
		};
		const close = () => {
			if (closed) return;
			closed = true;
			signal.removeEventListener("abort", close);
			this.#readers.delete(reader);
			if (!this.#readers.size) this.#reset();
			queue.length = 0;
			resolve?.(done);
			resolve = undefined;
		};
		const reader: Subscription = {
			close,
			push(event) {
				if (overflow || closed) return;
				if (queue.length >= capacity || event.kind === "resyncRequired") {
					queue.length = 0;
					overflow = true;
				} else queue.push(event);
				if (resolve) queueMicrotask(deliver);
			},
		};
		this.#readers.add(reader);
		signal.addEventListener("abort", close, { once: true });
		if (signal.aborted) close();
		return Object.freeze({
			[Symbol.asyncIterator]() {
				return this;
			},
			next(): Promise<Result> {
				if (closed) return Promise.resolve(done);
				if (resolve) return Promise.reject(new Error("Only one outstanding observation read is allowed"));
				return new Promise<Result>((finish) => {
					resolve = finish;
					deliver();
				});
			},
			async return() {
				close();
				return done;
			},
		});
	}

	#reset() {
		this.#parts.clear();
		this.#tools.clear();
	}
	close() {
		for (const reader of this.#readers) reader.close();
	}

	emit(event: ObservationEvent) {
		if (!this.#readers.size) return;
		Object.freeze(event);
		for (const reader of this.#readers) reader.push(event);
	}

	// Native live partials are cumulative and throttled. The final committed entry fills the last gap.
	message(parts: readonly { type: string; text?: string; thinking?: string }[], final: boolean) {
		if (!this.#readers.size) return;
		let units = 0;
		for (const [index, part] of parts.entries()) {
			const kind = part.type;
			if (kind !== "text" && kind !== "thinking") continue;
			const current = part[kind] ?? "";
			const previous = this.#parts.get(index) ?? "";
			units += current.length;
			if (index >= 256 || units > 131072 || !current.startsWith(previous)) {
				this.emit({ kind: "resyncRequired", observationRevision: 0 });
				this.#parts.clear();
				break;
			}
			for (let offset = previous.length; offset < current.length; offset += 4096)
				this.emit({ kind, index, delta: current.slice(offset, offset + 4096) });
			this.#parts.set(index, current);
		}
		if (final) this.#parts.clear();
	}
	progress(
		tools: readonly {
			name: string;
			callId: string;
			status: string;
			parentCallId?: string;
			output?: string;
		}[],
	) {
		if (!this.#readers.size) return;
		const next = new Map<string, string>();
		for (const tool of tools) {
			const { name, callId, status, parentCallId, output } = tool;
			if (next.size >= 256 || name.length + callId.length + (parentCallId?.length ?? 0) > 2048) {
				this.emit({ kind: "resyncRequired", observationRevision: 0 });
				break;
			}
			const event = {
				kind: "tool" as const,
				name,
				callId,
				status,
				...(parentCallId ? { parentCallId } : {}),
				...(output ? { outputPreview: output.slice(-1024) } : {}),
			};
			const key = JSON.stringify([parentCallId, callId]);
			const value = JSON.stringify(event);
			next.set(key, value);
			if (this.#tools.get(key) !== value) this.emit(event);
		}
		this.#tools = next;
	}
}
