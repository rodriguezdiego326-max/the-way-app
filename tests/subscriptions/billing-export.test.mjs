import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {openBillingFixture,mirrorProviderDefaults,actorQuery,startSyntheticSession,INPUT,target,uuid,stamp} from './staging-export/billing/sql-fixture.mjs';
import {openPushFixture} from './staging-export/push/sql-fixture.mjs';
import {sessionId} from './staging-export/hosted/offline-fixture.mjs';
import {buildBillingExportSchema} from '../../scripts/assemble-staging-billing-export.mjs';
let db,base;
before(async()=>{db=await openBillingFixture();base=await openPushFixture();await mirrorProviderDefaults(base);for(const a of ['A','B','C'])await startSyntheticSession(db,a);});
after(async()=>{await db?.close();await base?.close();});
const fields={
 billing_adult_review_requests:['requested_at','state','reviewed_at'],billing_adult_review_audit:['action','recorded_at'],
 billing_adult_eligibility:['verified_at','expires_at'],billing_daily_usage:['day_utc','feature','used'],
 billing_family_seats:['participant_role','state','created_at','expires_at','accepted_at','revoked_at'],
 billing_purchase_lineages:['original_transaction_id'],billing_transaction_ownership:['original_transaction_id','transaction_id'],
 billing_observations:['original_transaction_id','transaction_id','observed_at','signed_at','product_id','apple_status','expires_at','eligible','environment'],
 billing_grace_evidence:['original_transaction_id','observed_at','renewal_signed_at','grace_expires_at','paid_renewal'],
 billing_notifications:['original_transaction_id','transaction_id','environment','notification_type','signed_at','received_at','state'],
 billing_notification_reviews:['original_transaction_id','transaction_id','reason','recorded_at'],billing_refresh_jobs:['original_transaction_id','state'],
};
async function rollback(database,fn){const marker=Error('rollback');try{await database.transaction(async tx=>{await fn(tx);throw marker;});}catch(e){if(e!==marker)throw e;}}
async function assume(tx,label='A',role='authenticated',claims={session_id:sessionId(label)}){
 assert.ok(['anon','authenticated','service_role'].includes(role));await tx.exec('SET LOCAL ROLE '+role);
 await tx.query("select set_config('request.jwt.claim.sub',$1,true),set_config('request.jwt.claims',$2,true)",[INPUT.actorIds[label],JSON.stringify(claims)]);
}
const rpc=async tx=>(await tx.query('select public.export_my_billing_records_v1() result')).rows[0].result;
const asActor=async label=>(await actorQuery(db,label,'select public.export_my_billing_records_v1() result')).rows[0].result;

