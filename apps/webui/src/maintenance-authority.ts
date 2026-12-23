import { lstat } from "node:fs/promises";
import { join, resolve } from "node:path";
import { HostLoginAuthority } from "@pakka/server/pocket";
import { assertPlainPath, readPrivateJson } from "./private-files.ts";
import type { MaintenanceTarget } from "./maintenance-gate.ts";

/** Offline OS authority access does not validate executable/release bytes or read a
 * possibly damaged business database. The enrolled identity remains mandatory. */
export async function openMaintenanceAuthority(home: string, target: MaintenanceTarget) {
 home = resolve(home);
 const directory = join(home, "host-management");
 try { await lstat(directory); }
 catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined; throw error; }
 await assertPlainPath(directory);
 const record = await readPrivateJson(join(directory,"enrollment.json")) as {
  schema: number; home: string; target: MaintenanceTarget;
 };
 if (record.schema !== 1 || record.home !== home || record.target?.sessionId !== target.sessionId ||
     record.target.dataDir !== target.dataDir || record.target.sessionFile !== target.sessionFile)
  throw Error("Enrolled maintenance identity mismatch");
 const file = join(directory,"authority.sqlite");
 await assertPlainPath(file);
 return new HostLoginAuthority(file,target.sessionId);
}
