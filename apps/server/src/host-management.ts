import type { IncomingMessage, ServerResponse } from "node:http";
import type { HostLoginAuthority } from "./host-login-authority.js";

export type HostManagementAction =
	| { readonly op: "start" | "stop" }
	| { readonly op: "update"; readonly releaseId: string };
export interface HostManagementOptions {
	readonly authority: HostLoginAuthority;
	readonly targetId: string;
	/** OS-approved immutable release identities; client paths/URLs are never accepted. */
	readonly releases: readonly string[];
	/** Trusted executor must preserve original Session, maintenance gates and cold-backup protocol. */
	readonly execute: (action: HostManagementAction, requestId: string) => Promise<void | "not-activated">;
	readonly status?: () => Promise<unknown>;
	/** Read-only evidence lookup for an original operation. Never retry an effect. */
	readonly reconcile?: (
		intent: string,
		requestId: string,
	) => Promise<"completed" | "failed-held" | "not-activated" | undefined>;
}
class Refused extends Error {
	readonly status: number;
	constructor(status: number) {
		super("Host management request refused");
		this.status = status;
	}
}
const id = (value: unknown): value is string =>
	typeof value === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(value);
/** Independent host transport. Bind using TLS (or a private authenticated tunnel); never mount on the business Runtime.
 * This native-client endpoint rejects browser Origin/Cookie requests and never enables CORS.
 * Losing a response does not cancel accepted work. A process crash leaves its receipt unknown/accepted for reconciliation.
 */
export function createHostManagementHandler(options: HostManagementOptions) {
	const releases = new Set(options.releases);
	const executing = new Set<string>();
	const describe = <T extends { phase: string }>(receipt: T) =>
		receipt.phase === "not-activated"
			? {
					...receipt,
					next: "原升级未激活。请在目标机核对固定发行预检、原配置和授权；若原服务已停止，可另行请求启动。",
				}
			: receipt;
	const send = (res: ServerResponse, status: number, body: unknown) => {
		if (res.destroyed) return;
		res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
		res.end(JSON.stringify(body));
	};
	return (req: IncomingMessage, res: ServerResponse): void => {
		void (async () => {
			if (req.url !== "/host-management" || req.method !== "POST") throw new Refused(404);
			if (req.headers.origin || req.headers.cookie) throw new Refused(403);
			const credential = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(req.headers.authorization ?? "")?.[1];
			if (!credential) throw new Refused(403);
			if (req.headers["content-type"] !== "application/json") throw new Refused(400);
			const chunks: Buffer[] = [];
			let size = 0;
			for await (const chunk of req) {
				size += chunk.length;
				if (size > 4096) throw new Refused(413);
				chunks.push(Buffer.from(chunk));
			}
			let body: Record<string, unknown>;
			try {
				body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
			} catch {
				throw new Refused(400);
			}
			if (
				!body ||
				typeof body !== "object" ||
				Array.isArray(body) ||
				body.targetId !== options.targetId ||
				!id(body.requestId)
			)
				throw new Refused(400);
			if (body.op === "status") {
				options.authority.lookup(credential, body.requestId);
				if (!options.status) throw new Refused(404);
				const status = await options.status();
				options.authority.lookup(credential, body.requestId);
				send(res, 200, status);
				return;
			}
			if (body.op === "lookup") {
				const prior = options.authority.lookup(credential, body.requestId);
				if (
					"intent" in prior &&
					["accepted", "unknown"].includes(prior.phase) &&
					options.reconcile &&
					!executing.has(prior.id)
				) {
					const phase = await options.reconcile(prior.intent, prior.id);
					if (phase) options.authority.reconcile(prior.id, prior.intent, phase);
				}
				send(res, 200, describe(options.authority.lookup(credential, body.requestId)));
				return;
			}
			if (body.op === "revoke") {
				if (!id(body.loginId)) throw new Refused(400);
				options.authority.revoke(credential, body.loginId);
				send(res, 200, { revoked: true });
				return;
			}
			let action: HostManagementAction;
			if (body.op === "start" || body.op === "stop") action = { op: body.op };
			else if (body.op === "update" && typeof body.releaseId === "string" && releases.has(body.releaseId))
				action = { op: "update", releaseId: body.releaseId };
			else throw new Refused(400);
			if (
				Object.keys(body).some(
					(key) =>
						!["op", "targetId", "requestId", ...(action.op === "update" ? ["releaseId"] : [])].includes(key),
				)
			)
				throw new Refused(400);
			const receipt = options.authority.accept(credential, body.requestId, JSON.stringify(action));
			if (receipt.execute) {
				executing.add(receipt.id);
				// Admission is durable before any effect. Revocation fences subsequent admissions only.
				void Promise.resolve()
					.then(() => options.execute(action, receipt.id))
					.then(
						(result) =>
							options.authority.finish(
								receipt.id,
								result === "not-activated" ? (action.op === "update" ? result : "unknown") : "completed",
							),
						() => options.authority.finish(receipt.id, "unknown"),
					)
					.catch(() => {
						/* Publication failure leaves original accepted receipt for reconciliation. */
					})
					.finally(() => executing.delete(receipt.id));
			}
			send(res, receipt.execute ? 202 : 200, describe(receipt));
		})().catch((error) => {
			const status =
				error instanceof Refused
					? error.status
					: error instanceof Error && error.message === "authority denied"
						? 403
						: error instanceof Error && error.message === "authority request conflict"
							? 409
							: 503;
			send(res, status, {
				code:
					status === 403
						? "FORBIDDEN"
						: status === 409
							? "CONFLICT"
							: status === 503
								? "OUTCOME_UNKNOWN"
								: "INVALID_REQUEST",
			});
		});
	};
}
