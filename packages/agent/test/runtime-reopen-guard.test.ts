import assert from "node:assert/strict";
import { test } from "node:test";
import { access, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { createRuntime } from "../src/index.ts";
import { runtimeFixture } from "./runtime-fixture.ts";

test("A managed admission can still veto the original database under the new writer, without recovery", async () => {
	const m = await runtimeFixture();
	const { sessionId, sessionFile } = m.runtime.view();
	try {
		await m.runtime.close();
		const path = join(dirname(sessionFile), "pakka-writer.json"),
			stages: string[] = [];
		const before = await readFile(sessionFile);
		const open = createRuntime({
			...m.config,
			reopenSessionFile: sessionFile,
			reservedSessionId: sessionId,
			reopenGuard: {
				check: () => {},
				validate: async (phase) => {
					stages.push(phase);
					if (phase === "claimed") {
						assert.equal(JSON.parse(await readFile(path, "utf8")).pid, process.pid);
						throw Error("revoked under exclusive writer");
					}
					await assert.rejects(access(path));
				},
			},
		});
		await assert.rejects(
			open.then(async (r) => {
				await r.close();
			}),
			/revoked under exclusive writer/,
		);
		assert.deepEqual(stages, ["preview", "claimed"]);
		await assert.rejects(access(path));
		assert.ok((await readFile(sessionFile)).equals(before));
		let bypassed = false;
		const changed = '{"schema":"pakka.writer.v1","pid":1,"nonce":"00000000-0000-0000-0000-000000000001"}\n';
		await assert.rejects(
			createRuntime({
				...m.config,
				reopenSessionFile: sessionFile,
				reservedSessionId: sessionId,
				reopenGuard: {
					check: () => {},
					validate: async (phase) => {
						if (phase === "claimed") await writeFile(path, changed);
					},
				},
			}).then(async (runtime) => {
				bypassed = true;
				await runtime.close();
			}),
		);
		assert.equal(bypassed, false, "A successful claim cannot outlive a change of owner");
		assert.equal(await readFile(path, "utf8"), changed);
		assert.equal(m.f.requests.length, 0);
	} finally {
		await m.close();
	}
});
