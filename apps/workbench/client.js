import {workbenchFetch} from '/api-transport.mjs';
// Copyright (c) 2026 Gian Paolo Franceschini. All rights reserved.
import {readSyntheticDxf,syntheticDxfExample} from '/synthetic-dxf.mjs';
import {reopenVerifiedArchive} from '/verified-archive-reopen.mjs';
import {validPlacement,syntheticFloorPlans} from '/synthetic-floor-plan.mjs';
import {diagnosticInventory,inventoryHeaders,inventoryCells} from '/diagnostic-inventory.mjs';
import {measureSyntheticPolygon,convertSyntheticPlanScale,syntheticPlanPreview} from '/synthetic-geometry.mjs';
import {guideFields,editGuidedDraft} from '/guided-draft.mjs';
import {draftFromReviewedVisura,reviewedVisuraExample} from '/reviewed-visura.mjs';
const byId=id=>document.getElementById(id);
const field=byId('case'),status=byId('status'),download=byId('download'),load=byId('load'),analyze=byId('analyze'),guide=byId('guide');
let report=null,busy=false,draft=null,geometryReport=null,incomeReport=null,appliedScale=null;
// [Codex] Keep only one prepared archive in memory, bound to exact declarations.
let preparedArchive=null;
// [Codex] Native draft download, bound to the exact editor text until invalidated.
let preparedDraft=null;
// [Codex] Prepare dossier asynchronously; use a native, repeatable download link.
let preparedDossier=null;
function discardPreparedDossier(){
  const link=byId('save-prepared-dossier');
  link.hidden=true;link.removeAttribute('href');
  if(preparedDossier)URL.revokeObjectURL(preparedDossier.url);
  preparedDossier=null;
}
function discardPreparedDraft(){
  const link=byId('save-prepared-draft');
  link.hidden=true;link.removeAttribute('href');
  if(preparedDraft)URL.revokeObjectURL(preparedDraft.url);
  preparedDraft=null;
}
let guidedReview=null;
// [Codex] Only one current historical diagnostic, tied to exact session and selected files.
let historicalPrepared=null;
function discardPreparedArchive(){
  discardHistorical();
  discardPreparedDossier();
  const link=byId('save-prepared-archive');
  link.hidden=true;link.removeAttribute('href');
  if(preparedArchive){URL.revokeObjectURL(preparedArchive.url);if(preparedArchive.previousUrl)URL.revokeObjectURL(preparedArchive.previousUrl);}
  preparedArchive=null;
}
function archiveDeclarationBody(){
  const session={version:'0.1.0',kind:'synthetic-practice-session',request:currentDeclarations()};
  guideFields(session.request.draft);
  const body=JSON.stringify(session);
  if(new TextEncoder().encode(body).length>256*1024)throw Error('too_large');
  return body;
}
const invalid=new Set();
const geometries=new Map(),incomes=new Map();
const incomeFields=['category','class','zone','consistency','tariff'];
let tariffSource='synthetic-tariff';
function setTariffSource(source='synthetic-tariff'){tariffSource=source;byId('income-source').textContent=source==='synthetic-catalog-v1'?'Catalogo di prova v1 (non ufficiale)':'Tariffa inventata dichiarata manualmente';}
const el=(tag,text)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;return e;};
function clear(){
  discardPreparedDraft();
  discardPreparedArchive();
  clearGuidedReview();
  byId('historical-before').value='';byId('historical-after').value='';
  byId('visura-result').textContent='Nessun confronto corrente.';
  report=null;byId('manual-docfa-download').disabled=true;byId('manual-docfa-worksheet').disabled=true;byId('manual-docfa-register-template').disabled=true;byId('manual-docfa-register-file').disabled=true;byId('manual-docfa-status').textContent='Nessuna verifica ufficiale effettuata.';byId('handoff-status').textContent='Analizza un caso sintetico.';resetGeometry();resetIncome();download.disabled=true;byId('save-session').disabled=true;byId('download-archive').disabled=true;byId('download-dossier').disabled=true;byId('summary').textContent='Nessun rapporto corrente.';
  byId('relation').textContent='—';byId('details').textContent='—';byId('operations').replaceChildren();byId('inventory').replaceChildren();
}
function refresh(){if(preparedDraft&&(busy||invalid.size||preparedDraft.text!==field.value))discardPreparedDraft();refreshGeometry();refreshIncome();refreshGuidedReview();refreshHistorical();byId('save-session').disabled=busy||invalid.size>0||report?.state!=='research_candidate';byId('download-archive').disabled=byId('save-session').disabled;byId('manual-docfa-download').disabled=byId('save-session').disabled;byId('manual-docfa-worksheet').disabled=byId('save-session').disabled;byId('manual-docfa-register-template').disabled=byId('save-session').disabled;byId('manual-docfa-register-file').disabled=byId('save-session').disabled;const handoffEnabled=!busy&&!invalid.size&&report?.state==='research_candidate';byId('handoff-target').disabled=!handoffEnabled;byId('handoff-download').disabled=!handoffEnabled;byId('geometry-handoff-download').disabled=!handoffEnabled;byId('download-dossier').disabled=busy||!report||report.diagnosticReportExportable!==true;for(const id of ['visura-check','visura-example','visura-claim','visura-file','visura-text'])byId(id).disabled=busy||invalid.size>0;analyze.disabled=busy||invalid.size>0;byId('save-draft').disabled=busy||invalid.size>0;for(const e of guide.querySelectorAll('input,select'))e.disabled=busy;}
function lock(value){if(value){discardPreparedDraft();discardPreparedArchive();}busy=value;byId('import-session').disabled=value;byId('import-draft').disabled=value;byId('reviewed-import').disabled=value;byId('reviewed-example').disabled=value;byId('reviewed-template').disabled=value;load.disabled=value;field.readOnly=value;byId('scenario').disabled=value;byId('open-guide').disabled=value;refresh();}
function resetGuide(){draft=null;invalid.clear();guide.replaceChildren();const option=el('option','Carica un caso nell’editor guidato');option.value='';byId('visura-claim').replaceChildren(option);byId('visura-text').value='';clearVisura();refresh();}
function showGuide(input){
  resetGuide();
  const rows=guideFields(input);
  draft=input;
  refreshVisuraClaims();
  let group='',section;
  for(const row of [...new Set(rows.map(r=>r.group))].flatMap(g=>rows.filter(r=>r.group===g))){
    if(group!==row.group){group=row.group;section=el('fieldset');section.append(el('legend',group));guide.append(section);}
    const label=el('label',row.label);
    const control=el(row.kind==='choice'?'select':'input');
    control.id='guide-'+row.key;label.htmlFor=control.id;
    if(row.kind==='choice'){
      for(const [v,t] of [['yes','Sì'],['no','No'],['unknown','Non accertato']]){
        const option=el('option',t);option.value=v;control.append(option);
      }
      control.value=row.value;
    }else{control.type='text';control.maxLength=32;control.autocomplete='off';control.value=row.value??'';}
    control.addEventListener('input',()=>{
      clear();
      try{
        draft=editGuidedDraft(draft,row.key,row.kind==='identifier'&&control.value===''?null:control.value);
        field.value=JSON.stringify(draft,null,2);refreshVisuraClaims();invalid.delete(row.key);control.removeAttribute('aria-invalid');
        status.textContent='Dati modificati: analisi da ripetere.';
      }catch{
        invalid.add(row.key);control.setAttribute('aria-invalid','true');
        status.textContent='Valore non valido: correggere prima dell’analisi.';
      }
      refresh();
    });
    section.append(label,control);
  }
  refresh();
}
async function request(path,options){
  const res=await workbenchFetch(path,options);
  if(!res.ok)throw Error('Richiesta non riuscita ('+res.status+').');
  return res.json();
}
load.addEventListener('click',async()=>{
  if(busy)return;clear();resetGuide();lock(true);
  try{const input=await request('/api/fixture/'+byId('scenario').value);field.value=JSON.stringify(input,null,2);showGuide(input);status.textContent='Esempio sintetico caricato. Le trascrizioni sono modificabili separatamente.';}
  catch{field.value='';resetGuide();status.textContent='Caricamento non riuscito.';}finally{lock(false);}
});
function openReviewed(input){
  const next=draftFromReviewedVisura(input);
  showGuide(next);field.value=JSON.stringify(next,null,2);
  status.textContent='Trascrizione sintetica caricata. Verifica separatamente inventario, copertura, presupposti ed evidenze.';
}
byId('reviewed-example').addEventListener('click',()=>{
  if(busy)return;clear();resetGuide();field.value='';
  try{openReviewed(reviewedVisuraExample(byId('scenario').value));}
  catch{resetGuide();status.textContent='Esempio non supportato.';}
});
byId('reviewed-template').addEventListener('click',()=>{
  if(busy)return;
  try{saveJson(reviewedVisuraExample(byId('scenario').value),'catasto-trascrizione-sintetica.json');status.textContent='Download modello sintetico richiesto.';}
  catch{status.textContent='Download non riuscito.';}
});
byId('reviewed-import').addEventListener('change',async event=>{
  if(busy)return;const file=event.target.files?.[0];event.target.value='';
  if(!file)return;clear();resetGuide();lock(true);field.value='';
  try{
    if(file.size>256*1024)throw Error('too_large');
    openReviewed(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer())));
  }catch{resetGuide();field.value='';status.textContent='Trascrizione non supportata: nessun dato caricato.';}
  finally{lock(false);}
});
byId('import-draft').addEventListener('change',async event=>{
  if(busy)return;
  const file=event.target.files?.[0];event.target.value='';
  if(!file)return;
  clear();resetGuide();lock(true);field.value='';
  try{
    if(file.size>256*1024)throw Error('too_large');
    const input=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer()));
    showGuide(input);field.value=JSON.stringify(input,null,2);
    status.textContent='Bozza sintetica importata. Analisi da eseguire.';
  }catch{resetGuide();status.textContent='Bozza non supportata: nessun dato caricato.';}finally{lock(false);}
});
byId('save-draft').addEventListener('click',()=>{
  if(busy||invalid.size)return;
  discardPreparedDraft();
  try{
    const text=field.value;
    if(new TextEncoder().encode(text).length>256*1024)throw Error('too_large');
    const input=JSON.parse(text);guideFields(input);
    const bytes=JSON.stringify(input,null,2);
    if(new TextEncoder().encode(bytes).length>256*1024)throw Error('too_large');
    const url=URL.createObjectURL(new Blob([bytes],{type:'application/json'}));
    preparedDraft={text,url};
    const link=byId('save-prepared-draft');link.href=url;link.hidden=false;
    status.textContent='Bozza pronta: premi Scarica bozza preparata.';
  }catch{discardPreparedDraft();status.textContent='Bozza non supportata: nessun download.';}
});
byId('save-prepared-draft').addEventListener('click',event=>{
  if(busy||invalid.size||!preparedDraft||preparedDraft.text!==field.value||
     event.currentTarget.href!==preparedDraft.url){
    event.preventDefault();discardPreparedDraft();status.textContent='Bozza non disponibile: ripeti la preparazione.';return;
  }
  status.textContent='Download bozza richiesto.';
});
field.addEventListener('input',()=>{resetGuide();clear();status.textContent='JSON modificato: riaprire l’editor guidato o analizzare.';});
byId('open-guide').addEventListener('click',()=>{
  if(busy)return;clear();
  // Never discard an invalid guided edit by silently loading the last valid JSON.
  if(invalid.size){status.textContent='Correggere i campi non validi oppure caricare un nuovo esempio.';return;}
  try{
    if(new TextEncoder().encode(field.value).length>256*1024)throw Error('too_large');
    showGuide(JSON.parse(field.value));status.textContent='Editor guidato aperto. Il formato non attesta la validità del caso.';
  }catch{resetGuide();status.textContent='JSON non supportato dall’editor guidato.';}
});
byId('scenario').addEventListener('change',()=>{field.value='';resetGuide();clear();status.textContent='Carica il nuovo esempio.';});
function showOperations(operations){
  const table=el('table'),head=el('thead'),tr=el('tr');
  for(const label of ['Operazione','Unità','Identificativi']){const th=el('th',label);th.scope='col';tr.append(th);}
  head.append(tr);table.append(head);
  const body=el('tbody');
  for(const op of operations){
    const line=el('tr');
    const ids=op.identifiers.map(r=>[r.identifier.sheet,r.identifier.parcel,r.identifier.subaltern??'—'].join('/')).join(', ');
    for(const value of [{S:'Soppressione',C:'Costituzione',V:'Variazione',unchanged:'Conservata'}[op.operation]??op.operation,op.unitId,ids])line.append(el('td',value));
    body.append(line);
  }
  table.append(body);if(operations.length)byId('operations').append(table);
}
// [Codex] The same before/after projection is used by the offline dossier.
function showInventory(){
  const target=byId('inventory');target.replaceChildren();
  const inventory=diagnosticInventory(report);
  if(!inventory){target.append(el('p','Nessun inventario diagnostico disponibile.'));return;}
  for(const [key,label] of [['before','Ante — identificativi osservati'],['after','Post — identificativi ipotizzati']]){
    const c=inventory.counts[key];target.append(el('h4',label),el('p',c.units+' unità / '+c.identifiers+' identificativi'));
    const table=el('table'),head=el('thead'),tr=el('tr');
    for(const label of inventoryHeaders){const th=el('th',label);th.scope='col';tr.append(th);}
    head.append(tr);table.append(head);const body=el('tbody');
    for(const row of inventory[key]){const line=el('tr');for(const value of inventoryCells(row))line.append(el('td',value));body.append(line);}
    table.append(body);table.dataset.phase=key;
    const wrapper=el('div');wrapper.style.overflowX='auto';table.style.minWidth='760px';wrapper.append(table);target.append(wrapper);
  }
}
function showCurrentReport(){
    byId('summary').textContent=report.state==='research_candidate'?'Ipotesi di ricerca: '+report.candidate.cause:'Bloccato — nessuna ipotesi disponibile.';
    byId('relation').textContent=report.relation??'Nessuna relazione di proposta.';
    showOperations(report.operations);showInventory();populateGeometryUnits();populateIncomeUnits();
    byId('details').textContent=JSON.stringify({warning:report.warning,operations:report.operations,evidence:report.evidence,source:report.source,blockers:report.blockers},null,2);
  download.disabled=report.diagnosticReportExportable!==true;
}
analyze.addEventListener('click',async()=>{
  if(busy||invalid.size)return;clear();lock(true);
  try{
    if(new TextEncoder().encode(field.value).length>256*1024)throw Error('Input troppo grande.');
    const input=JSON.parse(field.value);
    report=await request('/api/report',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(input)});
    showCurrentReport();
    status.textContent='Analisi diagnostica completata; nessuna approvazione.';
    download.disabled=report.diagnosticReportExportable!==true;
  }catch{clear();status.textContent='Analisi non riuscita. Controlla i dati e riprova.';}finally{lock(false);}
});
function saveJson(value,filename){saveFile(JSON.stringify(value,null,2),'application/json',filename);}
function saveFile(content,type,filename){
  let url,link;
  try{
    url=URL.createObjectURL(new Blob([content],{type}));
    link=document.createElement('a');link.href=url;link.download=filename;
    document.body.append(link);link.click();
  }finally{if(link)link.remove();if(url)setTimeout(()=>URL.revokeObjectURL(url),1000);}
}
download.addEventListener('click',()=>{
  if(!report||busy)return;
  try{
    saveJson(report,'catasto-rapporto-sintetico-non-ufficiale.json');
    status.textContent='Download richiesto; verificare il file locale.';
  }catch{status.textContent='Download non riuscito.';}
});

