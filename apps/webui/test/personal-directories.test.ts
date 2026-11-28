import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdir, writeFile, realpath } from "node:fs/promises";
import { join, dirname } from "node:path";
import { runtimeFixture } from "../../../packages/agent/test/runtime-fixture.ts";
import { startPocket } from "../src/bootstrap.ts";
import type { PocketServiceContext } from "../src/backend.ts";

// Product authority + persistence boundary; no provider request needed for directory selection.
test("personal directories: outside roots, retained configuration and original receipts survive mode changes and reopening", async () => {
	const m = await runtimeFixture();
	await m.runtime.close();
	let app: Awaited<ReturnType<typeof startPocket>> | undefined;
	let context!: PocketServiceContext;
	const outside = join(m.f.root, "另一个项目 with spaces");
	await mkdir(outside);
	const canonical = await realpath(outside);
	const config = { ...m.config, dataDir: join(m.f.root, "directory-product"), cwdRoots: [m.f.cwd] };
	const boot = (reopenSessionFile?: string) =>
		startPocket({
			runtime: { ...config, ...(reopenSessionFile ? { reopenSessionFile } : {}) },
			owner: "Owner",
			initial: [{ name: "Work", profile: "default" }],
			extensionServices(value) {
				context = value;
				return {};
			},
		});
	try {
		app = await boot();
		const token = app.initialOwner!.token;
		let owner = await context.people.authenticate(token);
		let client = context.workspace.bind(owner);
		let ref = (await client.list())[0]!;
		await assert.rejects(client.directories(ref, { path: outside }), /denied/i);
		const setMode = async (mode: "personal" | "collaboration") =>
			context.people.change(owner, {
				requestId: crypto.randomUUID(),
				action: { op: "mode.set", mode, expectedVersion: (await context.people.settings(owner)).version },
			});
		await setMode("personal");
		const view = await client.directories(ref, { path: outside });
		assert.equal(view.path, canonical);
		assert.equal(view.parent, dirname(canonical));
		const change = {
			requestId: "outside",
			target: ref,
			selection: { kind: "agent" as const, change: { cwd: outside } },
		};
		const receipt = await client.changeConfiguration(change);
		ref = receipt.ref;
		assert.equal((await client.configuration(ref)).current.cwd, canonical);
		assert.deepEqual(await client.configurationReceipt(change), receipt);
		const created = await client.create({
			requestId: "new-outside",
			name: "Other",
			profile: "default",
			configuration: { cwd: outside },
		});
		assert.equal((await client.configuration(created)).current.cwd, canonical);
		const inherited = await client.create({
			requestId: "inherit-outside",
			name: "Inherited",
			profile: "default",
			inherit: created,
		});
		assert.equal((await client.configuration(inherited)).current.cwd, canonical);
		await writeFile(join(outside, "file.txt"), "not a directory");
		for (const path of ["relative", join(outside, "missing"), join(outside, "file.txt")])
			await assert.rejects(client.directories(ref, { path }));
		// Unrelated catalogs do not gain host-wide selection from another catalog's approval.
		const restricted = app.runtime.catalog({ namespace: "restricted", maxPending: 2 });
		await assert.rejects(
			restricted.enroll(
				[{ key: "outside", data: { phase: "active" }, configuration: { cwd: outside } }],
				() => {},
			),
		);
		await setMode("collaboration");
		await assert.rejects(client.directories(ref, { path: outside }), /denied/i);
		assert.equal((await client.configuration(ref)).current.cwd, canonical);
		await setMode("personal");
		const parent = await app.sessions!.create(owner, {
			requestId: "outside-session",
			name: "Outside Session",
			cwd: outside,
		});
		assert.equal(parent.status, "ready");
		const child = await client.create({
			requestId: "child-outside",
			name: "Child",
			profile: "default",
			sessionId: parent.id,
			configuration: { cwd: outside },
		});
		assert.equal((await client.configuration(child)).current.cwd, canonical);
		const sessionFile = app.runtime.view().sessionFile;
		await app.close();
		app = undefined;
		app = await boot(sessionFile);
		owner = await context.people.authenticate(token);
		client = context.workspace.bind(owner);
		assert.equal((await client.configuration(ref)).current.cwd, canonical);
		assert.deepEqual(await client.configurationReceipt(change), receipt);
		assert.equal((await client.configuration(inherited)).current.cwd, canonical);
		assert.equal((await client.configuration(child)).current.cwd, canonical);
		assert.equal((await app.sessions!.list(owner)).find((row) => row.id === parent.id)?.status, "ready");
		assert.equal(m.f.requests.length, 0);
	} finally {
		await app?.close();
		await m.close();
	}
});
