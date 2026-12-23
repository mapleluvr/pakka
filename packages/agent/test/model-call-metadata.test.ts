import {test} from 'node:test';
import {strict as assert} from 'node:assert';
import {modelCallMetadata} from '../src/model-call-metadata.ts';

test('call metadata preserves reported counters, distinguishes unknown zero placeholders, and does not expose native fields',()=>{
  const message={role:'assistant',model:'model',provider:'local',timestamp:123,stopReason:'stop',usage:{input:20,output:3,cacheRead:80,cacheWrite:4,totalTokens:107,cost:{total:0.2}},secret:'not-for-wire'};
  const call=modelCallMetadata(message,false);
  assert.equal(call.usage?.input,20); assert.equal(call.usage?.cost,0.2);
  assert.equal(call.inherited,false); assert.equal(call.timestamp,123);
  assert.equal(JSON.stringify(call).includes('not-for-wire'),false);
  assert.equal(modelCallMetadata({...message,usage:{input:0,output:0,cacheRead:0,cacheWrite:0,totalTokens:0,cost:{total:0}},stopReason:'error'},true).usage,null);
  assert.equal(modelCallMetadata({...message,usage:{...message.usage,input:-1}},false).usage,null);
  assert.equal(modelCallMetadata({...message,usage:{...message.usage,cost:{total:0}}},false).usage?.cost,null);
  assert.equal(modelCallMetadata({role:'assistant',stopReason:'aborted'},true).model,null);
  assert.equal(modelCallMetadata(message,true).inherited,true);
});
