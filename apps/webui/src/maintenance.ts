import { createHash, randomBytes, randomUUID } from "node:crypto";
import { homedir } from "node:os";
import { join, resolve, dirname, isAbsolute, basename } from "node:path";
import { readFile, lstat, mkdir, open, opendir, unlink, rename } from "node:fs/promises";
import { openStorageMaintenance, recoverStorageWriter } from "@pakka/agent";
import type { StorageMaintenance } from "@pakka/agent";
import { inspectPocketOwner, recoverPocketOwner } from "@pakka/server/pocket";
import { openMaintenanceAuthority } from "./maintenance-authority.ts";
import {
	assertPlainPath,
	privateDirectory,
	writeNewPrivateText,
	writePrivateJson,
	readPrivateJson,
	verifyPrivatePath,
} from "./private-files.ts";

import { maintenanceGateFile, saveMaintenanceTarget, type MaintenanceTarget } from "./maintenance-gate.ts";
export { maintenanceGateFile, saveMaintenanceTarget, type MaintenanceTarget };
function object(value: unknown): Record<string, unknown> {
	if (!value || typeof value !== "object" || Array.isArray(value))
		throw new Error("Invalid maintenance record");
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
async function json(path: string) {
	await assertPlainPath(path);
	const stat = await lstat(path);
	if (!stat.isFile() || stat.size > 131072) throw new Error("Invalid maintenance metadata");
	try {
		return object(JSON.parse(await readFile(path, "utf8")));
	} catch {
		throw new Error("Invalid maintenance JSON encoding or syntax");
	}
}
async function writeMetadata(path: string, data: unknown) {
	const file = await open(path, "wx", 0o600);
	try {
		await file.writeFile(JSON.stringify(data) + "\n");
		await file.sync();
	} finally {
		await file.close();
	}
}
async function targetFor(home: string, dataDir?: string): Promise<MaintenanceTarget> {
	let pointer: Record<string, unknown> | undefined;
	if (!dataDir && (await exists(join(home, "maintenance-target.json"))))
		pointer = await json(join(home, "maintenance-target.json"));
	if (!dataDir && pointer) {
		if (pointer.version !== 1 || typeof pointer.dataDir !== "string" || !isAbsolute(pointer.dataDir))
			throw new Error("Invalid saved maintenance target");
		dataDir = pointer.dataDir;
	}
	if (!dataDir) {
		const launch = await json(join(home, "launch.json")),
			config = object(launch.config);
		if (launch.version !== 1) throw new Error("Invalid saved launcher identity");
		if (config.kind === "local") dataDir = join(home, "data");
		else if (config.kind === "json" && typeof config.path === "string") {
			const host = await json(config.path),
				runtime = object(host.runtime);
			if (typeof runtime.dataDir !== "string") throw new Error("Missing original dataDir");
			dataDir = resolve(dirname(config.path), runtime.dataDir);
		} else throw new Error("Trusted module is not executed in maintenance; explicitly provide --data-dir");
	}
	dataDir = resolve(dataDir);
	await assertPlainPath(dataDir);
	const state = await json(join(dataDir, "launcher-state.json"));
	if (
		state.version !== 1 ||
		typeof state.sessionId !== "string" ||
		!/^[0-9a-f-]{36}$/.test(state.sessionId) ||
		state.sessionFile !== join(dataDir, "sessions", state.sessionId, "main.sqlite")
	)
		throw new Error("Original Session identity unavailable");
	if (pointer && (pointer.sessionId !== state.sessionId || pointer.sessionFile !== state.sessionFile))
		throw new Error("Saved target and original Session identity differ");
	await assertPlainPath(String(state.sessionFile));
	return { version: 1, dataDir, sessionId: state.sessionId, sessionFile: String(state.sessionFile) };
}
function parse(args: readonly string[]) {
	const command = args[0],
		action = command === "recover" ? args[1] : undefined,
		values = new Map<string, string>();
	const allowed = [
		...(action === "writer" ? ["--expect-claim"] : []),
		...(command === "upgrade" ? ["--approve-profiles", "--preflight"] : []),
		...(action === "profiles" ? ["--digest"] : []),
		"--confirm",
		"--data-dir",
		"--recovery-id",
		"--session",
		"--out",
		"--from",
		"--to",
		"--resume",
		"--rollback",
		"--review-work",
		"--release-id",
		"--status",
	];
	for (let n = command === "recover" ? 2 : 1; n < args.length; n++) {
		const key = args[n],
			value = args[++n];
		if (
			!allowed.includes(key) ||
			values.has(key) ||
			!value ||
			value.startsWith("--") ||
			/[\x00-\x1f\x7f]/.test(value)
		)
			throw new Error("Invalid maintenance arguments");
		values.set(key, value);
	}
	if (
		values.has("--preflight") &&
		(!values.has("--release-id") ||
			[...values.keys()].some((k) => !["--release-id", "--preflight", "--data-dir"].includes(k)))
	)
		throw Error("Use upgrade --preflight <release.json> --release-id <id> without mutation arguments");
	if (
		values.has("--approve-profiles") &&
		(!values.has("--to") ||
			!values.has("--release-id") ||
			!values.has("--confirm") ||
			values.has("--status") ||
			values.has("--rollback"))
	)
		throw Error("Approval requires upgrade --to --release-id --confirm");
	if (
		command === "recover" &&
		!["login", "writer", "maintenance", "check", "profiles"].includes(action ?? "")
	)
		throw new Error(
			"Usage: pakka recover login|writer|profiles|maintenance [--confirm <Session or operation ID>]",
		);
	return { command, action, values };
}
export async function productMaintenanceGate(dataDir: string, operation: string) {
	const path = maintenanceGateFile(dataDir),
		nonce = randomUUID();
	await assertPlainPath(dirname(dataDir));
	await writeMetadata(path, { schema: 1, operation, pid: process.pid, nonce });
	return ownedGate(path, nonce);
}
function ownedGate(path: string, nonce: string) {
	let released = false;
	return {
		path,
		nonce,
		async close() {
			if (released) return;
			const current = await json(path);
			if (current.nonce !== nonce) throw new Error("Maintenance gate changed; release refused");
			await unlink(path);
			released = true;
		},
	};
}
/** Resume exactly the same interrupted publication, keeping the safety fence continuously present. */
export async function resumeMaintenanceGate(dataDir: string, operation: string) {
	try {
		return await productMaintenanceGate(dataDir, operation);
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
	}
	const path = maintenanceGateFile(dataDir),
		original = await readFile(path, "utf8"),
		claim = await json(path);
	if (claim.operation !== operation || typeof claim.nonce !== "string")
		throw new Error("Different maintenance operation already owns this storage");
	exited(claim.pid);
	const guard = path + ".reconcile",
		guardNonce = randomUUID();
	await writeMetadata(guard, { pid: process.pid, nonce: guardNonce });
	try {
		exited(claim.pid);
		if ((await readFile(path, "utf8")) !== original)
			throw new Error("Maintenance identity changed during reconciliation");
		const nonce = randomUUID(),
			temp = path + "." + nonce + ".tmp";
		await writeMetadata(temp, { schema: 1, operation, pid: process.pid, nonce });
		if ((await readFile(path, "utf8")) !== original)
			throw new Error("Maintenance identity changed before publication");
		await rename(temp, path);
		return ownedGate(path, nonce);
	} finally {
		if ((await json(guard)).nonce !== guardNonce) throw new Error("Maintenance reconciliation claim changed");
		await unlink(guard);
	}
}
function exited(pid: unknown) {
	if (!Number.isSafeInteger(pid) || Number(pid) <= 0) throw new Error("Invalid original process identity");
	try {
		process.kill(Number(pid), 0);
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ESRCH") return;
		throw new Error("Original process liveness unknown");
	}
	throw new Error("Original process is alive/running; maintenance refused");
}
const writerId = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
export function activeWriterHint(pid: number) {
	return `原 Session 的占用记录仍保留。进程号 ${pid} 可能已被其他程序复用，请勿按号结束程序。原实例运行中请连接已有实例；若已停止，等该程序正常退出后再运行 pakka recover writer 核对。`;
}

export async function inspectWriter(dataDir: string, sessionId: string) {
	if (!writerId.test(sessionId)) throw new Error("Invalid original Session identity");
	const storageDir = join(dataDir, "sessions", sessionId);
	const path = join(storageDir, "pakka-writer.json");
	if (!(await exists(path))) return undefined;
	await assertPlainPath(path);
	const provenance = await json(join(storageDir, "provenance.json"));
	if (provenance.sessionId !== sessionId) throw new Error("Original writer Session identity mismatch");
	const stat = await lstat(path);
	if (!stat.isFile() || stat.nlink !== 1 || stat.size > 4096) throw new Error("Invalid writer metadata");
	const bytes = await readFile(path);
	const original = bytes.toString("utf8");
	if (!Buffer.from(original).equals(bytes)) throw new Error("Invalid writer encoding");
	let claim;
	try {
		claim = object(JSON.parse(original));
	} catch {
		throw new Error("Invalid writer metadata");
	}
	const { pid, nonce } = claim;
	if (
		claim.schema !== "pakka.writer.v1" ||
		Object.keys(claim).length !== 3 ||
		typeof pid !== "number" ||
		!Number.isSafeInteger(pid) ||
		pid < 1 ||
		pid > 2147483647 ||
		typeof nonce !== "string" ||
		!writerId.test(nonce)
	)
		throw new Error("Invalid original writer identity");
	let writerState: "active" | "unknown" | "exited" = "active";
	try {
		process.kill(pid, 0);
	} catch (error) {
		writerState = (error as NodeJS.ErrnoException).code === "ESRCH" ? "exited" : "unknown";
	}
	const confirmDigest = createHash("sha256")
		.update(JSON.stringify([sessionId, storageDir, original]))
		.digest("hex");
	return {
		original,
		preview: { operation: "writer", sessionId, storageDir, pid, nonce, writerState, confirmDigest },
	};
}

// Diagnostic hints only. A shared process number cannot confer maintenance authority
// over another Session. An incomplete scan must never look like a clean inventory.
async function relatedWriters(dataDir: string, sessionId: string, pid: number) {
	const relatedSessions: string[] = [];
	let relatedIncomplete = false;
	try {
		const directory = join(dataDir, "sessions");
		await assertPlainPath(directory);
		let remaining = 256;
		for await (const entry of await opendir(directory)) {
			if (--remaining < 0 || relatedSessions.length >= 8) {
				relatedIncomplete = true;
				break;
			}
			if (entry.name === sessionId || !writerId.test(entry.name)) continue;
			try {
				if (!entry.isDirectory()) {
					relatedIncomplete = true;
					continue;
				}
				const other = await inspectWriter(dataDir, entry.name);
				if (other?.preview.pid === pid) relatedSessions.push(entry.name);
			} catch {
				relatedIncomplete = true;
			}
		}
	} catch {
		relatedIncomplete = true;
	}
	return { relatedSessions: relatedSessions.sort(), relatedIncomplete };
}

async function writer(home: string, target: MaintenanceTarget, flags: Map<string, string>) {
	const sessionId = flags.get("--session") ?? target.sessionId;
	const record = await inspectWriter(target.dataDir, sessionId).catch(() => {
		throw new Error("无法核对原 Session 的占用记录。请保留原文件，核对 Session ID、数据目录与读取权限。");
	});
	if (!record) throw new Error("当前没有写入占用记录。请刷新实例状态，勿重复释放。");
	const { original, preview } = record;
	const { pid, nonce, storageDir, writerState, confirmDigest } = preview;
	const confirm = flags.get("--confirm");
	const database = join(storageDir, "main.sqlite");
	try {
		await assertPlainPath(database);
		if (!(await lstat(database)).isFile()) throw new Error("Invalid database path");
	} catch {
		throw new Error("无法核对原 Session 数据库。请保留占用记录，核对磁盘、文件位置与访问权限。");
	}
	if (!confirm) {
		if (flags.has("--expect-claim")) throw new Error("--expect-claim requires --confirm");
		return writerState === "exited"
			? { ...preview, ...(await relatedWriters(target.dataDir, sessionId, pid)) }
			: preview;
	}
	if (confirm !== sessionId)
		throw new Error("确认的 Session 与预览目标不符，请核对 --session 和 --confirm。");
	if (flags.has("--expect-claim") && flags.get("--expect-claim") !== confirmDigest)
		throw new Error("占用记录已变化，请重新运行 pakka recover writer 核对原进程。");
	if (writerState === "active") throw new Error(activeWriterHint(pid));
	if (writerState !== "exited")
		throw new Error("无法核实原进程是否退出，已保留占用。请用原系统账户运行 pakka recover writer 核对。");
	const directory = join(home, "maintenance");
	const preservedClaim = join(directory, "writer-" + randomUUID() + ".json");
	try {
		await privateDirectory(directory);
		await writeNewPrivateText(preservedClaim, original);
		if ((await readFile(preservedClaim, "utf8")) !== original) throw new Error("Writer backup mismatch");
	} catch {
		throw new Error("占用记录未能备份，已停止释放。请检查 PAKKA_HOME/maintenance 的私密权限和磁盘空间。");
	}
	const current = await inspectWriter(target.dataDir, sessionId).catch(() => undefined);
	if (current?.preview.confirmDigest !== confirmDigest || current.preview.writerState !== "exited")
		throw new Error("备份后无法核实原占用仍一致，已停止释放。请重新运行 pakka recover writer 核对。");
	const receipt = await recoverStorageWriter({ storageDir, expectedClaim: { pid, nonce } }).catch(() => {
		throw new Error(
			"已保全原记录，释放结果未确认。请在相同目录用 pakka recover writer 核对原 Session 及维护状态，勿重复释放。",
		);
	});
	return { ...receipt, sessionId, preservedClaim };
}
async function login(
	home: string,
	target: MaintenanceTarget,
	confirm: string | undefined,
	recoveryId: string | undefined,
) {
	if (confirm && confirm !== target.sessionId)
		throw new Error("Confirmation must match original Session identity");
	const id = recoveryId ?? randomUUID();
	if (!/^[0-9a-f-]{36}$/.test(id)) throw new Error("Invalid recovery operation identity");
	const gate = await productMaintenanceGate(target.dataDir, "login:" + id);
	let maintenance: StorageMaintenance | undefined;
	try {
		maintenance = await openStorageMaintenance({
			storageDir: dirname(target.sessionFile),
			...(!confirm ? { inspection: "isolated-snapshot" as const } : { preserveSchema: true }),
			expectedSessionId: target.sessionId,
			stores: [
				{ namespace: "pocket.bootstrap", maxBytes: 65536 },
				{ namespace: "pocket.people", maxBytes: 262144 },
				{ namespace: "pocket.recovery." + id, maxBytes: 4096 },
			],
		});
		const owner = await inspectPocketOwner(maintenance);
		if (!confirm)
			return {
				operation: "login",
				...owner,
				dataDir: target.dataDir,
				requiresConfirmation: target.sessionId,
			};
		const directory = join(home, "maintenance");
		await mkdir(home, { recursive: true, mode: 0o700 });
		await privateDirectory(directory);
		const own = join(directory, id);
		await privateDirectory(own);
		const prepared = join(own, "credential.json");
		let delivery: Record<string, unknown>;
		if (await exists(prepared)) delivery = object(await readPrivateJson(prepared));
		else {
			delivery = {
				schema: 1,
				recoveryId: id,
				sessionId: target.sessionId,
				ownerId: owner.ownerId,
				token: randomBytes(32).toString("base64url"),
			};
			await writePrivateJson(prepared, delivery);
		}
		if (
			delivery.schema !== 1 ||
			delivery.recoveryId !== id ||
			delivery.sessionId !== target.sessionId ||
			delivery.ownerId !== owner.ownerId ||
			typeof delivery.token !== "string"
		)
			throw new Error("Prepared recovery identity mismatch");
		const authority = await openMaintenanceAuthority(home, target);
		let receipt;
		try {
			receipt = await recoverPocketOwner(maintenance, {
				recoveryId: id,
				token: delivery.token,
				loginAuthority: authority,
			});
		} finally {
			authority?.close();
		}
		await verifyPrivatePath(prepared);
		const receiptPath = join(own, "receipt.json");
		if (!(await exists(receiptPath))) await writePrivateJson(receiptPath, receipt);
		else if (JSON.stringify(await readPrivateJson(receiptPath)) !== JSON.stringify(receipt))
			throw new Error("Private issuance receipt conflict");
		return {
			operation: "login",
			sessionId: target.sessionId,
			ownerId: owner.ownerId,
			recoveryId: id,
			file: prepared,
			expiresAt: receipt.expiresAt,
		};
	} finally {
		try {
			await maintenance?.close();
		} finally {
			await gate.close();
		}
	}
}
export async function runMaintenance(args: readonly string[]): Promise<number> {
	try {
		const flags = parse(args),
			home = resolve(process.env.PAKKA_HOME || join(homedir(), ".pakka"));
		if (flags.command === "backup" && flags.values.has("--from")) {
			const { verifyProductBackup } = await import("./maintenance-backup.ts");
			const manifest = await verifyProductBackup(resolve(flags.values.get("--from")!));
			process.stdout.write(
				JSON.stringify({
					status: "verified",
					id: manifest.id,
					sessionId: manifest.control.sessionId,
					files: manifest.files.count,
					bytes: manifest.files.bytes,
				}) + "\n",
			);
			return 0;
		}
		if (flags.command === "restore" && flags.values.has("--from")) {
			const { readBackupManifest } = await import("./maintenance-backup.ts");
			const source = resolve(flags.values.get("--from")!);
			const manifest = await readBackupManifest(source);
			let target: MaintenanceTarget;
			try {
				target = await targetFor(home, flags.values.get("--data-dir"));
			} catch (error) {
				if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
				const pointer = await json(join(home, "maintenance-target.json"));
				if (
					pointer.version !== 1 ||
					pointer.sessionId !== manifest.control.sessionId ||
					pointer.sessionFile !== manifest.control.sessionFile ||
					pointer.dataDir !== manifest.control.dataDir ||
					(flags.values.has("--data-dir") &&
						resolve(flags.values.get("--data-dir")!) !== manifest.control.dataDir)
				)
					throw new Error("Interrupted publication has no matching original product pointer");
				target = manifest.control;
			}
			const { restoreProduct } = await import("./maintenance-restore.ts");
			const result = await restoreProduct(home, source, target, flags.values.get("--confirm"));
			process.stdout.write(JSON.stringify(result) + "\n");
			return 0;
		}
		const target = await targetFor(home, flags.values.get("--data-dir")).catch((error) => {
			if (flags.action !== "writer") throw error;
			throw new Error(
				"无法定位原 Session 存储。请保留占用记录，核对 PAKKA_HOME、原数据目录和 main.sqlite；必要时用 --data-dir 指定原数据目录。",
			);
		});
		let result: unknown;
		if (flags.command === "restore") {
			const id = flags.values.get("--resume");
			if (!id) throw new Error("Usage: pakka restore --from <backup> or --resume <restore ID>");
			const { resumeRestoredProduct } = await import("./maintenance-restore.ts");
			result = await resumeRestoredProduct(
				home,
				target,
				id,
				flags.values.get("--confirm"),
				flags.values.get("--review-work"),
			);
		} else if (flags.command === "upgrade") {
			const release = await import("./maintenance-release.ts");
			if (flags.values.has("--status")) {
				if (["--confirm", "--to", "--rollback", "--release-id"].some((key) => flags.values.has(key)))
					throw new Error("Upgrade status cannot combine with mutation arguments");
				result = await release.upgradeStatus(home, target, flags.values.get("--status")!);
			} else if (flags.values.has("--rollback"))
				result = await release.rollbackProduct(
					home,
					target,
					flags.values.get("--rollback")!,
					flags.values.get("--confirm"),
				);
			else {
				const path = flags.values.get("--preflight") ?? flags.values.get("--to");
				if (!path || !path.endsWith(".json"))
					throw new Error(
						"Explicit verified local release manifest required; version labels/latest are not accepted",
					);
				result = await release.upgradeProduct(
					home,
					target,
					resolve(path),
					flags.values.get("--confirm"),
					flags.values.get("--release-id"),
					{
						approveProfiles: flags.values.get("--approve-profiles"),
						preflight: flags.values.has("--preflight"),
					},
				);
			}
		} else if (flags.command === "backup") {
			const out = flags.values.get("--out");
			if (!out) throw new Error("Usage: pakka backup --out <new directory> [--confirm <Session ID>]");
			if (!flags.values.has("--confirm"))
				result = {
					operation: "backup",
					...target,
					out: resolve(out),
					requiresConfirmation: target.sessionId,
				};
			else {
				if (flags.values.get("--confirm") !== target.sessionId)
					throw new Error("Confirmation must match original Session identity");
				const { createProductBackup } = await import("./maintenance-backup.ts");
				const manifest = await createProductBackup(target, resolve(out));
				result = {
					status: "complete",
					id: manifest.id,
					out: resolve(out),
					sessionId: target.sessionId,
					files: manifest.files.count,
					bytes: manifest.files.bytes,
				};
			}
		} else if (flags.action === "profiles") {
			const { productProfiles } = await import("./maintenance-profiles.ts");
			const id = process.env.PAKKA_RELEASE_ID ?? null;
			const confirm = flags.values.get("--confirm"),
				approval = flags.values.get("--digest");
			if (confirm !== undefined || approval !== undefined) {
				if (confirm !== target.sessionId || !approval || !id)
					throw Error("Profile changes require a confirmed fixed upgrade and cold backup");
				const { verifyApprovalGate } = await import("./maintenance-release.ts");
				await verifyApprovalGate(home, target, id);
			}
			const profiles = await productProfiles(home, target, id, approval);
			result = profiles;
			// Previous launchers run the candidate's "recover profiles" even for
			// confirmation. Never let their unverified backup Reader take a gate
			// over data that isn't portable across all such launchers.
			if (id && flags.values.has("--data-dir") && !approval && process.env.PAKKA_BACKUP_CHECKED !== id) {
				const { inspectBackupReader } = await import("./maintenance-backup.ts");
				if (!(await inspectBackupReader(target)).allLegacy)
					result = {
						...profiles,
						status: "blocked",
						backupReader: "unverified",
						next:
							"当前入口未核对备份读取能力。请使用已核验的候选 CLI 执行 upgrade --preflight 和后续确认：" +
							process.argv[1],
					};
			}
		} else if (flags.action === "check") {
			if (flags.values.get("--confirm") !== target.sessionId)
				throw new Error("Offline health check requires original Session confirmation");
			const { checkProductStorage } = await import("./maintenance-release.ts");
			result = await checkProductStorage(home, target);
		} else if (flags.action === "writer") result = await writer(home, target, flags.values);
		else if (flags.action === "login")
			result = await login(home, target, flags.values.get("--confirm"), flags.values.get("--recovery-id"));
		else if (flags.action === "maintenance") {
			const path = maintenanceGateFile(target.dataDir),
				gate = await json(path);
			if (!flags.values.get("--confirm")) result = { operation: "maintenance", ...gate };
			else {
				if (flags.values.get("--confirm") !== gate.nonce)
					throw new Error("Confirmation must match original maintenance identity");
				exited(gate.pid);
				// Interrupted restore/upgrade publication has its own reconciliation; do not clear its safety fence.
				if (
					typeof gate.operation !== "string" ||
					!["login:", "backup:"].some((prefix) => String(gate.operation).startsWith(prefix))
				)
					throw new Error("Publication requires its original operation reconciliation");
				const before = await readFile(path, "utf8");
				if ((await json(path)).nonce !== gate.nonce || (await readFile(path, "utf8")) !== before)
					throw new Error("Maintenance identity changed");
				await unlink(path);
				result = { status: "released", nonce: gate.nonce };
			}
		} else throw new Error("Maintenance operation not implemented");
		process.stdout.write(JSON.stringify(result) + "\n");
		if (flags.command === "upgrade" && (result as { status?: string }).status === "not-activated") return 2;
		return 0;
	} catch (error) {
		// Errors contain no credential or configuration body. File/target metadata is the only CLI output.
		process.stderr.write(
			"PAKKA_MAINTENANCE: " + (error instanceof Error ? error.message : "Operation failed") + "\n",
		);
		return 1;
	}
}
