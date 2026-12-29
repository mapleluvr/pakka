import { randomUUID } from "node:crypto";
import { mkdir, open, rename } from "node:fs/promises";
import { basename, dirname, join } from "node:path";

export type MaintenanceTarget = { version: 1; dataDir: string; sessionId: string; sessionFile: string };

export function maintenanceGateFile(dataDir: string) {
	return join(dirname(dataDir), basename(dataDir) + ".pakka-maintenance.json");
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

export async function saveMaintenanceTarget(home: string, target: MaintenanceTarget) {
	const path = join(home, "maintenance-target.json"),
		temp = path + "." + randomUUID() + ".tmp";
	await mkdir(home, { recursive: true, mode: 0o700 });
	await writeMetadata(temp, target);
	await rename(temp, path);
}
