import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { link, lstat, mkdir, open, readFile, realpath, rename, rmdir, unlink } from "node:fs/promises";
import { dirname, resolve, parse } from "node:path";

const ACL_IDLE_TIMEOUT_MS = 15_000;

/**
 * Direct .NET BCL ACL helper executed inside one persistent PowerShell worker on Windows.
 * Uses Base64-encoded UTF-8 paths over stdin/stdout so no path content can alter framing,
 * and avoids loading Microsoft.PowerShell.Security cmdlets or cold-spawning CLR per path.
 */
const WINDOWS_ACL_WORKER_SCRIPT = [
	"$ErrorActionPreference='Stop'",
	"[Console]::InputEncoding=[System.Text.UTF8Encoding]::new($false)",
	"[Console]::OutputEncoding=[System.Text.UTF8Encoding]::new($false)",
	"$me=[System.Security.Principal.WindowsIdentity]::GetCurrent().User",
	"$system=[System.Security.Principal.SecurityIdentifier]::new('S-1-5-18')",
	"$allowed=@($me.Value,$system.Value)",
	"[Console]::Out.WriteLine('READY')",
	"[Console]::Out.Flush()",
	"while(($line=[Console]::In.ReadLine()) -ne $null){",
	"if($line -eq ''){continue}",
	"try{",
	"$sep=$line.IndexOf('|')",
	"if($sep -lt 1){throw 'Bad request'}",
	"$init=$line.Substring(0,$sep) -eq '1'",
	"$p=[System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($line.Substring($sep+1)))",
	"$attr=[System.IO.File]::GetAttributes($p)",
	"if(($attr -band [System.IO.FileAttributes]::ReparsePoint) -ne 0){throw 'Reparse path refused'}",
	"$isDir=($attr -band [System.IO.FileAttributes]::Directory) -ne 0",
	"if($init){",
	"$cur=if($isDir){[System.IO.Directory]::GetAccessControl($p,[System.Security.AccessControl.AccessControlSections]::Owner)}else{[System.IO.File]::GetAccessControl($p,[System.Security.AccessControl.AccessControlSections]::Owner)}",
	"$needOwner=$cur.GetOwner([System.Security.Principal.SecurityIdentifier]).Value -ne $me.Value",
	"if($isDir){",
	"$acl=[System.Security.AccessControl.DirectorySecurity]::new()",
	"if($needOwner){$acl.SetOwner($me)}",
	"$acl.SetAccessRuleProtection($true,$false)",
	"foreach($sid in @($me,$system)){$acl.AddAccessRule([System.Security.AccessControl.FileSystemAccessRule]::new($sid,'FullControl','ContainerInherit,ObjectInherit','None','Allow'))}",
	"[System.IO.Directory]::SetAccessControl($p,$acl)",
	"}else{",
	"$acl=[System.Security.AccessControl.FileSecurity]::new()",
	"if($needOwner){$acl.SetOwner($me)}",
	"$acl.SetAccessRuleProtection($true,$false)",
	"foreach($sid in @($me,$system)){$acl.AddAccessRule([System.Security.AccessControl.FileSystemAccessRule]::new($sid,'FullControl','Allow'))}",
	"[System.IO.File]::SetAccessControl($p,$acl)",
	"}",
	"}",
	"$acl=if($isDir){[System.IO.Directory]::GetAccessControl($p)}else{[System.IO.File]::GetAccessControl($p)}",
	"if($acl.GetOwner([System.Security.Principal.SecurityIdentifier]).Value -ne $me.Value){throw 'Foreign owner'}",
	"foreach($r in $acl.GetAccessRules($true,$true,[System.Security.Principal.SecurityIdentifier])){if($r.AccessControlType -eq 'Allow' -and $allowed -notcontains $r.IdentityReference.Value){throw 'Non-private ACL'}}",
	"if(-not $acl.AreAccessRulesProtected -and -not $isDir){$parent=[System.IO.Directory]::GetAccessControl([System.IO.Path]::GetDirectoryName($p));if(-not $parent.AreAccessRulesProtected){throw 'Unprotected parent ACL'}}",
	"[Console]::Out.WriteLine('OK')",
	"}catch{[Console]::Out.WriteLine('ERR')}",
	"[Console]::Out.Flush()",
	"}",
].join(";");

interface AclWorker {
	readonly ready: Promise<void>;
	request(path: string, initialize: boolean): Promise<void>;
	dispose(): void;
}

let activeWorker: AclWorker | undefined;