function dossierBody(){
  const body=JSON.stringify(currentDeclarations());
  if(new TextEncoder().encode(body).length>256*1024)throw Error('too_large');
  return body;
}
byId('save-prepared-dossier').addEventListener('click',event=>{
  try{
    if(busy||invalid.size||report?.diagnosticReportExportable!==true||!preparedDossier||
       preparedDossier.body!==dossierBody()||event.currentTarget.href!==preparedDossier.url)throw Error('stale');
    status.textContent='Download dossier richiesto; aprire localmente per stampare.';
  }catch{event.preventDefault();discardPreparedDossier();status.textContent='Dossier non disponibile: ripeti la preparazione.';}
});
byId('download-dossier').addEventListener('click',async()=>{
  if(!report||busy||invalid.size||report.diagnosticReportExportable!==true)return;
  lock(true);
  try{
    const body=dossierBody();
    const result=await request('/api/dossier',{method:'POST',headers:{'Content-Type':'application/json'},body});
    if(!result.ok||typeof result.html!=='string'||!result.html||body!==dossierBody())throw Error('blocked');
    const url=URL.createObjectURL(new Blob([result.html],{type:'text/html;charset=utf-8'}));
    preparedDossier={body,url};
    const link=byId('save-prepared-dossier');link.href=url;link.hidden=false;
    status.textContent='Dossier pronto: premi Scarica dossier preparato.';
  }catch{discardPreparedDossier();status.textContent='Dossier non disponibile: ripetere l’analisi.';}
  finally{lock(false);}
});
const visuraText=byId('visura-text'),visuraClaim=byId('visura-claim'),visuraResult=byId('visura-result');
function refreshVisuraClaims(){
  const previous=visuraClaim.value,option=el('option','Seleziona identificativo osservato');option.value='';
  visuraClaim.replaceChildren(option);
  for(const unit of draft.input.snapshot.units)for(const claim of unit.identifiers)if(claim.status==='observed'){
    const o=el('option',unit.id+' · '+claim.value.sheet+'/'+claim.value.parcel+'/'+(claim.value.subaltern??'—')+' · '+claim.id);
    o.value=claim.id;visuraClaim.append(o);
  }
  visuraClaim.value=[...visuraClaim.options].some(o=>o.value===previous)?previous:'';
}
function clearVisura(){visuraResult.textContent='Nessun confronto corrente.';}
visuraText.addEventListener('input',clearVisura);
visuraClaim.addEventListener('change',()=>{visuraText.value='';clearVisura();});
byId('visura-file').addEventListener('change',async event=>{
  const file=event.target.files?.[0];event.target.value='';
  if(!file||busy||invalid.size)return;
  clearVisura();visuraText.value='';lock(true);
  try{
    if(file.size>256*1024)throw Error('too_large');
    const value=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer()));
    visuraText.value=JSON.stringify(value,null,2);
  }catch{visuraResult.textContent='Trascrizione non leggibile.';}finally{lock(false);}
});
async function runVisura(example){
  if(busy||invalid.size)return;
  clearVisura();lock(true);
  if(example)visuraText.value='';
  try{
    if(new TextEncoder().encode(field.value).length>256*1024||new TextEncoder().encode(visuraText.value).length>256*1024)throw Error('too_large');
    if(!visuraClaim.value)throw Error('select_claim');
    const payload={draft:JSON.parse(field.value),claimId:visuraClaim.value};
    if(!example)Object.assign(payload,{version:'0.1.0',kind:'synthetic-visura-check',transcription:JSON.parse(visuraText.value)});
    const value=await request(example?'/api/visura-example':'/api/visura-check',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
    if(example){visuraText.value=JSON.stringify(value,null,2);visuraResult.textContent='Esempio derivato dal caso, non prova indipendente. Modifica o importa una trascrizione sintetica.';}
    else visuraResult.textContent=JSON.stringify(value,null,2);
  }catch{visuraResult.textContent='Confronto non eseguito: controlla il caso, l’ID e la trascrizione.';}finally{lock(false);}
}
byId('visura-example').addEventListener('click',()=>runVisura(true));
byId('visura-check').addEventListener('click',()=>runVisura(false));

function clearGeometryAnnex(){
  discardPreparedArchive();
  geometries.delete(byId('geometry-unit').value);geometryReport=null;byId('geometry-result').textContent='Nessuna misura corrente.';byId('geometry-download').disabled=true;
}
function resetScale(){
  appliedScale=null;
  for(const id of ['scale-vertices','scale-drawing','scale-mm'])byId(id).value='';
  byId('scale-status').textContent='Nessuna conversione.';
}
function resetGeometry(){
  byId('geometry-batch-status').textContent='Nessun import.';
  byId('dxf-status').textContent='Nessun DXF acquisito.';
  resetScale();resetPlacement();
  geometries.clear();
  const option=el('option','Analizza il caso');option.value='';
  byId('geometry-unit').replaceChildren(option);byId('geometry-vertices').value='';clearGeometryAnnex();refreshGeometry();
}
function populateGeometryUnits(){
  const option=el('option','Seleziona unità risultante o conservata');option.value='';
  byId('geometry-unit').replaceChildren(option);
  if(report?.state==='research_candidate')for(const op of [...report.operations.filter(o=>['C','V'].includes(o.operation)),...report.operations.filter(o=>o.operation==='unchanged')]){
    const row=el('option',(op.operation==='unchanged'?'Conservata (contesto)':op.operation)+' · '+op.unitId);row.value=op.unitId;byId('geometry-unit').append(row);
  }
  refreshGeometry();
}
function refreshPlanPreview(){
  const box=byId('geometry-preview');box.replaceChildren();
  const p=!invalid.size&&geometryReport?syntheticPlanPreview(report,geometryReport):null;
  if(!p){box.textContent='Nessun contorno misurato da mostrare.';return;}
  const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg');
  for(const [k,v] of Object.entries({viewBox:p.viewBox,width:'100%',height:'220',preserveAspectRatio:'xMidYMid meet',role:'img','aria-label':'Contorno geometrico sintetico non in scala di stampa'}))svg.setAttribute(k,v);
  for(const points of p.polygons??[p.points]){
    const polygon=document.createElementNS(ns,'polygon');
    for(const [k,v] of Object.entries({points,fill:'#e2eee9',stroke:'#245e4b','stroke-width':'2','vector-effect':'non-scaling-stroke'}))polygon.setAttribute(k,v);
    svg.append(polygon);
  }
  box.append(svg,el('p','Ingombro: '+p.widthMm+' × '+p.heightMm+' mm. Schema proporzionale; asse Y verso l’alto. Scala di stampa non verificata.'));
}
const placementIds=['placement-floor','placement-x','placement-y'];
function resetPlacement(p=null){
  [p?.floor,p?.xMm,p?.yMm].forEach((v,i)=>byId(placementIds[i]).value=v??'');
}
function readPlacement(){
  const [floor,x,y]=placementIds.map(id=>byId(id).value.trim());
  if(!floor&&!x&&!y)return null;
  if(!/^-?\d{1,8}$/.test(x)||!/^-?\d{1,8}$/.test(y))throw Error('invalid_placement');
  const p={floor,xMm:Number(x),yMm:Number(y)};
  if(!validPlacement(p))throw Error('invalid_placement');
  return p;
}
function refreshFloorPreview(){
  const box=byId('floor-preview');box.replaceChildren();
  const plans=syntheticFloorPlans(report,[...geometries.values()]);
  if(!plans){box.textContent='Nessuno schema corrente.';return;}
  if(!plans.floors.length)box.append(el('p','Nessuna posizione comune dichiarata.'));
  const ns='http://www.w3.org/2000/svg';
  for(const f of plans.floors){
    const svg=document.createElementNS(ns,'svg');
    for(const [k,v] of Object.entries({viewBox:f.viewBox,width:'100%',height:'220',role:'img','aria-label':'Schema sintetico per piano '+f.floor}))svg.setAttribute(k,v);
    box.append(el('h5','Piano '+f.floor+' — '+f.widthMm+' × '+f.heightMm+' mm'),svg);
    for(const u of f.units){
      for(const points of u.polygons){
        const polygon=document.createElementNS(ns,'polygon');
        for(const [k,v] of Object.entries({points,fill:u.color,'fill-opacity':'.65',stroke:'#245e4b','stroke-width':'2','vector-effect':'non-scaling-stroke'}))polygon.setAttribute(k,v);
        svg.append(polygon);
      }
      const legend=el('p',u.unitId+(u.operation==='unchanged'?' (conservata, solo contesto)':'')+' — X '+u.placement.xMm+' mm, Y '+u.placement.yMm+' mm');
      legend.style.borderLeft='12px solid '+u.color;legend.style.paddingLeft='6px';box.append(legend);
    }
    box.append(el('p',f.potentialOverlaps.length?'Possibili sovrapposizioni degli ingombri: '+f.potentialOverlaps.map(p=>p.join(' / ')).join('; '):'Nessuna intersezione positiva degli ingombri rilevata; non è verifica topologica.'));
  }
  box.append(el('p','Unità misurate senza posizione: '+(plans.unplaced.join(', ')||'nessuna')+'. Unità post senza geometria: '+(plans.missing.map(u=>u.unitId+' ('+u.operation+')').join(', ')||'nessuna')+'. Unità soppresse non rappresentate; completezza non attestata.'));
}
for(const id of placementIds)byId(id).addEventListener('input',()=>{clearGeometryAnnex();refreshGeometry();});
function refreshGeometry(){
  refreshPlanPreview();refreshFloorPreview();
  byId('geometry-count').textContent='Unità con misura corrente: '+geometries.size;
  const enabled=!busy&&!invalid.size&&report?.state==='research_candidate';
  byId('geometry-unit').disabled=!enabled;
  for(const id of ['geometry-example','geometry-multi-example','geometry-vertices','geometry-measure','scale-vertices','scale-drawing','scale-mm','scale-example','scale-convert',...placementIds])byId(id).disabled=!enabled||!byId('geometry-unit').value;
  byId('geometry-download').disabled=!enabled||!geometryReport;
  byId('cad-contour-download').disabled=!enabled||!geometryReport||!['C','V'].includes(geometryReport.operation);
  byId('geometry-batch-template').disabled=!enabled;
  byId('geometry-batch-file').disabled=!enabled;
  const dxfEnabled=enabled&&!!byId('geometry-unit').value&&!geometries.has(byId('geometry-unit').value);
  byId('dxf-unit').disabled=!dxfEnabled;byId('dxf-file').disabled=!dxfEnabled||!byId('dxf-unit').value;byId('dxf-example').disabled=busy;
  if(guidedReview)refreshGuidedReview();
}
byId('geometry-unit').addEventListener('change',()=>{
  byId('dxf-status').textContent='Nessun DXF acquisito per questa selezione.';
  resetScale();
  geometryReport=geometries.get(byId('geometry-unit').value)??null;
  resetPlacement(geometryReport?.placement);
  if(geometryReport?.calibration){
    appliedScale=geometryReport.calibration;
    byId('scale-vertices').value=JSON.stringify(appliedScale.vertices);
    byId('scale-drawing').value=String(appliedScale.drawingLength);
    byId('scale-mm').value=String(appliedScale.actualLengthMm);
    byId('scale-status').textContent='Conversione dichiarata ripristinata. Scala non verificata.';
  }
  byId('geometry-vertices').value=geometryReport?JSON.stringify(geometryReport.vertices,null,2):'';
  byId('geometry-result').textContent=geometryReport?'Area geometrica: '+geometryReport.areaM2+' m²; perimetro: '+geometryReport.perimeterMm+' mm. Non catastale.':'Nessuna misura corrente.';
  refreshGeometry();
});
byId('geometry-vertices').addEventListener('input',()=>{appliedScale=null;byId('scale-status').textContent='Vertici in mm modificati manualmente.';clearGeometryAnnex();refreshGeometry();});
// [Codex] Local file only; successful topology check precedes any editor change.
byId('dxf-example').addEventListener('click',()=>{if(!busy)saveFile(syntheticDxfExample(),'application/dxf','contorno-sintetico-mm.dxf');});
byId('dxf-unit').addEventListener('change',refreshGeometry);
byId('dxf-file').addEventListener('change',async event=>{
  const file=event.target.files?.[0];event.target.value='';
  const unitId=byId('geometry-unit').value,unit=byId('dxf-unit').value;
  if(!file||busy||invalid.size||report?.state!=='research_candidate'||!unitId||geometries.has(unitId))return;
  lock(true);
  try{
    if(file.size>65536)throw Error('dimensione non supportata');
    const parsed=readSyntheticDxf(new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer()),unit);
    if(!parsed.ok)throw Error(parsed.error);
    const retained=report.operations.some(o=>o.unitId===unitId&&o.operation==='unchanged');
    const checked=measureSyntheticPolygon(report,unitId,parsed.vertices,null,retained);
    if(checked.state!=='measured')throw Error(checked.blocker);
    resetScale();resetPlacement();
    byId('geometry-vertices').value=JSON.stringify(parsed.vertices,null,2);
    clearGeometryAnnex();
    byId('dxf-status').textContent='Contorni caricati: '+parsed.contourCount+'; origine locale traslata da '+parsed.originMm.join(', ')+' mm. Area di anteprima '+checked.areaM2+' m². Verifica i vertici, dichiara la posizione se necessaria e premi Misura contorno. Nessuna scala o provenienza ufficiale attestata.';
  }catch(e){byId('dxf-status').textContent='DXF respinto: '+e.message+'. Nessuna misura modificata.';}
  finally{lock(false);}
});
const canConvertScale=()=>!busy&&!invalid.size&&report?.state==='research_candidate'&&!!byId('geometry-unit').value;
for(const id of ['scale-vertices','scale-drawing','scale-mm'])byId(id).addEventListener('input',()=>{byId('scale-status').textContent='Parametri modificati; nessuna nuova conversione applicata.';});
byId('scale-example').addEventListener('click',()=>{
  if(!canConvertScale())return;
  byId('scale-vertices').value=JSON.stringify([[-20,-10],[20,-10],[20,10],[-20,10]]);
  byId('scale-drawing').value='40';byId('scale-mm').value='4000';
  byId('scale-status').textContent='Esempio caricato; conversione non ancora applicata.';
});
byId('scale-convert').addEventListener('click',()=>{
  if(!canConvertScale())return;
  try{
    const raw=byId('scale-vertices').value,a=byId('scale-drawing').value,b=byId('scale-mm').value;
    if(raw.length>16384||!/^\d{1,8}$/.test(a)||!/^\d{1,8}$/.test(b))throw Error('invalid_input');
    const declaration={vertices:JSON.parse(raw),drawingLength:Number(a),actualLengthMm:Number(b)};
    const converted=convertSyntheticPlanScale(declaration);
    if(!converted.ok){byId('scale-status').textContent='Conversione bloccata: '+converted.blocker;return;}
    appliedScale=declaration;
    byId('geometry-vertices').value=JSON.stringify(converted.vertices,null,2);
    clearGeometryAnnex();refreshGeometry();
    byId('scale-status').textContent='Vertici in mm sostituiti; misura il nuovo contorno. Scala non verificata.';
  }catch{byId('scale-status').textContent='Dati di conversione non validi.';}
});
byId('geometry-example').addEventListener('click',()=>{
  if(busy||invalid.size||!report||!byId('geometry-unit').value)return;
  resetScale();
  byId('geometry-vertices').value=JSON.stringify([[0,0],[4000,0],[4000,1000],[2000,1000],[2000,3000],[0,3000]],null,2);
  clearGeometryAnnex();refreshGeometry();
});
byId('geometry-multi-example').addEventListener('click',()=>{
  if(busy||invalid.size||!report||!byId('geometry-unit').value)return;
  resetScale();
  byId('geometry-vertices').value=JSON.stringify([[[0,0],[4000,0],[4000,2000],[0,2000]],[[5000,0],[7000,0],[7000,1000],[5000,1000]]],null,2);
  clearGeometryAnnex();refreshGeometry();
});
byId('geometry-measure').addEventListener('click',()=>{
  if(busy||invalid.size||!report||!byId('geometry-unit').value)return;
  clearGeometryAnnex();
  try{
    const raw=byId('geometry-vertices').value;
    if(raw.length>16384)throw Error('too_large');
    const placement=readPlacement();
    const measured=measureSyntheticPolygon(report,byId('geometry-unit').value,JSON.parse(raw),appliedScale,placement!==null);
    if(measured.state==='measured'){
      if(placement)measured.placement=placement;
      geometryReport=measured;geometries.set(measured.unitId,measured);
      byId('geometry-result').textContent='Area geometrica: '+measured.areaM2+' m²; perimetro: '+measured.perimeterMm+' mm. Non catastale.';
    }else byId('geometry-result').textContent='Contorno bloccato: '+measured.blocker;
  }catch{byId('geometry-result').textContent='Contorno JSON o posizione comune non validi.';}
  refreshGeometry();
});
byId('geometry-download').addEventListener('click',()=>{
  if(busy||invalid.size||!geometryReport||geometryReport.caseDigest!==report?.caseDigest)return;
  try{saveJson(geometryReport,'catasto-annesso-geometrico-sintetico.json');status.textContent='Download annesso geometrico richiesto.';}
  catch{status.textContent='Download non riuscito.';}
});

