import {test} from 'node:test';
import assert from 'node:assert/strict';
import {A,B} from './data-export-fixture.mjs';
import {createDeviceFixture,buildNativePayload,RPC} from './staging-export/push/device-offline.mjs';
const blocked=fn=>assert.rejects(fn,e=>e.message==='staging_export_request_denied');

test('actual SDK, device transport and qualified collector produce complete v4 without raw fields',async()=>{
 const p=await buildNativePayload();assert.equal(Object.keys(p.export_manifest.table_counts).length,50);
 assert.equal(p.push_devices.length,1005);assert.equal(p.push_deliveries.length,1005);
 assert.equal(p.export_manifest.schema_version,4);assert.ok(!JSON.stringify(p).includes('PRIVATE_'));
});
test('RPC needs server-verified Auth and becomes unavailable after signout',async()=>{
 const f=createDeviceFixture();await f.login();let n=f.calls.length;
 await blocked(()=>f.raw());assert.equal(f.calls.length,n);
 assert.equal((await f.client.auth.getUser()).error,null);const r=await f.raw();assert.equal(r.status,200);
 assert.equal((await f.client.auth.signOut({scope:'local'})).error,null);n=f.calls.length;
 await blocked(()=>f.raw());assert.equal(f.calls.length,n);
});
for(const [name,path,options] of [
 ['other account',RPC,{body:JSON.stringify({p_profile_id:B})}],['array body',RPC,{body:'[]'}],
 ['null body',RPC,{body:'null'}],['query',RPC+'?p_profile_id='+B,{}],['GET',RPC,{method:'GET',body:undefined}],
 ['other function','/rest/v1/rpc/register_push_device',{}],['raw devices','/rest/v1/push_devices?select=*',{method:'GET',body:undefined}],
 ['raw deliveries','/rest/v1/push_deliveries?select=*',{method:'GET',body:undefined}],
 ['other write schema',RPC,{headers:{'content-profile':'private'}}],['other read schema',RPC,{headers:{'accept-profile':'private'}}],
])test('v4 blocks '+name+' before sending',async()=>{
 const f=createDeviceFixture();try{await f.login();await f.client.auth.getUser();const n=f.calls.length;await blocked(()=>f.raw(path,options));assert.equal(f.calls.length,n);}
 finally{await f.client.auth.signOut({scope:'local'});}
});
for(const [name,change] of [
 ['wrong account',p=>p.profile_id=B],['wrong version',p=>p.schema_version=2],['truncated records',p=>p.push_devices.pop()],
 ['missing count',p=>delete p.table_counts.push_devices],['extra envelope',p=>p.secret='PRIVATE_CANARY'],
 ['raw row field',p=>p.push_devices[0].token='PRIVATE_CANARY'],['invalid row',p=>p.push_devices[0].enabled='yes'],
])test(name+' discards the whole export',async()=>{
 const f=createDeviceFixture();change(f.payload);try{await f.login();await assert.rejects(()=>f.collect(A),/data_export_unavailable/);}
 finally{assert.equal((await f.client.auth.signOut({scope:'local'})).error,null);}
});
test('RPC provider failure exposes no diagnostics and preserves signout cleanup',async()=>{
 const f=createDeviceFixture({mutate:req=>new URL(req.url).pathname===RPC?new Response('{"message":"PRIVATE_CANARY"}',{status:403,headers:{'content-type':'application/json'}}):undefined});
 try{await f.login();await assert.rejects(()=>f.collect(A),e=>e.message==='data_export_unavailable'&&!JSON.stringify(e).includes('CANARY'));}
 finally{assert.equal((await f.client.auth.signOut({scope:'local'})).error,null);}
});
test('expiration blocks the RPC locally and still permits local signout',async()=>{
 const f=createDeviceFixture();await f.login();await f.client.auth.getUser();f.expire();const n=f.calls.length;
 await blocked(()=>f.raw());assert.equal(f.calls.length,n);assert.equal((await f.client.auth.signOut({scope:'local'})).error,null);
});
test('abort while the push response is pending cannot publish a partial export',async()=>{
 const controller=new AbortController();const f=createDeviceFixture({mutate:req=>{if(new URL(req.url).pathname===RPC)controller.abort();}});
 try{await f.login();await assert.rejects(()=>f.collect(A,controller.signal),/data_export_unavailable/);}
 finally{assert.equal((await f.client.auth.signOut({scope:'local'})).error,null);}
});
