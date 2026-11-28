// [Codex] Contract parity; existing HTTP security tests remain unchanged.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {dispatchWorkbench,isWorkbenchPost} from '../packages/workbench/api-dispatch.mjs';
import {createWorkbenchServer} from '../apps/workbench/server.mjs';
import {syntheticCase,scenarios} from '../packages/workbench/fixtures.mjs';
test('shared API dispatch and actual loopback parity',async t=>{
  const server=createWorkbenchServer();server.listen(0,'127.0.0.1');await once(server,'listening');
  t.after(()=>new Promise(resolve=>{server.close(resolve);server.closeAllConnections();}));
  const base='http://127.0.0.1:'+server.address().port;
  const compare=async(method,path,body)=>{
    const local=dispatchWorkbench(method,path,body);
    const actual=await fetch(base+path,method==='POST'?{method,headers:{Origin:base,'Content-Type':'application/json'},body:JSON.stringify(body)}:{method});
    assert.equal(actual.status,local.status,path);assert.equal(actual.headers.get('content-type'),local.type,path);
    assert.deepEqual(new Uint8Array(await actual.arrayBuffer()),typeof local.body==='string'?new TextEncoder().encode(local.body):Uint8Array.from(local.body),path);
    return local;
  };
  for(const scenario of scenarios){
    await compare('GET','/api/fixture/'+scenario);
    const draft=syntheticCase(scenario),result=await compare('POST','/api/report',draft),report=JSON.parse(result.body);
    assert.equal(report.state,'research_candidate');assert.equal(report.canExport,false);
    const request={draft,expectedState:report.state,expectedDigest:report.caseDigest,geometry:[],income:[]};
    const session={version:'0.1.0',kind:'synthetic-practice-session',request};
    for(const [path,body] of [['/api/session',session],['/api/dossier',request],['/api/archive',session],['/api/manual-docfa-worklist',session],['/api/manual-docfa-worksheet',session],['/api/manual-docfa-register-template',session]])await compare('POST',path,body);
  }
  assert.equal(isWorkbenchPost('/api/unknown'),false);
  await compare('GET','/api/unknown');await compare('POST','/api/unknown',{});await compare('POST','/api/report',null);
});