test('guarded packet adds one read-only RPC without table, row, queue or billing changes',async()=>{
 const packet=buildBillingExportSchema();assert.equal(packet.manifest.candidateCategories,12);assert.equal(packet.manifest.candidateFields,46);
 assert.equal(packet.manifest.hostedApplied,false);assert.equal(packet.manifest.collectorIntegrated,false);
 assert.doesNotMatch(packet.sql,/CREATE (?:OR REPLACE )?TRIGGER|CREATE TABLE|\bINSERT INTO\b|\bDELETE FROM\b|\bUPDATE billing_candidate\./i);
 await rollback(base,async tx=>{await tx.exec(target+packet.body);assert.equal((await tx.query('select billing_candidate.release_enabled() enabled')).rows[0].enabled,false);});
 assert.equal((await base.query("select to_regprocedure('public.export_my_billing_records_v1()') f")).rows[0].f,null);
});
for(const label of ['A','B','C'])test(label+' gets all 12 explicit subject categories and no other subject',async()=>{
 const r=await asActor(label),index=['A','B','C'].indexOf(label);assert.equal(r.schema_version,1);assert.equal(r.profile_id,INPUT.actorIds[label]);
 assert.deepEqual(Object.keys(r.table_counts).sort(),Object.keys(fields).sort());
 for(const [category,keys] of Object.entries(fields)){
  assert.equal(r[category].length,category==='billing_family_seats'&&label==='B'?0:1);
  assert.equal(r.table_counts[category],r[category].length);
  for(const row of r[category])assert.deepEqual(Object.keys(row).sort(),[...keys].sort());
 }
 assert.equal(r.billing_daily_usage[0].used,index+1);assert.equal(r.billing_purchase_lineages[0].original_transaction_id,String(700001+index));
 assert.equal(r.billing_notifications[0].transaction_id,String(800001+index));
 assert.equal(r.billing_notification_reviews.length,1);
 const text=JSON.stringify(r);for(const other of ['A','B','C'].filter(a=>a!==label))assert.ok(!text.includes(INPUT.actorIds[other]));
 for(const excluded of ['reviewer_id','account_id','membership_id','family_id','recipient_id','purchaser_id','notification_id','payload_hash','lease_token','lease_until','attempts','available_at'])assert.ok(!text.includes('"'+excluded+'"'));
});
test('seat history identifies only the requester role and preserves nullable state',async()=>{
 const a=await asActor('A'),c=await asActor('C');assert.equal(a.billing_family_seats[0].participant_role,'purchaser');assert.equal(c.billing_family_seats[0].participant_role,'recipient');assert.equal(a.billing_family_seats[0].accepted_at,null);
});
for(const role of ['anon','service_role'])test(role+' cannot execute even with synthetic active claims',async()=>{
 await assert.rejects(rollback(db,async tx=>{await assume(tx,'A',role);await rpc(tx);}),/permission denied/);
});
test('caller cannot choose another account via RPC arguments',async()=>{
 await assert.rejects(actorQuery(db,'A','select public.export_my_billing_records_v1($1::uuid)',[INPUT.actorIds.B]),/does not exist/);
});
for(const [name,mutation,claims] of [
 ['missing session','',{}],['mismatched session','',{session_id:sessionId('B')}],
 ['revoked session',`delete from auth.sessions where id='${sessionId('A')}'`],
 ['expired session',`update auth.sessions set not_after=now()-interval '1 second' where id='${sessionId('A')}'`],
 ['banned account',`update auth.users set banned_until=now()+interval '1 day' where id='${INPUT.actorIds.A}'`],
 ['deleted account',`update auth.users set deleted_at=now() where id='${INPUT.actorIds.A}'`],
])test(name+' fails the entire export with a fixed error',async()=>{
 await assert.rejects(rollback(db,async tx=>{if(mutation)await tx.exec(mutation);await assume(tx,'A','authenticated',claims);await rpc(tx);}),e=>e.message==='data_export_unavailable'&&e.code==='42501');
});
test('crossed membership ownership cannot disclose another membership review or eligibility',async()=>{
 await rollback(db,async tx=>{
  for(const table of ['adult_review_requests','adult_review_audit','family_adult_eligibility'])await tx.query('update billing_candidate.'+table+' set account_id=$1 where account_id=$2',[INPUT.actorIds.A,INPUT.actorIds.B]);
  await assume(tx);const r=await rpc(tx);assert.equal(r.billing_adult_review_requests.length,1);assert.equal(r.billing_adult_review_audit.length,1);assert.equal(r.billing_adult_eligibility.length,1);
 });
});
test('read-only transaction produces the full projection with no persistence',async()=>{
 await db.transaction(async tx=>{await tx.exec('SET TRANSACTION READ ONLY');await assume(tx);assert.equal((await rpc(tx)).billing_observations.length,1);});
});
test('missing receipt history is explicit while unbound and cross-environment rows remain excluded',async()=>{
 await rollback(db,async tx=>{await tx.query('delete from billing_candidate.notification_review where notification_id=$1',[uuid(10)]);await tx.query('delete from billing_candidate.notification_inbox where notification_id=$1',[uuid(10)]);await assume(tx);const r=await rpc(tx);assert.deepEqual(r.billing_notifications,[]);assert.deepEqual(r.billing_notification_reviews,[]);});
});
test('scalar response retains more than the REST default page without truncation',async()=>{
  await rollback(db,async tx=>{await tx.query("insert into billing_candidate.daily_usage select $1,'2020-01-01'::date+g,'ask',g+1 from generate_series(0,1004) g",[INPUT.actorIds.A]);await assume(tx);const r=await rpc(tx);assert.equal(r.billing_daily_usage.length,1006);assert.equal(r.table_counts.billing_daily_usage,1006);});
});
test('combined budget rejects 50001 rows instead of delivering a partial export',async()=>{
  await assert.rejects(rollback(db,async tx=>{await tx.query("insert into billing_candidate.daily_usage select $1,'1800-01-01'::date+g,'ask',g+1 from generate_series(0,50000) g",[INPUT.actorIds.A]);await assume(tx);await rpc(tx);}),e=>e.message==='data_export_unavailable'&&e.code==='42501');
});
for(const [name,change,expected] of [
 ['wrong target',"SET LOCAL solapath.staging_project='other';",'staging_required'],
 ['catalog drift','ALTER TABLE billing_candidate.daily_usage ADD COLUMN secret text;','catalog_or_authority_drift'],
 ['raw permission grant','GRANT SELECT ON billing_candidate.lineages TO authenticated;','catalog_or_authority_drift'],
 ['active session',`INSERT INTO auth.sessions(id,user_id) VALUES('${sessionId('A')}','${INPUT.actorIds.A}');`,'fixture_or_schema_mismatch'],
 ['billing enabled','UPDATE billing_candidate.purchase_binding_config SET enabled=true;','controls_not_off'],
])test(name+' prevents guarded installation',async()=>{
 await assert.rejects(rollback(base,tx=>tx.exec(target+change+buildBillingExportSchema().body)),e=>e.message==='a17_billing_'+expected);
});
test('subject deletion cannot transfer surviving purchase ownership to another account',async()=>{
 await rollback(db,async tx=>{await tx.query('update auth.users set deleted_at=$1 where id=$2',[stamp,INPUT.actorIds.A]);await assume(tx,'B');const r=await rpc(tx);assert.deepEqual(r.billing_purchase_lineages,[{original_transaction_id:'700002'}]);});
});
