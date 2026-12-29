import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { lstat, mkdir, readFile, readdir, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import type { startPocket, PocketProductOptions } from "./bootstrap.ts";
import { warmPrivateFiles, writeNewPrivateText } from "./private-files.ts";
import { readRecoveryCredential, prepareRecoveryLink } from "./recovery-link.ts";
import { maintenanceGateFile, saveMaintenanceTarget } from "./maintenance-gate.ts";
import { observeRunningRelease } from "./active-release.ts";

type Configuration = { kind: "json" | "module"; path: string } | { kind: "local"; cwd: string };
type StartupState = {
	version: 1;
	phase: "opening" | "ready";
	sessionId: string;
	sessionFile: string;
	port?: number;
};
class LaunchError extends Error {
	constructor(
		readonly code: string,
		message: string,
	) {
		super(message);
	}
}
type LaunchStage = "prepare" | "reserve" | "open" | "publish" | "ready" | "close";
async function diagnoseLaunch(
	error: unknown,
	stage: LaunchStage,
	target?: { dataDir: string; sessionId: string; sessionFile: string; reopening: boolean },
): Promise<LaunchError> {
	if (error instanceof LaunchError) return error;
	if (stage === "close")
		return new LaunchError(
			"PAKKA_SHUTDOWN_UNCONFIRMED",
			"停止时未能确认资源已关闭。先刷新「本机实例托管」；若进程已退出，运行 pakka recover writer 核对占用。不要强制结束进程或重复启动。",
		);
	const { code, port } = (error ?? {}) as NodeJS.ErrnoException & { port?: number };
	if (stage === "open" && code === "EADDRINUSE")
		return new LaunchError(
			"PAKKA_PORT_IN_USE",
			`监听端口${Number.isInteger(port) ? " " + port : ""} 已被占用。先在「本机实例托管」刷新并连接原实例；若是其他程序占用，请正常停止该程序或调整宿主监听端口后重试。`,
		);
	if (code === "ERR_UNSAFE_HTTP_PORT")
		return new LaunchError(
			"PAKKA_PORT_UNSAFE",
			"浏览器禁止使用所选端口。请修改宿主配置中的 transport.port 后重试。",
		);
	if (code === "ENOSPC")
		return new LaunchError(
			"PAKKA_DISK_FULL",
			"磁盘空间不足。请先在数据所在磁盘腾出空间，保留原 Session 目录及数据库附属文件。",
		);
	if (
		code === "EACCES" ||
		code === "EPERM" ||
		(error instanceof Error && /^Private (Windows ACL|owner\/mode) verification failed$/.test(error.message))
	)
		return new LaunchError(
			"PAKKA_ACCESS_DENIED",
			"系统拒绝访问。请使用创建此实例的系统账户，核对工作目录与 PAKKA_HOME 的访问权限后重试。",
		);
	if (stage === "open" && target?.reopening) {
		const { dataDir, sessionId, sessionFile } = target;
		const { SessionReopenBlocked, SessionWriterUnavailable } = await import("./mod-reopen.ts");
		if (error instanceof SessionReopenBlocked && error.sessionId === sessionId) {
			const advice: Record<typeof error.reason, string> = {
				"approval-required": "恢复原批准配置；若要更换，先核对离线迁移计划。",
				"profile-blocked": "核对原会话使用的 Profile 和运行能力。",
				"identity-unverified": "保留原目录及占用，核对托管归属。",
				"native-pending": "核对原有任务、排队输入和待确认记录，不要重发。",
				"migration-required": "保留原库，检查原存储版本和迁移要求。",
				maintenance: "核对维护及恢复保持状态。",
				unconfirmed: "未取得完整证据，检查本机访问权限与原配置。",
			};
			if (Object.hasOwn(advice, error.reason))
				return new LaunchError(
					"PAKKA_REOPEN_BLOCKED",
					`Session ${sessionId} (${error.reason})：${advice[error.reason]} 可用 pakka mod inspect 只读检查。`,
				);
		}
		if (
			error instanceof SessionWriterUnavailable &&
			error.sessionId === sessionId &&
			error.writer !== "active"
		)
			return new LaunchError(
				"PAKKA_WRITER_UNCONFIRMED",
				"原占用已变化、正在交接或此次启动要求保留。请用 pakka mod inspect 重新核对当前归属。",
			);
		try {
			if (!(await exists(sessionFile)))
				return new LaunchError(
					"PAKKA_STORAGE_MISSING",
					"找不到原 Session 的 main.sqlite。请检查原磁盘是否挂载、数据目录是否移动；文件确已丢失时从原备份恢复，保留现有文件。",
				);
			const { inspectWriter, activeWriterHint } = await import("./maintenance.ts");
			const record = await inspectWriter(dataDir, sessionId);
			if (record) {
				const { pid, writerState } = record.preview;
				if (writerState === "active") return new LaunchError("PAKKA_WRITER_ACTIVE", activeWriterHint(pid));
				if (writerState === "exited")
					return new LaunchError(
						"PAKKA_WRITER_EXITED",
						`原进程 ${pid} 已退出，Session ${sessionId} 仍有写入占用。请在同一 PAKKA_HOME 运行 pakka recover writer 核对；仅当 writerState 为 exited 且身份相符时，执行 pakka recover writer --confirm ${sessionId} --expect-claim <预览中的 confirmDigest>。如 relatedSessions 还列有其他会话，分别用 --session 核对，再启动原实例。`,
					);
				return new LaunchError(
					"PAKKA_WRITER_UNKNOWN",
					"无法核实原写入进程是否退出。请用启动该实例的系统账户核对进程与目录权限，保留占用记录。",
				);
			}
		} catch {
			return new LaunchError(
				"PAKKA_STORAGE_UNVERIFIED",
				"无法核对原 Session 的存储或占用记录。请检查原目录和文件访问权限，保留数据并运行 pakka recover writer 做只读核对。",
			);
		}
		// Only recognized Runtime reopen refusals inform the guidance. Never forward a provider,
		// module or storage exception to the terminal, or use this text to authorize maintenance.
		if (error instanceof Error) {
			const reason = error.message;
			if (
				reason === "Reopen must match cwd and session provenance" ||
				reason === "Reopen execution configuration mismatch"
			)
				return new LaunchError(
					"PAKKA_WORKSPACE_MISMATCH",
					"工作目录或执行环境与原 Session 不一致。请恢复创建时的工作目录和执行配置，再启动原实例。",
				);
			if (
				/^(Managed runtime (?:approval|profile) mismatch[:;]|Legacy managed database |Single-Host reopen cannot |Unsupported stored ProfileApprovalDescriptor schema$)/.test(
					reason,
				)
			)
				return new LaunchError(
					"PAKKA_PROFILE_MISMATCH",
					"当前模型、目录或能力配置与原 Session 的批准范围不兼容。请先恢复上次可用的配置和发行；确需变更时，先备份并单独核对离线迁移。",
				);
			if (reason === "Pakka storage maintenance is locked")
				return new LaunchError(
					"PAKKA_MAINTENANCE_REQUIRED",
					"原 Session 正处于维护中。请回到原维护操作核对完成状态后再启动。",
				);
		}
	}
	if (stage === "publish")
		return new LaunchError(
			"PAKKA_PUBLICATION_UNCONFIRMED",
			"实例初始化后未能保存启动或登录记录。请检查当前账户对 PAKKA_HOME 和私密文件目录的写入权限，再核对原 Session。",
		);
	if (stage === "reserve" && code === "EEXIST")
		return new LaunchError(
			"PAKKA_START_RACE",
			"已有启动请求正在登记此 Session。请稍候，刷新实例状态并连接，勿重复启动。",
		);
	if (stage === "ready")
		return new LaunchError(
			"PAKKA_RUNTIME_UNCONFIRMED",
			"实例就绪后发生异常。请先刷新实例状态，核对原任务结果再继续。",
		);
	return new LaunchError(
		"PAKKA_STARTUP_UNCONFIRMED",
		`启动在${stage === "open" ? "打开 Session" : "准备实例"}时中断。请先刷新本机实例状态；若未运行，核对上次可用的发行和配置，保留原 Session 与启动记录。`,
	);
}
const usage = `Pakka — WebUI launcher

  pakka                                      Start or reopen the local WebUI
  pakka --config <host.json>                  Use and remember a host configuration
  pakka --config-module <trusted-host.mjs>    Use and remember trusted local host code
  pakka --no-open                            Do not open a browser
  pakka --login-file <private-credential.json> Reopen and use the original owner's recovery login
  pakka --recover                            Explicitly reopen the recorded original Session
  pakka pair [--owner-file <path>] [--json]   Issue a one-time device URI and QR using private local pairing control
  pakka mod inspect --config <json> [--session <id>]   Read saved requirements, writer and approval
  pakka mod admission --connection <private-json> --request <json>   Negotiate this login; no submission
  pakka recover login|writer                  Preview trusted offline recovery
  pakka recover login --confirm <Session ID>  Issue original-owner login into a private local file
  pakka recover writer [--session <Session ID>]  Inspect a writer; use --confirm <same ID> --expect-claim <confirmDigest> to preserve and release it
  pakka backup --out <new-directory>          Preview a complete cold backup
  pakka backup --from <backup-directory>      Verify a published backup
  pakka restore --from <backup-directory>     Preview original-location restore
  pakka restore --resume <restore ID>         Preview safe execution resume
  pakka recover profiles                     Check this program against saved Sessions without stopping them
  pakka upgrade --to <release.json>           Preview a fixed-version upgrade
  pakka upgrade --preflight <release.json> --release-id <id>   Stage and check; keep the current release running
  pakka upgrade --to <release.json> --release-id <id> --confirm <Session ID> [--approve-profiles <digest>]
  pakka upgrade --rollback <release ID>       Restore the upgrade backup, held for review
  pakka --owner-file <private-file>          Choose the initial owner-link file
  pakka --connection <client.json> hello|snapshot|call --command <command.json>

Configuration: explicit flag > PAKKA_CONFIG > saved reference > PAKKA_HOME/config.json > built-in local.
PAKKA_HOME defaults to ~/.pakka; local Session data is under PAKKA_HOME/data.
Models and authentication use Pi's native directory (PI_CODING_AGENT_DIR or ~/.pi/agent).
No model or host JSON is required to open WebUI.
Local presets: default = read/write/edit + PowerShell (Windows) or Bash; read-only = read.
Local tools use your OS permissions, not a sandbox. Child commands do not inherit model credentials.
Instructions, skills and templates are local data; startup does not install packages or execute extensions.
--recover never clears writer locks, replaces missing storage or replays requests.
The WebUI manages Sessions and Conversations. Closing the browser does not stop work;
Ctrl+C stops this foreground host. --control-stdin accepts stop/EOF for automation.
`;
function record(value: unknown, keys: readonly string[]): Record<string, unknown> {
	if (
		!value ||
		typeof value !== "object" ||
		Array.isArray(value) ||
		Object.keys(value).some((key) => !keys.includes(key))
	)
		throw new Error("Invalid launcher record");
	return value as Record<string, unknown>;
}
async function exists(path: string): Promise<boolean> {
	try {
		await lstat(path);
		return true;
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
		throw error;
	}
}
async function json(path: string): Promise<unknown> {
	const stat = await lstat(path);
	if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 131072)
		throw new Error("Invalid launcher input file");
	const bytes = await readFile(path);
	if (bytes.byteLength > 131072) throw new Error("Launcher input too large");
	try {
		return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
	} catch {
		throw new Error("Invalid launcher JSON encoding or syntax");
	}
}
async function replaceJson(path: string, value: unknown): Promise<void> {
	const temporary = `${path}.${randomUUID()}.tmp`;
	await writeFile(temporary, JSON.stringify(value) + "\n", { flag: "wx", mode: 0o600, flush: true });
	await rename(temporary, path);
}
function parse(args: readonly string[]) {
	let config: Configuration | undefined;
	let ownerFile: string | undefined;
	let loginFile: string | undefined;
	let noOpen = false;
	let controlStdin = false;
	let recover = false;
	const seen = new Set<string>();
	for (let index = 0; index < args.length; index++) {
		const flag = args[index];
		if (seen.has(flag)) throw new LaunchError("PAKKA_ARGUMENTS", "重复参数；运行 pakka --help 查看用法。");
		seen.add(flag);
		if (flag === "--no-open") noOpen = true;
		else if (flag === "--recover") recover = true;
		else if (flag === "--control-stdin") controlStdin = true;
		else if (["--config", "--config-module", "--owner-file", "--login-file"].includes(flag)) {
			const value = args[++index];
			if (!value || value.startsWith("--") || /[\x00-\x1f\x7f]/.test(value))
				throw new LaunchError("PAKKA_ARGUMENTS", "缺少有效文件路径；运行 pakka --help 查看用法。");
			if (flag === "--owner-file") ownerFile = resolve(value);
			else if (flag === "--login-file") loginFile = resolve(value);
			else {
				if (config) throw new LaunchError("PAKKA_ARGUMENTS", "--config 与 --config-module 只能选择一个。");
				config = { kind: flag === "--config" ? "json" : "module", path: resolve(value) };
			}
		} else
			throw new LaunchError("PAKKA_ARGUMENTS", "未知参数；运行 pakka --help 查看 WebUI 和协议客户端用法。");
	}
	return { config, ownerFile, loginFile, noOpen, controlStdin, recover };
}
async function configuration(explicit: Configuration | undefined, home: string): Promise<Configuration> {
	if (explicit) return explicit;
	if (process.env.PAKKA_CONFIG) return { kind: "json", path: resolve(process.env.PAKKA_CONFIG) };
	return savedConfiguration(home);
}
async function savedConfiguration(home: string, required = false): Promise<Configuration> {
	const saved = join(home, "launch.json");
	if (await exists(saved)) {
		try {
			const value = record(await json(saved), ["version", "config"]);
			const config = record(value.config, ["kind", "path", "cwd"]);
			if (value.version !== 1) throw new Error("Invalid saved configuration version");
			if (config.kind === "local") {
				record(value.config, ["kind", "cwd"]);
				if (typeof config.cwd !== "string" || !isAbsolute(config.cwd) || /[\x00-\x1f\x7f]/.test(config.cwd))
					throw new Error("Invalid saved local workspace");
				return { kind: "local", cwd: config.cwd };
			}
			record(value.config, ["kind", "path"]);
			if (
				!["json", "module"].includes(String(config.kind)) ||
				typeof config.path !== "string" ||
				!isAbsolute(config.path)
			)
				throw new Error("Invalid saved configuration reference");
			return { kind: config.kind === "json" ? "json" : "module", path: config.path };
		} catch {
			throw new LaunchError(
				"PAKKA_CONFIG_REFERENCE_INVALID",
				"已保存的配置引用不可读；用 pakka --config <文件> 或 --config-module <文件> 显式指定，不会自动回退。",
			);
		}
	}
	if (required) throw Error("Missing original launch.json; restore the saved launch configuration");
	const path = join(home, "config.json");
	if (await exists(path)) return { kind: "json", path };
	return { kind: "local", cwd: process.cwd() };
}
export async function maintenanceProduct(home: string) {
	const config = await savedConfiguration(home, true);
	if (config.kind === "module")
		throw Error(
			"Trusted launch module cannot be executed for offline approval; use the original host integration.",
		);
	return load(config, home);
}
async function load(config: Configuration, home: string): Promise<PocketProductOptions> {
	try {
		if (config.kind === "local") {
			const { createLocalProduct } = await import("./product-runtime.ts");
			return await createLocalProduct({ cwd: config.cwd, dataDir: join(home, "data"), deferModels: true });
		}
		const { decodePocketProduct, loadPocketModule } = await import("./main.ts");
		const options =
			config.kind === "module"
				? await loadPocketModule(config.path)
				: decodePocketProduct(await json(config.path));
		const base = dirname(config.path);
		return {
			...options,
			runtime: {
				...options.runtime,
				cwd: resolve(base, options.runtime.cwd),
				dataDir: resolve(base, options.runtime.dataDir),
				...(options.runtime.reopenSessionFile
					? { reopenSessionFile: resolve(base, options.runtime.reopenSessionFile) }
					: {}),
				...(options.runtime.profiles
					? {
							profiles: options.runtime.profiles.map((profile) => ({
								...profile,
								...(profile.cwd ? { cwd: resolve(base, profile.cwd) } : {}),
							})),
						}
					: {}),
			},
		};
	} catch (error) {
		const code = (error as NodeJS.ErrnoException | null)?.code;
		if (code === "EACCES" || code === "EPERM")
			throw new LaunchError(
				"PAKKA_ACCESS_DENIED",
				"系统拒绝读取启动配置。请使用创建实例的账户，核对该配置与工作目录的读取权限。",
			);
		if (config.kind === "json" && code === "ENOENT")
			throw new LaunchError(
				"PAKKA_CONFIG_MISSING",
				"找不到宿主配置文件。请恢复原 JSON 文件，或使用 pakka --config <原配置文件> 指定它的新位置。",
			);
		throw new LaunchError(
			"PAKKA_CONFIG_INVALID",
			config.kind === "json"
				? "宿主 JSON 配置不可用。请核对 UTF-8 编码、JSON 格式和 runtime 必填字段，或恢复上次可用的配置。"
				: config.kind === "module"
					? "受信任的宿主模块加载失败。请核对模块路径、依赖安装和配置导出。"
					: "无法准备本机工作区。请核对原工作目录是否仍存在且可访问。",
		);
	}
}
async function readState(path: string, dataDir: string): Promise<StartupState | undefined> {
	if (!(await exists(path))) return undefined;
	try {
		const state = record(await json(path), ["version", "phase", "sessionId", "sessionFile", "port"]);
		if (
			state.version !== 1 ||
			!["opening", "ready"].includes(String(state.phase)) ||
			typeof state.sessionId !== "string" ||
			!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(state.sessionId) ||
			state.sessionFile !== join(dataDir, "sessions", state.sessionId, "main.sqlite") ||
			(state.port !== undefined &&
				(!Number.isSafeInteger(state.port) || (state.port as number) < 1 || (state.port as number) > 65535))
		)
			throw new Error("Invalid startup state");
		return {
			version: 1,
			phase: state.phase === "opening" ? "opening" : "ready",
			sessionId: state.sessionId,
			sessionFile: state.sessionFile,
			...(state.port !== undefined ? { port: state.port as number } : {}),
		};
	} catch {
		throw new LaunchError(
			"PAKKA_STATE_INVALID",
			"launcher-state.json 无法核对。保留文件和 Session 数据，按原 sessionFile 检查恢复；不会自动创建新 Session。",
		);
	}
}
function stopSignal(controlStdin: boolean) {
	let requested = false;
	let finish!: () => void;
	const wait = new Promise<void>((done) => {
		finish = done;
	});
	const stop = () => {
		if (requested) return;
		requested = true;
		finish();
	};
	let input = "";
	const data = (chunk: string) => {
		input += chunk;
		if (input.trim() === "stop" || input.length > 128) stop();
	};
	process.once("SIGINT", stop);
	process.once("SIGTERM", stop);
	if (controlStdin) {
		process.stdin.setEncoding("utf8");
		process.stdin.on("data", data);
		process.stdin.once("end", stop);
		process.stdin.resume();
	}
	return {
		wait,
		request: stop,
		get requested() {
			return requested;
		},
		dispose() {
			process.removeListener("SIGINT", stop);
			process.removeListener("SIGTERM", stop);
			if (controlStdin) {
				process.stdin.removeListener("data", data);
				process.stdin.removeListener("end", stop);
				process.stdin.pause();
			}
		},
	};
}
/** No shell interpolation or custom command execution; the URL is not printed. */
async function openBrowser(url: string): Promise<boolean> {
	const command =
		process.platform === "win32" ? "rundll32.exe" : process.platform === "darwin" ? "open" : "xdg-open";
	const args = process.platform === "win32" ? ["url.dll,FileProtocolHandler", url] : [url];
	return new Promise<boolean>((done) => {
		const child = spawn(command, args, { stdio: "ignore", windowsHide: true });
		const timer = setTimeout(() => {
			child.unref();
			done(true);
		}, 1000);
		child.once("error", () => {
			clearTimeout(timer);
			done(false);
		});
		child.once("exit", (code) => {
			clearTimeout(timer);
			done(code === 0);
		});
	});
}

