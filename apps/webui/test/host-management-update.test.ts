import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { enrollHost } from "../src/host-enrollment.ts";
import { HostExecutor } from "../src/host-executor.ts";
import { privateDirectory, writePrivateJson } from "../src/private-files.ts";

// Exercise the real executor against a pinned local entry. Only its CLI result and
// the running-status observation are doubles. There is no endpoint to stop.
test("OS-approved host: refuse before stopping; reconcile a bound refusal but never infer one from silence", async () => {
	const home = await realpath(await mkdtemp(join(tmpdir(), "host-up-")));
	try {
		const sessionId = randomUUID(),
			dataDir = join(home, "data");
		await mkdir(dataDir);
		await writeFile(
			join(home, "maintenance-target.json"),
			JSON.stringify({
				version: 1,
				dataDir,
				sessionId,
				sessionFile: join(dataDir, "sessions", sessionId, "main.sqlite"),
			}),
		);
		const cli = join(home, "approved.mjs"),
			manifest = join(home, "release.json"),
			log = join(home, "calls"),
			mode = join(home, "mode");
		const packages = ["agent", "mas", "protocol", "client", "cli", "server", "webui"].map((name) => ({
			name: "@pakka/" + name,
			version: "1.0.0",
			file: name + ".tgz",
			size: 1,
			sha256: createHash("sha256").update("x").digest("hex"),
		}));
		for (const item of packages) await writeFile(join(home, item.file), "x");
		await writeFile(
			manifest,
			JSON.stringify({
				schema: 1,
				maintenanceProtocol: 1,
				version: "1.0.0",
				nodeMajor: Number(process.versions.node.split(".")[0]),
				packages,
			}),
		);
		await writeFile(
			cli,
			`
 import {readFileSync,appendFileSync} from "node:fs";
 const args=process.argv.slice(2), preview=args.includes("--preflight");
 appendFileSync("calls",JSON.stringify(args)+"\\n");
 const releaseId=args[args.indexOf("--release-id")+1], sessionId="${sessionId}", mode=readFileSync("mode","utf8");
 const result={status:preview?"preflight":"not-activated",sessionId,releaseId,profiles:{
 reopenProtocol:1,sessionId,releaseId,binding:"0".repeat(64),status:"approval-required",
 sessions:[{sessionId,reopen:"approval-required",proposed:"sensitive-test-detail"}]}};
 if(mode==="other-session") result.sessionId="other";
 if(mode==="other-release") result.profiles.releaseId="other";
 if(mode==="bad-code" || !preview) process.exitCode=mode==="bad-code"?1:2;
 if(mode!=="no-result")console.log(JSON.stringify(result));
 `,
		);
		const enrollment = await enrollHost(
			home,
			{
				cli,
				endpoint: "https://localhost:9443/host-management",
				listenHost: "127.0.0.1",
				cert: resolve("apps/webui/test/tls/cert.pem"),
				key: resolve("apps/webui/test/tls/key.pem"),
				releases: [manifest],
			},
			sessionId,
		);
		const releaseId = enrollment.releases[0]!.id;
		const action = { op: "update" as const, releaseId },
			intent = JSON.stringify(action);
		const again = (id: string) => new HostExecutor(enrollment).reconcile(intent, id);
		const executor = new HostExecutor(enrollment);
		const live = new HostExecutor(enrollment);
		live.observe = async () => ({
			state: "running",
			runtime: {
				kind: "pakka.local.status",
				sessionId,
				pid: process.pid,
				bootId: "original",
				origin: "local",
			},
		});
		await writeFile(mode, "review");
		assert.equal(await live.execute(action, "while-running"), "not-activated");
		assert.equal(await again("while-running"), "not-activated");
		assert.equal(await executor.execute(action, "while-stopped"), "not-activated");
		for (let i = 0; i < 2; i++) assert.equal(await again("while-stopped"), "not-activated");
		await assert.rejects(
			executor.reconcile(JSON.stringify({ ...action, releaseId: "different" }), "while-stopped"),
			/mismatch/,
		);
		const calls = (await readFile(log, "utf8"))
			.trim()
			.split("\n")
			.map((line) => JSON.parse(line));
		assert.equal(calls.length, 2);
		assert.ok(calls[0].includes("--preflight") && !calls[0].includes("--confirm"));
		assert.ok(calls[1].includes("--to") && calls[1].includes(sessionId));
		assert.ok(!calls.flat().includes("--approve-profiles"));
		for (const invalid of ["no-result", "other-session", "other-release", "bad-code"]) {
			await writeFile(mode, invalid);
			await assert.rejects(executor.execute(action, invalid));
			assert.equal(await again(invalid), undefined);
		}
		// A previous activation is not proof that this request reached the CLI.
		const dir = join(home, "maintenance", "upgrade-" + releaseId);
		await privateDirectory(join(home, "maintenance"));
		await privateDirectory(dir);
		await writePrivateJson(join(dir, "operation.json"), {
			schema: 1,
			id: releaseId,
			sessionId,
			dataDir,
			phase: "activated",
		});
		await assert.rejects(executor.execute(action, "stale-journal"));
		assert.equal(await again("stale-journal"), undefined);
		assert.equal(await again("while-stopped"), "not-activated");
	} finally {
		await rm(home, { recursive: true, force: true });
	}
});
