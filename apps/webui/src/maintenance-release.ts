import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import { readFile, lstat, open, mkdir, unlink, rename } from "node:fs/promises";
import { join, dirname, resolve, isAbsolute } from "node:path";
import {
	digest,
	streamCopy,
	declaredRoots,
	createProductBackup,
	inspectBackupReader,
	verifyProductBackup,
	walk,
	storageDescriptor,
} from "./maintenance-backup.ts";
import {
	assertPlainPath,
	privateDirectory,
	readPrivateJson,
	writePrivateJson,
	replacePrivateJson,
} from "./private-files.ts";
import { resumeMaintenanceGate, type MaintenanceTarget } from "./maintenance.ts";
import { inspectStorageCompatibility, openStorageMaintenance } from "@pakka/agent";
import { maintenanceGateFile } from "./maintenance-gate.ts";

const names = ["agent", "mas", "protocol", "client", "cli", "server", "webui"].map(
	(name) => `@pakka/${name}`,
);
interface ReleaseArchive {
	name: string;
	version: string;
	file: string;
	sha256: string;
	size: number;
}
export interface ProductRelease {
	schema: 1;
	maintenanceProtocol: 1;
	version: string;
	nodeMajor: number;
	packages: ReleaseArchive[];
}
interface ActiveRelease {
	schema: 1;
	id: string;
	version: string;
	entry: string;
	sha256: string;
}
interface UpgradeJournal {
	schema: 1;
	id: string;
	sessionId: string;
	dataDir: string;
	release: string;
	backup: string;
	previous: ActiveRelease | null;
	phase: "installed" | "backed-up" | "activated" | "failed-held" | "rolled-back";
}
function object(value: unknown): Record<string, unknown> {
	if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid release record");
	return value as Record<string, unknown>;
}
async function exists(path: string) {
	try {
		await lstat(path);
		return true;
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
		throw error;
	}
}
function semver(value: unknown): value is string {
	return typeof value === "string" && /^\d+\.\d+\.\d+(?:-[A-Za-z0-9.-]+)?$/.test(value);
}
function hash(value: unknown): value is string {
	return typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
}
async function json(path: string) {
	await assertPlainPath(path);
	if ((await lstat(path)).size > 131072) throw new Error("Release metadata too large");
	try {
		return object(JSON.parse(await readFile(path, "utf8")));
	} catch {
		throw new Error("Invalid release JSON metadata");
	}
}
function decodeRelease(row: Record<string, unknown>): ProductRelease {
	if (
		row.schema !== 1 ||
		row.maintenanceProtocol !== 1 ||
		!semver(row.version) ||
		row.nodeMajor !== Number(process.versions.node.split(".")[0]) ||
		!Array.isArray(row.packages) ||
		row.packages.length < names.length ||
		row.packages.length > 64
	)
		throw new Error("Invalid/incompatible fixed release manifest");
	const packages = row.packages.map((value) => {
		const item = object(value);
		if (
			typeof item.name !== "string" ||
			!/^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/.test(item.name) ||
			!semver(item.version) ||
			typeof item.file !== "string" ||
			!/^[A-Za-z0-9_.-]+\.tgz$/.test(item.file) ||
			!hash(item.sha256) ||
			!Number.isSafeInteger(item.size) ||
			Number(item.size) < 1
		)
			throw new Error("Invalid fixed release archive identity");
		return {
			name: item.name,
			version: item.version,
			file: item.file,
			sha256: item.sha256,
			size: Number(item.size),
		};
	});
	if (
		names.some((name) => !packages.some((item) => item.name === name)) ||
		new Set(packages.map((item) => item.name)).size !== packages.length ||
		new Set(packages.map((item) => item.file)).size !== packages.length ||
		packages.find((item) => item.name === "@pakka/cli")!.version !== row.version
	)
		throw new Error("Incomplete/duplicate release cohort");
	return { schema: 1, maintenanceProtocol: 1, version: row.version, nodeMajor: row.nodeMajor, packages };
}
export async function inspectProductRelease(path: string) {
	if (!isAbsolute(path) || !path.endsWith(".json"))
		throw new Error(
			"Explicit verified local release manifest required; version labels/latest are not accepted",
		);
	const row = await json(path),
		release = decodeRelease(row),
		id = createHash("sha256").update(JSON.stringify(release)).digest("hex");
	for (const archive of release.packages) {
		const file = join(dirname(path), archive.file);
		await assertPlainPath(file);
		const proof = await digest(file);
		if (proof.sha256 !== archive.sha256 || proof.size !== archive.size)
			throw new Error("Release archive digest/size mismatch");
	}
	return { release, id };
}
function decodeActive(value: unknown, home: string): ActiveRelease {
	const item = object(value);
	if (
		item.schema !== 1 ||
		!hash(item.id) ||
		!semver(item.version) ||
		typeof item.entry !== "string" ||
		item.entry !==
			join(home, "maintenance", "releases", item.id, "node_modules", "@pakka", "cli", "dist", "main.js") ||
		!hash(item.sha256)
	)
		throw new Error("Invalid active release selection");
	return { schema: 1, id: item.id, version: item.version, entry: item.entry, sha256: item.sha256 };
}
async function active(home: string) {
	const path = join(home, "active-release.json");
	return (await exists(path)) ? decodeActive(await json(path), home) : null;
}
async function publishActive(home: string, value: ActiveRelease | null) {
	const path = join(home, "active-release.json");
	if (value === null) {
		if (await exists(path)) await unlink(path);
		return;
	}
	const temp = `${path}.${value.id}.tmp`,
		file = await open(temp, "wx", 0o600);
	try {
		await file.writeFile(`${JSON.stringify(value)}\n`);
		await file.sync();
	} finally {
		await file.close();
	}
	await rename(temp, path);
}
function safeEnvironment(home: string) {
	const env: NodeJS.ProcessEnv = {};
	for (const key of [
		"PATH",
		"PATHEXT",
		"SystemRoot",
		"WINDIR",
		"COMSPEC",
		"TEMP",
		"TMP",
		"HOME",
		"USERPROFILE",
		"APPDATA",
		"LOCALAPPDATA",
		"NPM_CONFIG_CACHE",
	])
		if (process.env[key]) env[key] = process.env[key];
	return { ...env, PAKKA_HOME: home, PI_OFFLINE: "1", DO_NOT_TRACK: "1" };
}
async function child(args: string[], cwd: string, env: NodeJS.ProcessEnv, timeout: number, detached = false) {
	return new Promise<{ stdout: string; stderr: string; code: number | null }>((resolveResult, reject) => {
		const task = spawn(process.execPath, args, {
			cwd,
			detached,
			env,
			stdio: ["ignore", "pipe", "pipe"],
			windowsHide: true,
		});
		let stdout = "",
			stderr = "",
			overflow = false,
			expired = false;
		const take = (value: string, kind: "stdout" | "stderr") => {
			if (
				Buffer.byteLength(stdout) + Buffer.byteLength(stderr) + Buffer.byteLength(value) >
				4 * 1024 * 1024
			) {
				overflow = true;
				if (!detached) task.kill();
				return;
			}
			if (kind === "stdout") stdout += value;
			else stderr += value;
		};
		task.stdout.setEncoding("utf8").on("data", (value) => take(value, "stdout"));
		task.stderr.setEncoding("utf8").on("data", (value) => take(value, "stderr"));
		const timer = setTimeout(() => {
			expired = true;
			// A confirmed host update may already have taken the gate. Never kill it for a missing response.
			if (!detached) task.kill();
			else reject(new Error("Detached upgrade still requires reconciliation"));
		}, timeout);
		task.once("error", (error) => {
			clearTimeout(timer);
			reject(error);
		});
		task.once("close", (code) => {
			clearTimeout(timer);
			if (overflow || expired) reject(new Error("Release subprocess exceeded output/time budget"));
			else resolveResult({ stdout, stderr, code });
		});
	});
}
async function npmEntry() {
	for (const candidate of [
		process.env.npm_execpath,
		join(dirname(process.execPath), "node_modules", "npm", "bin", "npm-cli.js"),
		resolve(dirname(process.execPath), "../lib/node_modules/npm/bin/npm-cli.js"),
	]) {
		if (candidate && isAbsolute(candidate) && candidate.endsWith("npm-cli.js") && (await exists(candidate))) {
			await assertPlainPath(candidate);
			return candidate;
		}
	}
	throw new Error("Existing npm CLI unavailable; install npm for this Node runtime before upgrading");
}
async function installRelease(home: string, path: string, release: ProductRelease, id: string) {
	await privateDirectory(join(home, "maintenance"));
	await privateDirectory(join(home, "maintenance", "releases"));
	const folder = join(home, "maintenance", "releases", id);
	await privateDirectory(folder);
	const marker = join(folder, "installed.json"),
		entry = join(folder, "node_modules", "@pakka", "cli", "dist", "main.js");
	if (await exists(marker)) {
		const previous = object(await readPrivateJson(marker));
		if (previous.id !== id || previous.version !== release.version)
			throw new Error("Installed release identity conflict");
		const proof = await digest(entry);
		if (previous.sha256 !== proof.sha256) throw new Error("Installed release entry changed");
		return { folder, entry, sha256: proof.sha256 };
	}
	const archiveDir = join(folder, "archives");
	if (!(await exists(archiveDir))) await mkdir(archiveDir, { mode: 0o700 });
	for (const archive of release.packages) {
		const file = join(archiveDir, archive.file);
		if (await exists(file)) {
			const proof = await digest(file);
			if (proof.sha256 !== archive.sha256 || proof.size !== archive.size)
				throw new Error("Staged release archive identity conflict");
		} else {
			const proof = await streamCopy(join(dirname(path), archive.file), file);
			if (proof.sha256 !== archive.sha256 || proof.size !== archive.size)
				throw new Error("Release changed during staging");
		}
	}
	const packageFile = join(folder, "package.json");
	if (!(await exists(packageFile)))
		await writePrivateJson(packageFile, {
			name: "pakka-fixed-release",
			private: true,
			type: "module",
			dependencies: Object.fromEntries(
				release.packages.map((archive) => [archive.name, `file:./archives/${archive.file}`]),
			),
		});
	const args = [
		await npmEntry(),
		"install",
		"--ignore-scripts",
		"--no-audit",
		"--no-fund",
		"--registry=https://registry.npmjs.org",
	];
	if (process.env.PAKKA_UPGRADE_OFFLINE === "1") args.push("--offline");
	const result = await child(args, folder, safeEnvironment(home), 600000);
	const log = join(folder, "install-result.json");
	if (!(await exists(log)))
		await writePrivateJson(log, { code: result.code, stdout: result.stdout, stderr: result.stderr });
	if (result.code !== 0)
		throw new Error(
			"Fixed release installation failed; current program/data unchanged (private installation log retained)",
		);
	for (const archive of release.packages) {
		const metadata = await json(join(folder, "node_modules", ...archive.name.split("/"), "package.json"));
		if (metadata.name !== archive.name || metadata.version !== archive.version)
			throw new Error("Installed release package/version mismatch");
	}
	const proof = await digest(entry);
	await writePrivateJson(marker, { id, version: release.version, sha256: proof.sha256 });
	return { folder, entry, sha256: proof.sha256 };
}
export async function verifyApprovalGate(home: string, target: MaintenanceTarget, id: string) {
	if (!hash(id)) throw Error("Invalid fixed release");
	const dir = join(home, "maintenance", "upgrade-" + id);
	const journal = object(await readPrivateJson(join(dir, "operation.json")));
	const gate = await json(maintenanceGateFile(target.dataDir));
	if (
		journal.id !== id ||
		journal.phase !== "backed-up" ||
		journal.sessionId !== target.sessionId ||
		journal.dataDir !== target.dataDir ||
		journal.release !== process.argv[1] ||
		journal.backup !== join(dir, "before-upgrade") ||
		gate.operation !== "upgrade:" + id ||
		gate.pid !== process.ppid ||
		!gate.nonce ||
		gate.nonce !== process.env.PAKKA_APPROVAL_GATE
	)
		throw Error("Original upgrade maintenance gate required for profile approval");
	const backup = await verifyProductBackup(journal.backup as string);
	if (backup.control.sessionFile !== target.sessionFile || backup.control.sessionId !== target.sessionId)
		throw Error("Original upgrade backup identity mismatch");
}

