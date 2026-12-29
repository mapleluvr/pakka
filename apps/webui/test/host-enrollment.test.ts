import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, rm, copyFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { enrollHost, readHostEnrollment } from "../src/host-enrollment.ts";

test("OS enrollment freezes target, CLI and TLS identity and refuses changed authority or launcher bytes", async () => {
	const home = await mkdtemp(join(tmpdir(), "pakka-enroll-"));
	try {
		const dataDir = join(home, "data"),
			sessionId = "11111111-1111-4111-8111-111111111111";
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
		const cli = join(home, "cli.mjs");
		await writeFile(cli, "// approved entry\n");
		const cert = join(home, "cert.pem"),
			key = join(home, "key.pem");
		await copyFile(resolve("apps/webui/test/tls/cert.pem"), cert);
		await copyFile(resolve("apps/webui/test/tls/key.pem"), key);
		const input = {
			cli,
			endpoint: "https://localhost:9443/host-management",
			listenHost: "127.0.0.1",
			cert,
			key,
			releases: [],
		};
		await assert.rejects(
			enrollHost(home, { ...input, endpoint: "http://localhost:9443/host-management" }, sessionId),
			/TLS/,
		);
		const enrolled = await enrollHost(home, input, sessionId);
		assert.equal(enrolled.target.sessionId, sessionId);
		assert.match(enrolled.certificateSha256, /^[a-f0-9]{64}$/);
		assert.deepEqual(await readHostEnrollment(home), enrolled);
		await assert.rejects(enrollHost(home, input, sessionId), /exist/i);
		await writeFile(cli, "// substituted entry\n");
		await assert.rejects(readHostEnrollment(home), /digest/);
	} finally {
		await rm(home, { recursive: true, force: true });
	}
});
