import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { readFile, writeFile, readdir } from "node:fs/promises";
import { join, dirname } from "node:path";
import { createRuntime } from "@pakka/agent";
import { runtimeFixture } from "../../../packages/agent/test/runtime-fixture.ts";
import * as host from "../src/bootstrap.ts";

async function launch(home: string, config: host.PocketProductOptions, recover = false) {
	const file = join(home, "app.json");
	await writeFile(file, JSON.stringify(config));
	const p = spawn(
		process.execPath,
		[
			"--experimental-transform-types",
			"--input-type=module",
			"-e",
			"import {runLauncher} from " +
				JSON.stringify(new URL("../src/launcher.ts", import.meta.url).href) +
				";process.exitCode=await runLauncher(process.argv.slice(1))",
			"--",
			"--config",
			file,
			"--no-open",
			"--control-stdin",
			...(recover ? ["--recover"] : []),
		],
		{ env: { ...process.env, PAKKA_HOME: home }, stdio: ["pipe", "pipe", "pipe"], timeout: 25000 },
	);
	let out = "",
		err = "";
	p.stdout.on("data", (b) => {
		out += b;
		if (out.includes("\n")) p.stdin.end("stop\n");
	});
	p.stderr.on("data", (b) => {
		err += b;
	});
	const [status] = await once(p, "close");
	return { status, err, out };
}

test("Launcher recovery preserves exited child claims while the main stays usable; managed startup can later take over", async (t) => {
	const f = await runtimeFixture();
	t.after(() => f.close());
	await f.runtime.close();
	const { cwd, endpoint } = f.config,
		dataDir = join(f.f.root, "launch");
	const opts = {
		owner: "Owner",
		runtime: { cwd, endpoint, dataDir, apiKey: "local", model: "local-model" },
		modpack: { sources: [] },
	};
	const app = await host.startPocket(opts);
	const { sessionFile } = app.runtime.view();
	const config = { ...opts, runtime: { ...opts.runtime, reopenSessionFile: sessionFile } };
	const child = await (async () => {
		try {
			const actor = await app.people.authenticate(app.initialOwner!.token);
			return await app.sessions.create(actor, { requestId: "registered", name: "Original", cwd });
		} finally {
			await app.close();
		}
	})();
	const path = join(dataDir, "sessions", child.id, "pakka-writer.json");
	const proc = spawn(process.execPath, ["-e", ""], { stdio: "ignore" });
	await once(proc, "exit");
	const claim = JSON.stringify({ schema: "pakka.writer.v1", pid: proc.pid, nonce: randomUUID() }) + "\n";
	await writeFile(path, claim, { flag: "wx" });
	const main = join(dirname(sessionFile), "pakka-writer.json");
	await writeFile(main, claim, { flag: "wx" });
	const held = await launch(f.f.root, config, true);
	assert.equal(held.status, 1, held.err);
	assert.match(held.err, /PAKKA_WRITER/);
	assert.equal(await readFile(main, "utf8"), claim);
	assert.equal(await readFile(path, "utf8"), claim);
	// Remove only this fixture's own exact synthetic main claim to exercise a free main with the exited child.
	const { unlink } = await import("node:fs/promises");
	await unlink(main);
	const childFile = join(dirname(path), "main.sqlite"),
		before = await readFile(childFile);
	const kept = await launch(f.f.root, config, true);
	assert.equal(kept.status, 0, kept.err);
	assert.equal(JSON.parse(kept.out).sessionFile, sessionFile);
	assert.equal(await readFile(path, "utf8"), claim);
	assert.deepEqual(await readFile(childFile), before);
	const normal = await launch(f.f.root, config);
	assert.equal(normal.status, 0, normal.err);
	assert.equal((await host.inspectModSession(config, child.id)).writer, "free");
	const preserved = join(dataDir, "writer-preservation");
	assert.ok((await readdir(preserved)).some((file) => file.startsWith(child.id + "-")));
	assert.equal(f.f.requests.length, 0);
});

