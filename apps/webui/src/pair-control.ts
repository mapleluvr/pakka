import { createServer } from "node:http";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { join } from "node:path";
import { unlink } from "node:fs/promises";
import { listenHttp } from "@pakka/server/http-listener";
import { privateDirectory, writePrivateJson, replacePrivateJson } from "./private-files.ts";

/** One loopback-only control listener per launcher. The public listener has no control route. */
export async function startPairControl(
	location: { dataDir: string; ownerFile: string },
	issue: () => Promise<unknown>,
) {
	const directory = join(location.dataDir, "pair-control");
	await privateDirectory(directory);
	const path = join(directory, "active.json");
	const secret = randomBytes(32).toString("base64url");
	let host: string;
	const server = createServer((req, res) => {
		res.setHeader("Cache-Control", "no-store");
		const key = req.headers["x-pakka-pair-control"];
		if (
			req.method !== "POST" ||
			req.url !== "/pakka-webui/pair-codes" ||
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
		void issue()
			.then((pair) => {
				if (!pair) res.writeHead(429).end();
				else res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(pair));
			})
			.catch(() => res.writeHead(403).end());
	});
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
	return async () => {
		await close();
		await unlink(path);
	};
}
