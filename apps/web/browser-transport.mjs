// [Codex] Web mode is explicitly local; no network fallback or persistence.
const MAX_INPUT=256*1024,MAX_OUTPUT=8*1024*1024;
let worker=null,serial=0,pending=null;
function reset(error){
  const old=worker;worker=null;if(old)old.terminate();
  if(pending){const p=pending;pending=null;clearTimeout(p.timer);p.reject(error);}
}
function getWorker(){
  if(worker)return worker;
  const w=new Worker(new URL('./worker.js',import.meta.url),{type:'module'});
  w.onmessage=event=>{
    if(worker!==w||!pending||event.data?.id!==pending.id)return;
    const p=pending;pending=null;clearTimeout(p.timer);
    try{
      const {status,type,body}=event.data;
      if(![200,400,404,413,415,500].includes(status)||
         !['application/json; charset=utf-8','application/zip'].includes(type)||
         (type==='application/zip'?!(body instanceof Uint8Array)||body.byteLength>MAX_OUTPUT:
           typeof body!=='string'||new TextEncoder().encode(body).byteLength>MAX_OUTPUT))
        throw Error('invalid_worker_response');
      p.resolve(new Response(body,{status,headers:{'Content-Type':type}}));
    }catch(e){p.reject(e);reset(e);}
  };
  w.onerror=()=>{if(worker===w)reset(Error('worker_failed'));};
  w.onmessageerror=()=>{if(worker===w)reset(Error('worker_message_failed'));};
  worker=w;return w;
}
export async function workbenchFetch(path,options={}){
  const method=options.method??'GET',body=options.body??null;
  if(typeof path!=='string'||path.length>120||!/^\/api\/[a-z0-9_\/-]+$/.test(path)||
     !['GET','POST'].includes(method)||pending)throw Error('invalid_or_busy_request');
  if(method==='GET'&&body!==null)throw Error('invalid_request');
  if(method==='POST'&&(typeof body!=='string'||
     new Headers(options.headers).get('content-type')!=='application/json'||
     new TextEncoder().encode(body).byteLength>MAX_INPUT))throw Error('invalid_request');
  const w=getWorker(),id=++serial;
  return new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reset(Error('worker_timeout')),20000);
    pending={id,resolve,reject,timer};
    try{w.postMessage({id,method,path,body});}catch(e){reset(e);}
  });
}