// [Codex] Replayed local DXF; no identifiers or inferred placement in the drawing.
byId('cad-contour-download').addEventListener('click',async()=>{
  if(busy||invalid.size||!geometryReport||!['C','V'].includes(geometryReport.operation))return;
  const unitId=geometryReport.unitId,digest=report?.caseDigest;
  lock(true);
  try{
    const session={version:'0.1.0',kind:'synthetic-practice-session',request:currentDeclarations()};
    const body=JSON.stringify({session,unitId});
    if(new TextEncoder().encode(body).length>256*1024)throw Error('too_large');
    const result=await request('/api/cad-contour',{method:'POST',headers:{'Content-Type':'application/json'},body});
    if(!result.ok||result.caseDigest!==digest||result.unitId!==unitId||result.official!==false||result.coordinateUnit!=='mm'||typeof result.dxf!=='string')throw Error('blocked');
    saveFile(result.dxf,'application/dxf','catasto-contorno-locale-mm-non-ufficiale.dxf');
    status.textContent='Download DXF richiesto: contorno locale in mm, nessuna posizione o scala verificata.';
  }catch{status.textContent='DXF non disponibile: verifica la misura corrente.';}
  finally{lock(false);}
});
byId('handoff-target').addEventListener('change',()=>{byId('handoff-status').textContent='Destinatario selezionato.';});
byId('handoff-download').addEventListener('click',async()=>{
  if(busy||invalid.size||report?.state!=='research_candidate')return;
  const digest=report.caseDigest,target=byId('handoff-target').value;
  lock(true);
  try{
    const payload={target,draft:JSON.parse(field.value)};
    if(new TextEncoder().encode(JSON.stringify(payload)).length>256*1024)throw Error('too_large');
    const result=await request('/api/handoff',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
    if(!result.ok||result.handoff?.caseDigest!==digest||result.handoff?.target!==target)throw Error('blocked');
    saveJson(result.handoff,'catasto-handoff-'+target+'-sintetico.json');
    byId('handoff-status').textContent='Download richiesto: interscambio non ufficiale, importatore destinatario non validato.';
  }catch{byId('handoff-status').textContent='Interscambio bloccato: nessun file generato.';}
  finally{lock(false);}
});

function clearIncome(){discardPreparedArchive();incomes.delete(byId('income-unit').value);incomeReport=null;byId('income-result').textContent='Nessun calcolo corrente.';}
function resetIncome(){
  incomes.clear();setTariffSource();
  const option=el('option','Analizza il caso');option.value='';
  byId('income-unit').replaceChildren(option);
  for(const k of incomeFields)byId('income-'+k).value='';
  clearIncome();refreshIncome();
}
function populateIncomeUnits(){
  const option=el('option','Seleziona unità risultante');option.value='';
  byId('income-unit').replaceChildren(option);
  if(report?.state==='research_candidate')for(const op of report.operations)if(['C','V'].includes(op.operation)){
    const row=el('option',op.operation+' · '+op.unitId);row.value=op.unitId;byId('income-unit').append(row);
  }
  refreshIncome();
}
function refreshIncome(){
  byId('income-count').textContent='Unità con calcolo corrente: '+incomes.size;
  const enabled=!busy&&!invalid.size&&report?.state==='research_candidate';
  byId('income-unit').disabled=!enabled;
  for(const k of [...incomeFields,'example','calculate','lookup'])byId('income-'+k).disabled=!enabled||!byId('income-unit').value;
  byId('income-download').disabled=!enabled||!incomeReport;
  if(guidedReview)refreshGuidedReview();
}
byId('income-unit').addEventListener('change',()=>{
  incomeReport=incomes.get(byId('income-unit').value)??null;
  const d=incomeReport?.declared;
  setTariffSource(d?.sourceId);
  [d?.category,d?.classNumber,d?.zone,d?.consistency,d?.tariff].forEach((v,i)=>byId('income-'+incomeFields[i]).value=v??'');
  byId('income-result').textContent=incomeReport?'Prodotto esatto: € '+incomeReport.exactProductEur+' (simulazione, non rendita ufficiale).':'Nessun calcolo corrente.';
  refreshIncome();
});
for(const k of incomeFields)byId('income-'+k).addEventListener('input',()=>{
  // A changed lookup key must never silently reuse a catalog-derived price as manual input.
  if(k!=='consistency'){
    if(k!=='tariff'&&tariffSource==='synthetic-catalog-v1')byId('income-tariff').value='';
    setTariffSource();
  }
  clearIncome();refreshIncome();
});
byId('income-lookup').addEventListener('click',async()=>{
  if(busy||invalid.size||report?.state!=='research_candidate'||!byId('income-unit').value)return;
  const unitId=byId('income-unit').value,digest=report.caseDigest;
  const [category,classNumber,zone]=incomeFields.slice(0,3).map(k=>byId('income-'+k).value.trim());
  clearIncome();setTariffSource();byId('income-tariff').value='';
  lock(true);
  try{
    const payload={draft:JSON.parse(field.value),unitId,zone,category,classNumber};
    const result=await request('/api/tariff-lookup',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
    if(!result.ok||result.caseDigest!==digest||result.unitId!==unitId||result.row?.sourceId!=='synthetic-catalog-v1')throw Error('blocked');
    byId('income-tariff').value=result.row.tariff;setTariffSource(result.row.sourceId);
    byId('income-result').textContent='Tariffa di prova trovata. Dichiara la consistenza e calcola.';
  }catch{byId('income-result').textContent='Nessuna tariffa di prova univoca per la chiave dichiarata.';}
  finally{lock(false);}
});
byId('income-example').addEventListener('click',()=>{
  if(busy||invalid.size||report?.state!=='research_candidate'||!byId('income-unit').value)return;
  setTariffSource();
  ['A/2','2','SYNTH-1','4.5','123.4567'].forEach((v,i)=>byId('income-'+incomeFields[i]).value=v);
  clearIncome();refreshIncome();
});
byId('income-calculate').addEventListener('click',async()=>{
  if(busy||invalid.size||report?.state!=='research_candidate'||!byId('income-unit').value)return;
  clearIncome();
  const unitId=byId('income-unit').value,digest=report.caseDigest;
  const [category,classNumber,zone,consistency,tariff]=incomeFields.map(k=>byId('income-'+k).value.trim());
  const unit={A:'vani',B:'m3',C:'m2'}[category[0]];
  lock(true);
  try{
    const payload={draft:JSON.parse(field.value),unitId,declared:{category,classNumber,zone,consistency,tariff,unit,sourceId:tariffSource}};
    if(new TextEncoder().encode(JSON.stringify(payload)).length>256*1024)throw Error('too_large');
    const result=await request('/api/income',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
    if(!result.ok||result.worksheet?.caseDigest!==digest||result.worksheet?.unitId!==unitId)throw Error('blocked');
    incomeReport=result.worksheet;incomes.set(unitId,incomeReport);
    byId('income-result').textContent='Prodotto esatto: € '+incomeReport.exactProductEur+' (simulazione, non rendita ufficiale).';
  }catch{byId('income-result').textContent='Calcolo bloccato: controlla categoria, classe, zona sintetica e valori positivi.';}
  finally{lock(false);}
});
byId('income-download').addEventListener('click',()=>{
  if(busy||invalid.size||!incomeReport||incomeReport.caseDigest!==report?.caseDigest||incomeReport.unitId!==byId('income-unit').value)return;
  saveJson(incomeReport,'catasto-annesso-estimativo-sintetico.json');
});

function currentDeclarations(){
  return {draft:JSON.parse(field.value),expectedState:report.state,expectedDigest:report.caseDigest,
    geometry:[...geometries.values()].map(a=>({unitId:a.unitId,vertices:a.vertices,...(a.calibration?{calibration:a.calibration}:{}),...(a.placement?{placement:a.placement}:{})})),
    income:[...incomes.values()].map(a=>({unitId:a.unitId,declared:a.declared}))};
}
// [Codex] Import a batch of declarations for the current case, without overwriting existing measures.
byId('geometry-batch-template').addEventListener('click',()=>{
  if(busy||invalid.size||report?.state!=='research_candidate')return;
  const geometry=report.operations.filter(o=>['C','V','unchanged'].includes(o.operation)&&!geometries.has(o.unitId)).map(o=>({
    unitId:o.unitId,vertices:[],...(o.operation==='unchanged'?{placement:{floor:'',xMm:null,yMm:null}}:{})
  }));
  if(!geometry.length){byId('geometry-batch-status').textContent='Tutte le unità hanno una misura corrente.';return;}
  saveJson({version:'0.1.0',kind:'synthetic-geometry-declarations',caseDigest:report.caseDigest,geometry},'catasto-geometrie-da-compilare.json');
  byId('geometry-batch-status').textContent='Modello richiesto: compilare vertici e posizioni; rimuovere le righe vuote.';
});
byId('geometry-batch-file').addEventListener('change',async event=>{
  const file=event.target.files?.[0];event.target.value='';
  if(!file||busy||invalid.size||report?.state!=='research_candidate')return;
  lock(true);
  try{
    if(file.size>256*1024)throw Error('too_large');
    const batch=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer()));
    const session={version:'0.1.0',kind:'synthetic-practice-session',request:currentDeclarations()};
    const body=JSON.stringify({session,batch});
    if(new TextEncoder().encode(body).length>256*1024)throw Error('too_large');
    const result=await request('/api/geometry-batch',{method:'POST',headers:{'Content-Type':'application/json'},body});
    if(!result.ok||result.report?.caseDigest!==report.caseDigest||!Array.isArray(result.geometry)||!Number.isSafeInteger(result.added)||result.added<1||result.geometry.length!==geometries.size+result.added)throw Error('blocked');
    const newMeasures=result.geometry.filter(a=>!geometries.has(a.unitId));
    if(newMeasures.length!==result.added)throw Error('blocked');
    for(const a of newMeasures)geometries.set(a.unitId,a);
    // Keep a currently selected editor (including any unmeasured work) untouched
    // unless this import added its measurement or there is no selection.
    const selected=byId('geometry-unit').value;
    if(!selected||newMeasures.some(a=>a.unitId===selected)){
      byId('geometry-unit').value=selected||newMeasures[0].unitId;
      byId('geometry-unit').dispatchEvent(new Event('change'));
    }
    byId('geometry-batch-status').textContent='Import completato: '+result.added+' nuove misure ricalcolate. Nessuna approvazione.';
  }catch{byId('geometry-batch-status').textContent='Import bloccato: nessuna misura aggiunta. Verifica digest, unità, vertici e posizioni.';}
  finally{lock(false);}
});
// [Codex] Separate versioned handoff; does not change existing ZIP bytes.
byId('geometry-handoff-download').addEventListener('click',async()=>{
  if(busy||invalid.size||report?.state!=='research_candidate')return;
  const target=byId('handoff-target').value,digest=report.caseDigest;
  lock(true);
  try{
    const session={version:'0.1.0',kind:'synthetic-practice-session',request:currentDeclarations()};
    const body=JSON.stringify({target,session});
    if(new TextEncoder().encode(body).length>256*1024)throw Error('too_large');
    const result=await request('/api/geometry-handoff',{method:'POST',headers:{'Content-Type':'application/json'},body});
    if(!result.ok||result.handoff?.caseDigest!==digest||result.handoff?.target!==target||result.handoff?.version!=='0.2.0')throw Error('blocked');
    saveJson(result.handoff,'catasto-geometria-'+target+'-sintetica.json');
    byId('handoff-status').textContent='Download geometrico richiesto: solo unità risultanti, importatore non validato.';
  }catch{byId('handoff-status').textContent='Interscambio geometrico bloccato: nessun file generato.';}
  finally{lock(false);}
});
async function replaySession(session){
  const body=JSON.stringify(session);
  if(new TextEncoder().encode(body).length>256*1024)throw Error('too_large');
  const result=await request('/api/session',{method:'POST',headers:{'Content-Type':'application/json'},body});
  if(!result.ok||result.report?.state!=='research_candidate'||!Array.isArray(result.geometry)||!Array.isArray(result.income))throw Error('blocked');
  return result;
}
// [Codex] One local download, all members rebuilt from current declarations.
// [Codex] Generate a fresh non-official worklist; never import into DOCFA.
async function downloadManualReview(printable=false){
  if(busy||invalid.size||report?.state!=='research_candidate')return;
  lock(true);
  try{
    const session={version:'0.1.0',kind:'synthetic-practice-session',request:currentDeclarations()};
    const body=JSON.stringify(session);
    if(new TextEncoder().encode(body).length>256*1024)throw Error('too_large');
    const result=await request(printable?'/api/manual-docfa-worksheet':'/api/manual-docfa-worklist',{method:'POST',headers:{'Content-Type':'application/json'},body});
    const w=result.worklist;
    if(!result.ok||w?.caseDigest!==report.caseDigest||w.officialValidation!==false||w.officialExport!==false)throw Error('blocked');
    if(printable){if(typeof result.worksheetHtml!=='string')throw Error('blocked');saveFile(result.worksheetHtml,'text/html;charset=utf-8','catasto-scheda-confronto-docfa-non-ufficiale.html');}
    else saveJson(w,'catasto-promemoria-verifica-docfa-non-ufficiale.json');
    byId('manual-docfa-status').textContent='Promemoria scaricato su richiesta. Al momento del download: geometrie mancanti '+w.gaps.geometry.length+', posizioni mancanti '+w.gaps.placement.length+', simulazioni mancanti '+w.gaps.income.length+', possibili sovrapposizioni '+w.gaps.potentialOverlaps.length+'. Verifiche ufficiali tutte aperte.';
  }catch{byId('manual-docfa-status').textContent='Promemoria non disponibile: controlla caso e annessi.';}
  finally{lock(false);}
}
byId('manual-docfa-download').addEventListener('click',()=>downloadManualReview(false));
byId('manual-docfa-worksheet').addEventListener('click',()=>downloadManualReview(true));
// [Codex] Fingerprint only: file bytes never leave this handler or enter a session.
const sourceFile=byId('docfa-source-file'),sourceHash=byId('docfa-source-hash'),sourceStatus=byId('docfa-source-status'),sourceClear=byId('docfa-source-clear');
sourceClear.addEventListener('click',()=>{
  sourceFile.value='';sourceHash.value='';sourceStatus.textContent='Nessuna impronta calcolata.';
});
sourceFile.addEventListener('change',async()=>{
  const file=sourceFile.files?.[0];
  sourceFile.value='';sourceHash.value='';
  if(!file){sourceStatus.textContent='Nessuna impronta calcolata.';return;}
  sourceFile.disabled=true;sourceClear.disabled=true;
  sourceStatus.textContent='Calcolo locale in corso…';
  try{
    if(file.size===0||file.size>64*1024*1024||!globalThis.crypto?.subtle)throw Error('invalid_file');
    const bytes=await file.arrayBuffer();
    if(bytes.byteLength!==file.size)throw Error('incomplete_file');
    const hash=await globalThis.crypto.subtle.digest('SHA-256',bytes);
    sourceHash.value=Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('');
    sourceStatus.textContent='Impronta calcolata localmente ('+file.size+' byte). Provenienza e vigenza non verificate.';
  }catch{sourceStatus.textContent='Impronta non disponibile: file vuoto, oltre 64 MiB, non leggibile o contesto non supportato.';}
  finally{sourceFile.disabled=false;sourceClear.disabled=false;}
});
// [Codex] Guided observations use the same server-issued template and register validator.
// Keep the original declaration body, never silently rebind observations to another session.
const guidedEnvLabels={date:'Data della prova (AAAA-MM-GG)',docfaVersion:'Versione DOCFA',province:'Provincia / archivio',archiveSha256:'SHA-256 archivio',specificationReference:'Riferimento specifica',localRunReference:'Riferimento prova locale'};
const guidedCheckLabels={territory_and_identifiers:'Territorio, identificativi e titolarità',cause_and_documents:'Causale, atti ed evidenze',drawings:'Disegni, scala e poligoni',classification:'Classamento, consistenza e rendita',official_forms:'Modelli ufficiali',official_validation:'Collaudo locale ufficiale'};
const guidedStates={unrecorded:'Non registrato',match_declared:'Concordanza dichiarata',difference_declared:'Difformità dichiarata',not_applicable_declared:'Non applicabile (dichiarato)'};
function clearGuidedReview(){
  guidedReview=null;
  byId('guided-review-fields').hidden=true;
  byId('guided-review-fields').disabled=true;
  byId('guided-review-environment').replaceChildren();
  byId('guided-review-observations').replaceChildren();
  byId('guided-review-status').textContent='Nessun modello guidato aperto.';
}
function guidedReviewCurrent(){
  try{return !!guidedReview&&!guidedReview.stale&&report?.state==='research_candidate'&&!invalid.size&&archiveDeclarationBody()===guidedReview.body;}
  catch{return false;}
}
function refreshGuidedReview(){
  const eligible=!busy&&!invalid.size&&report?.state==='research_candidate';
  byId('guided-review-open').disabled=!eligible;
  byId('guided-review-import').disabled=!eligible;
  const current=guidedReviewCurrent();
  byId('guided-review-fields').disabled=!eligible||!current;
  if(guidedReview&&!current){guidedReview.stale=true;byId('guided-review-status').textContent='Sessione modificata: modello non utilizzabile. Apri un nuovo modello.';}
}
function guidedInput(parent,id,label,max){
  const control=el('input');control.id=id;control.maxLength=max;control.autocomplete='off';control.spellcheck=false;
  const l=el('label',label);l.htmlFor=id;parent.append(l,control);return control;
}
function renderGuidedReview(template,body){
  clearGuidedReview();
  const env=byId('guided-review-environment'),rows=byId('guided-review-observations');
  const envControls={};
  for(const [key,label] of Object.entries(guidedEnvLabels))envControls[key]=guidedInput(env,'guided-env-'+key,label,key==='archiveSha256'?64:240);
  const observationControls=template.observations.map((o,index)=>{
    const section=el('fieldset');section.append(el('legend',guidedCheckLabels[o.id]??o.id));
    const state=el('select');state.id='guided-state-'+index;
    const label=el('label','Esito dichiarato');label.htmlFor=state.id;
    for(const [key,labelText] of Object.entries(guidedStates)){const option=el('option',labelText);option.value=key;state.append(option);}
    section.append(label,state);
    const evidence=guidedInput(section,'guided-evidence-'+index,'Riferimento evidenza sintetica',240);
    const note=guidedInput(section,'guided-note-'+index,'Nota del riscontro',1000);
    function update(){const absent=state.value==='unrecorded';evidence.disabled=absent;note.disabled=absent;if(absent){evidence.value='';note.value='';}}
    state.addEventListener('change',update);update();rows.append(section);
    return {id:o.id,state,evidence,note};
  });
  guidedReview={template,body,envControls,observationControls};
  byId('guided-review-fields').hidden=false;
  byId('guided-review-status').textContent='Modello aperto: tutti i riscontri non registrati.';
}
byId('guided-review-open').addEventListener('click',async()=>{
  if(busy||invalid.size||report?.state!=='research_candidate')return;
  clearGuidedReview();lock(true);
  try{
    const body=archiveDeclarationBody();
    const result=await request('/api/manual-docfa-register-template',{method:'POST',headers:{'Content-Type':'application/json'},body});
    const t=result.template;
    if(!result.ok||t?.caseDigest!==report.caseDigest||typeof t.snapshotDigest!=='string'||!Array.isArray(t.observations)||t.observations.length!==6||t.observations.some(o=>!Object.hasOwn(guidedCheckLabels,o.id)||o.state!=='unrecorded'))throw Error('blocked');
    renderGuidedReview(t,body);
  }catch{byId('guided-review-status').textContent='Modello non disponibile: controlla sessione e annessi.';}
  finally{lock(false);}
});
// [Codex] Resume only a complete, reproducible diagnostic record. Do not trust derived fields.
const reviewCanonical=x=>JSON.stringify(x,(_,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
byId('guided-review-import').addEventListener('change',async event=>{
  const file=event.target.files?.[0];event.target.value='';
  if(!file||busy||invalid.size||report?.state!=='research_candidate')return;
  lock(true);
  try{
    if(file.size>128*1024)throw Error('too_large');
    const candidate=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer()));
    if(candidate?.kind!=='synthetic-manual-docfa-observation-record'||candidate.version!=='0.1.0')throw Error('invalid_record');
    const body=archiveDeclarationBody();
    const observations={version:'0.1.0',kind:'synthetic-manual-docfa-observations',caseDigest:candidate.caseDigest,snapshotDigest:candidate.snapshotDigest,environment:candidate.environment,observations:candidate.observations};
    const payload=JSON.stringify({session:JSON.parse(body),observations});
    if(new TextEncoder().encode(payload).length>256*1024)throw Error('too_large');
    const result=await request('/api/manual-docfa-register-check',{method:'POST',headers:{'Content-Type':'application/json'},body:payload});
    const record=result.record;
    if(!result.ok||record?.caseDigest!==report.caseDigest||record.officialValidation!==false||record.officialExport!==false||record.signature!==false||record.submission!==false||
       reviewCanonical(record)!==reviewCanonical(candidate)||body!==archiveDeclarationBody())throw Error('blocked');
    // Only regenerated server values reach the form; the case and annexes are not mutated.
    renderGuidedReview({...observations,environment:record.environment,observations:record.observations},body);
    for(const [key,control] of Object.entries(guidedReview.envControls))control.value=record.environment[key];
    for(const control of guidedReview.observationControls){
      const observation=record.observations.find(o=>o.id===control.id);
      control.state.value=observation.state;
      control.state.dispatchEvent(new Event('change'));
      control.evidence.value=observation.evidenceReference;
      control.note.value=observation.note;
    }
    byId('guided-review-status').textContent='Registro riaperto e ricalcolato: puoi proseguire i riscontri dichiarati. Nessuna verifica ufficiale attestata.';
  }catch{byId('guided-review-status').textContent='Registro non riapribile: formato, risultati o sessione non corrispondenti. Pratica e modello precedente invariati.';}
  finally{lock(false);}
});
byId('guided-review-copy-hash').addEventListener('click',()=>{
  if(busy||!guidedReviewCurrent())return;
  if(/^[0-9a-f]{64}$/.test(sourceHash.value)){guidedReview.envControls.archiveSha256.value=sourceHash.value;byId('guided-review-status').textContent='Impronta copiata su richiesta; provenienza non verificata.';}
  else byId('guided-review-status').textContent='Calcola prima l’impronta di un archivio di riferimento.';
});
byId('guided-review-save').addEventListener('click',async()=>{
  if(busy||!guidedReviewCurrent())return;
  const g=guidedReview;
  const observations={...g.template,environment:Object.fromEntries(Object.entries(g.envControls).map(([k,v])=>[k,v.value.trim()])),
    observations:g.observationControls.map(o=>({id:o.id,state:o.state.value,evidenceReference:o.evidence.value.trim(),note:o.note.value.trim()}))};
  lock(true);
  try{
    const body=JSON.stringify({session:JSON.parse(g.body),observations});
    if(new TextEncoder().encode(body).length>256*1024)throw Error('too_large');
    const result=await request('/api/manual-docfa-register-check',{method:'POST',headers:{'Content-Type':'application/json'},body});
    const r=result.record;
    if(!result.ok||r?.caseDigest!==g.template.caseDigest||r.snapshotDigest!==g.template.snapshotDigest||r.officialValidation!==false||r.officialExport!==false||r.signature!==false||r.submission!==false||!guidedReviewCurrent())throw Error('blocked');
    saveJson(r,'catasto-registro-riscontri-non-ufficiale.json');
    byId('guided-review-status').textContent='Registro controllato: '+r.counts.unrecorded+' non registrati, '+r.counts.difference_declared+' difformità dichiarate. Nessuna verifica ufficiale attestata.';
  }catch{byId('guided-review-status').textContent='Registro non accettato: completa ambiente, note ed evidenze per ogni riscontro dichiarato. Pratica invariata.';}
  finally{lock(false);}
});
// [Codex] Review observations are exported separately; they never mutate the practice.
async function reviewRegister(file=null){
  if(busy||invalid.size||report?.state!=='research_candidate')return;
  lock(true);
  try{
    const session={version:'0.1.0',kind:'synthetic-practice-session',request:currentDeclarations()};
    let payload=session;
    if(file){
      if(file.size>32*1024)throw Error('too_large');
      const observations=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer()));
      payload={session,observations};
    }
    const body=JSON.stringify(payload);
    if(new TextEncoder().encode(body).length>256*1024)throw Error('too_large');
    const result=await request(file?'/api/manual-docfa-register-check':'/api/manual-docfa-register-template',{method:'POST',headers:{'Content-Type':'application/json'},body});
    if(!result.ok)throw Error('blocked');
    if(file){
      const r=result.record;
      if(r?.caseDigest!==report.caseDigest||r.officialValidation!==false||r.officialExport!==false||r.signature!==false||r.submission!==false)throw Error('blocked');
      saveJson(r,'catasto-registro-riscontri-non-ufficiale.json');
      byId('manual-docfa-status').textContent='Registro controllato e scaricato: '+r.counts.unrecorded+' riscontri non registrati, '+r.counts.difference_declared+' difformità dichiarate. Nessuna verifica ufficiale attestata.';
    }else{
      if(result.template?.caseDigest!==report.caseDigest||typeof result.template.snapshotDigest!=='string')throw Error('blocked');
      saveJson(result.template,'catasto-riscontri-da-compilare.json');
      byId('manual-docfa-status').textContent='Modello scaricato. Conserva la sessione corrente e compila soltanto riscontri sintetici.';
    }
  }catch{byId('manual-docfa-status').textContent='Registro non accettato: formato, evidenze o sessione/annessi non corrispondenti. Pratica invariata.';}
  finally{lock(false);}
}
byId('manual-docfa-register-template').addEventListener('click',()=>reviewRegister());
byId('manual-docfa-register-file').addEventListener('change',event=>{
  const file=event.target.files?.[0];event.target.value='';if(file)reviewRegister(file);
});
// [Codex] A persistent native download link avoids a second programmatic click.
// Keep one immutable blob; each retry gets a fresh native URL. Retain the immediately
// preceding URL until the next retry or invalidation to avoid interrupting its download.
byId('save-prepared-archive').addEventListener('click',event=>{
  try{
    if(busy||invalid.size||report?.state!=='research_candidate'||!preparedArchive||
       preparedArchive.body!==archiveDeclarationBody()||event.currentTarget.href!==preparedArchive.url)throw Error('stale');
    if(preparedArchive.requested){
      const next=URL.createObjectURL(preparedArchive.blob);
      if(preparedArchive.previousUrl)URL.revokeObjectURL(preparedArchive.previousUrl);
      preparedArchive.previousUrl=preparedArchive.url;
      preparedArchive.url=next;
      event.currentTarget.href=next;
    }
    preparedArchive.requested=true;
    status.textContent='Archivio richiesto: dossier, sessione, rapporto, interscambi e manifest. Riapribile dal selettore sessione/ZIP.';
  }catch{event.preventDefault();discardPreparedArchive();status.textContent='Archivio non disponibile: ripeti la preparazione.';}
});
byId('download-archive').addEventListener('click',async()=>{
  if(busy||invalid.size||report?.state!=='research_candidate')return;
  let body;
  try{body=archiveDeclarationBody();}
  catch{discardPreparedArchive();status.textContent='Archivio non disponibile: controlla il caso e gli annessi.';return;}
  lock(true);
  status.textContent='Preparazione archivio diagnostico in corso…';
  try{
    const response=await workbenchFetch('/api/archive',{method:'POST',headers:{'Content-Type':'application/json'},body});
    if(!response.ok||!response.headers.get('content-type')?.startsWith('application/zip'))throw Error('blocked');
    const bytes=await response.arrayBuffer();
    if(bytes.byteLength===0||bytes.byteLength>8*1024*1024||body!==archiveDeclarationBody())throw Error('invalid_archive');
    const blob=new Blob([bytes],{type:'application/zip'});
    const url=URL.createObjectURL(blob);
    preparedArchive={body,blob,url,previousUrl:null,requested:false};
    const link=byId('save-prepared-archive');link.href=url;link.hidden=false;
    status.textContent='Archivio pronto: premi Scarica ZIP preparato per salvarlo.';
  }catch{discardPreparedArchive();status.textContent='Archivio non disponibile: controlla il caso e gli annessi.';}
  finally{lock(false);}
});
byId('save-session').addEventListener('click',async()=>{
  if(busy||invalid.size||report?.state!=='research_candidate')return;
  lock(true);
  try{
    const session={version:'0.1.0',kind:'synthetic-practice-session',request:currentDeclarations()};
    guideFields(session.request.draft);
    await replaySession(session);
    // Compact representation keeps the saved file within the server byte limit.
    saveFile(JSON.stringify(session),'application/json','catasto-sessione-sintetica.json');
    status.textContent='Download sessione richiesto: caso e annessi correnti, nessun risultato accettato senza ricalcolo.';
  }catch{status.textContent='Sessione non esportabile: controlla il caso e gli annessi.';}
  finally{lock(false);}
});
byId('import-session').addEventListener('change',async event=>{
  const file=event.target.files?.[0];event.target.value='';
  if(!file||busy)return;
  lock(true);
  try{
    const archive=file.name.toLowerCase().endsWith('.zip');
    if(file.size>(archive?8*1024*1024:256*1024))throw Error('too_large');
    const bytes=new Uint8Array(await file.arrayBuffer());
    const session=archive?await reopenVerifiedArchive(bytes,async candidate=>{
      const body=JSON.stringify(candidate);
      if(new TextEncoder().encode(body).length>256*1024)throw Error('too_large');
      const response=await workbenchFetch('/api/archive',{method:'POST',headers:{'Content-Type':'application/json'},body});
      if(!response.ok||!response.headers.get('content-type')?.startsWith('application/zip'))throw Error('blocked');
      const regenerated=new Uint8Array(await response.arrayBuffer());
      if(regenerated.length>8*1024*1024)throw Error('too_large');
      return regenerated;
    }):JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
    const result=await replaySession(session);
    // Validate editor compatibility before replacing the current work.
    guideFields(session.request.draft);
    clear();showGuide(session.request.draft);
    field.value=JSON.stringify(session.request.draft);
    byId('scenario').value=session.request.draft.input.scenario;
    report=result.report;showCurrentReport();
    for(const a of result.geometry)geometries.set(a.unitId,a);
    for(const a of result.income)incomes.set(a.unitId,a);
    for(const [id,items] of [['geometry-unit',geometries],['income-unit',incomes]]){
      if(items.size){byId(id).value=items.keys().next().value;byId(id).dispatchEvent(new Event('change'));}
    }
    status.textContent=archive?'Archivio sintetico verificato e ripristinato; tutti i byte coincidono con il ricalcolo. Nessuna autenticità o approvazione.':'Sessione sintetica ripristinata; caso e annessi ricalcolati. Nessuna approvazione.';
  }catch{status.textContent='Sessione non valida: nessun ripristino eseguito. Per ZIP, serve un archivio integro della versione corrente.';}
  finally{lock(false);}
});


