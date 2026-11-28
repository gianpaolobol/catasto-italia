// Copyright (c) 2026 Gian Paolo Franceschini. All rights reserved.
import {reviewedVisuraExample,draftFromReviewedVisura} from '../../packages/workbench/reviewed-visura.mjs';
import {buildPracticeReport} from '../../packages/workbench/index.mjs';
// [Codex] 108 complete, structurally distinct synthetic cases.
// Acceptance expectations are authored separately from the production report,
// geometry and worksheet calculators. This is not professional/DOCFA validation.
const rect=(w,h)=>[[0,0],[w,0],[w,h],[0,h]];
const geometryProfiles=[
 {name:'rectangle',vertices:rect(4000,2000),area:'8000000',perimeter:'12000',floor:'P0'},
 {name:'concave-L',vertices:[[0,0],[4000,0],[4000,1000],[2000,1000],[2000,3000],[0,3000]],area:'8000000',perimeter:'14000',floor:'P0'},
 {name:'disjoint',vertices:[rect(4000,2000),[[5000,0],[7000,0],[7000,1000],[5000,1000]]],area:'10000000',perimeter:'18000',floor:'P1'},
 {name:'clockwise',vertices:rect(3000,1500).reverse(),area:'4500000',perimeter:'9000',floor:'S1'},
 {name:'calibrated',vertices:rect(4000,2000),area:'8000000',perimeter:'12000',floor:'P0',calibration:{vertices:[[-20,-10],[20,-10],[20,10],[-20,10]],drawingLength:40,actualLengthMm:4000}},
 {name:'separate-floors',vertices:rect(2500,3000),area:'7500000',perimeter:'11000',floor:'P2'}
];
const incomeProfiles=[
 {category:'A/2',classNumber:'2',consistency:'4.5',tariff:'123.4567',unit:'vani',product:'555.5551500'},
 {category:'B/1',classNumber:'1',consistency:'30',tariff:'2.125',unit:'m3',product:'63.7500000'},
 {category:'C/2',classNumber:'3',consistency:'12.5',tariff:'4',unit:'m2',product:'50.0000000'}
];
function acceptanceFixture(scenario,p,k){
 const trans=reviewedVisuraExample(scenario), target={...trans.coverage.parcel};
 for(const f of trans.factRows){f.declared='yes';f.transcribed='yes';}
 // Author inventory and independent coverage rows explicitly; never derive
 // expected operations from buildPracticeReport or measured geometry.
 const expected={S:scenario==='fusion'?['u1','u2']:['division','destination_change','enlargement'].includes(scenario)?['u1']:[],
  C:scenario==='division'?['d1','d2']:scenario==='internal_distribution'?[]:['d1'],
  V:scenario==='internal_distribution'?['u1']:[],unchanged:['other']};
 const add=(group,unitId,subalterns,parcel)=>{
  const claims=subalterns.map((subaltern,i)=>({claimId:unitId+'-'+i,identifier:{...parcel,subaltern}}));
  group.push({unitId,claims});
  if(group===trans.observedUnits&&parcel.parcel===target.parcel){
   for(const c of claims)trans.coverage.observedClaims.push({claimId:c.claimId,identifier:{...c.identifier}});
  }
 };
 // Three inventory structures: base result cardinality, expanded cardinality
 // where supported, and expanded graffature where supported.
 if(p>0&&scenario==='fusion'){
  add(trans.observedUnits,'u3',['20'],target);trans.originIds.push('u3');expected.S.push('u3');
 }
 if(p>0&&['division','new_construction'].includes(scenario)){
  add(trans.proposedUnits,'d3',['21'],target);expected.C.push('d3');
 }
 if(p===2&&['fusion','division','new_construction'].includes(scenario)){
  const d=trans.proposedUnits.find(u=>u.unitId==='d1');
  d.claims.push({claimId:'d1-extra',identifier:{...target,subaltern:'30'}});
 }
 // Each k has a distinct number of retained units. p varies their claim
 // multiplicity and scope; new construction never adds an observed target unit.
 for(let i=0;i<=k;i++){
  const unitId='context-'+i, parcel=scenario==='new_construction'||p===1?{...target,parcel:'0902'}:target;
  const subs=Array.from({length:p+1},(_,j)=>String(100+10*i+j));
  add(trans.observedUnits,unitId,subs,parcel);expected.unchanged.push(unitId);
 }
 const draft=draftFromReviewedVisura(trans),report=buildPracticeReport(draft);
 const shape=geometryProfiles[k],resultIds=[...expected.C,...expected.V], all=[...resultIds,...expected.unchanged];
 const geometry=all.map((unitId,i)=>({unitId,vertices:structuredClone(shape.vertices),
  placement:{floor:k===5?(i%2?'P1':'P2'):shape.floor,xMm:i*10000,yMm:0},
  ...(shape.calibration?{calibration:structuredClone(shape.calibration)}:{})}));
 const income=resultIds.map((unitId,i)=>{
  const {product,...fields}=incomeProfiles[(p+i)%incomeProfiles.length];
  return {unitId,declared:{...fields,zone:'SYNTH-1',sourceId:'synthetic-tariff'}};
 });
 return {trans,expected,shape,resultIds,all,session:{version:'0.1.0',kind:'synthetic-practice-session',request:{
  draft,expectedState:'research_candidate',expectedDigest:report.caseDigest,geometry,income}}};
}

export {geometryProfiles,incomeProfiles,acceptanceFixture};
