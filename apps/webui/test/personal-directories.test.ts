import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdir, writeFile, realpath, symlink, unlink } from "node:fs/promises";
import { createHash, randomUUID } from "node:crypto";
import { createRuntime } from "@pakka/agent";
import { join, dirname } from "node:path";
import { runtimeFixture } from "../../../packages/agent/test/runtime-fixture.ts";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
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
	const alias = join(m.f.root, "project-alias");
	await symlink(outside, alias, "junction");
	const config = {
		...m.config,
		dataDir: join(m.f.root, "directory-product"),
		cwdRoots: [m.f.cwd],
		profiles: [{ id: "approved", cwd: m.f.cwd }],
	};
	const boot = (reopenSessionFile?: string) =>
		startPocket({
			runtime: { ...config, ...(reopenSessionFile ? { reopenSessionFile } : {}) },
			owner: "Owner",
			profiles: ["default", "approved"],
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
		const sameModel = await client.configureAgent(ref, {
			model: (await client.configuration(ref)).current.model,
		});
		assert.equal((await client.configuration(sameModel)).current.cwd, canonical);
		ref = sameModel;
		await setMode("personal");
		const originalSession = {
			requestId: "outside-session",
			name: "Outside Session",
			cwd: alias,
		};
		const parent = await app.sessions!.create(owner, originalSession);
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
		await unlink(alias);
		await symlink(m.f.cwd, alias, "junction");
		app = await boot(sessionFile);
		owner = await context.people.authenticate(token);
		client = context.workspace.bind(owner);
		assert.equal((await client.configuration(ref)).current.cwd, canonical);
		assert.deepEqual(await client.configurationReceipt(change), receipt);
		assert.equal((await client.configuration(inherited)).current.cwd, canonical);
		assert.equal((await client.configuration(child)).current.cwd, canonical);
		assert.equal((await app.sessions!.list(owner)).find((row) => row.id === parent.id)?.status, "ready");
		assert.deepEqual(await app.sessions!.lookup(owner, originalSession), parent);
		assert.equal(parent.cwd, canonical);
		await setMode("collaboration");
		const root = await realpath(m.f.cwd);
		assert.equal((await client.configuration(child)).current.cwd, canonical);
		await assert.rejects(client.directories(child, { path: outside }));
		assert.equal((await client.directories(child, {})).path, root);
		const base = { sessionId: parent.id, name: "Child work", profile: "default" };
		const before = await client.list();
		for (const original of [
			{ ...base, requestId: "implicit" },
			{ ...base, requestId: "explicit", configuration: { cwd: outside } },
			{ ...base, requestId: "inherited", inherit: child },
		]) {
			await assert.rejects(client.create(original));
			assert.equal(await client.creationReceipt(original), null);
		}
		assert.deepEqual(await client.list(), before);
		const derived = {
			...base,
			requestId: "override-inherited",
			inherit: child,
			configuration: { cwd: root },
		};
		const selected = await client.create(derived);
		assert.deepEqual(await client.creationReceipt(derived), selected);
		assert.equal((await client.configuration(selected)).current.cwd, root);
		const blocked = {
			requestId: "implicit-profile",
			target: selected,
			selection: { kind: "profile" as const, profile: "default" },
		};
		await assert.rejects(client.changeConfiguration(blocked));
		await assert.rejects(client.configure(selected, "default"));
		assert.equal(await client.configurationReceipt(blocked), null);
		assert.equal((await client.configuration(selected)).current.cwd, root);
		const accepted = {
			...blocked,
			requestId: "approved-profile",
			selection: { ...blocked.selection, profile: "approved" },
		};
		const applied = await client.changeConfiguration(accepted);
		assert.notEqual(applied.ref.incarnation, selected.incarnation);
		assert.equal((await client.configuration(applied.ref)).current.cwd, root);
		const legacy = await client.configure(applied.ref, "approved");
		assert.notEqual(legacy.incarnation, applied.ref.incarnation);
		assert.deepEqual(await client.configurationReceipt(accepted), applied);
		const retained = await client.configureAgent(child, {
			model: (await client.configuration(child)).current.model,
		});
		assert.equal((await client.configuration(retained)).current.cwd, canonical);
		assert.equal(m.f.requests.length, 0);
	} finally {
		await app?.close();
		await m.close();
	}
});

