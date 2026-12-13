import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createDeviceFixture,buildNativePayload,formerHouseholdEnvelope,fixtureFor,CONFIG,RPC,CATEGORY} from './staging-export/former-household/device-offline.mjs';
const {A,B}=CONFIG.actorIds;
const blocked=fn=>assert.rejects(fn,e=>e.message==='staging_export_request_denied');
const fail=fn=>assert.rejects(fn,e=>e.message==='data_export_unavailable'&&!JSON.stringify(e).includes('PRIVATE_'));
const membership=f=>f.client.from('family_account_memberships').select('id,profile_id,family_profile_id,role',{count:'exact'}).eq('profile_id',A).order('id',{ascending:true}).range(0,249);
test('real SDK, device transport and qualified v7 collector preserve 69 categories and five large collections',async()=>{
 const p=await buildNativePayload();assert.equal(p.export_manifest.schema_version,7);assert.equal(Object.keys(p.export_manifest.table_counts).length,69);
 for(const name of [CATEGORY,'community_circles','billing_daily_usage','push_devices','push_deliveries'])assert.equal(p[name].length,1005);
 assert.equal(p.export_manifest.former_household_scope,'requester_own_invitation_actions_outside_current_household_v1');
 assert.ok(!JSON.stringify(p).includes('scope_memberships'));
});
test('history transport requires Auth and learned scope and denies the same bearer after signout',async()=>{
 const f=createDeviceFixture();await f.login();let n=f.calls.length;
 await blocked(()=>f.rawFormerHousehold());assert.equal(f.calls.length,n);
 assert.equal((await f.client.auth.getUser()).error,null);n=f.calls.length;
 await blocked(()=>f.rawFormerHousehold());assert.equal(f.calls.length,n+1);
 assert.equal((await membership(f)).error,null);assert.equal((await f.rawFormerHousehold()).status,200);
 assert.equal((await f.client.auth.signOut({scope:'local'})).error,null);n=f.calls.length;
 await blocked(()=>f.rawFormerHousehold());assert.equal(f.calls.length,n);
});
for(const [name,path,options] of [
 ['foreign account',RPC,{body:JSON.stringify({p_profile_id:B})}],['array',RPC,{body:'[]'}],['null',RPC,{body:'null'}],
 ['query',RPC+'?p_profile_id='+B,{}],['GET',RPC,{method:'GET',body:undefined}],
 ['private write schema',RPC,{headers:{'content-profile':'private'}}],['private read schema',RPC,{headers:{'accept-profile':'private'}}],
 ['raw invitation table','/rest/v1/family_invitations?select=*',{method:'GET',body:undefined}],
 ['revocation mutation','/rest/v1/rpc/revoke_family_invitation',{}],
])test('device blocks '+name+' before sending',async()=>{
 const f=createDeviceFixture();try{await f.login();await f.client.auth.getUser();const n=f.calls.length;await blocked(()=>f.raw(path,options));assert.equal(f.calls.length,n);}
 finally{assert.equal((await f.client.auth.signOut({scope:'local'})).error,null);}
});
for(const [name,change] of [
 ['wrong account',p=>p.profile_id=B],['wrong envelope version',p=>p.schema_version=2],['missing category',p=>delete p[CATEGORY]],
 ['truncated history',p=>p[CATEGORY].pop()],['missing count',p=>delete p.table_counts[CATEGORY]],
 ['extra count',p=>p.table_counts.private=0],['negative count',p=>p.table_counts[CATEGORY]=-1],
 ['non-array',p=>p[CATEGORY]={}],['extra envelope',p=>p.secret='PRIVATE_CANARY'],
 ['invitation code',p=>p[CATEGORY][0].invite_code='PRIVATE_CANARY'],['counterpart identity',p=>p[CATEGORY][0].accepted_by_profile_id=B],
 ['household identity',p=>p[CATEGORY][0].family_profile_id=B],['row identity',p=>p[CATEGORY][0].id=B],
 ['peer acceptance date',p=>p[CATEGORY][0].accepted_at='2026-01-03T00:01:00Z'],
 ['peer issuance date',p=>p[CATEGORY][1].issued_at='2026-01-03T00:00:00Z'],
 ['missing own date',p=>p[CATEGORY][0].issued_at=null],['wrong role',p=>p[CATEGORY][0].participant_role='member'],
 ['invalid date',p=>p[CATEGORY][0].issued_at='2026-02-30T00:00:00Z'],
 ['reversed dates',p=>p[CATEGORY][2].accepted_at='2026-01-01T00:00:00Z'],
 ['wrong household',p=>p.scope_memberships[0].family_profile_id=B],['changed membership',p=>p.scope_memberships[0].id=B],
 ['changed role',p=>p.scope_memberships[0].role='ADULT'],['missing scope',p=>p.scope_memberships=[]],
 ['extra scope',p=>p.scope_memberships.push({...p.scope_memberships[0]})],['private scope field',p=>p.scope_memberships[0].invite_code='PRIVATE_CANARY'],
])test(name+' rejects the entire v7 file and preserves local signout',async()=>{
 const f=createDeviceFixture();change(f.formerHouseholdPayload);try{await f.login();await fail(()=>f.collect(A));}
 finally{assert.equal((await f.client.auth.signOut({scope:'local'})).error,null);}
});
test('history row limit is enforced before the collector',async()=>{
 const f=createDeviceFixture({formerHouseholdPayload:formerHouseholdEnvelope(A,50001)});
 try{await f.login();await f.client.auth.getUser();await membership(f);await blocked(()=>f.rawFormerHousehold());}
 finally{await f.client.auth.signOut({scope:'local'});}
});
test('expired bearer cannot read history and can still sign out',async()=>{
 const f=createDeviceFixture();await f.login();await f.client.auth.getUser();f.expire();const n=f.calls.length;
 await blocked(()=>f.rawFormerHousehold());assert.equal(f.calls.length,n);assert.equal((await f.client.auth.signOut({scope:'local'})).error,null);
});
for(const kind of ['provider','abort','redirect','removed-membership'])test(kind+' discards the file without provider diagnostics',async()=>{
 const controller=new AbortController();const f=createDeviceFixture({mutate:(req,response)=>{
  if(new URL(req.url).pathname!==RPC)return;
  if(kind==='provider')return new Response('{"message":"PRIVATE_CANARY"}',{status:403,headers:{'content-type':'application/json'}});
  if(kind==='abort')controller.abort();
  else if(kind==='redirect')Object.defineProperty(response,'redirected',{value:true});
  else if(kind==='removed-membership')f.state.rows.family_account_memberships=[];
 }});
 try{await f.login();await fail(()=>f.collect(A,controller.signal));}finally{await f.client.auth.signOut({scope:'local'});}
});
for(const label of ['A','B','C'])test(label+' receives only its own issuer, acceptor and both-action history',async()=>{
 const f=fixtureFor(label);try{await f.login(label);const p=await f.collect(CONFIG.actorIds[label]);
  assert.deepEqual(p[CATEGORY],formerHouseholdEnvelope(CONFIG.actorIds[label],3)[CATEGORY]);
  assert.equal(Object.keys(p.export_manifest.table_counts).length,69);
 }finally{await f.client.auth.signOut({scope:'local'});}
});
test('another account cannot reuse the prior account invitation response',async()=>{
 const f=fixtureFor('B');Object.assign(f.formerHouseholdPayload,formerHouseholdEnvelope(A,3));
 try{await f.login('B');await fail(()=>f.collect(B));}finally{await f.client.auth.signOut({scope:'local'});}
});
