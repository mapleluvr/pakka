import { spawn } from "node:child_process";
import { request } from "node:http";
import { lstat } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import type { HostManagementAction } from "@pakka/server/pocket";
import { readActiveRelease } from "./active-release.ts";
import { runEnrolledUpgrade, upgradeStatus } from "./maintenance-release.ts";
import { hostDirectory, readHostEnrollment, type HostEnrollment } from "./host-enrollment.ts";
import { readPrivateJson, writePrivateJson, privateDirectory } from "./private-files.ts";

type Status = {
	kind: string;
	sessionId: string;
	pid: number;
	bootId: string;
	origin: string;
	runningRelease?: unknown;
};
export class HostExecutor {
	private readonly enrollment: HostEnrollment;
	private readonly hostEnvironment: NodeJS.ProcessEnv;

	constructor(enrollment: HostEnrollment, hostEnvironment: NodeJS.ProcessEnv = process.env) {
		this.enrollment = enrollment;
		this.hostEnvironment = hostEnvironment;
	}

	private async control(path: string, method = "GET"): Promise<Status> {
		const { target } = this.enrollment;
		const control = (await readPrivateJson(join(target.dataDir, "pair-control", "active.json"))) as {
			port: number;
			secret: string;
		};
		if (
			!Number.isInteger(control.port) ||
			control.port < 1 ||
			control.port > 65535 ||
			!/^[A-Za-z0-9_-]{43}$/.test(control.secret)
		)
			throw Error("Invalid local control");
		return new Promise((resolve, reject) => {
			const req = request(
				{
					host: "127.0.0.1",
					port: control.port,
					path,
					method,
					headers: { "X-Pakka-Pair-Control": control.secret, "Content-Length": 0 },
					signal: AbortSignal.timeout(10000),
				},
				(res) => {
					let bytes = "";
					res.setEncoding("utf8");
					res.on("data", (chunk) => {
						bytes += chunk;
						if (bytes.length > 32768) res.destroy(Error("Control response too large"));
					});
					res.on("error", reject);
					res.on("end", () => {
						try {
							if (res.statusCode !== 200) throw Error("Local control unavailable");
							resolve(JSON.parse(bytes));
						} catch (e) {
							reject(e);
						}
					});
				},
			);
			req.on("error", reject);
			req.end();
		});
	}
	async observe(): Promise<{ state: "running"; runtime: Status } | { state: "stopped" }> {
		try {
			await lstat(join(this.enrollment.target.dataDir, "pair-control", "active.json"));
		} catch (e) {
			if ((e as NodeJS.ErrnoException).code === "ENOENT") return { state: "stopped" };
			throw e;
		}
		const runtime = await this.control("/pakka-webui/local-status");
		if (
			runtime.kind !== "pakka.local.status" ||
			runtime.sessionId !== this.enrollment.target.sessionId ||
			!Number.isSafeInteger(runtime.pid)
		)
			throw Error("Original Runtime identity mismatch");
		return { state: "running", runtime };
	}
	async status() {
		return {
			...(await this.observe()),
			targetId: this.enrollment.target.sessionId,
			releases: this.enrollment.releases.map(({ id, version }) => ({ id, version })),
			selectedRelease: await readActiveRelease(this.enrollment.home),
		};
	}
	private environment() {
		const env: NodeJS.ProcessEnv = {};
		for (const key of [
			"PATH",
			"PATHEXT",
			"SystemRoot",
			"WINDIR",
			"COMSPEC",
			"TEMP",
			"TMP",
			"USERPROFILE",
			"HOME",
			"PI_CODING_AGENT_DIR",
			"PI_OFFLINE",
			"DO_NOT_TRACK",
			"NPM_CONFIG_CACHE",
			"PAKKA_UPGRADE_OFFLINE",
		]) {
			if (this.hostEnvironment[key]) env[key] = this.hostEnvironment[key];
		}
		env.PAKKA_HOME = this.enrollment.home;
		return env;
	}
	private receipt(id: string) {
		if (!/^[A-Za-z0-9_-]{1,160}$/.test(id)) throw Error("Invalid operation identity");
		return join(hostDirectory(this.enrollment.home), "operations", id + ".json");
	}
	async execute(action: HostManagementAction, id: string): Promise<void | "not-activated"> {
		const current = await readHostEnrollment(this.enrollment.home);
		if (JSON.stringify(current) !== JSON.stringify(this.enrollment)) throw Error("Host enrollment changed");
		const before = await this.observe();
		const release =
			action.op === "update" ? current.releases.find((r) => r.id === action.releaseId) : undefined;
		if (action.op === "update" && !release) throw Error("Unapproved release");
		const intent = JSON.stringify(action),
			file = this.receipt(id);
		await privateDirectory(join(hostDirectory(current.home), "operations"));
		await writePrivateJson(file, {
			id,
			intent,
			sessionId: current.target.sessionId,
			phase: "prepared",
			before,
			...(release && { priorPhase: (await upgradeStatus(current.home, current.target, release.id)).phase }),
		});
		const refusal = async () => {
			// Publish only the fact. The local CLI output may include grants and paths.
			await writePrivateJson(this.receipt(id + "-completed"), {
				id,
				intent,
				sessionId: current.target.sessionId,
				phase: "not-activated",
			});
			return "not-activated" as const;
		};
		if (release && before.state === "running") {
			const result = await runEnrolledUpgrade(
				current.cli,
				current.home,
				this.environment(),
				current.target,
				release,
				true,
			);
			if (result === "not-activated") return refusal();
			const now = await this.observe();
			if (
				now.state !== "running" ||
				now.runtime.pid !== before.runtime.pid ||
				now.runtime.bootId !== before.runtime.bootId ||
				JSON.stringify(await readHostEnrollment(current.home)) !== JSON.stringify(current)
			)
				throw Error("Original host changed during upgrade preflight");
		}
		if (action.op === "stop" || action.op === "update") {
			if (before.state === "running") {
				const stopped = await this.control("/pakka-webui/local-stop", "POST");
				if (stopped.pid !== before.runtime.pid || stopped.bootId !== before.runtime.bootId)
					throw Error("Stop identity changed");
				for (let attempt = 0; attempt < 600; attempt++) {
					try {
						process.kill(before.runtime.pid, 0);
					} catch (e) {
						if ((e as NodeJS.ErrnoException).code === "ESRCH") break;
						throw e;
					}
					if (attempt === 599) throw Error("Stop outcome unknown");
					await delay(100);
				}
			}
		}
		if (action.op === "start" && before.state !== "running") {
			const child = spawn(process.execPath, [current.cli, "--no-open"], {
				cwd: current.home,
				env: this.environment(),
				windowsHide: true,
				detached: true,
				stdio: "ignore",
			});
			const exit = new Promise<number | null>((resolve, reject) => {
				child.once("error", reject);
				child.once("exit", resolve);
			});
			void exit.catch(() => {});
			const spawned = await new Promise<number>((resolve, reject) => {
				child.once("spawn", () => resolve(child.pid!));
				child.once("error", reject);
			});
			await writePrivateJson(this.receipt(id + "-spawn"), {
				id,
				intent,
				pid: spawned,
				sessionId: current.target.sessionId,
			});
			for (let attempt = 0; attempt < 900; attempt++) {
				if (child.exitCode !== null) throw Error("Start failed");
				try {
					const status = await this.observe();
					if (status.state === "running") {
						// A selected-release launcher may delegate to its verified child. Session remains bound.
						await writePrivateJson(this.receipt(id + "-completed"), {
							id,
							intent,
							sessionId: current.target.sessionId,
							phase: "completed",
							runtime: status.runtime,
						});
						return;
					}
				} catch {
					/* Startup may be opening; final observation required. */
				}
				if (attempt === 899) throw Error("Start outcome unknown");
				await delay(100);
			}
		}
		if (release) {
			const result = await runEnrolledUpgrade(
				current.cli,
				current.home,
				this.environment(),
				current.target,
				release,
				false,
			);
			if (result === "not-activated") return refusal();
		}
		await writePrivateJson(this.receipt(id + "-completed"), {
			id,
			intent,
			sessionId: current.target.sessionId,
			phase: "completed",
		});
	}
	async reconcile(
		intent: string,
		id: string,
	): Promise<"completed" | "not-activated" | "failed-held" | undefined> {
		try {
			const receipt = (await readPrivateJson(this.receipt(id + "-completed"))) as Record<string, unknown>;
			if (
				receipt.id !== id ||
				receipt.intent !== intent ||
				receipt.sessionId !== this.enrollment.target.sessionId ||
				(receipt.phase !== "completed" &&
					!(receipt.phase === "not-activated" && JSON.parse(intent).op === "update"))
			)
				throw Error("Executor receipt mismatch");
			return receipt.phase;
		} catch (e) {
			if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
		}
		let prepared: Record<string, unknown>;
		try {
			prepared = (await readPrivateJson(this.receipt(id))) as Record<string, unknown>;
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
			throw error;
		}
		if (
			prepared.id !== id ||
			prepared.intent !== intent ||
			prepared.sessionId !== this.enrollment.target.sessionId
		)
			throw Error("Executor preparation mismatch");
		const action = JSON.parse(intent) as HostManagementAction;
		if (action.op === "stop") {
			const before = prepared.before as Awaited<ReturnType<HostExecutor["observe"]>>;
			if (before.state === "stopped") return "completed";
			try {
				process.kill(before.runtime.pid, 0);
			} catch (error) {
				if ((error as NodeJS.ErrnoException).code === "ESRCH" && (await this.observe()).state === "stopped")
					return "completed";
			}
		}
		if (action.op === "start") {
			try {
				const spawned = (await readPrivateJson(this.receipt(`${id}-spawn`))) as Record<string, unknown>;
				const status = await this.observe();
				if (
					spawned.id === id &&
					spawned.intent === intent &&
					spawned.sessionId === this.enrollment.target.sessionId &&
					status.state === "running" &&
					status.runtime.pid === spawned.pid
				)
					return "completed";
			} catch (error) {
				if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
			}
		}
		if (action.op === "update") {
			const phase = (await upgradeStatus(this.enrollment.home, this.enrollment.target, action.releaseId))
				.phase;
			if (phase === prepared.priorPhase) return undefined;
			if (phase === "activated") return "completed";
			if (phase === "failed-held" || phase === "rolled-back") return "failed-held";
		}
		return undefined;
	}
}
