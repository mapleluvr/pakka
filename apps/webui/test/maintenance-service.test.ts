import test from "node:test";
import assert from "node:assert/strict";
import { mkdir, readFile, rename, access } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { promisify } from "node:util";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { HostLoginAuthority } from "@pakka/server/pocket";
import { enrollHost } from "../src/host-enrollment.ts";
import { saveMaintenanceTarget } from "../src/maintenance.ts";
import { fixture } from "../../../packages/agent/test/fixture.ts";
import { openStorageMaintenance } from "@pakka/agent";
import { startPocket } from "../src/bootstrap.ts";
import { createProductBackup } from "../src/maintenance-backup.ts";
import { restoreProduct, resumeRestoredProduct } from "../src/maintenance-restore.ts";
import { rollbackProduct } from "../src/maintenance-release.ts";
import { privateDirectory, writePrivateJson } from "../src/private-files.ts";

async function maintenanceFixture() {
	const f = await fixture();
	const home = join(f.root, "home");
	await mkdir(home);
	let app: Awaited<ReturnType<typeof startPocket>> | undefined;
	try {
		app = await startPocket({
			owner: "Owner",
			runtime: {
				cwd: f.cwd,
				dataDir: f.dataDir,
				endpoint: f.endpoint,
				model: "local-model",
				apiKey: "local-only",
				limits: { maxConversations: 4, maxPrimaryAttempts: 8, maxAuxiliaryAttempts: 4 },
			},
		});
		const view = app.runtime.view();
		return {
			f,
			home,
			app,
			target: {
				version: 1 as const,
				dataDir: f.dataDir,
				sessionId: view.sessionId,
				sessionFile: view.sessionFile,
			},
			async close() {
				await app?.close();
				await f.close();
			},
		};
	} catch (error) {
		await app?.close();
		await f.close();
		throw error;
	}
}

test("ordinary restore cannot satisfy a rollback with the same backup, including a legacy rollback", async () => {
	const m = await maintenanceFixture();
	try {
		await m.app.close();
		const folder = join(m.f.root, "backup");
		const manifest = await createProductBackup(m.target, folder);
		const restore = () => restoreProduct(m.home, folder, m.target, m.target.sessionId);
		const first = await restore();
		assert.ok(first.restoreId);
		assert.notEqual(first.restoreId, manifest.id);
		assert.equal((await restore()).restoreId, first.restoreId);
		// Unmodified launchers look only at the backup UUID. They must see no old success there.
		await assert.rejects(access(join(m.home, "maintenance", "restore-" + manifest.id, "operation.json")), {
			code: "ENOENT",
		});
		const marker = "post-restore";
		await writeFile(join(m.target.dataDir, marker), "new");
		const back = await restoreProduct(m.home, folder, m.target, m.target.sessionId, manifest);
		assert.equal(back.restoreId, manifest.id);
		assert.equal(await readFile(join(back.preserved!, "roots", "0", marker), "utf8"), "new");
		assert.equal((await restore()).restoreId, first.restoreId);
		await assert.rejects(resumeRestoredProduct(m.home, m.target, first.restoreId), /hold identity/);
		await assert.rejects(access(m.target.dataDir + ".pakka-maintenance.json"), { code: "ENOENT" });
		const held = await resumeRestoredProduct(m.home, m.target, manifest.id);
		assert.ok("phase" in held && held.phase === "held");
	} finally {
		await m.close();
	}
});

test("legacy restore receipts and a changed published domain cannot prove rollback", async () => {
	const m = await maintenanceFixture();
	try {
		await m.app.close();
		const release = "e".repeat(64);
		const base = join(m.home, "maintenance");
		const folder = join(base, "upgrade-" + release);
		await privateDirectory(base);
		await privateDirectory(folder);
		const backup = join(folder, "before-upgrade");
		const { sessionId, dataDir, sessionFile } = m.target;
		const manifest = await createProductBackup(m.target, backup);
		const operation = join(folder, "operation.json");
		await writePrivateJson(operation, {
			schema: 1,
			id: release,
			dataDir,
			sessionId,
			backup,
			previous: null,
			phase: "activated",
		});
		const held = await restoreProduct(m.home, backup, m.target, sessionId, manifest);
		assert.equal(held.restoreId, manifest.id);
		const record = join(base, "restore-" + manifest.id, "operation.json");
		const state = JSON.parse(await readFile(record, "utf8"));
		const rollback = () => rollbackProduct(m.home, m.target, release, sessionId);
		// An untagged receipt at a legacy path could belong to an ordinary restore.
		const legacy = { ...state };
		delete legacy.purpose;
		await writeFile(record, JSON.stringify(legacy));
		assert.equal((await restoreProduct(m.home, backup, m.target, sessionId)).restoreId, manifest.id);
		await assert.rejects(rollback(), /unfinished rollback/);
		await assert.rejects(access(dataDir + ".pakka-maintenance.json"), { code: "ENOENT" });
		await writeFile(record, JSON.stringify(state));
		// The cold source and the rollback journal are valid, but the published copy is not.
		await rename(sessionFile, sessionFile + ".moved");
		await assert.rejects(rollback());
		assert.equal(JSON.parse(await readFile(operation, "utf8")).phase, "activated");
		await access(join(dataDir, "pakka-restored-hold.json"));
		await rename(sessionFile + ".moved", sessionFile);
		assert.equal((await rollback()).status, "rolled-back-held");
		assert.equal((await rollback()).status, "already-rolled-back");
	} finally {
		await m.close();
	}
});

