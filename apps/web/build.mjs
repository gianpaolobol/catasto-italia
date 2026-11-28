// [Codex] Local static artifact, no server endpoint or document upload.
import {build} from 'esbuild';
import {appIcon} from './pwa-icons.mjs';
import {readFileSync,writeFileSync,existsSync,mkdtempSync,renameSync,rmSync} from 'node:fs';
import {dirname,resolve,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
const here=dirname(fileURLToPath(import.meta.url)),root=resolve(here,'../..');
if(!existsSync(join(here,'package-lock.json')))throw Error('Generate and review lockfile; npm ci before build.');
const src=join(root,'apps/workbench'),pkg=join(root,'packages/workbench');
const mapping=Object.fromEntries(['guided-draft','reviewed-visura','fixtures','diagnostic-dossier','synthetic-dxf','synthetic-geometry','diagnostic-inventory','synthetic-floor-plan','verified-archive-reopen'].map(n=>['/'+n+'.mjs',join(pkg,n+'.mjs')]));
mapping['/api-transport.mjs']=join(here,'browser-transport.mjs');
const catalogFiles=new Map([
  [join(root,'packages/building-core/index.mjs'),['schema','snapshot.schema.json']],
  [join(root,'packages/normative/index.mjs'),['catalog','sources.json']]
]);
const bridge={name:'workbench-browser',setup(b){
  b.onResolve({filter:/^\//},args=>Object.hasOwn(mapping,args.path)?{path:mapping[args.path]}:undefined);
  b.onLoad({filter:/[\\/](building-core|normative)[\\/]index\.mjs$/},args=>{
    const entry=catalogFiles.get(args.path);if(!entry)return;
    const [variable,file]=entry;
    const old='import {readFileSync} from "node:fs";\nconst '+variable+'=JSON.parse(readFileSync(new URL("./'+file+'",import.meta.url),"utf8"));';
    const code=readFileSync(args.path,'utf8').replace(/\r\n/g,'\n');
    if(!code.includes(old))throw Error('Static catalog source changed: '+args.path);
    return {contents:code.replace(old,'import '+variable+' from "./'+file+'";'),loader:'js',resolveDir:dirname(args.path)};
  });
}};
const options={absWorkingDir:here,bundle:true,write:false,platform:'browser',format:'esm',
  target:['safari16.4','chrome109','firefox115'],legalComments:'inline',banner:{js:'/*! Copyright (c) 2026 Gian Paolo Franceschini. All rights reserved. See LICENSE and THIRD_PARTY_NOTICES.txt. */'},plugins:[bridge],
  alias:{'node:crypto':join(here,'browser-crypto.mjs'),'node:buffer':'buffer/index.js'},
  inject:[join(here,'browser-buffer.mjs')],metafile:true,logLevel:'warning'};
const outputs={};
for(const [name,entry] of [['client.js',join(src,'client.js')],['worker.js',join(here,'worker.mjs')]]){
  const result=await build({...options,entryPoints:[entry],outfile:join(here,name)});
  if(result.outputFiles.length!==1)throw Error('Unexpected build artifacts');
  for(const o of Object.values(result.metafile.outputs))if(o.imports.some(i=>i.external))throw Error('Unbundled dependency');
  outputs[name]=result.outputFiles[0].contents;
}
let html=readFileSync(join(src,'index.html'),'utf8');
if(!html.includes('src="/client.js"')||!html.includes('Laboratorio locale · Building Core'))throw Error('Unexpected UI source');
html=html.replace('src="/client.js"','src="./client.js"').replace('Laboratorio locale · Building Core','Web App · calcolo nel browser · Building Core');
const csp="default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; worker-src 'self'; img-src 'self' data: blob:; manifest-src 'self'; connect-src 'none'; base-uri 'none'; form-action 'none'";
html=html.replace('<head>','<head><meta http-equiv="Content-Security-Policy" content="'+csp+'">');
html=html.replace('</head>','<meta name="theme-color" content="#245e4b"><link rel="manifest" href="./manifest.webmanifest"><link rel="icon" href="./icon.svg" type="image/svg+xml"><link rel="apple-touch-icon" sizes="180x180" href="./icon-180.png"><script defer src="./register.js"></script></head>');
outputs['index.html']=html;
for(const name of ['manifest.webmanifest','icon.svg','register.js'])outputs[name]=readFileSync(join(here,name));
for(const size of [180,192,512])outputs['icon-'+size+'.png']=appIcon(size);
outputs['THIRD_PARTY_NOTICES.txt']=['@noble/hashes','buffer','base64-js','ieee754'].map(name=>{
  const dir=join(here,'node_modules',name);
  const file=['LICENSE','LICENSE.md','LICENSE.txt'].find(f=>existsSync(join(dir,f)));
  if(!file)throw Error('Missing dependency license: '+name);
  return name+'\n'+readFileSync(join(dir,file),'utf8');
}).join('\n\n');
for(const name of ['LICENSE','RIGHTS_NOTICE.md'])outputs[name]=readFileSync(join(root,name));
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const assets=Object.keys(outputs).sort(),assetHashes=Object.fromEntries(assets.map(name=>['./'+name,sha(outputs[name])]));
const revision=sha(JSON.stringify(assetHashes));
outputs['sw.js']=`// [Codex] Cache only verified static assets, never practice data.
const prefix='catasto-static:'+self.registration.scope+':',key=prefix+${JSON.stringify(revision)};
const assetHashes=${JSON.stringify(assetHashes)};
const hashes=new Map(Object.entries(assetHashes).map(([p,h])=>[new URL(p,self.registration.scope).href,h]));
const home=new URL('./',self.registration.scope).href,index=new URL('./index.html',home).href;
const hex=bytes=>Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,'0')).join('');
self.addEventListener('install',e=>e.waitUntil((async()=>{
  const c=await caches.open(key);
  try{
    for(const [url,hash] of hashes){
      const response=await fetch(url,{cache:'reload',credentials:'same-origin',redirect:'error'});
      if(!response.ok||hex(await crypto.subtle.digest('SHA-256',await response.clone().arrayBuffer()))!==hash)
        throw Error('static_asset_integrity_failed');
      await c.put(url,response);
    }
  }catch(error){await caches.delete(key);throw error;}
})()));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith(prefix)&&k!==key).map(k=>caches.delete(k))))));
self.addEventListener('fetch',e=>{
  if(e.request.method!=='GET')return;
  const url=e.request.url===home?index:e.request.url;
  if(!hashes.has(url))return;
  e.respondWith(caches.open(key).then(async c=>(await c.match(url))??new Response('Asset unavailable. Reload online after update.',{status:503})));
});
`;
const stage=mkdtempSync(join(here,'.web-stage-'));
try{
  for(const [name,content] of Object.entries(outputs))writeFileSync(join(stage,name),content);
  const dest=join(here,'dist');
  rmSync(dest,{recursive:true,force:true});renameSync(stage,dest);
}catch(e){rmSync(stage,{recursive:true,force:true});throw e;}
console.log('Static preview built: '+revision);
