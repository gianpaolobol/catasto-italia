// [Codex] Browser SHA-256 compatibility; no signing.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash as native} from 'node:crypto';
import {createHash as browser} from './browser-crypto.mjs';
for(const [label,value,encoding] of [['empty',''],['ascii','ABC','ascii'],['utf8','àè🏠','utf8'],['bytes',Uint8Array.from([0,127,128,255])],['long','x'.repeat(262144),'utf8']]){
  test('sha parity '+label,()=>assert.equal(browser('sha256').update(value,encoding).digest('hex'),native('sha256').update(value,encoding).digest('hex')));
}
test('streaming and unsupported algorithms',()=>{
  assert.equal(browser('sha256').update('a').update('b').digest('hex'),native('sha256').update('ab').digest('hex'));
  assert.throws(()=>browser('sha1'));assert.throws(()=>browser('sha256').update('x','hex'));assert.throws(()=>browser('sha256').digest('base64'));
});
