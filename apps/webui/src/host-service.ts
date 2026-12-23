import { createServer } from "node:https";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { HostLoginAuthority, createHostManagementHandler } from "@pakka/server/pocket";
import {
	readHostEnrollment,
	hostDirectory,
	enrollHost,
	type HostEnrollmentInput,
} from "./host-enrollment.ts";
import { HostExecutor } from "./host-executor.ts";
import { verifyPrivatePath } from "./private-files.ts";

/** Independent OS host. Closing this listener never kills an accepted maintenance subprocess. */
export async function startHostService(home: string, options?: { environment: NodeJS.ProcessEnv }) {
	const record = await readHostEnrollment(home),
		dir = hostDirectory(record.home);
	await verifyPrivatePath(join(dir, "tls-key.pem"));
	const authority = new HostLoginAuthority(join(dir, "authority.sqlite"), record.target.sessionId);
	const executor = new HostExecutor(record, options?.environment);
	const handlerOptions = {
		authority,
		targetId: record.target.sessionId,
		releases: record.releases.map((r) => r.id),
		execute: (action: import("@pakka/server/pocket").HostManagementAction, id: string) =>
			executor.execute(action, id),
		status: () => executor.status(),
		reconcile: (intent: string, id: string) => executor.reconcile(intent, id),
	};
	const server = createServer(
		{
			cert: await readFile(join(dir, "tls-cert.pem")),
			key: await readFile(join(dir, "tls-key.pem")),
			minVersion: "TLSv1.2",
		},
		createHostManagementHandler(handlerOptions),
	);
	server.requestTimeout = 15000;
	server.headersTimeout = 10000;
	try {
		await new Promise<void>((resolve, reject) => {
			server.once("error", reject);
			server.listen(Number(new URL(record.endpoint).port), record.listenHost, () => {
				server.off("error", reject);
				resolve();
			});
		});
	} catch (e) {
		authority.close();
		throw e;
	}
	return {
		record,
		async close() {
			server.closeAllConnections();
			await new Promise<void>((resolve, reject) => server.close((e) => (e ? reject(e) : resolve())));
			authority.close();
		},
	};
}
export async function runHostManagement(args: readonly string[], home: string): Promise<number> {
	try {
		if (args.length === 4 && args[0] === "enroll" && args[2] === "--confirm") {
			const input = JSON.parse(await readFile(args[1]!, "utf8")) as HostEnrollmentInput;
			const record = await enrollHost(home, input, args[3]!);
			process.stdout.write(
				`${JSON.stringify({ targetId: record.target.sessionId, endpoint: record.endpoint, certificateSha256: record.certificateSha256 })}\n`,
			);
			return 0;
		}
		if (args.length !== 1 || args[0] !== "serve")
			throw Error(
				"Usage: pakka host-management enroll <local-config.json> --confirm <Session>; pakka host-management serve",
			);
		const host = await startHostService(home);
		process.stdout.write(
			`${JSON.stringify({ kind: "pakka.host.ready", targetId: host.record.target.sessionId, endpoint: host.record.endpoint })}\n`,
		);
		await new Promise<void>((resolve) => {
			const stop = () => {
				process.off("SIGINT", stop);
				process.off("SIGTERM", stop);
				resolve();
			};
			process.once("SIGINT", stop);
			process.once("SIGTERM", stop);
		});
		await host.close();
		return 0;
	} catch {
		process.stderr.write(
			"PAKKA_HOST_MANAGEMENT_REFUSED: verify local enrollment, TLS files and original Session; existing operations are not replayed\n",
		);
		return 1;
	}
}
