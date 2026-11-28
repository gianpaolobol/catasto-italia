// [Codex] Same diagnostic engine, executing inside a browser worker.
import {dispatchWorkbench,isWorkbenchPost,MAX_WORKBENCH_BYTES} from '../../packages/workbench/api-dispatch.mjs';
const encoder=new TextEncoder();
const error=(status,code)=>({status,type:'application/json; charset=utf-8',body:JSON.stringify({error:code})});
self.onmessage=({data})=>{
  if(!data||!Number.isSafeInteger(data.id))return;
  const {id,method,path,body}=data;
  let result;
  try{
    if(typeof path!=='string'||path.length>120||!/^\/api\/[a-z0-9_\/-]+$/.test(path))result=error(404,'not_found');
    else if(method==='GET'&&body===null)result=dispatchWorkbench(method,path);
    else if(method!=='POST'||!isWorkbenchPost(path))result=error(404,'not_found');
    else if(typeof body!=='string')result=error(400,'invalid_json');
    else if(encoder.encode(body).length>MAX_WORKBENCH_BYTES)result=error(413,'payload_too_large');
    else{
      let envelope;
      try{envelope=JSON.parse(body);}catch{result=error(400,'invalid_json');}
      if(!result)result=dispatchWorkbench(method,path,envelope);
    }
  }catch{result=error(500,'processing_failed');}
  if(result.body instanceof Uint8Array){
    const bytes=Uint8Array.from(result.body);
    self.postMessage({...result,id,body:bytes},[bytes.buffer]);
  }else self.postMessage({...result,id});
};
