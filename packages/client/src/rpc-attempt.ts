import type { PocketErrorCode } from "@pakka/protocol/pocket";
import { identity } from "@pakka/protocol";

/** Local facts about one RPC; no identifiers, endpoint, body or original exception. */
export interface PocketDiagnostic {
	readonly channel: "pocket" | "webui" | "extension-rpc";
	readonly stage: "prepare" | "transport" | "body" | "decode" | "correlate" | "service" | "adopt";
	readonly reason:
		| "cancelled"
		| "deadline"
		| "binding"
		| "transport"
		| "body"
		| "invalid-response"
		| "version"
		| "request"
		| "identity"
		| "result"
		| "http"
		| "service";
	readonly cancellation: "caller" | "deadline" | null;
	/** Handed to the configured fetch boundary, which may be local. */
	readonly handedOff: boolean;
	readonly httpStatus: number | null;
	readonly correlation: "unverified" | "mismatch" | "matched";
}

export class PocketRemoteError extends Error {
	readonly code: PocketErrorCode;
	readonly outcome: "denied" | "unknown";
	readonly requestId: string;
	declare readonly diagnostic?: PocketDiagnostic;
	constructor(
		code: PocketErrorCode,
		outcome: "denied" | "unknown",
		requestId: string,
		diagnostic?: PocketDiagnostic,
	) {
		super(outcome === "denied" ? "WebUI request refused" : "WebUI operation outcome unconfirmed");
		this.name = "PocketRemoteError";
		this.code = code;
		this.outcome = outcome;
		this.requestId = requestId;
		if (diagnostic) this.diagnostic = diagnostic;
	}
}

type Stage = PocketDiagnostic["stage"];
type Reason = PocketDiagnostic["reason"];

/** Check before any stateful binding or selection changes, including queued calls. */
export function checkStart(channel: PocketDiagnostic["channel"], requestId: string, signal?: AbortSignal) {
	if (signal?.aborted)
		throw new PocketRemoteError(
			"UNKNOWN",
			"denied",
			requestId,
			Object.freeze({
				channel,
				stage: "prepare",
				reason: "cancelled",
				cancellation: "caller",
				handedOff: false,
				httpStatus: null,
				correlation: "unverified",
			}),
		);
}

/** One request, no retries. Only errors made by this invocation can certify a refusal. */
export function rpcAttempt(channel: PocketDiagnostic["channel"], requestId: string, signal?: AbortSignal) {
	let stage: Stage = "prepare",
		handedOff = false,
		httpStatus: number | null = null;
	let correlation: PocketDiagnostic["correlation"] = "unverified";
	let cancellation: PocketDiagnostic["cancellation"] = null;
	let local: PocketRemoteError | undefined;
	const controller = new AbortController();
	let timer: ReturnType<typeof setTimeout> | undefined;
	function cancel(source: "caller" | "deadline") {
		cancellation ??= source;
		controller.abort();
	}
	const caller = () => cancel("caller");
	function fail(
		at: Stage,
		reason: Reason,
		code: PocketErrorCode = "UNKNOWN",
		outcome: "denied" | "unknown" = handedOff ? "unknown" : "denied",
	): never {
		if (reason === "request" || reason === "identity" || reason === "binding" || reason === "result")
			correlation = handedOff ? "mismatch" : "unverified";
		local = new PocketRemoteError(
			code,
			outcome,
			requestId,
			Object.freeze({ channel, stage: at, reason, cancellation, handedOff, httpStatus, correlation }),
		);
		throw local;
	}
	function current(at: Stage) {
		if (signal?.aborted) caller();
		if (cancellation) fail(at, cancellation === "caller" ? "cancelled" : "deadline");
	}
	current("prepare");

	async function send(
		transport: typeof fetch,
		url: string,
		init: RequestInit,
		timeoutMs: number,
		limit: number,
	) {
		current("prepare");
		signal?.addEventListener("abort", caller, { once: true });
		let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
		const deadline = new Promise<never>((_, reject) => {
			timer = setTimeout(() => {
				cancel("deadline");
				reject(new Error("RPC deadline"));
				void reader?.cancel().catch(() => {});
			}, timeoutMs);
		});
		stage = "transport";
		handedOff = true;
		const response = await Promise.race([transport(url, { ...init, signal: controller.signal }), deadline]);
		const status = response.status;
		if (Number.isInteger(status) && status >= 100 && status <= 599) httpStatus = status;
		stage = "body";
		reader = response.body?.getReader();
		if (!reader) fail("body", "body");
		let text: string;
		try {
			text = await Promise.race([readBody(reader, limit), deadline]);
		} finally {
			reader.releaseLock();
			reader = undefined;
		}
		stage = "decode";
		const raw: unknown = JSON.parse(text);
		if (!raw || typeof raw !== "object" || Array.isArray(raw)) fail("decode", "invalid-response");
		if ("requestId" in raw && identity(raw.requestId) && raw.requestId !== requestId)
			fail("correlate", "request");
		return { raw, ok: response.ok };
	}
	async function readBody(input: ReadableStreamDefaultReader<Uint8Array>, limit: number) {
		const decoder = new TextDecoder("utf-8", { fatal: true });
		let bytes = 0,
			text = "";
		try {
			for (;;) {
				const chunk = await input.read();
				if (chunk.done) break;
				bytes += chunk.value.byteLength;
				if (bytes > limit) fail("body", "body");
				text += decoder.decode(chunk.value, { stream: true });
			}
			return text + decoder.decode();
		} catch (error) {
			void input.cancel().catch(() => {});
			throw error;
		}
	}
	function checkVersion(raw: object, version: number) {
		if ("version" in raw && Number.isSafeInteger(raw.version) && raw.version !== version)
			fail("decode", "version");
	}
	function match() {
		stage = "correlate";
		correlation = "matched";
	}
	function failed(error: unknown): never {
		if (local && error === local) throw local;
		if ((stage === "transport" || stage === "body") && cancellation) current(stage);
		fail(
			stage,
			stage === "prepare"
				? "binding"
				: stage === "transport"
					? "transport"
					: stage === "body"
						? "body"
						: stage === "decode"
							? "invalid-response"
							: "result",
		);
	}
	function finish() {
		clearTimeout(timer);
		signal?.removeEventListener("abort", caller);
	}
	return { send, checkVersion, match, fail, failed, finish, current };
}