async function assertProductMayOpen(home: string) {
	const roots = new Set([join(home, "data")]),
		pointer = join(home, "maintenance-target.json");
	if (await exists(pointer)) {
		const target = record(await json(pointer), ["version", "dataDir", "sessionId", "sessionFile"]);
		if (
			target.version !== 1 ||
			typeof target.dataDir !== "string" ||
			!isAbsolute(target.dataDir) ||
			typeof target.sessionId !== "string" ||
			target.sessionFile !== join(target.dataDir, "sessions", target.sessionId, "main.sqlite")
		)
			throw new LaunchError(
				"PAKKA_MAINTENANCE_TARGET_INVALID",
				"无法核对已保存的工作区维护定位；保留原记录，不执行宿主代码。",
			);
		roots.add(target.dataDir);
	}
	const gates = [...roots].flatMap((root) => [
		maintenanceGateFile(root),
		join(root, "pakka-product-maintenance.json"),
		join(root, "pakka-restored-hold.json"),
	]);
	if ((await Promise.all(gates.map(exists))).some(Boolean))
		throw new LaunchError(
			"PAKKA_MAINTENANCE_REQUIRED",
			"工作区处于维护或恢复待核对状态；不会载入宿主配置代码或启动任务。",
		);
}
/** Foreground product entry. Model/provider configuration stays with the host, not an onboarding wizard. */
export async function runLauncher(args: readonly string[]): Promise<number> {
	const selectionHome = resolve(process.env.PAKKA_HOME || join(homedir(), ".pakka"));
	if (args[0] === "host-management") {
		const { runHostManagement } = await import("./host-service.ts");
		return runHostManagement(args.slice(1), selectionHome);
	}
	if (
		!process.env.PAKKA_RELEASE_ID &&
		args[0] !== "upgrade" &&
		(await exists(join(selectionHome, "active-release.json")))
	) {
		try {
			const { delegateActiveRelease } = await import("./active-release.ts");
			const code = await delegateActiveRelease(selectionHome, args);
			if (code !== undefined) return code;
		} catch {
			process.stderr.write(
				"PAKKA_RELEASE_SELECTION: Selected release cannot be verified; use the original upgrade/rollback operation\n",
			);
			return 1;
		}
	}
	if (args[0] === "mod") {
		const { runModCli } = await import("./mod-cli.ts");
		return runModCli(args.slice(1), async (path) => {
			const options = await load({ kind: "json", path: resolve(path) }, selectionHome);
			if (options.runtime.reopenSessionFile) return options;
			const state = await readState(
				join(options.runtime.dataDir, "launcher-state.json"),
				options.runtime.dataDir,
			);
			if (state?.phase !== "ready") throw Error("Original Session not confirmed");
			return { ...options, runtime: { ...options.runtime, reopenSessionFile: state.sessionFile } };
		});
	}
	if (args[0] === "pair") {
		const { pairCli } = await import("./pair-cli.ts");
		return pairCli(args.slice(1), selectionHome);
	}
	if (["recover", "backup", "restore", "upgrade"].includes(args[0] ?? "")) {
		const { runMaintenance } = await import("./maintenance.ts");
		return runMaintenance(args);
	}
	if (args.length === 1 && ["--help", "-h"].includes(args[0])) {
		process.stdout.write(usage);
		return 0;
	}
	let app: Awaited<ReturnType<typeof startPocket>> | undefined;
	let stop: ReturnType<typeof stopSignal> | undefined;
	let launchReady = false;
	let stage: LaunchStage = "prepare";
	let target: Parameters<typeof diagnoseLaunch>[2];
	let ownedModels: PocketProductOptions["modelConfiguration"];
	let enrolledAuthority: import("@pakka/server/pocket").HostLoginAuthority | undefined;
	try {
		const flags = parse(args);
		// Pre-warm the Windows ACL helper concurrently while bootstrap imports and storage load.
		warmPrivateFiles();
		const home = resolve(process.env.PAKKA_HOME || join(homedir(), ".pakka"));
		const [{ startPocket }] = await Promise.all([import("./bootstrap.ts"), assertProductMayOpen(home)]);
		const config = await configuration(flags.config, home);
		const options = await load(config, home);
		if (config.kind === "local") ownedModels = options.modelConfiguration;
		const dataDir = options.runtime.dataDir;
		if (
			(
				await Promise.all([
					exists(maintenanceGateFile(dataDir)),
					exists(join(dataDir, "pakka-product-maintenance.json")),
					exists(join(dataDir, "pakka-restored-hold.json")),
				])
			).some(Boolean)
		)
			throw new LaunchError(
				"PAKKA_MAINTENANCE_REQUIRED",
				"工作区处于维护或恢复待核对状态；使用对应维护操作核对，不会启动任务。",
			);
		const stateFile = join(dataDir, "launcher-state.json");
		let state = await readState(stateFile, dataDir);
		if (flags.recover && !state && !options.runtime.reopenSessionFile)
			throw new LaunchError(
				"PAKKA_RECOVERY_IDENTITY_REQUIRED",
				"没有可核对的原 Session 定位记录。保留原数据并明确指定原 reopenSessionFile；--recover 不创建或猜测 Session。",
			);
		if (
			state?.phase === "opening" &&
			!flags.recover &&
			options.runtime.reopenSessionFile !== state.sessionFile
		)
			throw new LaunchError(
				"PAKKA_STARTUP_UNCONFIRMED",
				"上次启动尚未确认。保留 launcher-state.json 和 Session 数据；核对原存储后运行 pakka --recover，或显式设置同一 reopenSessionFile；不会清锁、另建 Session 或重发工作。",
			);
		if (
			state &&
			((options.runtime.reopenSessionFile && options.runtime.reopenSessionFile !== state.sessionFile) ||
				(options.runtime.reservedSessionId && options.runtime.reservedSessionId !== state.sessionId))
		)
			throw new LaunchError(
				"PAKKA_STATE_CONFLICT",
				"配置与已保存 Session 不一致。使用原配置或明确分开的数据目录；不会替换原 Session。",
			);
		const ownerFile = flags.ownerFile ?? join(dataDir, "owner-link.txt");
		const reopening = state !== undefined || options.runtime.reopenSessionFile !== undefined;
		if (
			!state &&
			!options.runtime.reopenSessionFile &&
			(await exists(join(dataDir, "sessions"))) &&
			(await readdir(join(dataDir, "sessions"))).length
		)
			throw new LaunchError(
				"PAKKA_STATE_MISSING",
				"数据目录已有 Session，但缺少启动定位记录。请在宿主配置中显式指定原 reopenSessionFile；不会自动创建新 Session。",
			);
		if (!reopening && (await exists(ownerFile)))
			throw new LaunchError(
				"PAKKA_OWNER_FILE_EXISTS",
				"私密 owner 文件已存在；不会覆盖。请核对原数据或使用 --owner-file 明确指定新文件。",
			);
		const sessionId =
			state?.sessionId ??
			(options.runtime.reopenSessionFile
				? basename(dirname(options.runtime.reopenSessionFile))
				: (options.runtime.reservedSessionId ?? randomUUID()));
		const sessionFile = join(dataDir, "sessions", sessionId, "main.sqlite");
		if (
			!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(sessionId) ||
			(options.runtime.reopenSessionFile && options.runtime.reopenSessionFile !== sessionFile)
		)
			throw new LaunchError(
				"PAKKA_CONFIG_INVALID",
				"reopenSessionFile 必须明确指向该 dataDir 内的原 main.sqlite；不会替换或猜测路径。",
			);
		if (flags.recover && options.modpack && (await exists(join(dirname(sessionFile), "pakka-writer.json"))))
			throw new LaunchError(
				"PAKKA_WRITER_UNCONFIRMED",
				"--recover 保留原占用。先用 pakka mod inspect 检查受管身份与批准。",
			);
		if (flags.loginFile) {
			if (!reopening)
				throw new LaunchError("PAKKA_RECOVERY_FILE_INVALID", "恢复凭据只能用于重新打开原 Session。");
			try {
				await readRecoveryCredential(flags.loginFile, sessionId);
			} catch {
				throw new LaunchError(
					"PAKKA_RECOVERY_FILE_INVALID",
					"无法核对原 Session 的私密恢复凭据；不会使用其他身份。",
				);
			}
		}
		stage = "reserve";
		stop = stopSignal(flags.controlStdin);
		await mkdir(dataDir, { recursive: true, mode: 0o700 });
		if (!state) {
			state = { version: 1, phase: "opening", sessionId, sessionFile };
			// Reserve before any runtime side effect. A crash/race never silently allocates a replacement Session.
			await writeFile(stateFile, JSON.stringify(state) + "\n", { flag: "wx", mode: 0o600, flush: true });
		}
		let enrolled: PocketProductOptions["hostManagement"];
		if (await exists(join(home, "host-management"))) {
			const { readHostEnrollment, hostDirectory } = await import("./host-enrollment.ts");
			const { HostLoginAuthority } = await import("@pakka/server/pocket");
			const record = await readHostEnrollment(home);
			if (record.target.sessionId !== sessionId || record.target.sessionFile !== sessionFile)
				throw new Error("Host enrollment identity mismatch");
			enrolledAuthority = new HostLoginAuthority(
				join(hostDirectory(record.home), "authority.sqlite"),
				sessionId,
			);
			enrolled = {
				authority: enrolledAuthority,
				targetId: sessionId,
				endpoint: record.endpoint,
				certificateSha256: record.certificateSha256,
				certificatePem: await readFile(join(hostDirectory(record.home), "tls-cert.pem"), "utf8"),
			};
		}
		stage = "open";
		target = { sessionId, sessionFile, dataDir, reopening };
		app = await startPocket({
			...options,
			retainWriters: flags.recover || options.retainWriters,
			...(enrolled ? { hostManagement: enrolled } : {}),
			pairOwnerFile: ownerFile,
			onLocalStop: () => stop?.request(),
			isLocalReady: () => launchReady,
			runningRelease: await observeRunningRelease(home),
			runtime: {
				...options.runtime,
				reservedSessionId: state.sessionId,
				...(reopening ? { reopenSessionFile: state.sessionFile } : {}),
			},
			...(state.port && !options.transport?.port && !options.transport?.publicOrigin
				? { transport: { ...options.transport, port: state.port } }
				: {}),
		});
		stage = "publish";
		const loginLink = flags.loginFile
			? await prepareRecoveryLink(app.runtime, app.http.origin, flags.loginFile)
			: undefined;
		if (app.initialOwner)
			await writeNewPrivateText(ownerFile, `${app.http.origin}/#session=${app.initialOwner.token}\n`);
		const ready = {
			origin: app.http.origin,
			serverId: app.http.serverId,
			sessionFile: app.runtime.view().sessionFile,
			...(loginLink ? { loginFile: loginLink.file } : {}),
			...(process.env.PAKKA_RELEASE_ID ? { releaseId: process.env.PAKKA_RELEASE_ID } : {}),
		};
		const origin = new URL(app.http.origin);
		await Promise.all([
			replaceJson(stateFile, {
				...state,
				phase: "ready",
				sessionFile: ready.sessionFile,
				...(!options.transport?.publicOrigin
					? { port: Number(origin.port || (origin.protocol === "https:" ? 443 : 80)) }
					: {}),
			}),
			mkdir(home, { recursive: true, mode: 0o700 }).then(() =>
				Promise.all([
					replaceJson(join(home, "launch.json"), { version: 1, config }),
					saveMaintenanceTarget(home, {
						version: 1,
						dataDir,
						sessionId: state.sessionId,
						sessionFile: ready.sessionFile,
					}),
				]),
			),
		]);
		launchReady = true;
		stage = "ready";
		if (flags.controlStdin) process.stdout.write(JSON.stringify(ready) + "\n");
		else process.stdout.write(`Pakka WebUI\n  ${ready.origin}\n  Session: ${ready.sessionFile}\n`);
		process.stderr.write(
			`WebUI 已启动。关闭网页不会停止任务；Ctrl+C 正常停止宿主。${loginLink ? `\n恢复登录链接已写入私密文件：${loginLink.file}` : app.initialOwner ? `\n首次 owner 登录链接已写入私密文件：${ownerFile}` : "\n使用已登录的浏览器；本次不会重新签发 owner 凭据。"}\n`,
		);
		let warmupTimer: ReturnType<typeof setTimeout> | undefined;
		if (ownedModels?.startWarmup && !stop.requested) {
			const models = ownedModels;
			// Delay background Pi model catalog warmup past the initial GUI handshake window
			// so parsing @earendil-works/pi-coding-agent does not contend with first-paint RPCs.
			warmupTimer = setTimeout(() => {
				warmupTimer = undefined;
				if (!stop?.requested) models.startWarmup?.();
			}, 1500);
			warmupTimer.unref();
		}
		if (!flags.noOpen && !stop.requested) {
			const url =
				loginLink?.url ??
				(app.initialOwner ? `${ready.origin}/#session=${app.initialOwner.token}` : ready.origin);
			if (!(await openBrowser(url)))
				process.stderr.write(
					"无法自动打开浏览器；请手动打开上述地址（首次登录使用私密 owner 文件），或使用 --no-open。\n",
				);
		}
		await stop.wait;
		stage = "close";
		if (warmupTimer) {
			clearTimeout(warmupTimer);
			warmupTimer = undefined;
		}
		await app.close();
		app = undefined;
		await ownedModels?.close();
		ownedModels = undefined;
		return 0;
	} catch (error) {
		try {
			await app?.close();
		} catch {
			/* Keep state and unknown ownership for explicit recovery. */
		}
		try {
			await ownedModels?.close();
		} catch {
			/* The invocation still exits as unconfirmed below. */
		}
		const failure = await diagnoseLaunch(error, stage, target);
		process.stderr.write(`${failure.code}: ${failure.message}\n`);
		return 1;
	} finally {
		stop?.dispose();
		enrolledAuthority?.close();
	}
}
