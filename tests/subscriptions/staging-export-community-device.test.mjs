import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createDeviceFixture,buildNativePayload,communityEnvelope,fixtureFor,CONFIG,RPC} from './staging-export/community/device-offline.mjs';
const {A,B}=CONFIG.actorIds;
const blocked=fn=>assert.rejects(fn,e=>e.message==='staging_export_request_denied');
const fail=fn=>assert.rejects(fn,e=>e.message==='data_export_unavailable'&&!JSON.stringify(e).includes('PRIVATE_'));
const membership=f=>f.client.from('family_account_memberships').select('id,profile_id,family_profile_id,role',{count:'exact'}).eq('profile_id',A).order('id',{ascending:true}).range(0,249);
test('actual SDK, transport and qualified v6 collector preserve all 68 categories and four large collections',async()=>{
 const p=await buildNativePayload();assert.equal(p.export_manifest.schema_version,6);assert.equal(Object.keys(p.export_manifest.table_counts).length,68);
 for(const name of ['community_circles','billing_daily_usage','push_devices','push_deliveries'])assert.equal(p[name].length,1005);
 assert.equal(p.export_manifest.community_scope,'requester_and_current_household_history_v1');
 assert.ok(!JSON.stringify(p).includes('scope_memberships'));
});
test('community transport requires server Auth and a learned household and denies the bearer after signout',async()=>{
 const f=createDeviceFixture();await f.login();let n=f.calls.length;
 await blocked(()=>f.rawCommunity());assert.equal(f.calls.length,n);
 assert.equal((await f.client.auth.getUser()).error,null);
 await blocked(()=>f.rawCommunity());
 assert.equal((await membership(f)).error,null);assert.equal((await f.rawCommunity()).status,200);
 assert.equal((await f.client.auth.signOut({scope:'local'})).error,null);n=f.calls.length;
 await blocked(()=>f.rawCommunity());assert.equal(f.calls.length,n);
});
for(const [name,path,options] of [
 ['foreign account',RPC,{body:JSON.stringify({p_profile_id:B})}],['array',RPC,{body:'[]'}],['null',RPC,{body:'null'}],
 ['query',RPC+'?p_profile_id='+B,{}],['GET',RPC,{method:'GET',body:undefined}],
 ['private write schema',RPC,{headers:{'content-profile':'private'}}],['private read schema',RPC,{headers:{'accept-profile':'private'}}],
 ['raw role table','/rest/v1/app_admins?select=*',{method:'GET',body:undefined}],['role mutation','/rest/v1/rpc/grant_app_role',{}],
])test('device denies '+name+' before sending',async()=>{
 const f=createDeviceFixture();try{await f.login();await f.client.auth.getUser();const n=f.calls.length;await blocked(()=>f.raw(path,options));assert.equal(f.calls.length,n);}
 finally{assert.equal((await f.client.auth.signOut({scope:'local'})).error,null);}
});
for(const [name,change] of [
 ['wrong account',p=>p.profile_id=B],['wrong version',p=>p.schema_version=2],['missing category',p=>delete p.community_sermons],
 ['truncated circles',p=>p.community_circles.pop()],['missing count',p=>delete p.table_counts.community_circles],
 ['extra count',p=>p.table_counts.private=0],['negative count',p=>p.table_counts.community_app_roles=-1],
 ['non-array',p=>p.community_sermons={}],['extra envelope',p=>p.secret='PRIVATE_CANARY'],
 ['role owner',p=>p.community_app_roles[0].profile_id=B],['invitation code',p=>p.community_family_invitations[0].invite_code='PRIVATE_CANARY'],
 ['counterpart identity',p=>p.community_family_invitations[0].accepted_by_profile_id=B],
 ['validation identity in file',p=>p.community_family_memberships[0].id='PRIVATE_CANARY'],
 ['wrong household',p=>p.scope_memberships[0].family_profile_id=B],['changed membership',p=>p.scope_memberships[0].id=B],
 ['changed role',p=>p.scope_memberships[0].role='ADULT'],['missing scope',p=>p.scope_memberships=[]],
 ['extra scope',p=>p.scope_memberships.push({...p.scope_memberships[0]})],['private scope field',p=>p.scope_memberships[0].invite_code='PRIVATE_CANARY'],
 ['invalid date',p=>p.community_sermons[0].date='2026-02-30T00:00:00Z'],
])test(name+' rejects the whole file and preserves local signout',async()=>{
 const f=createDeviceFixture();change(f.communityPayload);try{await f.login();await fail(()=>f.collect(A));}
 finally{assert.equal((await f.client.auth.signOut({scope:'local'})).error,null);}
});
test('community row limit is enforced before the collector',async()=>{
 const f=createDeviceFixture({communityPayload:communityEnvelope(A,50001)});
 try{await f.login();await f.client.auth.getUser();await membership(f);await blocked(()=>f.rawCommunity());}
 finally{await f.client.auth.signOut({scope:'local'});}
});
test('expired bearer cannot read community data and can still sign out',async()=>{
 const f=createDeviceFixture();await f.login();await f.client.auth.getUser();f.expire();const n=f.calls.length;
 await blocked(()=>f.rawCommunity());assert.equal(f.calls.length,n);assert.equal((await f.client.auth.signOut({scope:'local'})).error,null);
});
for(const kind of ['provider','abort','redirect','removed-membership'])test(kind+' discards v6 without disclosing provider diagnostics',async()=>{
 const controller=new AbortController();const f=createDeviceFixture({mutate:(req,response)=>{
  if(new URL(req.url).pathname!==RPC)return;
  if(kind==='provider')return new Response('{"message":"PRIVATE_CANARY"}',{status:403,headers:{'content-type':'application/json'}});
  if(kind==='abort')controller.abort();
  else if(kind==='redirect')Object.defineProperty(response,'redirected',{value:true});
  else if(kind==='removed-membership')f.state.rows.family_account_memberships=[];
 }});
 try{await f.login();await fail(()=>f.collect(A,controller.signal));}finally{await f.client.auth.signOut({scope:'local'});}
});
for(const label of ['A','B','C'])test(label+' accepts only its own community envelope and current household',async()=>{
 const f=fixtureFor(label);try{await f.login(label);const p=await f.collect(CONFIG.actorIds[label]);
  assert.equal(p.community_circles.length,1);assert.equal(p.community_circles[0].name,'Synthetic circle '+label+' 0');
  assert.equal(p.community_family_memberships[0].role,label==='C'?'ADULT':'OWNER');assert.equal(Object.keys(p.export_manifest.table_counts).length,68);
 }finally{await f.client.auth.signOut({scope:'local'});}
});
test('another account cannot accept the previous account community envelope',async()=>{
 const f=fixtureFor('B');Object.assign(f.communityPayload,communityEnvelope(A,1));
 try{await f.login('B');await fail(()=>f.collect(B));}finally{await f.client.auth.signOut({scope:'local'});}
});