test("backup includes schema-2 managed Sessions and still refuses a missing registered child", async () => {
	const m = await maintenanceFixture();
	try {
		const owner = await m.app.people.authenticate(m.app.initialOwner!.token);
		const child = await m.app.sessions!.create(owner, {
			requestId: "backup-child",
			name: "Child",
			cwd: m.f.cwd,
		});
		const registry = await m.app.runtime.store({ namespace: "pocket.sessions", maxBytes: 65536 }).snapshot();
		assert.equal(registry.data.schema, 2);
		await m.app.close();
		const backup = await createProductBackup(m.target, join(m.f.root, "schema2-backup"));
		assert.ok(backup.domains.some((domain) => domain.sessionId === child.id));
		await rename(join(m.target.dataDir, "sessions", child.id), join(m.f.root, "preserved-child"));
		await assert.rejects(
			createProductBackup(m.target, join(m.f.root, "missing-child-backup")),
			/Registered child Session missing/,
		);
		assert.equal(m.f.requests.length, 0);
	} finally {
		await m.close();
	}
});

test("real CLI recovery and restore retire derived grants without replay or Session replacement", async () => {
 const m = await maintenanceFixture();
 let reopened: Awaited<ReturnType<typeof startPocket>> | undefined;
 let ledger: HostLoginAuthority | undefined;
 try {
  const oldToken = m.app.initialOwner!.token;
  await m.app.close();
  await saveMaintenanceTarget(m.home,m.target);
  await writeFile(join(m.target.dataDir,"launcher-state.json"),JSON.stringify(m.target));
  await enrollHost(m.home,{cli:resolve("apps/cli/dist/main.js"),endpoint:"https://localhost:9443/host-management",listenHost:"127.0.0.1",cert:resolve("apps/webui/test/tls/cert.pem"),key:resolve("apps/webui/test/tls/key.pem"),releases:[]},m.target.sessionId);
  ledger = new HostLoginAuthority(join(m.home,"host-management","authority.sqlite"),m.target.sessionId);
  const reopen = () => startPocket({owner:"Owner",loginAuthority:ledger,runtime:{cwd:m.f.cwd,dataDir:m.f.dataDir,endpoint:m.f.endpoint,model:"local-model",apiKey:"local-only",limits:{maxConversations:4,maxPrimaryAttempts:8,maxAuxiliaryAttempts:4},reopenSessionFile:m.target.sessionFile}});
  reopened = await reopen();
  const owner = await reopened.people.authenticate(oldToken);
  const lease = reopened.people.lease(owner,"invite");
  const oldGrant = ledger.issue(lease.id,owner.person.id);
  lease.close(); await reopened.close(); reopened=undefined;
  const backup = join(m.f.root,"enrolled-backup");
  await createProductBackup(m.target,backup);
  const recoveryId=randomUUID();
  const cli = async () => {
   const {stdout} = await promisify(execFile)(process.execPath,[resolve("apps/cli/dist/main.js"),"recover","login","--confirm",m.target.sessionId,"--recovery-id",recoveryId],{env:{...process.env,PAKKA_HOME:m.home,PI_OFFLINE:"1"},timeout:30000});
   return JSON.parse(stdout);
  };
  const result=await cli();
  assert.throws(()=>ledger!.accept(oldGrant,randomUUID(),"start"),/denied/);
  const delivery=JSON.parse(await readFile(result.file,"utf8"));
  reopened=await reopen();
  await assert.rejects(reopened.people.authenticate(oldToken));
  const recovered=await reopened.people.authenticate(delivery.token);
  const recoveryLease=reopened.people.lease(recovered,"invite");
  const recoveryGrant=ledger.issue(recoveryLease.id,recovered.person.id);
  recoveryLease.close(); await reopened.close(); reopened=undefined;
  assert.deepEqual(await cli(),result);
  const restored = await restoreProduct(m.home,backup,m.target,m.target.sessionId);
  assert.equal(restored.status,"held");
  // Issued after backup: retiring only the restored snapshot is insufficient.
  assert.throws(()=>ledger!.accept(recoveryGrant,randomUUID(),"start"),/denied/);
  assert.throws(()=>ledger!.accept(oldGrant,randomUUID(),"start"),/denied/);
  assert.equal(restored.sessionId,m.target.sessionId);
  assert.equal(m.f.requests.length,0);
 } finally {await reopened?.close();ledger?.close();await m.close();}
});

