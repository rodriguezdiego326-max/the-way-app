import test from 'node:test';
import assert from 'node:assert/strict';
import {fixtureFor,preferenceEnvelope,RPC,CONFIG,formerHouseholdEnvelope,communityEnvelope,billingEnvelope,pushEnvelope} from './app-fixture.mjs';
for(const label of ['A','B','C'])test(label+' full v8 export preserves v7 and exact preferences',async()=>{
 const f=fixtureFor(label);try{await f.login(label);const old=await f.collect(CONFIG.actorIds[label]);
 assert.equal(old.export_manifest.schema_version,8);assert.equal(Object.keys(old.export_manifest.table_counts).length,70);
 assert.deepEqual(old.communication_preferences,preferenceEnvelope(label).communication_preferences);
 const {collectorFor:prior}=await import('../staging-export/former-household/collector.mjs');const v7=await prior(f.client)(CONFIG.actorIds[label]);
 const projected=structuredClone(old);delete projected.communication_preferences;delete projected.export_manifest.table_counts.communication_preferences;delete projected.export_manifest.preference_scope;projected.export_manifest.schema_version=7;projected.exported_at=v7.exported_at;assert.deepEqual(projected,v7);
 assert.equal(f.calls.filter(x=>x.path===RPC).length,1);assert.ok(!JSON.stringify(old).includes('PRIVATE_'));
 }finally{await f.client.auth.signOut({scope:'local'});}
});
test('malformed preferences fail closed without returning a partial file',async()=>{
 for(const change of [v=>v.communication_preferences[0].profile_id='PRIVATE_CANARY',v=>v.communication_preferences[0].opted_in='false',v=>v.communication_preferences[0].updated_at='2026-02-30T00:00:00Z',v=>v.communication_preferences.push(v.communication_preferences[0]),v=>v.communication_preferences.reverse(),v=>v.schema_version=2]){
 const payload=preferenceEnvelope('A');change(payload);const f=fixtureFor('A',{preferencePayload:payload});try{await f.login();await assert.rejects(f.collect(CONFIG.actorIds.A),e=>!String(e).includes('PRIVATE_CANARY'));}finally{await f.client.auth.signOut({scope:'local'});}}
});
test('cancellation, account mismatch and foreign argument are denied',async()=>{
 const f=fixtureFor();try{await f.login();await assert.rejects(f.collect(CONFIG.actorIds.B));const c=new AbortController();c.abort();await assert.rejects(f.collect(CONFIG.actorIds.A,c.signal));
 const before=f.calls.length;await assert.rejects(f.raw(RPC,{body:JSON.stringify({profile_id:CONFIG.actorIds.B})}));assert.equal(f.calls.length,before);
 }finally{await f.client.auth.signOut({scope:'local'});}
});
test('cancellation during preference response fails; retry succeeds',async()=>{
 const c=new AbortController();let once=true;const f=fixtureFor('A',{mutate:async(req)=>{if(new URL(req.url).pathname===RPC&&once){once=false;c.abort();}}});
 try{await f.login();await assert.rejects(f.collect(CONFIG.actorIds.A,c.signal));const result=await f.collect(CONFIG.actorIds.A);assert.equal(result.export_manifest.schema_version,8);}finally{await f.client.auth.signOut({scope:'local'});}
});
test('account-change event during preference read cancels full export',async()=>{
 let changed;const f=fixtureFor('A',{mutate:async(req)=>{if(new URL(req.url).pathname===RPC)changed('SIGNED_IN',{user:{id:CONFIG.actorIds.B}});}});
 const original=f.client.auth.onAuthStateChange.bind(f.client.auth);
 f.client.auth.onAuthStateChange=callback=>{changed=callback;return original(callback);};
 try{await f.login();await assert.rejects(f.collect(CONFIG.actorIds.A));}finally{await f.client.auth.signOut({scope:'local'});}
});
test('large combined export retains paginated records and preference rows',async()=>{
 const actor=CONFIG.actorIds.A;const f=fixtureFor('A',{payload:pushEnvelope(actor,1005),billingPayload:billingEnvelope(actor,1005),communityPayload:communityEnvelope(actor,1005),formerHouseholdPayload:formerHouseholdEnvelope(actor,1005)});
 try{await f.login();const v=await f.collect(actor);for(const k of ['push_devices','billing_daily_usage','community_circles','former_household_invitation_history'])assert.equal(v[k].length,1005);assert.equal(v.communication_preferences.length,3);}finally{await f.client.auth.signOut({scope:'local'});}
});
