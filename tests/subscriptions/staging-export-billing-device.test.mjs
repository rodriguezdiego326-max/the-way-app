import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createDeviceFixture,buildNativePayload,billingEnvelope,CONFIG,RPC} from './staging-export/billing/device-offline.mjs';
import {pushEnvelope} from './staging-export/push/device-offline.mjs';
const {A,B}=CONFIG.actorIds;
const blocked=fn=>assert.rejects(fn,e=>e.message==='staging_export_request_denied');
test('actual SDK and staging transport deliver exact v5 with 1005 billing records and both push collections',async()=>{
 const p=await buildNativePayload();assert.equal(p.export_manifest.schema_version,5);assert.equal(Object.keys(p.export_manifest.table_counts).length,62);
 assert.equal(p.billing_daily_usage.length,1005);assert.equal(p.push_devices.length,1005);assert.equal(p.push_deliveries.length,1005);
 assert.equal(p.export_manifest.billing_scope,'requester_billing_history_v1');assert.ok(!JSON.stringify(p).includes('PRIVATE_'));
});
test('billing request requires server Auth verification and is denied after local signout',async()=>{
 const f=createDeviceFixture();await f.login();let n=f.calls.length;
 await blocked(()=>f.rawBilling());assert.equal(f.calls.length,n);
 assert.equal((await f.client.auth.getUser()).error,null);assert.equal((await f.rawBilling()).status,200);
 assert.equal((await f.client.auth.signOut({scope:'local'})).error,null);n=f.calls.length;
 await blocked(()=>f.rawBilling());assert.equal(f.calls.length,n);
});
for(const [name,path,options] of [
 ['foreign account',RPC,{body:JSON.stringify({p_profile_id:B})}],['array',RPC,{body:'[]'}],['null',RPC,{body:'null'}],
 ['query',RPC+'?p_profile_id='+B,{}],['GET',RPC,{method:'GET',body:undefined}],
 ['write schema',RPC,{headers:{'content-profile':'billing_candidate'}}],['read schema',RPC,{headers:{'accept-profile':'billing_candidate'}}],
 ['raw billing','/rest/v1/lineages?select=*',{method:'GET',body:undefined}],['purchase mutation','/rest/v1/rpc/bind_purchase',{}],
])test('device blocks '+name+' before any request',async()=>{
 const f=createDeviceFixture();try{await f.login();await f.client.auth.getUser();const n=f.calls.length;await blocked(()=>f.raw(path,options));assert.equal(f.calls.length,n);}
 finally{await f.client.auth.signOut({scope:'local'});}
});
for(const [name,change] of [
 ['wrong account',p=>p.profile_id=B],['wrong version',p=>p.schema_version=2],['missing category',p=>delete p.billing_observations],
 ['truncated rows',p=>p.billing_daily_usage.pop()],['missing count',p=>delete p.table_counts.billing_daily_usage],
 ['extra count',p=>p.table_counts.private=0],['negative count',p=>p.table_counts.billing_notifications=-1],
 ['non-array',p=>p.billing_refresh_jobs={}],['extra envelope',p=>p.secret='PRIVATE_CANARY'],
 ['reviewer field',p=>p.billing_adult_review_audit[0].reviewer_id=B],['signed payload',p=>p.billing_observations[0].signedPayload='PRIVATE_CANARY'],
 ['raw lease',p=>p.billing_refresh_jobs[0].lease_token='PRIVATE_CANARY'],['invalid history',p=>p.billing_daily_usage[0].used=0],
 ['Sandbox collision',p=>p.billing_notifications[0].environment='Sandbox'],
])test(name+' prevents a complete export and leaves local signout available',async()=>{
 const f=createDeviceFixture();change(f.billingPayload);try{await f.login();await assert.rejects(()=>f.collect(A),e=>e.message==='data_export_unavailable'&&!JSON.stringify(e).includes('PRIVATE_'));}
 finally{assert.equal((await f.client.auth.signOut({scope:'local'})).error,null);}
});
test('more than 50000 billing rows are rejected before reaching the collector',async()=>{
 const p=billingEnvelope(A,50001),f=createDeviceFixture({billingPayload:p});
 try{await f.login();await f.client.auth.getUser();await blocked(()=>f.rawBilling());}finally{await f.client.auth.signOut({scope:'local'});}
});
test('expired bearer cannot request billing history and can still close its session',async()=>{
 const f=createDeviceFixture();await f.login();await f.client.auth.getUser();f.expire();const n=f.calls.length;
 await blocked(()=>f.rawBilling());assert.equal(f.calls.length,n);assert.equal((await f.client.auth.signOut({scope:'local'})).error,null);
});
for(const kind of ['provider','abort','redirect'])test(kind+' failure discards the complete v5 export',async()=>{
 const controller=new AbortController();const f=createDeviceFixture({mutate:(req,response)=>{
  if(new URL(req.url).pathname!==RPC)return;
  if(kind==='provider')return new Response('{"message":"PRIVATE_CANARY"}',{status:403,headers:{'content-type':'application/json'}});
  if(kind==='abort')controller.abort();else Object.defineProperty(response,'redirected',{value:true});
 }});
 try{await f.login();await assert.rejects(()=>f.collect(A,controller.signal),e=>e.message==='data_export_unavailable'&&!JSON.stringify(e).includes('PRIVATE_'));}
 finally{assert.equal((await f.client.auth.signOut({scope:'local'})).error,null);}
});
test('a different verified account cannot accept the previous account billing response',async()=>{
 const f=createDeviceFixture({payload:pushEnvelope(B,1)});
 try{await f.login('B');await assert.rejects(()=>f.collect(B),/data_export_unavailable/);}
 finally{assert.equal((await f.client.auth.signOut({scope:'local'})).error,null);}
});
test('a different account accepts only its own envelope and current data',async()=>{
 const f=createDeviceFixture({payload:pushEnvelope(B,1),billingPayload:billingEnvelope(B,1)});
 try{await f.login('B');const p=await f.collect(B);assert.equal(p.billing_daily_usage.length,1);assert.deepEqual(p.profile,[{display_name:'Other account'}]);assert.ok(!JSON.stringify(p).includes('OWN_RECORD'));}
 finally{assert.equal((await f.client.auth.signOut({scope:'local'})).error,null);}
});