// These conditions require real SQLite/files, but no new process per CLI flag.
for (const condition of ["missing database", "missing data root"]) {
	test("maintenance restores " + condition + " and preserves the original bytes or absence", async () => {
		const m = await maintenanceFixture();
		try {
			await m.app.close();
			const backup = join(m.f.root, "known-good");
			await createProductBackup(m.target, backup);
			await rename(
				condition === "missing database" ? m.target.sessionFile : m.target.dataDir,
				join(m.f.root, "preserved-unavailable-source"),
			);
			const restored = await restoreProduct(m.home, backup, m.target, m.target.sessionId);
			assert.equal(restored.status, "held");
			assert.ok(restored.preserved);
			assert.equal((await readFile(m.target.sessionFile)).subarray(0, 16).toString(), "SQLite format 3\0");
			const original = JSON.parse(await readFile(join(restored.preserved, "preservation.json"), "utf8"));
			assert.equal(original.kind, "unverified-original-bytes");
			if (condition === "missing data root") assert.deepEqual(original.missingRoots, [0]);
			const hold = JSON.parse(await readFile(join(m.target.dataDir, "pakka-restored-hold.json"), "utf8"));
			assert.equal(hold.sessionId, m.target.sessionId);
			assert.equal(hold.restoreId, restored.restoreId);
			const store = await openStorageMaintenance({
				storageDir: dirname(m.target.sessionFile),
				expectedSessionId: m.target.sessionId,
				stores: [],
			});
			try {
				assert.equal(store.identity.sessionId, m.target.sessionId);
			} finally {
				await store.close();
			}
			assert.equal(m.f.requests.length, 0);
		} finally {
			await m.close();
		}
	});
}

test("records-only restored work rejects absent/wrong fingerprints and retains the original record after confirmation", async () => {
	const m = await maintenanceFixture();
	try {
		await m.app.runtime.records({ namespace: "review-pending" }).commit(
			{
				requestId: "planned",
				reads: [{ key: "run", version: 0 }],
				writes: [{ key: "run", data: { stage: "planned" } }],
				append: [],
				work: [{ key: "run", state: "planned" }],
			},
			() => {},
		);
		await m.app.close();
		const backup = join(m.f.root, "pending-backup");
		await createProductBackup(m.target, backup);
		const restored = await restoreProduct(m.home, backup, m.target, m.target.sessionId);
		assert.ok(restored.restoreId);
		const view = await resumeRestoredProduct(m.home, m.target, restored.restoreId);
		assert.ok("pendingRecords" in view);
		assert.equal(view.pendingTasks, 0);
		assert.equal(view.queuedInputs, 0);
		assert.equal(view.pendingRecords, 1);
		assert.match(view.reviewWork ?? "", /^[0-9a-f]{64}$/);
		await assert.rejects(
			resumeRestoredProduct(m.home, m.target, restored.restoreId, m.target.sessionId),
			/work|review/i,
		);
		await assert.rejects(
			resumeRestoredProduct(m.home, m.target, restored.restoreId, m.target.sessionId, "0".repeat(64)),
			/work|review/i,
		);
		await access(join(m.target.dataDir, "pakka-restored-hold.json"));
		const accepted = await resumeRestoredProduct(
			m.home,
			m.target,
			restored.restoreId,
			m.target.sessionId,
			view.reviewWork,
		);
		assert.ok("status" in accepted);
		assert.equal(accepted.status, "resumed");
		assert.equal(accepted.workReview?.pendingRecords, 1);
		const journal = JSON.parse(
			await readFile(join(m.home, "maintenance", "restore-" + restored.restoreId, "operation.json"), "utf8"),
		);
		assert.equal(journal.workReview.fingerprint, view.reviewWork);
		assert.equal(journal.workReview.pendingRecords, 1);
		const store = await openStorageMaintenance({
			storageDir: dirname(m.target.sessionFile),
			expectedSessionId: m.target.sessionId,
			stores: [],
		});
		try {
			const retained = await store.work();
			assert.equal(retained.pendingRecords, 1);
			assert.equal(retained.pendingTasks, 0);
			assert.equal(retained.queuedInputs, 0);
		} finally {
			await store.close();
		}
		assert.equal(m.f.requests.length, 0);
	} finally {
		await m.close();
	}
});
