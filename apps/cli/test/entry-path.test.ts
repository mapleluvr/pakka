/// <reference types="node" />
import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,readFile,writeFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join,resolve} from "node:path";
import {pathToFileURL} from "node:url";
import {spawnSync} from "node:child_process";
test("CLI direct-entry check normalizes both module and invocation on Windows short paths",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"pakka-cli-entry-"));
 try{
  const source=await readFile(resolve("apps/cli/src/main.ts"),"utf8");
  const importStart=source.indexOf('await import("@pakka/webui/launcher")');assert.ok(importStart>0);
  // Only substitute the launcher dependency to isolate direct-entry detection from Runtime bootstrap.
  const stub=join(dir,"launcher.mjs");await writeFile(stub,'export async function runLauncher(){process.stdout.write("LAUNCH_INVOKED");return 0;}');
  const entry=join(dir,"entry.ts");await writeFile(entry,source.replace('"@pakka/webui/launcher"',JSON.stringify(pathToFileURL(stub).href)));
  const result=spawnSync(process.execPath,[entry,"--help"],{encoding:"utf8"});
  assert.equal(result.status,0,result.stderr);assert.equal(result.stdout,"LAUNCH_INVOKED");
 }finally{await rm(dir,{recursive:true,force:true});}
});
