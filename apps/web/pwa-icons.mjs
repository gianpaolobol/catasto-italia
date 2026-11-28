// [Codex] Deterministic, dependency-free PNG app icons; build-time only.
import {deflateSync} from 'node:zlib';
const signature=Buffer.from([137,80,78,71,13,10,26,10]);
function crc32(bytes){let c=0xffffffff;for(const b of bytes){c^=b;for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0);}return (c^0xffffffff)>>>0;}
function chunk(name,data){const type=Buffer.from(name,'ascii'),head=Buffer.alloc(4),tail=Buffer.alloc(4);head.writeUInt32BE(data.length);tail.writeUInt32BE(crc32(Buffer.concat([type,data])));return Buffer.concat([head,type,data,tail]);}
export function appIcon(size){
  if(![180,192,512].includes(size))throw Error('unsupported_icon_size');
  const header=Buffer.alloc(13);header.writeUInt32BE(size);header.writeUInt32BE(size,4);header[8]=8;header[9]=2;
  const raw=Buffer.alloc(size*(1+size*3));
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const a=(x+.5)*512/size,b=(y+.5)*512/size;
    // Entire foreground fits in the maskable safe circle (radius 204.8).
    const inside=(l,t,r,d)=>a>=l&&a<r&&b>=t&&b<d;
    const white=inside(116,116,396,134)||inside(116,378,396,396)||inside(116,116,134,396)||inside(378,116,396,396)||inside(116,247,396,265)||inside(247,116,265,265)||inside(292,247,310,396);
    const pale=inside(151,282,230,361);
    const i=y*(1+size*3)+1+x*3;
    raw.set(white?[255,255,255]:pale?[185,217,196]:[36,94,75],i);
  }
  return Buffer.concat([signature,chunk('IHDR',header),chunk('IDAT',deflateSync(raw,{level:9})),chunk('IEND',Buffer.alloc(0))]);
}
