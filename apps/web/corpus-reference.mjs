// Copyright (c) 2026 Gian Paolo Franceschini. All rights reserved.
// [Codex] Emit the exact existing 108 synthetic acceptance cases, not new cases.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {scenarios} from '../../packages/workbench/fixtures.mjs';
import {draftFromReviewedVisura} from '../../packages/workbench/reviewed-visura.mjs';
import {dispatchWorkbench as dispatch} from '../../packages/workbench/api-dispatch.mjs';
import {acceptanceFixture,geometryProfiles,incomeProfiles} from '../../tests/fixtures/professional-corpus.mjs';
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const ids=new Set();
for(const scenario of scenarios)for(let p=0;p<3;p++)for(let k=0;k<6;k++){
 const f=acceptanceFixture(scenario,p,k),session=f.session;
 const report=dispatch('POST','/api/report',session.request.draft);
 const archive=dispatch('POST','/api/archive',session);
 const replay=dispatch('POST','/api/session',session);
 assert.equal(report.status,200);assert.equal(archive.status,200);assert.equal(replay.status,200);
 const r=JSON.parse(report.body),rr=JSON.parse(replay.body);
 assert.equal(r.state,'research_candidate');assert.equal(r.operative,false);assert.equal(r.canExport,false);
 assert.ok(!ids.has(r.caseDigest));ids.add(r.caseDigest);
 for(const op of ['S','C','V','unchanged'])assert.deepEqual(r.operations.filter(o=>o.operation===op).map(o=>o.unitId),f.expected[op]);
 assert.deepEqual(rr.geometry.map(g=>g.unitId),f.all);
 for(const g of rr.geometry){assert.equal(g.areaMm2,f.shape.area);assert.equal(g.perimeterMm,f.shape.perimeter);}
 assert.deepEqual(rr.income.map(i=>i.unitId),f.resultIds);
 for(const [i,row] of rr.income.entries())assert.equal(row.exactProductEur,incomeProfiles[(p+i)%incomeProfiles.length].product);
 const trans=structuredClone(f.trans);trans.factRows[0].transcribed='no';
 const bad=structuredClone(session);bad.request.draft=draftFromReviewedVisura(trans);
 const blocked=JSON.parse(dispatch('POST','/api/report',bad.request.draft).body);
 assert.equal(blocked.state,'blocked');assert.equal(blocked.candidate,null);assert.deepEqual(blocked.operations,[]);
 assert.equal(dispatch('POST','/api/archive',bad).status,400);
 assert.equal(dispatch('POST','/api/geometry-handoff',{target:'mpe',session:bad}).status,400);
 console.log(JSON.stringify({id:scenario+'-inventory-'+p+'-'+geometryProfiles[k].name,session,bad,report:r,blocked,archiveSha256:sha(archive.body)}));
}
assert.equal(ids.size,108);