export async function checkProductStorage(home: string, target: MaintenanceTarget) {
	const { productProfiles } = await import("./maintenance-profiles.ts");
	const profiles = await productProfiles(home, target, process.env.PAKKA_RELEASE_ID ?? null);
	const required = new Map(
		profiles.sessions.map((s) => [join(target.dataDir, "sessions", s.sessionId), s.sessionId]),
	);
	const roots = await declaredRoots(target);
	let domains = 0,
		pendingTasks = 0,
		queuedInputs = 0,
		pendingRecords = 0;
	for (const root of roots) {
		const before = domains;
		for await (const item of walk(root)) {
			if (item.directory || !(await storageDescriptor(item.path, item.relative))) continue;
			const storageDir = dirname(item.path),
				expectedSessionId = required.get(storageDir);
			const owner = await openStorageMaintenance({
				storageDir,
				expectedSessionId,
				inspection: "isolated-snapshot",
				stores: [],
			});
			try {
				if (expectedSessionId) {
					if (owner.identity.kind !== "runtime") throw Error("Expected registered Runtime");
					required.delete(storageDir);
				} else if (
					root === target.dataDir &&
					owner.identity.kind === "runtime" &&
					dirname(storageDir) === join(root, "sessions")
				)
					throw Error("Unregistered Runtime in product Sessions; reconcile before upgrade");
				const work = await owner.work();
				pendingTasks += work.pendingTasks;
				queuedInputs += work.queuedInputs;
				pendingRecords += work.pendingRecords;
				domains++;
			} finally {
				await owner.close();
			}
		}
		if (domains === before) throw Error("Missing storage in a declared root");
	}
	if (required.size) throw Error("Registered Session missing from health inventory");
	const pending = pendingTasks + queuedInputs + pendingRecords;
	const status = profiles.status === "compatible" ? "healthy" : pending ? "blocked" : profiles.status;
	return {
		status,
		maintenanceProtocol: 1,
		hostManagementProtocol: 1,
		sessionId: target.sessionId,
		reopenProtocol: 1,
		releaseId: profiles.releaseId,
		domains,
		pendingTasks,
		queuedInputs,
		pendingRecords,
		profiles,
	};
}

