import test from "node:test";
import assert from "node:assert/strict";
import { dirname, join } from "node:path";
import { randomUUID } from "node:crypto";
import { runtimeFixture } from "../../../packages/agent/test/runtime-fixture.ts";
import { createRuntime, openStorageMaintenance } from "@pakka/agent";
import { createPocketPeople, recoverPocketOwner } from "../src/pocket-people.ts";
import { HostLoginAuthority } from "../src/host-login-authority.ts";

for (const interrupt of ["none", "before-business", "after-business"] as const) {
 test(`offline recovery shares authority and fails closed: ${interrupt}`, async () => {
  const m = await runtimeFixture();
  const view = m.runtime.view();
  const ledger = new HostLoginAuthority(join(m.f.root, "authority.sqlite"), view.sessionId, {enroll:true});
  let maintenance: Awaited<ReturnType<typeof openStorageMaintenance>> | undefined;
  let reopened: Awaited<ReturnType<typeof createRuntime>> | undefined;
  try {
   const people = await createPocketPeople({runtime:m.runtime,namespace:"pocket.people",loginAuthority:ledger});
   const owner = await people.initializeOwner("Owner");
   const actor = await people.authenticate(owner.token);
   const lease = people.lease(actor,"invite");
   const grant = ledger.issue(lease.id,owner.person.id);
   await m.runtime.store({namespace:"pocket.bootstrap",maxBytes:65536}).compareAndSet(0,{schema:2,phase:"ready",ownerId:owner.person.id},()=>{});
   lease.close(); await m.runtime.close();
   const recoveryId = randomUUID(), token = "a".repeat(43);
   maintenance = await openStorageMaintenance({storageDir:dirname(view.sessionFile),expectedSessionId:view.sessionId,stores:[{namespace:"pocket.bootstrap",maxBytes:65536},{namespace:"pocket.people",maxBytes:262144},{namespace:"pocket.recovery."+recoveryId,maxBytes:4096}]});
   const real = maintenance;
   const observed = {...real, async commit(...args: Parameters<typeof real.commit>) {
    assert.throws(()=>ledger.accept(grant,randomUUID(),"start"),/denied/);
    if(interrupt === "before-business") throw Error("interrupted");
    const result = await real.commit(...args);
    if(interrupt === "after-business") throw Error("interrupted");
    return result;
   }};
   if(interrupt === "none") {
    const receipt = await recoverPocketOwner(observed,{recoveryId,token,loginAuthority:ledger});
    assert.deepEqual(await recoverPocketOwner(real,{recoveryId,token,now:Date.now()+1000,loginAuthority:ledger}),receipt);
   } else await assert.rejects(recoverPocketOwner(observed,{recoveryId,token,loginAuthority:ledger}),/interrupted/);
   assert.throws(()=>ledger.accept(grant,randomUUID(),"start"),/denied/);
   if(interrupt === "after-business") await recoverPocketOwner(real,{recoveryId,token,loginAuthority:ledger});
   await real.close(); maintenance=undefined;
   reopened=await createRuntime({...m.config,reopenSessionFile:view.sessionFile});
   const restored=await createPocketPeople({runtime:reopened,namespace:"pocket.people",loginAuthority:ledger});
   await assert.rejects(restored.authenticate(owner.token));
   if(interrupt === "none") {
    const recovered=await restored.authenticate(token);
    const recoveredLease=restored.lease(recovered,"invite");
    ledger.issue(recoveredLease.id,owner.person.id);
    await restored.logout(recovered);
    recoveredLease.close();
    await reopened.close(); reopened=undefined;
    maintenance=await openStorageMaintenance({storageDir:dirname(view.sessionFile),expectedSessionId:view.sessionId,stores:[{namespace:"pocket.bootstrap",maxBytes:65536},{namespace:"pocket.people",maxBytes:262144},{namespace:"pocket.recovery."+recoveryId,maxBytes:4096}]});
    const replay=await recoverPocketOwner(maintenance,{recoveryId,token,now:Date.now()+700000,loginAuthority:ledger});
    assert.equal(replay.expiresAt-replay.issuedAt,600000);
    await maintenance.close();maintenance=undefined;
    reopened=await createRuntime({...m.config,reopenSessionFile:view.sessionFile});
    const afterReplay=await createPocketPeople({runtime:reopened,namespace:"pocket.people",loginAuthority:ledger});
    await assert.rejects(afterReplay.authenticate(token));
   } else await assert.rejects(restored.authenticate(token));
   assert.equal(reopened.view().sessionId,view.sessionId);
   assert.equal(m.f.requests.length,0);
  } finally {await maintenance?.close(); await reopened?.close(); ledger.close(); await m.close();}
 });
}
