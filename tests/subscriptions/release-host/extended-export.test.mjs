import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {openFormerHouseholdFixture,startSyntheticSession,INPUT} from '../staging-export/former-household/sql-fixture.mjs';
import {usePushSqlAdapter} from '../staging-export/push/sql-fixture.mjs';
import {collectorFor} from '../email-history/collector.mjs';
import {sessionId} from '../staging-export/hosted/offline-fixture.mjs';
import {extendedFixture} from './export-extended-fixture.mjs';

test('all 72 categories preserve the correct usage, household and email scope on the current ledger',async t=>{
 const db=await openFormerHouseholdFixture({currentLedger:true});
 t.after(()=>db.close());
 for(const [purpose,body] of extendedFixture().slice(-2)){
  await db.transaction(tx=>tx.exec(`set local solapath.staging_project='${INPUT.projectRef}';
   set local solapath.staging_purpose='${purpose}';`+body));
 }
 const read=name=>readFileSync(new URL(name,import.meta.url),'utf8');
 const report=await db.exec(read('extended-export-readiness.sql'));
 assert.deepEqual(report[1].rows,JSON.parse(read('extended-export-catalog.json')));
 const names=new Set(['export_my_communication_email_history_v1','export_my_communication_preferences_v1',
  'export_my_former_household_invitations_v1','export_my_community_records_v1','export_my_billing_records_v1']);
 const actors=['A','B','C'];
 for(const who of actors)await startSyntheticSession(db,who);
 for(const [i,who] of actors.entries()){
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
