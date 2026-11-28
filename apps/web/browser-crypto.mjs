// [Codex] Browser adapter for diagnostic SHA-256 only; no signing.
import {sha256} from '@noble/hashes/sha256';
import {Buffer} from 'buffer/index.js';
export function createHash(algorithm){
  if(algorithm!=='sha256')throw Error('unsupported_hash');
  const hash=sha256.create();
  const api={
    update(input,encoding){
      if(typeof input==='string'){
        if(encoding!==undefined&&encoding!=='utf8'&&encoding!=='ascii')throw Error('unsupported_encoding');
        hash.update(Buffer.from(input,encoding??'utf8'));
      }else{
        if(!(input instanceof Uint8Array)||encoding!==undefined)throw Error('unsupported_hash_input');
        hash.update(input);
      }
      return api;
    },
    digest(encoding){
      if(encoding!=='hex')throw Error('unsupported_digest');
      return Buffer.from(hash.digest()).toString('hex');
    }
  };
  return api;
}