function spawnWindowsAclWorker(): AclWorker {
	const env: NodeJS.ProcessEnv = {};
	for (const key of ["PATH", "SystemRoot", "WINDIR", "TEMP", "TMP", "USERPROFILE"])
		if (process.env[key]) env[key] = process.env[key];
	const child: ChildProcessWithoutNullStreams = spawn(
		"powershell.exe",
		["-NoProfile", "-NonInteractive", "-Command", WINDOWS_ACL_WORKER_SCRIPT],
		{
			env,
			stdio: ["pipe", "pipe", "pipe"],
			windowsHide: true,
		},
	);
	child.stdin.setDefaultEncoding("utf8");
	child.stdout.setEncoding("utf8");
	child.stderr.resume();
	const setRef = (keepAlive: boolean) => {
		if (keepAlive) {
			child.ref();
			(child.stdin as unknown as { ref?: () => void }).ref?.();
			(child.stdout as unknown as { ref?: () => void }).ref?.();
			(child.stderr as unknown as { ref?: () => void }).ref?.();
		} else {
			child.unref();
			(child.stdin as unknown as { unref?: () => void }).unref?.();
			(child.stdout as unknown as { unref?: () => void }).unref?.();
			(child.stderr as unknown as { unref?: () => void }).unref?.();
		}
	};
	// Never keep Node alive when idle; ref only while an ACL request is actively awaited.
	setRef(false);

	let buffer = "";
	let closed = false;
	let activeRequests = 0;
	let idleTimer: ReturnType<typeof setTimeout> | undefined;
	const waiters: { resolve: (line: string) => void; reject: (error: Error) => void }[] = [];

	const onProcessExit = () => {
		if (child.pid && !child.killed) {
			try {
				process.kill(child.pid);
			} catch {
				/* Already exited. */
			}
		}
	};
	process.once("exit", onProcessExit);

	const failAll = (reason: Error) => {
		if (closed) return;
		closed = true;
		process.removeListener("exit", onProcessExit);
		if (idleTimer) {
			clearTimeout(idleTimer);
			idleTimer = undefined;
		}
		setRef(false);
		if (activeWorker === worker) activeWorker = undefined;
		while (waiters.length) waiters.shift()!.reject(reason);
	};

	const scheduleIdle = () => {
		if (idleTimer) clearTimeout(idleTimer);
		idleTimer = setTimeout(() => {
			if (!waiters.length && activeRequests === 0) worker.dispose();
		}, ACL_IDLE_TIMEOUT_MS);
		idleTimer.unref();
	};

	const nextLine = () =>
		new Promise<string>((resolveLine, rejectLine) => {
			if (closed) {
				rejectLine(new Error("Private Windows ACL worker closed"));
				return;
			}
			waiters.push({ resolve: resolveLine, reject: rejectLine });
		});

	child.stdout.on("data", (chunk: string) => {
		buffer += chunk;
		let newline: number;
		while ((newline = buffer.indexOf("\n")) !== -1) {
			const line = buffer.slice(0, newline).replace(/\r$/, "");
			buffer = buffer.slice(newline + 1);
			const next = waiters.shift();
			if (next) next.resolve(line);
		}
	});
	child.once("error", () => failAll(new Error("Private Windows ACL verification failed")));
	child.once("exit", () => failAll(new Error("Private Windows ACL verification failed")));

	const ready = nextLine().then((line) => {
		if (line !== "READY") throw new Error("Private Windows ACL verification failed");
		scheduleIdle();
	});
	// Prevent unhandled rejection when pre-warmed asynchronously.
	ready.catch(() => {});

	let tail: Promise<unknown> = ready;
	const worker: AclWorker = {
		ready,
		request(path: string, initialize: boolean): Promise<void> {
			activeRequests++;
			if (activeRequests === 1 && !closed) setRef(true);
			const run = tail
				.then(async () => {
					if (closed) throw new Error("Private Windows ACL verification failed");
					if (idleTimer) {
						clearTimeout(idleTimer);
						idleTimer = undefined;
					}
					const payload = `${initialize ? "1" : "0"}|${Buffer.from(path, "utf8").toString("base64")}\n`;
					const pendingLine = nextLine();
					if (!child.stdin.write(payload)) {
						await new Promise<void>((done) => child.stdin.once("drain", done));
					}
					const reply = await pendingLine;
					scheduleIdle();
					if (reply !== "OK") throw new Error("Private Windows ACL verification failed");
				})
				.catch((error) => {
					if (closed) throw new Error("Private Windows ACL verification failed");
					throw error;
				})
				.finally(() => {
					activeRequests--;
					if (activeRequests === 0) setRef(false);
				});
			tail = run.then(
				() => {},
				() => {},
			);
			return run;
		},
		dispose() {
			if (closed) return;
			failAll(new Error("Private Windows ACL worker disposed"));
			try {
				child.stdin.end();
			} catch {
				/* Ignore shutdown errors on idle helper. */
			}
			try {
				child.kill();
			} catch {
				/* Ignore shutdown errors on idle helper. */
			}
		},
	};
	return worker;
}

/** Pre-warm the Windows ACL worker concurrently while modules and storage initialize. */
export function warmPrivateFiles(): void {
	if (process.platform !== "win32") return;
	activeWorker ??= spawnWindowsAclWorker();
}

