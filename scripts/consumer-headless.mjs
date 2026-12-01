import assert from 'node:assert/strict';
import { createMasDevPack } from '@pakka/mas-devpack';
import { createTicketService } from '@pakka/rsi';
import { openMemo } from '@pakka/memo';
for (const name of ['@pakka/webui','@pakka/webui-sdk','react','react-dom','@astryxdesign/core','preact','@earendil-works/pi-coding-agent']) assert.throws(()=>import.meta.resolve(name),{code:'ERR_MODULE_NOT_FOUND'});
assert.equal(typeof createMasDevPack,'function');
assert.equal(typeof createTicketService,'function');
assert.equal(typeof openMemo,'function');
console.log('Pinned external domain packages coexist in the product headless composition without browser dependencies.');
