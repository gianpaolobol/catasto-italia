// [Codex] Isolated transport tests; mock Worker, not an engine/browser acceptance test.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {workbenchFetch} from './browser-transport.mjs';
const instances=[];
class MockWorker{
  constructor(url,options){this.url=url;this.options=options;instances.push(this);}
  postMessage(message){this.message=message;}
  terminate(){this.terminated=true;}
  reply(status=200,type='application/json; charset=utf-8',body='{}',id=this.message.id){this.onmessage({data:{id,status,type,body}});}
}
const get=()=>instances.at(-1);
const post=body=>({method:'POST',headers:{'Content-Type':'application/json'},body});
test('local transport contract and fail-closed lifecycle',async t=>{
  const previousWorker=globalThis.Worker,previousFetch=globalThis.fetch;
  globalThis.Worker=MockWorker;
  globalThis.fetch=()=>{throw Error('network fallback forbidden');};
  t.after(()=>{globalThis.Worker=previousWorker;globalThis.fetch=previousFetch;});
  await t.test('reject unsupported requests before creating worker',async()=>{
    for(const [path,opts] of [['https://example.invalid/api/report',{}],['/api/report?x=1',{}],['/api/report',{method:'PUT'}],['/api/report',{method:'GET',body:'{}'}],['/api/report',{method:'POST',body:'{}'}],['/api/report',post('à'.repeat(131073))]])await assert.rejects(workbenchFetch(path,opts));
    assert.equal(instances.length,0);
  });
  await t.test('JSON reply and stale request ID',async()=>{
    const promise=workbenchFetch('/api/fixture/fusion'),w=get();
    assert.equal(w.url.pathname.endsWith('/worker.js'),true);assert.equal(w.options.type,'module');
    assert.equal(w.message.method,'GET');assert.equal(w.message.body,null);
    w.reply(200,'application/json; charset=utf-8','{"stale":true}',w.message.id-1);
    await assert.rejects(workbenchFetch('/api/fixture/division'),/busy/);
    w.reply(200,'application/json; charset=utf-8','{"ok":true}');
    const response=await promise;assert.deepEqual(await response.json(),{ok:true});
  });
  await t.test('binary ZIP reply and request reuse',async()=>{
    const promise=workbenchFetch('/api/archive',post('{"synthetic":true}')),w=get();
    assert.equal(instances.length,1);assert.equal(w.message.body,'{"synthetic":true}');
    w.reply(200,'application/zip',Uint8Array.from([80,75,3,4]));
    const response=await promise;assert.equal(response.headers.get('content-type'),'application/zip');
    assert.deepEqual(new Uint8Array(await response.arrayBuffer()),Uint8Array.from([80,75,3,4]));
  });
  await t.test('bad response terminates worker without fallback',async()=>{
    const promise=workbenchFetch('/api/report',post('{}')),w=get();
    w.reply(200,'text/html','unexpected');await assert.rejects(promise,/invalid_worker_response/);assert.equal(w.terminated,true);
  });
  await t.test('worker error and subsequent recovery',async()=>{
    const promise=workbenchFetch('/api/report',post('{}')),w=get();
    assert.equal(instances.length,2);w.onerror();await assert.rejects(promise,/worker_failed/);assert.equal(w.terminated,true);
    const retry=workbenchFetch('/api/report',post('{}'));get().reply(400,'application/json; charset=utf-8','{"error":"blocked"}');
    const response=await retry;assert.equal(response.status,400);assert.deepEqual(await response.json(),{error:'blocked'});
  });
});