// [Codex] Local same-origin historical comparison, no mutation or persistence of raw input.
function discardHistorical(){
  const link=byId('historical-download');
  link.hidden=true;link.removeAttribute('href');
  if(historicalPrepared)URL.revokeObjectURL(historicalPrepared.url);
  historicalPrepared=null;
  byId('historical-result').textContent='';
  byId('historical-status').textContent='Nessun confronto corrente.';
}
function historicalEligible(){return !busy&&!invalid.size&&report?.state==='research_candidate';}
function refreshHistorical(){
  const eligible=historicalEligible(),a=byId('historical-before'),b=byId('historical-after');
  a.disabled=!eligible;b.disabled=!eligible;
  byId('historical-check').disabled=!eligible||!a.files?.length||!b.files?.length;
}
for(const id of ['historical-before','historical-after'])byId(id).addEventListener('change',()=>{
  discardHistorical();refreshHistorical();
});
async function readHistoricalFile(file){
  if(!file||!file.size||file.size>100*1024)throw Error('size');
  const bytes=new Uint8Array(await file.arrayBuffer());
  if(bytes.some(x=>x!==10&&x!==13&&(x<32||x>126)))throw Error('encoding');
  return new TextDecoder('utf-8',{fatal:true}).decode(bytes);
}
byId('historical-check').addEventListener('click',async()=>{
  if(!historicalEligible())return;
  const a=byId('historical-before').files?.[0],b=byId('historical-after').files?.[0];
  if(!a||!b)return;
  lock(true);
  try{
    const body=archiveDeclarationBody();
    const payload=JSON.stringify({session:JSON.parse(body),before:await readHistoricalFile(a),after:await readHistoricalFile(b)});
    if(new TextEncoder().encode(payload).length>256*1024)throw Error('size');
    const result=await request('/api/historical-inventory',{method:'POST',headers:{'Content-Type':'application/json'},body:payload});
    if(!result.ok||result.caseDigest!==report?.caseDigest||body!==archiveDeclarationBody()||
      a!==byId('historical-before').files?.[0]||b!==byId('historical-after').files?.[0]||
      result.syntheticOnly!==true||result.officialCompatibility!==false||result.officialValidation!==false||result.caseMutation!==false)throw Error('blocked');
    const lines=[];
    for(const [phase,label] of [['before','ANTE'],['after','POST']]){
      const p=result.phases[phase];
      lines.push(label+': attesi '+p.expected+', letti '+p.actual+', mancanti '+p.missing.length+', inattesi '+p.unexpected.length);
      for(const row of p.missing)lines.push('  Mancante: '+row.key+' ('+row.operation+')');
      for(const key of p.unexpected)lines.push('  Inatteso: '+key);
    }
    for(const [rows,label] of [[result.retainedChanges,'Conservata modificata'],[result.variedRecords,'Variata (V)']])
      for(const row of rows)lines.push(label+': '+row.key+' — '+row.changedFields.join(', '));
    const url=URL.createObjectURL(new Blob([JSON.stringify(result,null,2)],{type:'application/json'}));
    historicalPrepared={body,a,b,url};
    const link=byId('historical-download');link.href=url;link.hidden=false;
    byId('historical-result').textContent=lines.join('\n');
    byId('historical-status').textContent=(result.requiresReview?'Difformità da riesaminare.':'Insiemi delle chiavi concordanti.')+' Nessuna verifica ufficiale.';
  }catch{
    discardHistorical();
    byId('historical-status').textContent='Confronto non disponibile: controlla formato sintetico, dimensioni e sessione.';
  }finally{lock(false);}
});
byId('historical-download').addEventListener('click',event=>{
  try{
    if(!historicalEligible()||!historicalPrepared||historicalPrepared.body!==archiveDeclarationBody()||
      historicalPrepared.a!==byId('historical-before').files?.[0]||historicalPrepared.b!==byId('historical-after').files?.[0]||
      historicalPrepared.url!==event.currentTarget.href)throw Error('stale');
  }catch{event.preventDefault();discardHistorical();}
});
