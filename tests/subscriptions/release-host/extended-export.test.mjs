import {readFileSync} from 'node:fs';
import {loadExporter} from '../data-export-fixture.mjs';
import {openSql,writePermissions} from './history-local-schema.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {actorQuery,openFormerHouseholdFixture,startSyntheticSession,INPUT} from '../staging-export/former-household/sql-fixture.mjs';
import {usePushSqlAdapter} from '../staging-export/push/sql-fixture.mjs';
import {collectorFor} from '../email-history/collector.mjs';
import {sessionId} from '../staging-export/hosted/offline-fixture.mjs';
import {extendedFixture} from './export-extended-fixture.mjs';

async function openExportFixture(t){
 const db=await openFormerHouseholdFixture({currentLedger:true});
 t.after(()=>db.close());
 for(const [purpose,body] of extendedFixture().slice(-2)){
  await db.transaction(tx=>tx.exec(`set local solapath.staging_project='${INPUT.projectRef}';
   set local solapath.staging_purpose='${purpose}';`+body));
 }
 return db;
}
function apiFor(db,who){
 const names=new Set(['export_my_communication_email_history_v1','export_my_communication_preferences_v1',
  'export_my_former_household_invitations_v1','export_my_community_records_v1','export_my_billing_records_v1']);
 const {api}=usePushSqlAdapter(db,who),base=api.rpc;
 api.rpc=(name,args)=>names.has(name)?{async abortSignal(signal){
  assert.equal(signal.aborted,false);
  assert.deepEqual(args,{});
  const sub=INPUT.actorIds[who];
  const data=await db.transaction(async tx=>{
   await tx.exec('set local role authenticated');
   const claims={role:'authenticated',sub,session_id:sessionId(who),exp:Math.floor(Date.now()/1000)+900};
   await tx.query("select set_config('request.jwt.claim.sub',$1,true),set_config('request.jwt.claims',$2,true)",[sub,JSON.stringify(claims)]);
   return (await tx.query('select public.'+name+'() result')).rows[0].result;
  });
  return {data,error:null};
 }}:base(name,args);
 return api;
}
test('all 72 categories preserve the correct usage, household and email scope on the current ledger',async t=>{
 const db=await openExportFixture(t);
 const read=name=>readFileSync(new URL(name,import.meta.url),'utf8');
 const report=await db.exec(read('extended-export-readiness.sql'));
 assert.deepEqual(report[1].rows,JSON.parse(read('extended-export-catalog.json')));
 const actors=['A','B','C'];
 for(const who of actors)await startSyntheticSession(db,who);
 for(const [i,who] of actors.entries()){
  const api=apiFor(db,who);
  const collect=collectorFor(api);
  const value=await collect(INPUT.actorIds[who]);
  assert.equal(value.export_manifest.schema_version,9);
  assert.equal(Object.keys(value.export_manifest.table_counts).length,72);
  for(const [name,n] of Object.entries(value.export_manifest.table_counts))assert.equal(value[name].length,n,name);
  assert.equal(value.communication_preferences.length,[3,1,0][i]);
  assert.equal(value.communication_email_enrollments.length,i===2?0:1);
  assert.equal(value.communication_email_unsubscribe_tests.length,i===2?0:1);
  assert.deepEqual(value.billing_daily_usage.map(r=>r.used),[i+1]);
  assert.doesNotMatch(JSON.stringify(value),/address_hash|token_hash|invite_code|lease_token|signed_payload/);
  await assert.rejects(collect(INPUT.actorIds[actors[(i+1)%3]]),/data_export_unavailable/);
 }
});

test('new Ask chats survive archive in both owner downloads and disappear after deletion',async t=>{
 const db=await openExportFixture(t);
 await db.exec(writePermissions+openSql);
 const id=crypto.randomUUID(),removed=crypto.randomUUID(),owner=INPUT.actorIds.A;
 const run=(sql,args)=>actorQuery(db,'A',sql,args);
 for(const who of ['A','C'])await startSyntheticSession(db,who);
 for(const chat of [id,removed]){
  await run("select public.start_ask_chat_v1($1,$2,'Pregunta privada','life','es')",[owner,chat]);
  await run(`insert into public.ask_messages(user_id,conversation_id,role,body,structured_payload,response_language)
   values($1,$2,'assistant','Respuesta',$3,'es')`,[owner,chat,JSON.stringify({answer_summary:'Respuesta',internal_tag:'fixture-private-marker'})]);
 }
 await run('update public.ask_conversations set archived_at=now() where id=$1',[id]);
 await run('delete from public.ask_conversations where id=$1',[removed]);
 for(const who of ['A','C']){
  const api=apiFor(db,who);
  assert.equal(globalThis.__exportApi,api);
  const {exportPersonalAccountData}=await loadExporter();
  for(const [version,collect] of [[3,exportPersonalAccountData],[9,collectorFor(api)]]){
   const value=await collect(INPUT.actorIds[who]);
   assert.equal(value.export_manifest.schema_version,version);
   const chats=value.ask_conversations.filter(c=>c.id===id);
   const turns=value.ask_messages.filter(m=>m.conversation_id===id);
   assert.equal(chats.length,who==='A'?1:0);
   assert.equal(turns.length,who==='A'?2:0);
   const content=JSON.stringify(value);
   assert.ok(!content.includes(removed)&&!content.includes('fixture-private-marker'));
   if(who==='A'){
    assert.ok(chats[0].archived_at);
    assert.equal(turns.find(m=>m.role==='user').body,'Pregunta privada');
    assert.deepEqual(turns.find(m=>m.role==='assistant').structured_payload,{answer_summary:'Respuesta'});
   }else assert.ok(!content.includes(id)&&!content.includes('Pregunta privada'));
  }
 }
});
