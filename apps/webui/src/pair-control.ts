import { createServer, type IncomingMessage } from "node:http";
import type { GuiLocalStatusResponse, GuiLocalStoppingResponse } from "@pakka/protocol/gui";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { join } from "node:path";
import { unlink } from "node:fs/promises";
import { listenHttp } from "@pakka/server/http-listener";
import { privateDirectory, writePrivateJson, replacePrivateJson } from "./private-files.ts";

interface LocalControl {
	status():
		| Omit<GuiLocalStatusResponse, "kind" | "schema" | "phase">
		| Promise<Omit<GuiLocalStatusResponse, "kind" | "schema" | "phase">>;
	ready?: () => boolean;
	onStop?: () => void | Promise<void>;
}

/** Read at most 64 bytes without destroying the socket before an oversize response. */
function smallBody(req: IncomingMessage): Promise<Buffer | null> {
	return new Promise((resolve, reject) => {
		let bytes = 0;
		const chunks: Buffer[] = [];
		req.on("error", reject);
		req.on("data", (chunk: Buffer) => {
			bytes += chunk.length;
			if (bytes > 64) resolve(null);
			else chunks.push(chunk);
		});
		req.on("end", () => resolve(bytes > 64 ? null : Buffer.concat(chunks)));
	});
}

/** One loopback-only control listener per launcher. The public listener has no control route. */
export async function startPairControl(
	location: { dataDir: string; ownerFile: string },
	issue: () => Promise<unknown>,
	local?: LocalControl,
) {
	const directory = join(location.dataDir, "pair-control");
	await privateDirectory(directory);
	const path = join(directory, "active.json");
	const secret = randomBytes(32).toString("base64url");
	let host: string;
	let stopping = false,
		stopTriggered = false;
	async function triggerStop() {
		if (stopTriggered) return;
		stopTriggered = true;
		try {
			await local?.onStop?.();
		} catch {
			// Keep stopping: an unconfirmed shutdown must not be retried as a new effect.
			process.emitWarning("Local shutdown outcome unconfirmed", { code: "PAKKA_LOCAL_STOP_UNCONFIRMED" });
		}
	}
	const server = createServer((req, res) => {
		res.setHeader("Cache-Control", "no-store");
		const key = req.headers["x-pakka-pair-control"];
		if (
			req.socket.remoteAddress !== "127.0.0.1" ||
			req.headers.host !== host ||
			req.headers.origin !== undefined ||
			req.headers.cookie !== undefined ||
			req.headers.authorization !== undefined ||
			Object.keys(req.headers).some(
				(k) => k === "forwarded" || k.startsWith("x-forwarded-") || k.startsWith("sec-fetch-"),
			) ||
			typeof key !== "string" ||
			!/^[A-Za-z0-9_-]{43}$/.test(key) ||
			!timingSafeEqual(Buffer.from(key), Buffer.from(secret))
		) {
			res.writeHead(403).end();
			return;
		}
		if (req.method === "POST" && req.url === "/pakka-webui/pair-codes") {
			if (stopping) {
				res.writeHead(503).end();
				return;
			}
			void issue()
				.then((pair) => {
					if (!pair) res.writeHead(429).end();
					else res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(pair));
				})
				.catch(() => res.writeHead(403).end());
			return;
		}
		const status = req.method === "GET" && req.url === "/pakka-webui/local-status";
		const stop = req.method === "POST" && req.url === "/pakka-webui/local-stop";
		if (!local || (!status && !stop) || (stop && !local.onStop)) {
			res.writeHead(404).end();
			return;
		}
		res.setHeader("Connection", "close");
		if (Number(req.headers["content-length"]) > 64) {
			res.writeHead(413).end();
			req.resume();
			return;
		}
		void (async () => {
			const body = await smallBody(req);
			if (body === null) {
				res.writeHead(413).end();
				return;
			}
			if (body.length) {
				try {
					if (status) throw Error();
					const value: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(body));
					if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).length)
						throw Error();
				} catch {
					res.writeHead(400).end();
					return;
				}
			}
			if (status && local.ready && !local.ready()) {
				res.writeHead(503, { "Content-Type": "application/json" }).end(JSON.stringify({ error: "OPENING" }));
				return;
			}
			const fields = await local.status();
			if (status) {
				const payload: GuiLocalStatusResponse = {
					...fields,
					kind: "pakka.local.status",
					schema: 1,
					phase: stopping ? "stopping" : "ready",
				};
				res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(payload));
			} else {
				stopping = true;
				const payload: GuiLocalStoppingResponse = {
					kind: "pakka.local.stopping",
					schema: 1,
					pid: fields.pid,
					bootId: fields.bootId,
				};
				res.writeHead(200, { "Content-Type": "application/json" });
				res.end(JSON.stringify(payload), () => queueMicrotask(() => void triggerStop()));
			}
		})().catch(() => {
			if (!res.headersSent) res.writeHead(503).end();
		});
	});
	server.requestTimeout = 15000;
	server.headersTimeout = 10000;
	server.maxConnections = 16;
	const { port } = await listenHttp(server, { host: "127.0.0.1", port: 0 });
	host = `127.0.0.1:${port}`;
	const close = () =>
		new Promise<void>((done) => {
			server.close(() => done());
			server.closeAllConnections();
		});
	const record = { port, secret, ownerFile: location.ownerFile };
	try {
		try {
			await writePrivateJson(path, record);
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
			await replacePrivateJson(path, record);
		}
	} catch (error) {
		await close();
		throw error;
	}
	let controlClosed = false;
	return Object.assign(
		async (options?: { readonly preserveRecord?: boolean }) => {
			if (controlClosed) return;
			controlClosed = true;
			stopping = true;
			await close();
			if (options?.preserveRecord) {
				await replacePrivateJson(path, { ...record, phase: "shutdown_unconfirmed" }).catch(() => {
					/* Retain the existing active.json record if writing the unconfirmed phase fails. */
				});
				return;
			}
			await unlink(path).catch((error) => {
				if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
			});
		},
		{
			markStopping() {
				stopping = true;
			},
		},
	);
}