test("Only a managed confirmed original can preserve and compete for an exited writer", async () => {
	const f = await runtimeFixture();
	await f.runtime.close();
	const config = {
		owner: "owner",
		modpack: { sources: [] },
		runtime: { ...f.config, dataDir: join(f.f.root, "managed") },
	};
	const first = await host.startPocket(config);
	const { sessionId, sessionFile } = first.runtime.view(),
		path = join(dirname(sessionFile), "pakka-writer.json");
	const options = { ...config, runtime: { ...config.runtime, reopenSessionFile: sessionFile } };
	let winner: typeof first | undefined;
	try {
		const active = await readFile(path, "utf8");
		await assert.rejects(host.startPocket(options), {
			name: "SessionWriterUnavailable",
			writer: "active",
			sessionId,
		});
		assert.equal(await readFile(path, "utf8"), active);
		await first.close();
		const proc = spawn(process.execPath, ["-e", ""], { stdio: "ignore" });
		await once(proc, "exit");
		const old = JSON.stringify({ schema: "pakka.writer.v1", pid: proc.pid, nonce: randomUUID() }) + "\n";
		await writeFile(path, old, { flag: "wx" });
		const moved = { ...options, runtime: { ...options.runtime, endpoint: "http://127.0.0.1:1/changed" } };
		await assert.rejects(host.startPocket(moved), {
			name: "SessionReopenBlocked",
			reason: "profile-blocked",
			sessionId,
		});
		assert.equal((await host.inspectModSession(moved)).approval, "blocked");
		const changed = { ...options, runtime: { ...options.runtime, cwdRoots: [f.f.cwd] } };
		const before = await readFile(sessionFile);
		await assert.rejects(host.startPocket(changed), {
			name: "SessionReopenBlocked",
			reason: "approval-required",
			sessionId,
		});
		assert.deepEqual(await readFile(sessionFile), before);
		const launched = await launch(f.f.root, changed);
		assert.equal(launched.status, 1, launched.err);
		assert.match(launched.err, /approval-required/);
		assert.doesNotMatch(launched.err, /--confirm|PAKKA_WRITER_EXITED/);
		await assert.rejects(createRuntime(options.runtime), /locked/);
		assert.equal(await readFile(path, "utf8"), old);
		const preview = await host.inspectModSession(options);
		assert.equal(preview.writer, "exited");
		assert.equal(preview.sessionId, sessionId);
		assert.equal(preview.identity, "confirmed");
		assert.equal((await host.inspectModSession(changed)).approval, "approval-required");
		assert.equal(await readFile(path, "utf8"), old);
		const both = await Promise.allSettled([host.startPocket(options), host.startPocket(options)]);
		const owners = both.filter((r) => r.status === "fulfilled").map((r) => r.value);
		winner = owners[0];
		assert.equal(owners.length, 1);
		const loser = both.find((r) => r.status === "rejected");
		assert.ok(
			loser?.reason instanceof host.SessionWriterUnavailable,
			`${loser?.reason?.name}: ${loser?.reason?.reason ?? loser?.reason?.writer}`,
		);
		assert.equal(loser.reason.sessionId, sessionId);
		assert.equal((await host.inspectModSession(options)).writer, "active");
		await assert.rejects(host.startPocket(changed), {
			name: "SessionWriterUnavailable",
			writer: "active",
			sessionId,
		});
		assert.equal(winner!.runtime.view().sessionId, sessionId);
		const dir = join(config.runtime.dataDir, "writer-preservation");
		const copies = await Promise.all((await readdir(dir)).map((n) => readFile(join(dir, n), "utf8")));
		assert.ok(copies.includes(old));
		assert.equal(JSON.parse(await readFile(path, "utf8")).pid, process.pid);
		assert.equal(f.f.requests.length, 0);
	} finally {
		await winner?.close();
		await first.close();
		await f.close();
	}
});

test("An unnumbered original, maintenance or uncertain writer stays in place; authorized evidence survives", async (t) => {
	const f = await runtimeFixture();
	t.after(() => f.close());
	await f.runtime.close();
	const { dataDir } = f.config;
	const app = await host.startPocket({
		runtime: { ...f.config, dataDir: join(dataDir, "old") },
		owner: "Owner",
	});
	const path = app.runtime.view().sessionFile;
	await app.close();
	const runtime = { ...f.config, dataDir: join(dataDir, "old"), reopenSessionFile: path };
	const config = { owner: "Owner", runtime, modpack: { sources: [] } };
	const writer = join(dirname(path), "pakka-writer.json"),
		hold = join(runtime.dataDir, "pakka-restored-hold.json");
	const processA = spawn(process.execPath, ["-e", ""], { stdio: "ignore" });
	await once(processA, "exit");
	const claim = JSON.stringify({ schema: "pakka.writer.v1", pid: processA.pid, nonce: randomUUID() }) + "\n";
	await writeFile(writer, claim, { flag: "wx" });
	const read = async () => host.inspectModSession(config);
	assert.equal((await read()).identity, "unverified");
	await assert.rejects(host.startPocket(config), {
		name: "SessionReopenBlocked",
		reason: "identity-unverified",
	});
	assert.equal(await readFile(writer, "utf8"), claim);
	await writeFile(hold, "{}", { flag: "wx" });
	assert.equal((await read()).maintenance, true);
	await assert.rejects(host.startPocket(config), { name: "SessionReopenBlocked", reason: "maintenance" });
	assert.equal(await readFile(writer, "utf8"), claim);
	await writeFile(writer, "unrecognised");
	const diagnostic = await read();
	assert.equal(diagnostic.writer, "unknown");
	await assert.rejects(host.startPocket(config), { name: "SessionWriterUnavailable", writer: "unknown" });
	assert.equal(diagnostic.approval, "compatible");
	assert.equal(diagnostic.revision, 0);
	assert.equal(await readFile(writer, "utf8"), "unrecognised");
	assert.equal(f.f.requests.length, 0);
});

