import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { request as http } from "node:http";
import { request as https } from "node:https";
import { createServer } from "node:net";
import { mkdtemp, mkdir, readFile, rm, stat } from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { setTimeout as delay } from "node:timers/promises";
import { enrollHost } from "../src/host-enrollment.ts";
import { startHostService } from "../src/host-service.ts";

function jsonRequest(
	url: string,
	body: unknown,
	headers: Record<string, string>,
	ca?: Buffer,
): Promise<{ status: number; value: any }> {
	return new Promise((resolve, reject) => {
		const text = JSON.stringify(body);
		const req = (url.startsWith("https:") ? https : http)(
			url,
			{
				method: "POST",
				ca,
				headers: {
					...headers,
					"content-type": "application/json",
					"content-length": Buffer.byteLength(text),
				},
				signal: AbortSignal.timeout(15000),
			},
			(res) => {
				let data = "";
				res.on("data", (b) => (data += b));
				res.on("error", reject);
				res.on("end", () => {
					try {
						resolve({ status: res.statusCode!, value: JSON.parse(data) });
					} catch (e) {
						reject(e);
					}
				});
			},
		);
		req.on("error", reject);
		req.end(text);
	});
}
test(
	"enrolled TLS host executes real CLI stop/start while two login grants share offline revocation",
	{ timeout: 600000 },
	async () => {
		const home = await mkdtemp(join(tmpdir(), "pakka-enrolled-live-")),
			workspace = join(home, "workspace");
		await mkdir(workspace);
		const cli = resolve("apps/cli/dist/main.js");
		const env: NodeJS.ProcessEnv = {};
		for (const key of [
			"PATH",
			"PATHEXT",
			"SystemRoot",
			"WINDIR",
			"COMSPEC",
			"TEMP",
			"TMP",
			"NPM_CONFIG_CACHE",
			"PAKKA_UPGRADE_OFFLINE",
		])
			if (process.env[key]) env[key] = process.env[key];
		Object.assign(env, {
			PAKKA_HOME: home,
			HOME: home,
			USERPROFILE: home,
			PI_CODING_AGENT_DIR: join(home, "pi"),
			PI_OFFLINE: "1",
			DO_NOT_TRACK: "1",
		});
		const boot = () => {
			const child = spawn(process.execPath, [cli, "--no-open"], { cwd: workspace, env, stdio: "ignore" });
			return {
				child,
				exit: new Promise((resolve, reject) => {
					child.once("error", reject);
					child.once("exit", resolve);
				}),
			};
		};
		const control = async () =>
			JSON.parse(await readFile(join(home, "data", "pair-control", "active.json"), "utf8"));
		const initial = boot();
		let completed = false;
		let service: { close(): Promise<void> } | undefined;
		const spawnService = async () => {
			const child = spawn(process.execPath, [cli, "host-management", "serve"], {
				cwd: workspace,
				env,
				stdio: ["ignore", "pipe", "pipe"],
			});
			const exit = new Promise<void>((r) => child.once("exit", () => r()));
			await new Promise<void>((resolve, reject) => {
				child.once("error", reject);
				child.once("exit", () => reject(Error("Host exited before ready")));
				child.stdout.once("data", () => resolve());
			});
			child.stdout.resume();
			child.stderr.resume();
			return {
				async close() {
					child.kill();
					await exit;
				},
			};
		};
		try {
			let c: any;
			for (let i = 0; i < 600; i++) {
				try {
					c = await control();
					break;
				} catch {
					/* Await publication. */
				}
				await delay(50);
			}
			assert.ok(c);
			let pointer: any;
			for (let i = 0; i < 600; i++) {
				try {
					pointer = JSON.parse(await readFile(join(home, "maintenance-target.json"), "utf8"));
					break;
				} catch {
					/* Await publication. */
				}
				await delay(50);
			}
			assert.ok(pointer);
			assert.equal(
				(
					await jsonRequest(
						`http://127.0.0.1:${c.port}/pakka-webui/local-stop`,
						{},
						{ "X-Pakka-Pair-Control": c.secret },
					)
				).status,
				200,
			);
			assert.equal(await initial.exit, 0);
			const reservation = createServer();
			await new Promise<void>((r) => reservation.listen(0, "127.0.0.1", r));
			const port = (reservation.address() as import("node:net").AddressInfo).port;
			await new Promise<void>((r) => reservation.close(() => r()));
			const endpoint = `https://localhost:${port}/host-management`,
				cert = resolve("apps/webui/test/tls/cert.pem");
			const enrollment = await enrollHost(
				home,
				{
					cli,
					endpoint,
					listenHost: "127.0.0.1",
					cert,
					key: resolve("apps/webui/test/tls/key.pem"),
					releases: process.env.PAKKA_TEST_HOST_RELEASE ? [resolve(process.env.PAKKA_TEST_HOST_RELEASE)] : [],
				},
				pointer.sessionId,
			);
			const second = boot();
			for (let i = 0; i < 600; i++) {
				try {
					c = await control();
					break;
				} catch {
					/* Await publication. */
				}
				await delay(50);
			}
			const ca = await readFile(cert);
			service =
				process.env.PAKKA_TEST_HOST_INTERRUPT === "1"
					? await spawnService()
					: await startHostService(home, { environment: env });
			const pair = async () => {
				const p = await jsonRequest(
					`http://127.0.0.1:${c.port}/pakka-webui/pair-codes`,
					{},
					{ "X-Pakka-Pair-Control": c.secret },
				);
				assert.equal(p.status, 200);
				const owner = await readFile(c.ownerFile, "utf8");
				const origin = new URL(owner).origin;
				const issued = await jsonRequest(
					`${origin}/pakka-webui/token-exchange`,
					{ kind: "pair", token: p.value.pairToken },
					{},
				);
				assert.equal(issued.status, 200);
				const grant = await jsonRequest(
					`${origin}/pakka-webui/host-management/grant`,
					{},
					{
						authorization: `Bearer ${issued.value.sessionToken}`,
						"x-pakka-person": issued.value.person.id,
						"x-pakka-server": issued.value.serverId,
					},
				);
				assert.equal(grant.status, 200);
				return grant.value as { token: string; loginId: string };
			};
			// Pair control is published before readiness; wait for its first successful issuance.
			await delay(500);
			const a = await pair(),
				b = await pair();
			const op = (grant: { token: string }, body: object) =>
				jsonRequest(
					endpoint,
					{ ...body, targetId: pointer.sessionId },
					{ authorization: `Bearer ${grant.token}` },
					ca,
				);
			const complete = async (id: string) => {
				for (let i = 0; i < 10000; i++) {
					const r = await op(b, { op: "lookup", requestId: id });
					assert.equal(r.status, 200);
					if (r.value.phase === "completed") return;
					assert.ok(
						["accepted", "unknown"].includes(r.value.phase),
						`Original operation ${id}: ${r.value.phase}; isolated HOME ${home}`,
					);
					await delay(50);
				}
				assert.fail(
					`operation timeout: ${id} ${JSON.stringify((await op(b, { op: "lookup", requestId: id })).value)}`,
				);
			};
			assert.equal((await op(a, { op: "stop", requestId: "stop-original" })).status, 202);
			await complete("stop-original");
			assert.equal(await second.exit, 0);
			assert.equal((await op(b, { op: "status", requestId: "stopped-status" })).value.state, "stopped");
			assert.equal((await op(b, { op: "revoke", requestId: "revoke-a", loginId: a.loginId })).status, 200);
			for (const action of ["start", "stop"])
				assert.equal((await op(a, { op: action, requestId: `denied-${action}` })).status, 403);
			if (enrollment.releases[0]) {
				const releaseId = enrollment.releases[0].id;
				assert.equal((await op(a, { op: "update", requestId: "denied-update", releaseId })).status, 403);
				assert.equal((await op(b, { op: "update", requestId: "upgrade-original", releaseId })).status, 202);
				if (process.env.PAKKA_TEST_HOST_INTERRUPT === "1") {
					let launched = false;
					for (let i = 0; i < 600; i++) {
						try {
							await stat(join(home, "maintenance", "releases", releaseId, "package.json"));
							launched = true;
							break;
						} catch (error) {
							if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
						}
						await delay(50);
					}
					assert.equal(launched, true, "upgrade child entered installation");
					await service.close();
					service = await spawnService();
				}
				await complete("upgrade-original");
				assert.equal(
					(await op(b, { op: "status", requestId: "updated-status" })).value.selectedRelease.id,
					releaseId,
				);
				assert.equal((await op(b, { op: "lookup", requestId: "upgrade-original" })).value.phase, "completed");
			}
			assert.equal((await op(b, { op: "start", requestId: "restart-original" })).status, 202);
			await complete("restart-original");
			const status = (await op(b, { op: "status", requestId: "running-status" })).value;
			assert.equal(status.runtime.sessionId, pointer.sessionId);
			assert.equal((await op(b, { op: "stop", requestId: "stop-final" })).status, 202);
			await complete("stop-final");
			assert.equal((await op(b, { op: "lookup", requestId: "restart-original" })).value.phase, "completed");
			completed = true;
		} finally {
			await service?.close();
			if (initial.child.exitCode === null) initial.child.kill();
			await initial.exit;
			if (completed) await rm(home, { recursive: true, force: true });
			else console.error(`Preserved isolated host evidence: ${home}`);
		}
	},
);
