import assert from "node:assert/strict";
import { test } from "node:test";
import { createModels, createProvider } from "@earendil-works/pi-ai";
import * as oac from "@earendil-works/pi-ai/api/openai-completions";
import { fixture, seed, deferred } from "./fixture.ts";
import { join } from "node:path";
import { createCompresserSession } from "../src/index.ts";
import { binding, target } from "./strategy-fixture.ts";

function configured(endpoint: string, resolve: () => Promise<{auth:{apiKey:string}}> = async()=>({auth:{apiKey:"LOCAL-CONFIGURED"}})) {
 const source=createModels();
 source.setProvider(createProvider({id:"configured",name:"Configured",baseUrl:endpoint,auth:{apiKey:{name:"Local",resolve}},api:{"openai-completions":oac},models:[{id:"reference",name:"Reference",provider:"configured",api:"openai-completions",baseUrl:endpoint,reasoning:false,input:["text"],cost:{input:0,output:0,cacheRead:0,cacheWrite:0},contextWindow:16000,maxTokens:512,compat:{maxTokensField:"max_tokens"}}]}));
 return source;
}

test("configured auxiliary models use the native registry, retain finite jobs, and preserve legacy reopen identity", async () => {
 const f=await fixture();
 try {
  let host=await f.start(); await seed(host);
  const original=host.view().sessionId;
  const source=configured(f.endpoint);
  const sessionFile=host.view().sessionFile;
  await host.dispose();
  host=await f.start({reopenSessionFile:sessionFile,inference:{models:[],policies:[],configured:{models:()=>source,policies:[{strategyId:"strategy",modelKeys:null,maxCalls:0,maxJobCalls:1,maxOutputTokens:128,timeoutMs:5000}]}}});
  assert.equal(host.view().sessionId,original);
  const owner=host.connect("owner",["real_context.write","context_artifacts.write","model.infer"]);
  owner.activateStrategy({id:"strategy",hooks:["real_context.write","context_artifacts.write"]});
  const b=binding(owner); assert.equal(b.models().find(model=>model.key==="configured/reference")?.name,"Reference");
  for(let index=0;index<3;index++){
   const frame=b.readFrame(),job=b.createJob(frame.basis,{planId:`configured-${index}`,targetEntryIds:[target(frame)],maxCalls:1});
   const result=await job.infer({modelKey:"configured/reference",prompt:"SUMMARY"});
   assert.equal(result.status,"completed");
   await assert.rejects(job.infer({modelKey:"configured/reference",prompt:"EXTRA"}),/budget/);
  }
  assert.equal(f.requests.filter(row=>row.model==="reference").length,3);
  assert.equal(f.authorization.at(-1),"Bearer LOCAL-CONFIGURED");
  source.deleteProvider("configured");
  const frame=b.readFrame(),job=b.createJob(frame.basis,{planId:"removed",targetEntryIds:[target(frame)],maxCalls:1});
  await assert.rejects(job.infer({modelKey:"configured/reference",prompt:"NO SEND"}),/available|allowlisted/);
  assert.equal(f.requests.filter(row=>row.model==="reference").length,3);
 } finally { await f.close(); }
});

for (const mode of ["independent","conversation"] as const) test(`configured ${mode} rechecks authority after async credentials and sends no revoked request`,async()=>{
 const entered=deferred(),release=deferred();
 const f=await fixture({},p=>p.model==="reference"?{tool:"submit_candidate",args:{text:"COMPLETE"}}:{text:"MAIN"});
 const c=await createCompresserSession({storageDir:join(f.root,"configured-compresser"),toolCallingTolerance:3,unresolvedErrorTolerance:3});
 try {
  let pause=false;
  const source=configured(f.endpoint,async()=>{if(pause){entered.resolve();await release.promise;}return {auth:{apiKey:"LOCAL-CONFIGURED"}};});
  const host=await f.start({inference:{models:[],policies:[],compresserSession:c,configured:{models:source,policies:[{strategyId:"strategy",modelKeys:null,maxCalls:0,maxJobCalls:2,maxOutputTokens:128,timeoutMs:5000}]}}});
  await seed(host);
  const owner=host.connect("owner",["context_artifacts.write","model.infer"]);
  owner.activateStrategy({id:"strategy",hooks:["context_artifacts.write"]});
  const b=binding(owner);
  const request={modelKey:"configured/reference",prompt:"SOURCE",outputTool:{name:"submit_candidate",description:"Complete candidate",parameters:{type:"object",properties:{text:{type:"string"}},required:["text"],additionalProperties:false}}};
  const run=(planId:string)=>{const frame=b.readFrame(),job=b.createJob(frame.basis,{planId,targetEntryIds:[target(frame)],maxCalls:2});return mode==="conversation"?job.converse(request):job.infer(request);};
  const valid=await run("valid");assert.equal(valid.status,"completed",valid.reason??"complete candidate required");assert.equal(valid.toolCall?.arguments.text,"COMPLETE");
  pause=true;
  const pending=run("revoked");
  await entered.promise;owner.deactivateStrategy("strategy");release.resolve();
  const result=await pending;assert.notEqual(result.status,"completed");
  assert.equal(f.requests.filter(row=>row.model==="reference").length,1);
 }finally{release.resolve();await f.close();await c.close();}
});