type ProductCheck = Awaited<ReturnType<typeof checkProductStorage>>;
type Preflight = ProductCheck["profiles"];

function validatedProfiles(row: Record<string, unknown>, target: MaintenanceTarget, id: string): Preflight {
	if (
		row.reopenProtocol !== 1 ||
		row.sessionId !== target.sessionId ||
		row.releaseId !== id ||
		!hash(row.binding) ||
		!["compatible", "approval-required", "blocked"].includes(String(row.status)) ||
		!Array.isArray(row.sessions) ||
		row.sessions[0]?.sessionId !== target.sessionId ||
		row.sessions.some(
			(s) =>
				!s ||
				typeof s.sessionId !== "string" ||
				!["compatible", "approval-required", "blocked"].includes(s.reopen) ||
				(row.status === "compatible" && s.reopen !== "compatible"),
		)
	)
		throw Error(
			"Candidate lacks a matching original-Session preflight. Use a fixed release with reopenProtocol 1.",
		);
	return row as unknown as Preflight;
}
/** The host can inspect and request a normal upgrade; it has no profile-approval channel. */
export async function runEnrolledUpgrade(
	cli: string,
	home: string,
	env: NodeJS.ProcessEnv,
	target: MaintenanceTarget,
	release: { id: string; manifest: string },
	preflight: boolean,
) {
	const { id, manifest } = release;
	const args = [cli, "upgrade", preflight ? "--preflight" : "--to", manifest, "--release-id", id];
	if (!preflight) args.push("--confirm", target.sessionId);
	const result = await child(args, home, env, 900000, !preflight);
	const row = object(JSON.parse(result.stdout));
	if (row.sessionId !== target.sessionId || row.releaseId !== id)
		throw Error("Enrolled upgrade identity mismatch");
	if (preflight && result.code === 0 && row.status === "preflight") {
		const profiles = validatedProfiles(object(row.profiles), target, id);
		return profiles.status === "compatible" ? "compatible" : "not-activated";
	}
	if (!preflight && result.code === 2 && row.status === "not-activated") {
		const profiles = validatedProfiles(object(row.profiles), target, id);
		if (profiles.status === "approval-required" || profiles.status === "blocked") return "not-activated";
	}
	if (
		!preflight &&
		result.code === 0 &&
		row.status === "activated" &&
		(await upgradeStatus(home, target, id)).phase === "activated"
	)
		return "activated";
	throw Error("Upgrade outcome requires reconciliation");
}

