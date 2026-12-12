import {test,beforeEach} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
import {fixture,loadExporter,A,B,FB,id} from './data-export-fixture.mjs';
import {specs,addPersonalRows,canary} from './staging-export/personal/synthetic-fixture.mjs';
import {openPersonalFixture,startSyntheticSession,usePersonalSqlAdapter,actorQuery} from './staging-export/personal/sql-fixture.mjs';
import {INPUT} from './staging-export/hosted/offline-fixture.mjs';
let state,collect;
beforeEach(async()=>{({state}=fixture());addPersonalRows(state);({exportPersonalAccountData:collect}=await loadExporter());});
const blocked=async()=>assert.rejects(()=>collect(A),e=>e.message==='data_export_unavailable'&&e.cause===undefined);
test('new projections match the independently reviewed contract and never include owner/service credentials',()=>{
 const module={};new Function('exports',ts.transpileModule(readFileSync('src/lib/dataExportPersonal.ts','utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText)(module);
 assert.deepEqual(module.PERSONAL_EXPORT_SPECS,specs);
 for(const spec of Object.values(specs))for(const key of ['user_id','profile_id','recipient_profile_id','token','installation_id','job_id','current_job_id','failure_code','actor_profile_id'])assert.ok(!Object.hasOwn(spec.fields,key));
});
test('v3 exports 48 categories, preserves typed fields, strips private nesting and excludes B',async()=>{
 const r=await collect(A);assert.equal(r.export_manifest.schema_version,3);assert.equal(Object.keys(r.export_manifest.table_counts).length,48);
 assert.equal(state.queries.length,50);assert.ok(Object.values(r.export_manifest.table_counts).every(n=>n===1));
 assert.equal(r.activity_preferences[0].family_activity,true);assert.equal(r.push_preferences[0].push_enabled,true);
 assert.deepEqual(r.conversation_practice[0].coaching,{listening:'SYNTHETIC_LISTENING'});
 assert.equal(r.legacy_designated_persons[0].person_email,'synthetic-contact-0@example.invalid');
 assert.ok(!JSON.stringify(r).includes(canary));assert.ok(!JSON.stringify(r).includes('SYNTHETIC_1_'));
 assert.ok(!Object.hasOwn(r,'push_devices'));assert.ok(!Object.hasOwn(r,'push_deliveries'));
});
for(const table of Object.keys(specs))test(table+' failure prevents partial v3 export',async()=>{
 state.onQuery=q=>q.table===table?{data:null,count:null,error:{message:canary}}:undefined;await blocked();
});
for(const table of ['activity_preferences','push_preferences'])test(table+' singleton ordering uses its actual primary key',async()=>{
 const r=await collect(A);assert.equal(r[table].length,1);const q=state.queries.find(q=>q.table===table);
 assert.equal(q.key,'profile_id');assert.ok(!Object.hasOwn(r[table][0],'profile_id'));assert.ok(!Object.hasOwn(r[table][0],'id'));
});
for(const [name,table,key,value] of [
 ['nested object','bible_notes','content',{secret:canary}],['missing field','daily_checkins','mood',undefined],
 ['infinite numeric','bible_notes','chapter',Infinity],['wrong boolean','push_preferences','push_enabled','true'],
 ['invalid coaching','conversation_practice','coaching',[]],['nested coaching','conversation_practice','coaching',{listening:{secret:canary}}],
 ['invalid ID array','legacy_designated_persons','selected_record_ids',['not-an-id']],
])test(name+' fails without coercion or private diagnostic',async()=>{state.rows[table][0][key]=value;await blocked();});
for(const [table,spec] of Object.entries(specs).filter(([,s])=>s.parent))test(table+' cannot refer to another actors parent',async()=>{
 state.rows[table][0][spec.parent[0]]=state.rows[table][1][spec.parent[0]];await blocked();
});
test('new record pagination survives provider cap below requested page size',async()=>{
 const row=state.rows.bible_notes[0];state.rows.bible_notes=Array.from({length:1005},(_,i)=>({...row,id:id(10000+i)}));state.pageCap=37;
 const r=await collect(A);assert.equal(r.bible_notes.length,1005);assert.equal(state.queries.filter(q=>q.table==='bible_notes').length,28);
});
test('nullable values are preserved and unknown optional provider fields cannot escape',async()=>{
 for(const [table,spec] of Object.entries(specs))for(const key of Object.keys(spec.fields))if(!['id','family_profile_id'].includes(key)&&!spec.parent?.includes(key))state.rows[table][0][key]=null;
 // A child lookup needs the parent's non-ID recording key.
 state.rows.sermon_transcripts[0].recording_id='synthetic-recording-0';
 const r=await collect(A);assert.equal(r.daily_checkins[0].mood,null);assert.equal(r.conversation_practice[0].coaching,null);assert.ok(!JSON.stringify(r).includes(canary));
});
test('current shared catechism follows membership, while another adult personal records stay private',async()=>{
 state.rows.family_account_memberships[0].role='ADULT';state.rows.family_account_memberships[0].family_profile_id=FB;
 const r=await collect(A);assert.equal(r.catechism_progress[0].family_profile_id,FB);assert.equal(r.bible_notes[0].id,state.rows.bible_notes[0].id);
 assert.ok(!JSON.stringify(r).includes('"user_id"'));
});
test('membership revoked during the additional reads invalidates shared and personal results',async()=>{
 state.onQuery=q=>{if(q.table==='push_preferences')state.rows.family_account_memberships=[];};await blocked();
});
test('account change during a new category read cannot revive the original file',async()=>{
 state.onQuery=q=>{if(q.table==='sermon_transcripts'){state.emitAuth(B);state.emitAuth(A);}};await blocked();
});
test('local PostgreSQL enforces all 28 projections, shared membership and column-level minimization',async()=>{
 const db=await openPersonalFixture();try{
  for(const label of ['A','B','C']){
   await startSyntheticSession(db,label);usePersonalSqlAdapter(db,label);const {exportPersonalAccountData}=await loadExporter();const r=await exportPersonalAccountData(INPUT.actorIds[label]);
   assert.equal(Object.keys(r.export_manifest.table_counts).length,48);assert.ok(Object.values(r.export_manifest.table_counts).every(n=>n>=1));assert.ok(!JSON.stringify(r).includes(canary));
   for(const [table,spec] of Object.entries(specs))if(spec.owner!=='family_profile_id'){
    const rows=await actorQuery(db,label,`select ${spec.owner} from public.${table} where ${spec.owner}=$1`,[INPUT.actorIds[label==='B'?'A':'B']]);assert.equal(rows.rows.length,0,table);
   }
  }
  await assert.rejects(actorQuery(db,'A','select actor_label from public.activity_notifications'),/permission denied/);
  await assert.rejects(actorQuery(db,'A','select current_job_id from public.sermon_transcripts'),/permission denied/);
  await assert.rejects(actorQuery(db,'A',"update public.push_preferences set push_enabled=false"),/permission denied/);
 }finally{await db.close();}
});
