import test from 'node:test';
import assert from 'node:assert/strict';
import {fixtureFor,emailHistoryEnvelope,RPC,CONFIG,formerHouseholdEnvelope,communityEnvelope,billingEnvelope,pushEnvelope} from './app-fixture.mjs';
for(const label of ['A','B','C'])test(label+' full v9 preserves all v8 records and adds exact retained email dates',async()=>{
 const f=fixtureFor(label);try{
  await f.login(label);const value=await f.collect(CONFIG.actorIds[label]);assert.equal(value.export_manifest.schema_version,9);assert.equal(Object.keys(value.export_manifest.table_counts).length,72);
  for(const name of ['communication_email_enrollments','communication_email_unsubscribe_tests'])assert.deepEqual(value[name],emailHistoryEnvelope(label)[name]);
  const {collectorFor:prior}=await import('../communication-preferences/collector.mjs');const v8=await prior(f.client)(CONFIG.actorIds[label]);
  const projected=structuredClone(value);for(const name of ['communication_email_enrollments','communication_email_unsubscribe_tests']){delete projected[name];delete projected.export_manifest.table_counts[name];}
  delete projected.export_manifest.email_history_scope;projected.export_manifest.schema_version=8;projected.exported_at=v8.exported_at;assert.deepEqual(projected,v8);
  assert.equal(f.calls.filter(x=>x.path===RPC).length,1);assert.ok(!JSON.stringify(value).includes('PRIVATE_'));
 }finally{await f.client.auth.signOut({scope:'local'});}
});
test('extra secrets, malformed dates, invalid chronology and oversized histories reject the entire export',async()=>{
 for(const change of [v=>v.communication_email_enrollments[0].address_hash='PRIVATE_CANARY',v=>v.communication_email_unsubscribe_tests[0].token_hash='PRIVATE_CANARY',v=>v.communication_email_enrollments[0].revoked_at='2026-02-30T00:00:00Z',v=>v.communication_email_enrollments[0].revoked_at='2025-01-01T00:00:00Z',v=>v.communication_email_unsubscribe_tests[0].used_at='2027-01-01T00:00:00Z',v=>v.communication_email_unsubscribe_tests.push(v.communication_email_unsubscribe_tests[0]),v=>v.communication_email_enrollments=null,v=>v.schema_version=2]){
  const payload=emailHistoryEnvelope('A');change(payload);const f=fixtureFor('A',{emailHistoryPayload:payload});
  try{await f.login();await assert.rejects(f.collect(CONFIG.actorIds.A),e=>!String(e).includes('PRIVATE_CANARY'));}finally{await f.client.auth.signOut({scope:'local'});}
 }
});
test('foreign account, pre-cancelled export and subject arguments are rejected before leaking data',async()=>{
 const f=fixtureFor();try{await f.login();await assert.rejects(f.collect(CONFIG.actorIds.B));const c=new AbortController();c.abort();await assert.rejects(f.collect(CONFIG.actorIds.A,c.signal));
  const before=f.calls.length;await assert.rejects(f.raw(RPC,{body:JSON.stringify({profile_id:CONFIG.actorIds.B})}));assert.equal(f.calls.length,before);
 }finally{await f.client.auth.signOut({scope:'local'});}
});
test('cancellation during email response discards the export and permits a complete retry',async()=>{
 const c=new AbortController();let once=true;const f=fixtureFor('A',{mutate:async req=>{if(new URL(req.url).pathname===RPC&&once){once=false;c.abort();}}});
 try{await f.login();await assert.rejects(f.collect(CONFIG.actorIds.A,c.signal));assert.equal((await f.collect(CONFIG.actorIds.A)).export_manifest.schema_version,9);}finally{await f.client.auth.signOut({scope:'local'});}
});
test('account-change event during email read cancels all collection',async()=>{
 let changed;const f=fixtureFor('A',{mutate:async req=>{if(new URL(req.url).pathname===RPC)changed('SIGNED_IN',{user:{id:CONFIG.actorIds.B}});}});
 const original=f.client.auth.onAuthStateChange.bind(f.client.auth);f.client.auth.onAuthStateChange=callback=>{changed=callback;return original(callback);};
 try{await f.login();await assert.rejects(f.collect(CONFIG.actorIds.A));}finally{await f.client.auth.signOut({scope:'local'});}
});
test('full v9 retains large paginated collections alongside preferences and email dates',async()=>{
 const actor=CONFIG.actorIds.A;const f=fixtureFor('A',{payload:pushEnvelope(actor,1005),billingPayload:billingEnvelope(actor,1005),communityPayload:communityEnvelope(actor,1005),formerHouseholdPayload:formerHouseholdEnvelope(actor,1005)});
 try{await f.login();const value=await f.collect(actor);for(const key of ['push_devices','push_deliveries','billing_daily_usage','community_circles','former_household_invitation_history'])assert.equal(value[key].length,1005);assert.equal(value.communication_preferences.length,3);assert.equal(value.communication_email_enrollments.length,1);}finally{await f.client.auth.signOut({scope:'local'});}
});