/** Read-only reconciliation: absence is unknown, never permission to replay an effect. */
export async function upgradeStatus(home: string, target: MaintenanceTarget, id: string) {
	if (!hash(id)) throw new Error("Invalid original upgrade identity");
	const path = join(home, "maintenance", `upgrade-${id}`, "operation.json");
	let phase = "unknown";
	if (await exists(path)) {
		const row = object(await readPrivateJson(path));
		if (
			row.schema !== 1 ||
			row.id !== id ||
			row.sessionId !== target.sessionId ||
			row.dataDir !== target.dataDir ||
			!["installed", "backed-up", "activated", "failed-held", "rolled-back"].includes(String(row.phase))
		)
			throw new Error("Original upgrade receipt identity mismatch");
		phase = String(row.phase);
	}
	return { operation: "upgrade", releaseId: id, sessionId: target.sessionId, phase };
}

export async function upgradeProduct(
	home: string,
	target: MaintenanceTarget,
	path: string,
	confirm?: string,
	expectedReleaseId?: string,
	options: { preflight?: boolean; approveProfiles?: string } = {},
) {
	const { preflight, approveProfiles: approval } = options;
	if (preflight && (confirm !== undefined || approval !== undefined || !expectedReleaseId))
		throw Error("Candidate preflight requires a pinned release ID and cannot confirm an upgrade");
	const { release, id } = await inspectProductRelease(path);
	if (expectedReleaseId !== undefined && expectedReleaseId !== id)
		throw new Error("Previewed release identity changed");
	if (approval !== undefined && (!confirm || !hash(approval) || expectedReleaseId !== id))
		throw Error("Approval requires the exact release ID and preview digest");
	if (!confirm && !preflight)
		return {
			operation: "upgrade",
			reopenProtocol: 1,
			supportsBoundRelease: true,
			releaseId: id,
			version: release.version,
			packages: release.packages.map((item) => ({ name: item.name, version: item.version })),
			sessionId: target.sessionId,
			requiresConfirmation: target.sessionId,
		};
	if (!preflight && confirm !== target.sessionId)
		throw new Error("Confirmation must match original Session identity");
	const installed = await installRelease(home, path, release, id),
		directory = join(home, "maintenance", `upgrade-${id}`);
	// This CLI, not the staged candidate, will read the cold source.
	try {
		await inspectBackupReader(target);
	} catch (cause) {
		throw Error(
			"当前备份执行器无法读取全部原存储。核对声明的存储和程序版本，使用能读取原库的 CLI 重新预检。",
			{ cause },
		);
	}
	async function candidate(action: "profiles" | "check", apply?: { digest: string; gate: string }) {
		const result = await child(
			[
				installed.entry,
				"recover",
				action,
				"--data-dir",
				target.dataDir,
				...(action === "check" || apply ? ["--confirm", target.sessionId] : []),
				...(apply ? ["--digest", apply.digest] : []),
			],
			installed.folder,
			{
				...safeEnvironment(home),
				PAKKA_RELEASE_ID: id,
				PAKKA_BACKUP_CHECKED: id,
				...(apply ? { PAKKA_APPROVAL_GATE: apply.gate } : {}),
			},
			120000,
		);
		if (result.code !== 0)
			throw Error(
				"Candidate " +
					action +
					" could not verify the saved product. Use the candidate CLI recover profiles to check launch.json, original directories, Sessions and permissions.",
			);
		return object(JSON.parse(result.stdout));
	}
	// Read the candidate's own assembly while the current release is still usable. No gate or backup on refusal.
	const proposed = validatedProfiles(await candidate("profiles"), target, id);
	if (preflight)
		return { status: "preflight", releaseId: id, sessionId: target.sessionId, profiles: proposed };
	if (
		proposed.status === "blocked" ||
		(proposed.status === "approval-required" ? approval !== proposed.binding : approval !== undefined)
	) {
		return {
			status: "not-activated",
			releaseId: id,
			sessionId: target.sessionId,
			profiles: proposed,
			next:
				proposed.status === "blocked"
					? "Check blocked Session and Conversation bindings, original directories and pending work, then repeat preflight"
					: proposed.status === "approval-required"
						? "Review all proposed grants. To accept, repeat upgrade --to with --release-id " +
							id +
							" --confirm " +
							target.sessionId +
							" --approve-profiles " +
							proposed.binding
						: "Stale approval. Repeat without --approve-profiles",
		};
	}
	// A live installation may be inspected. Do not strand it behind an upgrade gate on confirmation.
	for (const row of proposed.sessions) {
		if (await exists(join(target.dataDir, "sessions", row.sessionId, "pakka-writer.json")))
			throw Error(
				"Session " + row.sessionId + " 仍有写入占用。请先正常停止实例；异常退出时用 recover writer 核对。",
			);
	}
	await privateDirectory(directory);
	const journalPath = join(directory, "operation.json");
	let state: UpgradeJournal;
	if (await exists(journalPath)) {
		const value = object(await readPrivateJson(journalPath));
		if (
			value.schema !== 1 ||
			value.id !== id ||
			value.sessionId !== target.sessionId ||
			value.dataDir !== target.dataDir ||
			value.release !== installed.entry ||
			value.backup !== join(directory, "before-upgrade") ||
			!["installed", "backed-up", "activated", "failed-held", "rolled-back"].includes(String(value.phase))
		)
			throw new Error("Original upgrade operation conflict");
		state = {
			schema: 1,
			id,
			sessionId: target.sessionId,
			dataDir: target.dataDir,
			release: installed.entry,
			backup: join(directory, "before-upgrade"),
			previous: value.previous === null ? null : decodeActive(value.previous, home),
			phase: value.phase as UpgradeJournal["phase"],
		};
		if (state.phase === "activated") {
			if ((await active(home))?.id !== id)
				throw Error("Original release no longer active; refusal to replay an old upgrade");
			if (approval !== undefined)
				throw Error("An activated release cannot authorize new grants with its previous backup");
			if (!(await exists(maintenanceGateFile(target.dataDir))))
				return {
					status: "activated",
					releaseId: id,
					sessionId: target.sessionId,
					version: release.version,
					backup: state.backup,
				};
		}
		if (state.phase === "failed-held" || state.phase === "rolled-back")
			throw new Error("Failed/rolled-back upgrade requires explicit rollback/review, not automatic replay");
	} else {
		state = {
			schema: 1,
			id,
			sessionId: target.sessionId,
			dataDir: target.dataDir,
			release: installed.entry,
			backup: join(directory, "before-upgrade"),
			previous: await active(home),
			phase: "installed",
		};
		await writePrivateJson(journalPath, state);
	}
	const roots = await declaredRoots(target),
		gates: Awaited<ReturnType<typeof resumeMaintenanceGate>>[] = [];
	let safeRelease = false;
	try {
		for (const root of roots) gates.push(await resumeMaintenanceGate(root, `upgrade:${id}`));
		if (state.phase === "installed") {
			if (await exists(state.backup)) await verifyProductBackup(state.backup);
			else await createProductBackup(target, state.backup, gates);
			state.phase = "backed-up";
			await replacePrivateJson(journalPath, state);
		} else await verifyProductBackup(state.backup);
		let health: ProductCheck;
		try {
			const check = async () => {
				const result = await candidate("check");
				const profiles = validatedProfiles(object(result.profiles), target, id);
				if (
					result.reopenProtocol !== 1 ||
					result.maintenanceProtocol !== 1 ||
					result.sessionId !== target.sessionId ||
					result.releaseId !== id ||
					((await exists(join(home, "host-management"))) && result.hostManagementProtocol !== 1) ||
					!Number.isSafeInteger(result.domains) ||
					Number(result.domains) < profiles.sessions.length ||
					[result.pendingTasks, result.queuedInputs, result.pendingRecords].some(
						(n) => !Number.isSafeInteger(n) || Number(n) < 0,
					)
				)
					throw Error("Invalid offline check");
				return result as unknown as ProductCheck;
			};
			health = await check();
			if (health.profiles.binding !== proposed.binding) throw Error("Candidate or stored approvals changed");
			if (approval !== undefined) {
				if (
					health.status !== "approval-required" ||
					health.profiles.status !== "approval-required" ||
					health.pendingTasks + health.queuedInputs + health.pendingRecords !== 0
				)
					throw Error("Cannot approve while work or identity is unresolved");
				const applied = validatedProfiles(
					await candidate("profiles", { digest: approval, gate: gates[0].nonce }),
					target,
					id,
				);
				if (applied.binding !== approval) throw Error("Stale migration receipt");
				health = await check();
			}
			if (health.status !== "healthy" || health.profiles.status !== "compatible")
				throw Error("Reopen not verified");
		} catch {
			state.phase = "failed-held";
			await replacePrivateJson(journalPath, state);
			throw Error(
				"Candidate offline health or profile check failed. Original backup retained; storage held. Use the pre-upgrade CLI: upgrade --rollback " +
					id,
			);
		}
		await publishActive(home, {
			schema: 1,
			id,
			version: release.version,
			entry: installed.entry,
			sha256: installed.sha256,
		});
		state.phase = "activated";
		await replacePrivateJson(journalPath, state);
		safeRelease = true;
		return {
			status: "activated",
			releaseId: id,
			version: release.version,
			sessionId: target.sessionId,
			backup: state.backup,
			health,
			next: "Run pakka to open the original Sessions with this fixed release",
		};
	} finally {
		if (safeRelease) for (const gate of gates.reverse()) await gate.close();
	}
}
export async function rollbackProduct(home: string, target: MaintenanceTarget, id: string, confirm?: string) {
	if (!hash(id)) throw new Error("Invalid original upgrade identity");
	const path = join(home, "maintenance", `upgrade-${id}`, "operation.json"),
		state = object(await readPrivateJson(path));
	if (
		state.schema !== 1 ||
		state.id !== id ||
		state.sessionId !== target.sessionId ||
		state.dataDir !== target.dataDir ||
		typeof state.backup !== "string"
	)
		throw new Error("Original upgrade rollback identity mismatch");
	const backup = await verifyProductBackup(state.backup);
	if (
		backup.control.sessionId !== target.sessionId ||
		backup.control.sessionFile !== target.sessionFile ||
		!backup.domains.some(
			(domain) => domain.root === 0 && domain.sessionId === target.sessionId && domain.kind === "runtime",
		)
	)
		throw new Error("Original upgrade backup identity mismatch");
	// Restore revokes access through a real writer. Check every cold domain before acquiring
	// gates or publishing a hold: an incompatible writer could strand the previous release.
	const { checkRollbackIdentity, restoreProduct } = await import("./maintenance-restore.ts");
	if (state.phase !== "rolled-back") {
		await checkRollbackIdentity(home, state.backup, backup);
		for (const domain of backup.domains) {
			const storageDir = join(state.backup, "roots", String(domain.root), ...domain.path.split("/"));
			await assertPlainPath(storageDir);
			const info = await inspectStorageCompatibility({ storageDir, expectedSessionId: domain.sessionId });
			if (info.kind !== domain.kind) throw new Error("Original backup storage kind mismatch");
			if (info.requiresWriterMigration !== false)
				throw new Error(
					"当前 CLI 会升级备份中 Session " +
						domain.sessionId +
						" 的存储格式，旧程序将无法重开。保留冷备份，改用升级前的 CLI 执行 upgrade --rollback " +
						id +
						"，并使用同一 CLI 恢复登录和解除保持。",
				);
		}
	}
	if (!confirm)
		return {
			operation: "rollback",
			releaseId: id,
			sessionId: target.sessionId,
			backup: state.backup,
			requiresConfirmation: target.sessionId,
		};
	if (confirm !== target.sessionId) throw new Error("Confirmation must match original Session identity");
	if (state.phase === "rolled-back")
		return {
			status: "already-rolled-back",
			releaseId: id,
			sessionId: target.sessionId,
			restoreId: backup.id,
		};
	const selected = await active(home);
	if (
		selected &&
		selected.id !== id &&
		(state.phase === "activated" ||
			state.previous === null ||
			selected.id !== decodeActive(state.previous, home).id)
	)
		throw new Error("Active release changed; refusing rollback of another operation");
	const roots = await declaredRoots(target),
		gates: Awaited<ReturnType<typeof resumeMaintenanceGate>>[] = [];
	for (const root of roots) gates.push(await resumeMaintenanceGate(root, `upgrade:${id}`));
	// Hold markers survive release of the upgrade gates while restore acquires its own publication fences.
	for (let n = 0; n < roots.length; n++) {
		const hold = join(roots[n], "pakka-restored-hold.json");
		if (!(await exists(hold))) {
			const file = await open(hold, "wx", 0o600);
			try {
				await file.writeFile(
					JSON.stringify({ schema: 1, upgradeId: id, sessionId: target.sessionId, root: n }),
				);
				await file.sync();
			} finally {
				await file.close();
			}
		}
	}
	for (const gate of gates.reverse()) await gate.close();
	const result = await restoreProduct(home, state.backup, target, confirm, backup);
	const previous = state.previous === null ? null : decodeActive(state.previous, home);
	if (result.status !== "held" || result.restoreId !== backup.id)
		throw Error("Rollback requires the original held restore");
	// The previous selection, if any, is an independent program. Let that CLI
	// preview (never confirm) the held product with its own Reader.
	if (previous) {
		await assertPlainPath(previous.entry);
		if ((await digest(previous.entry)).sha256 !== previous.sha256)
			throw Error("Previous release program changed");
		const probe = await child(
			[previous.entry, "restore", "--resume", backup.id, "--data-dir", target.dataDir],
			dirname(previous.entry),
			{ ...safeEnvironment(home), PAKKA_RELEASE_ID: previous.id },
			120000,
		);
		if (probe.code !== 0)
			throw Error("Previous release cannot read the restored Sessions; keep the restore held");
		const view = object(JSON.parse(probe.stdout));
		const domains = view.domains;
		if (
			view.operation !== "resume" ||
			view.phase !== "held" ||
			view.restoreId !== backup.id ||
			view.sessionId !== target.sessionId ||
			!Array.isArray(domains) ||
			domains.length !== backup.domains.length ||
			backup.domains.some((domain, i) => domains[i]?.sessionId !== domain.sessionId)
		)
			throw Error("Previous release did not confirm the held restore");
	}
	// Revalidate actual published roots under the gates, even on a retry after
	// interrupted selection. With no previous selection this CLI is the target.
	const finalGates: typeof gates = [];
	try {
		for (const root of backup.roots) finalGates.push(await resumeMaintenanceGate(root, "upgrade:" + id));
		await checkRollbackIdentity(home, state.backup, backup);
		for (const [index, root] of backup.roots.entries()) {
			const hold = object(await readPrivateJson(join(root, "pakka-restored-hold.json")));
			if (
				hold.restoreId !== backup.id ||
				hold.root !== index ||
				hold.sessionId !== target.sessionId ||
				hold.backupId !== backup.id
			)
				throw Error("Restored hold identity changed before rollback");
		}
		for (const domain of backup.domains) {
			const storageDir = join(backup.roots[domain.root], ...domain.path.split("/"));
			await assertPlainPath(storageDir);
			const info = await inspectStorageCompatibility({ storageDir, expectedSessionId: domain.sessionId });
			if (info.kind !== domain.kind || info.requiresWriterMigration !== false)
				throw Error("Restored Session format mismatch; keep the restore held");
		}
		if (JSON.stringify(await active(home)) !== JSON.stringify(selected))
			throw Error("Active release changed during rollback");
		await publishActive(home, previous);
		await replacePrivateJson(path, { ...state, phase: "rolled-back" });
	} finally {
		for (const gate of finalGates.reverse()) await gate.close();
	}
	return {
		status: "rolled-back-held",
		releaseId: id,
		sessionId: target.sessionId,
		restoreId: backup.id,
		result,
	};
}
export { delegateActiveRelease } from "./active-release.ts";
