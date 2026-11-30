import assert from "node:assert/strict";
import {test} from "node:test";
import {createRuntime,type RuntimeOptions} from "../src/index.ts";
import {runtimeFixture} from "./runtime-fixture.ts";

test("trusted Conversation setup restores before exposure, rotates with identity, and disposes before close",async()=>{
 const mounted:string[]=[],disposed:string[]=[];
 const setup:RuntimeOptions["setupConversation"]=async({runtime,target,host})=>{
  assert.equal(runtime.view().sessionId,target.sessionId);
  assert.equal(host.view().conversationId,target.conversationId);
  const records=runtime.records({namespace:"setup-test"});await records.get(target.conversationId,()=>{});
  const identity=target.conversationId+":"+target.incarnation;
  mounted.push(identity);
  return async()=>{disposed.push(identity);};
 };
 const m=await runtimeFixture({setupConversation:setup,profiles:[{id:"alternate",model:"alternate-model"}]});
 let runtime=m.runtime;
 try{
  assert.equal(mounted.length,1);
  const catalog=runtime.catalog({namespace:"setup-catalog",maxPending:4});
  const ref=(await catalog.enroll([{key:"one",profile:"default",data:{phase:"active"}}],()=>{}))[0].ref;
  assert.equal(mounted.length,2);
  await Promise.all([runtime.conversation(ref),runtime.conversation(ref)]);
  assert.equal(mounted.length,2);
  await catalog.configure(ref,"alternate",()=>{});
  assert.equal(mounted.length,3);assert.equal(disposed.length,1);
  const path=runtime.view().sessionFile;
  await runtime.close();assert.equal(disposed.length,3);
  runtime=await createRuntime({...m.config,reopenSessionFile:path});
  assert.equal(mounted.length,5);assert.equal(m.f.requests.length,0);
 }finally{await runtime.close();await m.f.close();}
 assert.equal(disposed.length,5);
});

test("failed Conversation setup refuses startup and releases the original writer",async()=>{
 const m=await runtimeFixture();const path=m.runtime.view().sessionFile;await m.runtime.close();
 try{
  await assert.rejects(createRuntime({...m.config,reopenSessionFile:path,setupConversation:async()=>{throw Error("setup refused");}}),/setup refused/);
  const reopened=await createRuntime({...m.config,reopenSessionFile:path});
  assert.equal(reopened.view().sessionFile,path);await reopened.close();assert.equal(m.f.requests.length,0);
 }finally{await m.f.close();}
});