test("preflight preserves the direct child verdict and reports an unverifiable legacy alias separately", async () => {
	const m = await runtimeFixture();
	await m.runtime.close();
	const home = join(m.f.root, "review");
	const alias = join(m.f.root, "alias");
	const cwd = m.f.cwd;
	const runtime = {
		cwd,
		cwdRoots: [cwd],
		dataDir: join(m.f.root, "data2"),
		endpoint: m.f.endpoint,
		model: "local-model",
		apiKey: "fixture",
	};
	const config = { runtime, owner: "Owner", initial: [{ name: "Work", profile: "default" }] };
	try {
		await mkdir(home);
		const path = join(home, "host.json");
		await writeFile(path, JSON.stringify(config));
		await writeFile(
			join(home, "launch.json"),
			JSON.stringify({ version: 1, config: { kind: "json", path } }),
		);
		await symlink(cwd, alias, "junction");
		const app = await startPocket(config);
		const { sessionFile, sessionId } = app.runtime.view();
		const target = { version: 1 as const, dataDir: runtime.dataDir, sessionId, sessionFile };
		try {
			const actor = await app.people.authenticate(app.initialOwner!.token);
			const registrations = [];
			for (const [requestId, dir] of [
				["direct", cwd],
				["alias", alias],
			] as const) {
				const original = { requestId, name: requestId, cwd: dir },
					id = randomUUID();
				const child = await createRuntime({ ...runtime, cwd: dir, reservedSessionId: id });
				await child.close();
				registrations.push({
					...original,
					id,
					actorId: actor.person.id,
					fingerprint: createHash("sha256").update(JSON.stringify(original)).digest("hex"),
					status: "ready",
				});
			}
			await app.runtime
				.store({ namespace: "pocket.sessions", maxBytes: 65536 })
				.compareAndSet(0, { schema: 1, registrations }, () => {});
		} finally {
			await app.close();
		}
		await writeFile(join(home, "maintenance-target.json"), JSON.stringify(target));
		await writeFile(
			join(runtime.dataDir, "launcher-state.json"),
			JSON.stringify({ version: 1, phase: "ready", sessionId, sessionFile }),
		);
		const { stdout } = await promisify(execFile)(
			process.execPath,
			["apps/cli/dist/main.js", "recover", "profiles"],
			{ env: { ...process.env, PAKKA_HOME: home } },
		);
		const plan = JSON.parse(stdout);
		assert.equal(plan.status, "blocked");
		assert.deepEqual(
			plan.sessions.map((s: { reopen: string }) => s.reopen),
			["compatible", "compatible", "blocked"],
		);
		assert.equal(plan.sessions[2].directoryIdentity, "unverified");
	} finally {
		await unlink(alias).catch(() => {});
		await m.close();
	}
});

test("legacy Session bootstrap: convert a verified direct identity, never infer a missing selection from the current Conversation", async () => {
	const m = await runtimeFixture();
	await m.runtime.close();
	const config = { ...m.config, dataDir: join(m.f.root, "legacy-registry"), cwdRoots: [m.f.cwd] };
	const outside = join(m.f.root, "outside"),
		alias = join(m.f.root, "old-alias");
	await mkdir(outside);
	await symlink(outside, alias, "junction");
	const boot = (file?: string) =>
		startPocket({
			runtime: { ...config, ...(file ? { reopenSessionFile: file } : {}) },
			owner: "Owner",
			initial: [{ name: "Work", profile: "default" }],
		});
	let app: Awaited<ReturnType<typeof boot>> | undefined;
	try {
		app = await boot();
		const token = app.initialOwner!.token,
			actor = await app.people.authenticate(token);
		const registry = app.runtime.store({ namespace: "pocket.sessions", maxBytes: 65536 });
		const rows: {
			requestId: string;
			name: string;
			cwd: string;
			id: string;
			actorId: string;
			fingerprint: string;
			status: string;
		}[] = [];
		for (const [requestId, cwd] of [
			["direct", m.f.cwd],
			["alias", alias],
		] as const) {
			const original = { requestId, name: requestId, cwd },
				id = randomUUID();
			const child = await createRuntime({
				...config,
				cwd,
				cwdRoots: requestId === "alias" ? [m.f.cwd, await realpath(outside)] : [m.f.cwd],
				reservedSessionId: id,
			});
			try {
				const catalog = child.catalog({ namespace: "legacy-history", maxPending: 2 });
				const [member] = await catalog.enroll([{ key: "work", data: { phase: "active" } }], () => {});
				await catalog.configureAgent(member!.ref, { cwd: m.f.cwd }, () => {});
			} finally {
				await child.close();
			}
			rows.push({
				...original,
				id,
				actorId: actor.person.id,
				fingerprint: createHash("sha256").update(JSON.stringify(original)).digest("hex"),
				status: "ready",
			});
		}
		await registry.compareAndSet(0, { schema: 1, registrations: rows }, () => {});
		const file = app.runtime.view().sessionFile;
		await app.close();
		app = undefined;
		await unlink(alias);
		await symlink(m.f.cwd, alias, "junction");
		app = await boot(file);
		const owner = await app.people.authenticate(token),
			list = await app.sessions!.list(owner);
		assert.equal(list.find((r) => r.id === rows[0]!.id)?.status, "ready");
		assert.equal(list.find((r) => r.id === rows[1]!.id)?.status, "unavailable");
		const saved = await app.runtime.store({ namespace: "pocket.sessions", maxBytes: 65536 }).snapshot();
		assert.equal(saved.data.schema, 2);
		assert.deepEqual(saved.data.registrations, [
			{ ...rows[0], bootstrap: { cwd: m.f.cwd, cwdRoots: [m.f.cwd] } },
			rows[1],
		]);
		for (const row of rows) {
			const found = await app.sessions!.lookup(owner, {
				requestId: row.requestId,
				name: row.name,
				cwd: row.cwd,
			});
			assert.equal(found?.id, row.id);
		}
		assert.equal(m.f.requests.length, 0);
	} finally {
		await app?.close();
		await m.close();
	}
});
