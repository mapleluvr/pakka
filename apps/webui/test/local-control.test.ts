import test from "node:test";
import assert from "node:assert/strict";
import { request } from "node:http";
import { spawn } from "node:child_process";
import { mkdtemp, mkdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { startPairControl } from "../src/pair-control.ts";
import { createPocketHttp } from "../src/http.ts";
import { startPocket } from "../src/bootstrap.ts";
import { runtimeFixture } from "../../../packages/agent/test/runtime-fixture.ts";
import { fixture } from "./fixture.ts";
import { enrollHost } from "../src/host-enrollment.ts";

const statusPath = "/pakka-webui/local-status";
const stopPath = "/pakka-webui/local-stop";
type Control = { port: number; secret: string; ownerFile: string };
async function controlAt(dataDir: string): Promise<Control> {
	return JSON.parse(await readFile(join(dataDir, "pair-control", "active.json"), "utf8"));
}
// node:http deliberately avoids Fetch's automatic Sec-Fetch-Mode header.
function call(
	control: Control,
	path = statusPath,
	method = "GET",
	body = "",
	headers: Record<string, string> = {},
) {
	return new Promise<{ status: number; body: any; headers: import("node:http").IncomingHttpHeaders }>(
		(resolve, reject) => {
			const req = request(
				{
					hostname: "127.0.0.1",
					port: control.port,
					path,
					method,
					agent: false,
					headers: {
						...(control.secret ? { "X-Pakka-Pair-Control": control.secret } : {}),
						...(headers["Transfer-Encoding"] ? {} : { "Content-Length": Buffer.byteLength(body) }),
						...headers,
					},
					signal: AbortSignal.timeout(10000),
				},
				(res) => {
					let text = "";
					res.setEncoding("utf8");
					res.on("data", (chunk) => {
						text += chunk;
					});
					res.on("error", reject);
					res.on("end", () => {
						try {
							resolve({
								status: res.statusCode!,
								body: text ? JSON.parse(text) : null,
								headers: res.headers,
							});
						} catch (error) {
							reject(error);
						}
					});
				},
			);
			req.on("error", reject);
			req.end(body);
		},
	);
}
const identity = {
	pid: process.pid,
	nodeId: "node-test",
	bootId: "boot-test",
	fingerprint: "fingerprint-test",
	serverId: "server-test",
	origin: "http://127.0.0.1:12345",
	endpoints: ["http://127.0.0.1:12345"],
	sessionId: "session-test",
};

test("local control gates readiness, bounds requests, preserves pairing and stops once after response flush", async () => {
	const dataDir = await mkdtemp(join(tmpdir(), "pakka-local-control-"));
	let ready = false,
		stops = 0,
		issues = 0;
	const close = await startPairControl(
		{ dataDir, ownerFile: join(dataDir, "owner.txt") },
		async () => {
			issues++;
			return { pairToken: "fixture" };
		},
		{
			status: () => identity,
			ready: () => ready,
			onStop: () => {
				stops++;
			},
		},
	);
	try {
		const control = await controlAt(dataDir);
		assert.match(control.secret, /^[A-Za-z0-9_-]{43}$/);
		assert.deepEqual((await call(control)).body, { error: "OPENING" });
		assert.equal((await call(control)).status, 503);
		ready = true;
		const status = await call(control);
		assert.equal(status.status, 200);
		assert.equal(status.headers["cache-control"], "no-store");
		assert.deepEqual(status.body, { kind: "pakka.local.status", schema: 1, ...identity, phase: "ready" });
		for (const [path, method] of [
			[statusPath, "GET"],
			[stopPath, "POST"],
			["/pakka-webui/pair-codes", "POST"],
		]) {
			for (const secret of ["", "wrong", "x".repeat(43), "é".repeat(43)])
				assert.equal((await call({ ...control, secret }, path, method)).status, 403);
			for (const name of [
				"Origin",
				"Sec-Fetch-Site",
				"Sec-Fetch-Mode",
				"Sec-Fetch-Dest",
				"Cookie",
				"Authorization",
				"Forwarded",
				"X-Forwarded-Host",
			])
				assert.equal((await call(control, path, method, "", { [name]: "blocked" })).status, 403, name);
			assert.equal(
				(await call(control, path, method, "", { Host: "localhost:" + control.port })).status,
				403,
			);
			assert.equal((await call(control, path + "?x=1", method)).status, 404);
		}
		assert.equal(stops, 0);
		assert.equal(issues, 0);
		assert.equal((await call(control, statusPath, "POST")).status, 404);
		assert.equal((await call(control, stopPath, "GET")).status, 404);
		assert.equal((await call(control, statusPath, "GET", "x")).status, 400);
		assert.equal((await call(control, statusPath, "GET", "x".repeat(65))).status, 413);
		for (const body of ["bad", "null", "[]", "1", '{"extra":true}'])
			assert.equal((await call(control, stopPath, "POST", body)).status, 400);
		assert.equal((await call(control, stopPath, "POST", " ".repeat(65))).status, 413);
		assert.equal(
			(await call(control, stopPath, "POST", " ".repeat(65), { "Transfer-Encoding": "chunked" })).status,
			413,
		);
		assert.equal(stops, 0);
		assert.equal((await call(control, "/pakka-webui/pair-codes", "POST")).status, 200);
		assert.equal(issues, 1);
		for (const body of ["{}", "", " ".repeat(62) + "{}"])
			assert.deepEqual(
				await call(control, stopPath, "POST", body).then((r) => ({ status: r.status, body: r.body })),
				{
					status: 200,
					body: { kind: "pakka.local.stopping", schema: 1, pid: process.pid, bootId: identity.bootId },
				},
			);
		assert.equal(stops, 1);
		assert.equal((await call(control)).body.phase, "stopping");
	} finally {
		await close();
		await rm(dataDir, { recursive: true, force: true });
	}
});

test("HTTP local status uses live node, listener and Session identity; library stop is absent", async () => {
	const m = await fixture();
	let mClosed = false;
	let ready = false;
	const http = await createPocketHttp({
		runtime: m.runtime,
		people: m.people,
		workspace: m.workspace,
		dataDir: m.f.root,
		ownerId: m.actor.person.id,
		localPairing: {
			dataDir: m.f.root,
			ownerFile: join(m.f.root, "owner.txt"),
			ready: () => ready,
			runningRelease: { id: "a".repeat(64), version: "0.1.0", entrySha256: "b".repeat(64) },
			redeem: async () => {
				throw Error("unused");
			},
		},
	});
	try {
		const control = await controlAt(m.f.root);
		assert.equal((await call(control)).status, 503);
		ready = true;
		const ping = await (await fetch(http.origin + "/pakka-webui/ping")).json();
		assert.deepEqual((await call(control)).body, {
			kind: "pakka.local.status",
			schema: 1,
			pid: process.pid,
			nodeId: ping.nodeId,
			bootId: ping.bootId,
			fingerprint: ping.fingerprint,
			serverId: http.serverId,
			origin: http.origin,
			endpoints: [http.origin],
			sessionId: m.runtime.view().sessionId,
			runningRelease: { id: "a".repeat(64), version: "0.1.0", entrySha256: "b".repeat(64) },
			phase: "ready",
		});
		assert.equal((await call(control, stopPath, "POST")).status, 404);
		assert.equal((await fetch(http.origin + statusPath)).status, 404);
		assert.equal(
			(await fetch(http.origin + stopPath, { method: "POST", headers: { Origin: http.origin } })).status,
			404,
		);
		// Deferring control shutdown keeps active.json alive in phase="stopping" until runtime.close() finishes.
		await http.close({ deferControl: true });
		const stopping = await call(control);
		assert.equal(stopping.status, 200);
		assert.equal(stopping.body.phase, "stopping");
		assert.equal((await call(control, "/pakka-webui/pair-codes", "POST")).status, 503);
		await m.close();
		mClosed = true;
		assert.equal((await call(control)).body.sessionId, stopping.body.sessionId);
		await http.closeControl!();
		await assert.rejects(controlAt(m.f.root), { code: "ENOENT" });
		// Unconfirmed shutdown (e.g. service/writer release failure) closes socket but preserves active.json.
		const unconfirmedDir = await mkdtemp(join(tmpdir(), "pakka-unconfirmed-stop-"));
		try {
			const ucClose = await startPairControl(
				{ dataDir: unconfirmedDir, ownerFile: join(unconfirmedDir, "owner.txt") },
				async () => ({}),
				{ status: () => identity },
			);
			const uc = await controlAt(unconfirmedDir);
			await ucClose({ preserveRecord: true });
			assert.equal((await controlAt(unconfirmedDir)).port, uc.port);
			await assert.rejects(call(uc));
		} finally {
			await rm(unconfirmedDir, { recursive: true, force: true });
		}
	} finally {
		await http.close();
		if (!mClosed) await m.close();
	}
});

test("local-stop delivers complete response before a callback closes all sockets", async () => {
	const dataDir = await mkdtemp(join(tmpdir(), "pakka-stop-flush-"));
	let stopped!: Promise<void>;
	const close = await startPairControl({ dataDir, ownerFile: join(dataDir, "owner.txt") }, async () => ({}), {
		status: () => identity,
		onStop: () => {
			stopped = close();
			return stopped;
		},
	});
	try {
		const result = await call(await controlAt(dataDir), stopPath, "POST");
		assert.equal(result.status, 200);
		assert.deepEqual(result.body, {
			kind: "pakka.local.stopping",
			schema: 1,
			pid: process.pid,
			bootId: identity.bootId,
		});
	} finally {
		await (stopped ?? close());
		await rm(dataDir, { recursive: true, force: true });
	}
});

test(
	"background daemon survives stdin EOF, becomes pairable, stops via HTTP and reopens the same Session",
	{ timeout: 180000 },
	async () => {
		const root = await mkdtemp(join(tmpdir(), "pakka-background-"));
		const home = join(root, "home"),
			dataDir = join(home, "data"),
			workspace = join(root, "workspace");
		await mkdir(workspace);
		const env: NodeJS.ProcessEnv = {};
		for (const key of ["PATH", "PATHEXT", "SystemRoot", "WINDIR", "COMSPEC", "TEMP", "TMP"])
			if (process.env[key]) env[key] = process.env[key];
		Object.assign(env, {
			HOME: home,
			USERPROFILE: home,
			PAKKA_HOME: home,
			PI_CODING_AGENT_DIR: join(home, "pi"),
			PI_OFFLINE: "1",
			DO_NOT_TRACK: "1",
		});
		let previous: any;
		try {
			for (let boot = 0; boot < 2; boot++) {
				if (boot === 1) await enrollHost(home, {
					cli: fileURLToPath(new URL("../../cli/dist/main.js", import.meta.url)),
					endpoint: "https://localhost:9443/host-management", listenHost:"127.0.0.1",
					cert:fileURLToPath(new URL("./tls/cert.pem",import.meta.url)),
					key:fileURLToPath(new URL("./tls/key.pem",import.meta.url)),releases:[],
				}, previous.sessionId);
				const child = spawn(
					process.execPath,
					[fileURLToPath(new URL("../../cli/src/main.ts", import.meta.url)), "--no-open"],
					{ cwd: workspace, env, stdio: ["ignore", "pipe", "pipe"] },
				);
				let stderr = "",
					stdout = "",
					done = false;
				child.stdout.on("data", (chunk) => {
					stdout += String(chunk);
				});
				child.stderr.on("data", (chunk) => {
					stderr += String(chunk);
				});
				const exited = new Promise<number | null>((resolve, reject) => {
					child.once("error", reject);
					child.once("exit", (code) => {
						done = true;
						resolve(code);
					});
				});
				const watchdog = setTimeout(() => child.kill(), 70000);
				try {
					let control: Control | undefined;
					for (let attempt = 0; attempt < 2500 && !control && !done; attempt++) {
						try {
							control = await controlAt(dataDir);
						} catch (error) {
							if (!(error instanceof SyntaxError) && (error as NodeJS.ErrnoException).code !== "ENOENT")
								throw error;
						}
						if (!control) await delay(20);
					}
					assert.ok(control, stderr);
					let response = await call(control);
					for (let attempt = 0; response.status === 503 && attempt < 2500; attempt++) {
						assert.deepEqual(response.body, { error: "OPENING" });
						await delay(20);
						response = await call(control);
					}
					assert.equal(response.status, 200, stderr);
					const status = response.body;
					assert.equal(status.phase, "ready");
					assert.equal(status.pid, child.pid);
					const state = JSON.parse(await readFile(join(dataDir, "launcher-state.json"), "utf8"));
					assert.equal(state.phase, "ready");
					assert.equal(state.sessionId, status.sessionId);
					const owner = await readFile(control.ownerFile, "utf8");
					assert.ok(owner.includes("#session="));
					assert.equal(JSON.parse(await readFile(join(home, "launch.json"), "utf8")).config.cwd, workspace);
					assert.equal(
						JSON.parse(await readFile(join(home, "maintenance-target.json"), "utf8")).sessionId,
						status.sessionId,
					);
					const ping = await (await fetch(status.origin + "/pakka-webui/ping")).json();
					for (const field of ["nodeId", "bootId", "fingerprint"]) assert.equal(status[field], ping[field]);
					const pair = await call(control, "/pakka-webui/pair-codes", "POST");
					assert.equal(pair.status, 200);
					const grant = await fetch(status.origin + "/pakka-webui/token-exchange", {
						method: "POST",
						headers: { "Content-Type": "application/json" },
						body: JSON.stringify({ kind: "pair", token: pair.body.pairToken }),
					});
					assert.equal(grant.status, 200);
					const issued = await grant.json();
					assert.equal(issued.serverId, status.serverId);
					if (boot === 1) {
						const native = await fetch(status.origin + "/pakka-webui/host-management/grant", {method:"POST",headers:{authorization:`Bearer ${issued.sessionToken}`,"content-type":"application/json","x-pakka-person":issued.person.id,"x-pakka-server":status.serverId},body:"{}"});
						assert.equal(native.status,200);
						const management = await native.json();
						assert.equal(management.targetId,previous.sessionId);
						assert.match(management.certificateSha256,/^[a-f0-9]{64}$/);
					}
					await delay(100);
					assert.equal(done, false, "ignored stdin EOF must not stop daemon");
					if (previous) {
						for (const field of ["sessionId", "nodeId", "fingerprint"])
							assert.equal(status[field], previous[field]);
						assert.notEqual(status.bootId, previous.bootId);
					}
					previous = status;
					const stop = await call(control, stopPath, "POST", "{}");
					assert.equal(stop.status, 200);
					assert.deepEqual(stop.body, {
						kind: "pakka.local.stopping",
						schema: 1,
						pid: child.pid,
						bootId: status.bootId,
					});
					assert.equal(await exited, 0, stderr);
					await assert.rejects(controlAt(dataDir), { code: "ENOENT" });
					assert.equal(stdout.includes(control.secret) || stderr.includes(control.secret), false);
				} finally {
					clearTimeout(watchdog);
					if (!done) child.kill();
					await exited;
				}
			}
		} finally {
			await rm(root, { recursive: true, force: true });
		}
	},
);

test(
	"startPocket preserves pair-control/active.json when service shutdown throws",
	{ timeout: 30000 },
	async () => {
		const m = await runtimeFixture();
		const dataDir = join(m.f.root, "unconfirmed-shutdown-data");
		let app: Awaited<ReturnType<typeof startPocket>> | undefined;
		try {
			await m.runtime.close();
			app = await startPocket({
				runtime: { ...m.config, dataDir },
				owner: "Owner",
				initial: [],
				pairOwnerFile: join(dataDir, "owner.txt"),
				extensionServices: {
					failing: {
						permission: "read",
						bind: () => ({}),
						dispose: async () => {
							throw new Error("injected-service-close-failure");
						},
					},
				},
			});
			const control = await controlAt(dataDir);
			assert.equal((await call(control)).status, 200);
			await assert.rejects(app.close(), /WebUI service shutdown unconfirmed/);
			const preserved = (await controlAt(dataDir)) as Control & { phase?: string };
			assert.equal(preserved.port, control.port);
			assert.equal(preserved.phase, "shutdown_unconfirmed");
			await assert.rejects(call(control));
		} finally {
			await m.close();
		}
	},
);
