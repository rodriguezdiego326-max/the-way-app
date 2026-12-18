// Verify every layer of the opt-in v7 export on the current release ledger.
// No identity leaves this isolated PostgreSQL instance.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {openFormerHouseholdFixture,actorQuery,startSyntheticSession,INPUT} from '../staging-export/former-household/sql-fixture.mjs';
import {usePushSqlAdapter} from '../staging-export/push/sql-fixture.mjs';
import {collectorFor} from '../staging-export/former-household/collector.mjs';
import {reviewedFamilyTrigger} from './current-family-fixtures.mjs';

test('all 69 export categories survive seat retirement without preserving former household access',async t=>{
 const db=await openFormerHouseholdFixture({currentLedger:true});
 t.after(()=>db.close());
 const sqlNames=new Set(['export_my_former_household_invitations_v1','export_my_community_records_v1','export_my_billing_records_v1']);
 for(const actor of ['A','B','C'])await startSyntheticSession(db,actor);
 async function collect(actor){
  const {api}=usePushSqlAdapter(db,actor);
  const original=api.rpc;
  api.rpc=(name,args)=>sqlNames.has(name)?{async abortSignal(signal){
   assert.equal(signal.aborted,false);
   assert.deepEqual(args,{});
   return {data:(await actorQuery(db,actor,'select public.'+name+'() result')).rows[0].result,error:null};
  }}:original(name,args);
  const data=await collectorFor(api)(INPUT.actorIds[actor]);
  assert.equal(data.export_manifest.schema_version,7);
  assert.equal(Object.keys(data.export_manifest.table_counts).length,69);
  for(const [name,count] of Object.entries(data.export_manifest.table_counts))assert.equal(data[name].length,count,name);
  for(const id of Object.values(INPUT.actorIds))assert.ok(!JSON.stringify(data.billing_family_seats).includes(id));
  return data;
 }
 assert.equal((await db.query('select '+reviewedFamilyTrigger+' ok')).rows[0].ok,true);
 const before=await collect('C');
 assert.equal(before.billing_family_seats[0].participant_role,'recipient');
 assert.equal(before.billing_family_seats[0].state,'pending');
 assert.equal(before.family_walks.length,1);
 const family=before.family_profiles[0].id;
 await actorQuery(db,'C','select public.leave_family($1)',[family]);
 const recipient=await collect('C'),owner=await collect('A'),other=await collect('B');
 assert.deepEqual(other.billing_family_seats,[]);
 assert.deepEqual(before.profile,recipient.profile);
 assert.deepEqual(before.family_walks,owner.family_walks);
 for(const table of ['family_profiles','family_members','family_prayers','family_walks','community_family_memberships']){
  assert.deepEqual(recipient[table],[],table);
 }
 for(const [data,role] of [[owner,'purchaser'],[recipient,'recipient']]){
  assert.equal(data.billing_family_seats.length,1);
  const [seat]=data.billing_family_seats;
  assert.equal(seat.participant_role,role);
  assert.equal(seat.state,'revoked');
  assert.ok(Number.isFinite(Date.parse(seat.revoked_at)));
 }
});
