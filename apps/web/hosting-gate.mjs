// Copyright (c) 2026 Gian Paolo Franceschini. All rights reserved.
// [Codex] Read-only post-deploy verification of the exact frozen static candidate.
import {readFile,readdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {resolve,dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
export const ASSETS=Object.freeze(['index.html','client.js','worker.js','register.js','sw.js','manifest.webmanifest','icon.svg','icon-180.png','icon-192.png','icon-512.png','LICENSE','RIGHTS_NOTICE.md','THIRD_PARTY_NOTICES.txt']);
export const PAGE_CSP="default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; worker-src 'self'; img-src 'self' data: blob:; manifest-src 'self'; connect-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
export const WORKER_CSP="default-src 'none'; script-src 'self'; connect-src 'none'";
export const SW_CSP="default-src 'none'; script-src 'self'; connect-src 'self'";
const normalize=s=>s.split(';').map(p=>p.trim().replace(/\s+/g,' ')).filter(Boolean).sort().join(';');
const sha=b=>createHash('sha256').update(b).digest('hex');
export function checkHeaders(name,headers){
  const need=(k,v)=>{if(headers.get(k)?.trim().toLowerCase()!==v)throw Error(name+': invalid '+k);};
  need('x-content-type-options','nosniff');need('referrer-policy','no-referrer');
  if(headers.has('set-cookie')||headers.has('access-control-allow-origin'))throw Error(name+': unexpected cookies/CORS');
  const csp=name==='index.html'?PAGE_CSP:name==='worker.js'?WORKER_CSP:name==='sw.js'?SW_CSP:null;
  if(csp&&normalize(headers.get('content-security-policy')??'')!==normalize(csp))throw Error(name+': invalid CSP');
  const expected=name.endsWith('.js')?['application/javascript','text/javascript']:name.endsWith('.html')?['text/html']:name.endsWith('.png')?['image/png']:name.endsWith('.svg')?['image/svg+xml']:name.endsWith('.webmanifest')?['application/manifest+json']:null;
  if(expected&&!expected.includes(headers.get('content-type')?.split(';')[0].trim().toLowerCase()))throw Error(name+': invalid content type');
  if(name==='sw.js'&&headers.has('service-worker-allowed'))throw Error(name+': unexpected scope override');
}
export async function verifyAsset(url,name,bytes,request=fetch){
  const res=await request(url,{redirect:'error',cache:'no-store',signal:AbortSignal.timeout(20000),headers:{'Accept-Encoding':'identity'}});
  if(res.status!==200||res.redirected)throw Error(name+': unexpected response');
  checkHeaders(name,res.headers);
  if(!res.body)throw Error(name+': missing body');
  const reader=res.body.getReader();let size=0;const hash=createHash('sha256');
  try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>bytes.length)throw Error(name+': oversized response');hash.update(value);}}
  finally{await reader.cancel();}
  if(size!==bytes.length||hash.digest('hex')!==sha(bytes))throw Error(name+': byte mismatch');
  return {name,sha256:sha(bytes),size};
}
export async function verifyHosting(address,here=dirname(fileURLToPath(import.meta.url))){
  const base=new URL(address);
  if(base.protocol!=='https:'||base.username||base.password||base.search||base.hash||!base.pathname.endsWith('/'))throw Error('Explicit HTTPS release URL ending in / required');
  const lock=await readFile(join(here,'package-lock.json'));
  if(!lock.length)throw Error('Empty lockfile');
  const dist=join(here,'dist');
  if((await readdir(dist)).sort().join('\n')!==[...ASSETS].sort().join('\n'))throw Error('Unexpected artifact set');
  const results=[];
  for(const name of ASSETS){const bytes=await readFile(join(dist,name));if(!bytes.length)throw Error(name+': empty artifact');results.push(await verifyAsset(new URL(name,base),name,bytes));if(name==='index.html')results.push({...await verifyAsset(base,name,bytes),name:'./'});}
  return {url:base.href,lockSha256:sha(lock),assets:results};
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  if(process.argv.length!==3)throw Error('Usage: node hosting-gate.mjs https://host/release/');
  console.log(JSON.stringify(await verifyHosting(process.argv[2]),null,2));
}
