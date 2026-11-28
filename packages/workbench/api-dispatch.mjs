// Copyright (c) 2026 Gian Paolo Franceschini. All rights reserved.
// [Codex] Shared synthetic engine entry; transport has its own trust boundaries.
import {syntheticCase,scenarios} from './fixtures.mjs';
import {compareSyntheticVisura,syntheticVisuraExample} from './visura-comparison.mjs';
import {buildPracticeReport} from './index.mjs';
import {syntheticIncomeWorksheet} from './synthetic-income.mjs';
import {lookupSyntheticTariff} from './synthetic-tariff-catalog.mjs';
import {buildIntegratedDossier,replayPracticeSession} from './integrated-dossier.mjs';
import {buildPracticeArchive} from './practice-archive.mjs';
import {buildSyntheticHandoff} from './synthetic-handoff.mjs';
import {buildGeometryHandoff} from './geometry-handoff.mjs';
import {exportCadContour} from './cad-contour-export.mjs';
import {buildManualDocfaWorklist,buildManualDocfaWorksheet} from './manual-docfa-worklist.mjs';
import {manualReviewRegister} from './manual-review-register.mjs';
import {importGeometryBatch} from './geometry-batch.mjs';
// [Codex] Restricted historical diagnostic, local only.
import {reconcileHistoricalInventory} from './historical-inventory-reconciliation.mjs';
import {Buffer} from 'node:buffer';
const send=(status,body,type='application/json; charset=utf-8')=>({status,body,type});
const json=(status,data)=>send(status,JSON.stringify(data));
const reject=(status,error)=>json(status,{error});
const postPaths=Object.freeze(['/api/report','/api/visura-check','/api/visura-example','/api/handoff','/api/geometry-handoff','/api/cad-contour','/api/geometry-batch','/api/income','/api/tariff-lookup','/api/dossier','/api/session','/api/archive','/api/manual-docfa-worklist','/api/manual-docfa-worksheet','/api/manual-docfa-register-template','/api/manual-docfa-register-check','/api/historical-inventory']);
export const isWorkbenchPost=path=>postPaths.includes(path);
export const MAX_WORKBENCH_BYTES=256*1024;
export function dispatchWorkbench(method,path,envelope){
  try{
    if(method==='GET'){
      const scenario=scenarios.find(s=>path==='/api/fixture/'+s);
      return scenario?json(200,syntheticCase(scenario)):reject(404,'not_found');
    }
    if(method!=='POST'||!isWorkbenchPost(path))return reject(404,'not_found');
    if(path==='/api/visura-check')return json(200,compareSyntheticVisura(envelope));
    if(path==='/api/visura-example'){
      try{return json(200,syntheticVisuraExample(envelope.draft,envelope.claimId));}
      catch{return reject(400,'invalid_example');}
    }
    // [Codex] Deliberately retain the existing 256 KiB envelope limit.
    if(path==='/api/historical-inventory'){
      if(!envelope||typeof envelope!=='object'||Array.isArray(envelope)||
        Object.keys(envelope).length!==3||!['session','before','after'].every(k=>Object.hasOwn(envelope,k)))
        return reject(400,'invalid_historical_request');
      const valid=s=>typeof s==='string'&&s.length>0&&s.length<=100*1024&&/^[\x20-\x7e\r\n]+$/.test(s);
      if(!valid(envelope.before)||!valid(envelope.after))return reject(400,'invalid_historical_register');
      const result=reconcileHistoricalInventory(envelope.session,Buffer.from(envelope.before,'ascii'),Buffer.from(envelope.after,'ascii'));
      return json(result.ok?200:400,result);
    }
    if(path==='/api/manual-docfa-register-template'){
      const result=manualReviewRegister(envelope);return json(result.ok?200:400,result);
    }
    if(path==='/api/manual-docfa-register-check'){
      if(!envelope||typeof envelope!=='object'||Array.isArray(envelope)||Object.keys(envelope).length!==2||!Object.hasOwn(envelope,'session')||!Object.hasOwn(envelope,'observations')||envelope.observations===null)
        return reject(400,'invalid_review_register_request');
      const result=manualReviewRegister(envelope.session,envelope.observations);
      return json(result.ok&&result.record?200:400,result);
    }
    if(path==='/api/manual-docfa-worksheet'){const result=buildManualDocfaWorksheet(envelope);return json(result.ok?200:400,result);}
    if(path==='/api/manual-docfa-worklist'){const result=buildManualDocfaWorklist(envelope);return json(result.ok?200:400,result);}
    if(path==='/api/archive'){const result=buildPracticeArchive(envelope);return result.ok?send(200,result.bytes,'application/zip'):reject(400,result.error);}
    if(path==='/api/session'){const result=replayPracticeSession(envelope);return json(result.ok?200:400,result);}
    if(path==='/api/dossier'){const result=buildIntegratedDossier(envelope);return json(result.ok?200:400,result);}
    if(path==='/api/tariff-lookup')return json(200,lookupSyntheticTariff(envelope));
    if(path==='/api/income')return json(200,syntheticIncomeWorksheet(envelope));
    if(path==='/api/geometry-batch'){const result=importGeometryBatch(envelope);return json(result.ok?200:400,result);}
    if(path==='/api/cad-contour'){const result=exportCadContour(envelope);return json(result.ok?200:400,result);}
    if(path==='/api/geometry-handoff'){
      if(!envelope||typeof envelope!=='object'||Array.isArray(envelope)||Object.keys(envelope).length!==2||!Object.hasOwn(envelope,'target')||!Object.hasOwn(envelope,'session'))return reject(400,'invalid_geometry_handoff_request');
      const result=buildGeometryHandoff(envelope.session,envelope.target);
      return json(result.ok?200:400,result);
    }
    if(path==='/api/handoff'){
      if(!envelope||typeof envelope!=='object'||Array.isArray(envelope)||Object.keys(envelope).length!==2||!Object.hasOwn(envelope,'target')||!Object.hasOwn(envelope,'draft'))return reject(400,'invalid_handoff_request');
      return json(200,buildSyntheticHandoff(envelope.draft,envelope.target));
    }
    return json(200,buildPracticeReport(envelope));
  }catch{return reject(500,'processing_failed');}
}