test("A retained writer with native unconfirmed work keeps its identity and reports the work gate", async (t) => {
	const f = await runtimeFixture();
	t.after(() => f.close());
	await f.runtime.close();
	const config = {
		owner: "owner",
		modpack: { sources: [] },
		runtime: { ...f.config, dataDir: join(f.f.root, "pending") },
	};
	const app = await host.startPocket(config);
	const { sessionFile, sessionId } = app.runtime.view();
	try {
		await app.runtime.records({ namespace: "pending" }).commit(
			{
				requestId: "one",
				reads: [{ key: "run", version: 0 }],
				writes: [{ key: "run", data: { planned: true } }],
				append: [],
				work: [{ key: "run", state: "planned" }],
			},
			() => {},
		);
	} finally {
		await app.close();
	}
	const proc = spawn(process.execPath, ["-e", ""], { stdio: "ignore" });
	await once(proc, "exit");
	const path = join(dirname(sessionFile), "pakka-writer.json");
	const claim = JSON.stringify({ schema: "pakka.writer.v1", pid: proc.pid, nonce: randomUUID() }) + "\n";
	await writeFile(path, claim, { flag: "wx" });
	const original = { ...config, runtime: { ...config.runtime, reopenSessionFile: sessionFile } };
	const before = await host.inspectModSession(original);
	assert.equal(before.writer, "exited");
	assert.equal(before.native.pendingRecords, 1);
	await assert.rejects(host.startPocket(original), {
		name: "SessionReopenBlocked",
		reason: "native-pending",
		sessionId,
	});
	const launched = await launch(f.f.root, original);
	assert.equal(launched.status, 1, launched.err);
	assert.match(launched.err, /native-pending/);
	assert.doesNotMatch(launched.err, /--confirm|PAKKA_WRITER_EXITED/);
	assert.deepEqual(await host.inspectModSession(original), before);
	assert.equal(await readFile(path, "utf8"), claim);
	assert.equal(f.f.requests.length, 0);
});

test("Fixed JSON selection and offline CLI identify the original without launching a second writer", async (t) => {
	const f = await runtimeFixture();
	t.after(() => f.close());
	await f.runtime.close();
	const config = {
		owner: "owner",
		modpack: { sources: [] },
		runtime: {
			cwd: f.config.cwd,
			endpoint: f.config.endpoint,
			apiKey: "local",
			model: "local-model",
			dataDir: join(f.f.root, "cli"),
		},
	};
	const { decodePocketProduct } = await import("../src/main.ts");
	const options = decodePocketProduct(config);
	assert.deepEqual(options.modpack?.sources, []);
	assert.throws(() =>
		decodePocketProduct({ ...config, modpack: { sources: [{ root: "relative", lock: {} }] } }),
	);
	const opened = await host.startPocket(options);
	try {
		const file = join(f.f.root, "inspect.json");
		const { sessionId, sessionFile } = opened.runtime.view();
		await writeFile(
			file,
			JSON.stringify({ ...config, runtime: { ...config.runtime, reopenSessionFile: sessionFile } }),
		);
		const child = spawn(
			process.execPath,
			[
				"--experimental-transform-types",
				"--input-type=module",
				"-e",
				"import {runLauncher} from " +
					JSON.stringify(new URL("../src/launcher.ts", import.meta.url).href) +
					";process.exitCode=await runLauncher(process.argv.slice(1))",
				"mod",
				"inspect",
				"--config",
				file,
			],
			{ stdio: ["ignore", "pipe", "pipe"] },
		);
		let text = "",
			error = "";
		child.stdout.on("data", (chunk) => {
			text += chunk;
		});
		child.stderr.on("data", (chunk) => {
			error += chunk;
		});
		assert.equal((await once(child, "exit"))[0], 0, error);
		const preview = JSON.parse(text);
		assert.equal(preview.writer, "active");
		assert.equal(preview.sessionId, sessionId);
		assert.equal(preview.activation, "not-run");
		assert.equal(f.f.requests.length, 0);
		assert.equal(opened.runtime.view().phase, "ready");
	} finally {
		await opened.close();
	}
});