/** Only metadata paths enter this helper process; never credentials or arbitrary shell code. */
async function windowsAcl(path: string, initialize: boolean): Promise<void> {
	for (let attempt = 0; attempt < 2; attempt++) {
		const worker = (activeWorker ??= spawnWindowsAclWorker());
		try {
			await worker.request(path, initialize);
			return;
		} catch (error) {
			if (attempt === 0 && activeWorker !== worker) continue;
			throw error instanceof Error && error.message === "Private Windows ACL verification failed"
				? error
				: new Error("Private Windows ACL verification failed");
		}
	}
}
export async function assertPlainPath(path: string): Promise<void> {
	let current = resolve(path);
	while (true) {
		const stat = await lstat(current);
		if (stat.isSymbolicLink()) throw new Error("Symbolic/reparse path refused");
		if (current === parse(current).root) break;
		current = dirname(current);
	}
	const input = await lstat(path),
		physical = await lstat(await realpath(path));
	if (input.dev !== physical.dev || input.ino !== physical.ino)
		throw new Error("Redirected physical identity refused");
}
export async function verifyPrivatePath(path: string): Promise<void> {
	await assertPlainPath(path);
	const stat = await lstat(path);
	if (stat.isFile() && stat.nlink !== 1) throw new Error("Linked private file refused");
	if (process.platform === "win32") await windowsAcl(path, false);
	else if ((stat.mode & 0o077) !== 0 || (process.getuid && stat.uid !== process.getuid()))
		throw new Error("Private owner/mode verification failed");
}
export async function privateDirectory(path: string): Promise<void> {
	await assertPlainPath(dirname(path));
	let created = false;
	try {
		await mkdir(path, { mode: 0o700 });
		created = true;
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
	}
	if (created && process.platform === "win32") {
		await assertPlainPath(path);
		if (!(await lstat(path)).isDirectory()) throw new Error("Private directory required");
		// Initialization verifies the resulting owner and DACL in the same round-trip.
		await windowsAcl(path, true);
		return;
	}
	if (!(await lstat(path)).isDirectory()) throw new Error("Private directory required");
	await verifyPrivatePath(path);
}
export async function writePrivateText(path: string, value: string): Promise<void> {
	await verifyPrivatePath(dirname(path));
	await writeExclusive(path, value);
}
/** Publish an owner link without replacing a pre-existing file in the caller-selected directory. */
export async function writeNewPrivateText(path: string, value: string): Promise<void> {
	await assertPlainPath(dirname(path));
	if (process.platform !== "win32") return writeExclusive(path, value);
	// An already-open Windows read handle would survive a later ACL change. Stage in a private directory.
	const stage = path + "." + crypto.randomUUID() + ".tmp";
	await privateDirectory(stage);
	const source = resolve(stage, "link");
	try {
		await writeExclusive(source, value);
		await link(source, path);
	} finally {
		await unlink(source).catch((error) => {
			if (error.code !== "ENOENT") throw error;
		});
		await rmdir(stage);
	}
	await verifyPrivatePath(path);
}
async function writeExclusive(path: string, value: string): Promise<void> {
	const file = await open(path, "wx", 0o600);
	try {
		if (process.platform === "win32") {
			await assertPlainPath(path);
			const stat = await lstat(path);
			if (stat.isFile() && stat.nlink !== 1) throw new Error("Linked private file refused");
			// Initialization sets and verifies the owner and protected DACL before writing secret bytes.
			await windowsAcl(path, true);
		} else {
			await verifyPrivatePath(path);
		}
		await file.writeFile(value);
		await file.sync();
	} finally {
		await file.close();
	}
	await verifyPrivatePath(path);
}
export async function writePrivateJson(path: string, value: unknown): Promise<void> {
	await writePrivateText(path, JSON.stringify(value) + "\n");
}
export async function replacePrivateJson(path: string, value: unknown): Promise<void> {
	const temporary = path + "." + crypto.randomUUID() + ".tmp";
	await writePrivateJson(temporary, value);
	const stat = await lstat(path);
	await verifyPrivatePath(path);
	const current = await lstat(path);
	if (stat.ino !== current.ino || stat.dev !== current.dev)
		throw new Error("Private publication identity changed");
	await rename(temporary, path);
	await verifyPrivatePath(path);
}
export async function readPrivateJson(path: string): Promise<unknown> {
	await verifyPrivatePath(dirname(path));
	await verifyPrivatePath(path);
	const before = await lstat(path);
	if (!before.isFile() || before.size > 131072) throw new Error("Invalid private file size");
	const bytes = await readFile(path);
	const after = await lstat(path);
	if (before.ino !== after.ino || before.dev !== after.dev || bytes.length > 131072)
		throw new Error("Private file changed");
	try {
		return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
	} catch {
		throw new Error("Invalid private JSON encoding or syntax");
	}
}
