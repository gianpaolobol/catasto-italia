// Copyright (c) 2026 Gian Paolo Franceschini. All rights reserved.
import test from 'node:test';
import assert from 'node:assert/strict';
import {checkHeaders,verifyAsset,verifyHosting,PAGE_CSP,WORKER_CSP,SW_CSP} from './hosting-gate.mjs';
const common={'x-content-type-options':'nosniff','referrer-policy':'no-referrer'};
const headers=(name,csp)=>new Headers({...common,'content-type':name==='index.html'?'text/html; charset=utf-8':'text/javascript','content-security-policy':csp});
const bytes=Buffer.from('synthetic test');
test('distinct document and worker policies; no network for diagnostic worker',()=>{
 for(const [name,csp] of [['index.html',PAGE_CSP],['worker.js',WORKER_CSP],['sw.js',SW_CSP]])checkHeaders(name,headers(name,csp));
 assert.throws(()=>checkHeaders('worker.js',headers('worker.js',SW_CSP)),/CSP/);
 assert.throws(()=>checkHeaders('index.html',headers('index.html',PAGE_CSP.replace("; frame-ancestors 'none'",''))),/CSP/);
});
test('reject unexpected cookies, CORS, MIME, and expanded service-worker scope',()=>{
 for(const [k,v] of [['set-cookie','x=y'],['access-control-allow-origin','*'],['content-type','text/html'],['service-worker-allowed','/'],['referrer-policy','origin']]){
  const h=headers('sw.js',SW_CSP);h.set(k,v);assert.throws(()=>checkHeaders('sw.js',h));
 }
});
test('verify exact response bytes, refuse modified, oversized and non-200 responses',async()=>{
 const reply=(data,status=200)=>async(_url,options)=>{assert.equal(options.redirect,'error');return new Response(data,{status,headers:headers('worker.js',WORKER_CSP)});};
 assert.equal((await verifyAsset('https://example.invalid/worker.js','worker.js',bytes,reply(bytes))).size,bytes.length);
 for(const [data,status] of [[Buffer.from('Synthetic test'),200],[Buffer.concat([bytes,bytes]),200],[bytes,404]])await assert.rejects(verifyAsset('https://example.invalid/worker.js','worker.js',bytes,reply(data,status)));
});
test('reject non-HTTPS, credentials, non-release URL and query before any file/network access',async()=>{
 for(const u of ['http://example.invalid/','https://user@example.invalid/','https://example.invalid/release','https://example.invalid/?q=1'])await assert.rejects(verifyHosting(u),/HTTPS/);
});
