import {test} from 'node:test';
import assert from 'node:assert/strict';
import {verifyBinding,configuration,ORIGIN} from './fixture-binding.mjs';
const now=1780000000000, runId='candidate-review01', key='sb_publishable_mock_review_only_key';
const ids=['11111111-1111-1111-1111-111111111111','22222222-2222-2222-2222-222222222222'];
const sid=['33333333-3333-3333-3333-333333333333','44444444-4444-4444-4444-444444444444'];
const familyId='55555555-5555-5555-5555-555555555555';
const token=(id,s)=>'mock.'+Buffer.from(JSON.stringify({sub:id,session_id:s,role:'authenticated',exp:Math.ceil(now/1000)+900,app_metadata:{solapath_fixture:'customer-device-qualification-v1'}})).toString('base64url')+'.mock';
const input=()=>({runId,familyId,openedAt:now-30000,expiresAt:now+500000,fixtures:ids.map((id,i)=>({id,email:'solapath-owner-features-'+runId+'-'+i+'@example.invalid',token:token(id,sid[i]),role:i?'ADULT':'OWNER',language:i?'es':'en'}))});
function fake(v,alter=(path,body)=>body){
 const calls=[];
 const f=async (url,opts)=>{
  const u=new URL(url);assert.equal(u.origin,ORIGIN); assert.equal(opts.method,'GET');assert.equal(opts.redirect,'error');assert.equal(opts.headers.apikey,key);
  calls.push(u.pathname);const x=v.fixtures.find(f=>'Bearer '+f.token===opts.headers.authorization);
  let body;
  if(u.pathname==='/auth/v1/settings'){ assert.equal(x,undefined);body={external:{email:true}}; }
  else {
   assert.ok(x);
   if(u.pathname==='/auth/v1/user')body={id:x.id,email:x.email,app_metadata:{solapath_fixture:'customer-device-qualification-v1'},created_at:new Date(now-40000).toISOString()};
   else if(u.pathname==='/rest/v1/profiles')body=u.searchParams.get('id')==='eq.'+x.id?[{id:x.id,app_language:x.language}]:[];
   else if(u.pathname==='/rest/v1/family_profiles')body=[{id:familyId,profile_id:ids[0]}];
   else if(u.pathname==='/rest/v1/family_account_memberships')body=v.fixtures.map(f=>({family_profile_id:familyId,profile_id:f.id,role:f.role}));
   else assert.fail('unapproved path');
  }
  body=alter(u.pathname,body,x,url);
  return {status:200,url,redirected:false,text:async()=>JSON.stringify(body)};
 };
 return {f,calls};
}
test('verified pair generates deterministic public config and excludes all tokens',async()=>{
 const v=input(),{f,calls}=fake(v);const result=await verifyBinding(v,key,f,()=>now);
 assert.equal(calls.length,11);assert.equal(result.receipt.checks.length,7);assert.equal(result.receipt.signed,false);
 assert.equal(result.receipt.fixtures.length,2);
 assert.ok(result.receipt.fixtures.every(x=>x.createdAt===now-40000&&x.authVerified&&x.profileVerified));
 const config=JSON.parse(result.bytes);assert.deepEqual(config,configuration(v,key,now));assert.deepEqual(Object.values(config.families)[0],ids);
 for(const fixture of v.fixtures)assert.ok(!result.bytes.includes(fixture.token)&&!JSON.stringify(result.receipt).includes(fixture.token));
 assert.ok(!result.bytes.includes(key)&&!JSON.stringify(result.receipt).includes(key));
});
test('wrong role, duplicate ids, placeholder key, extra fields, expiry all rejected before network',async()=>{
 for(const mutation of [v=>v.fixtures[0].role='ADULT',v=>v.fixtures[1].id=v.fixtures[0].id,v=>v.fixtures[0].password='not-allowed',v=>v.expiresAt=now,v=>v.fixtures[0].email='actual@example.com']){
  const v=input();mutation(v);await assert.rejects(verifyBinding(v,key,()=>assert.fail('network'),()=>now),/fixture_binding_refused/);
 }
 await assert.rejects(verifyBinding(input(),'sb_publishable_offline_fixture_only',()=>assert.fail('network'),()=>now));
});
test('wrong verified subject, stale creation or missing server marker denied',async()=>{
 for(const change of [x=>({...x,id:ids[1]}),x=>({...x,created_at:new Date(now-25*60*60*1000).toISOString()}),x=>({...x,app_metadata:{},user_metadata:{solapath_fixture:'customer-device-qualification-v1'}})]){
  const v=input(),{f}=fake(v,(p,b)=>p==='/auth/v1/user'?change(b):b);await assert.rejects(verifyBinding(v,key,f,()=>now));
 }
});
test('foreign profile returned or wrong locale denied',async()=>{
 for(const change of [(path,b,x,url)=>path==='/rest/v1/profiles'&&url.includes(encodeURIComponent('eq.'+ids[1]))&&x.id===ids[0]?[{id:ids[1]}]:b,(path,b)=>path==='/rest/v1/profiles'&&b.length?[{...b[0],app_language:'pt'}]:b]){
  const v=input(),{f}=fake(v,change);await assert.rejects(verifyBinding(v,key,f,()=>now));
 }
});
test('unexpected extra family member, owner mismatch, and duplicate roles denied',async()=>{
 for(const change of [(p,b)=>p==='/rest/v1/family_account_memberships'?[...b,{family_profile_id:familyId,profile_id:sid[0],role:'ADULT'}]:b,(p,b)=>p==='/rest/v1/family_profiles'?[{id:familyId,profile_id:ids[1]}]:b,(p,b)=>p==='/rest/v1/family_account_memberships'?b.map(x=>({...x,role:'ADULT'})):b]){
  const v=input(),{f}=fake(v,change);await assert.rejects(verifyBinding(v,key,f,()=>now));
 }
});
test('wrong session claim, redirect, key denial or expired window fails closed',async()=>{
 let v=input();v.fixtures[0].token=token(ids[1],sid[0]);await assert.rejects(verifyBinding(v,key,fake(v).f,()=>now));
 v=input();const {f}=fake(v);await assert.rejects(verifyBinding(v,key,async(...args)=>({...await f(...args),redirected:true}),()=>now));
 await assert.rejects(verifyBinding(v,key,async(...args)=>({...await f(...args),status:401}),()=>now));
 let count=0;await assert.rejects(verifyBinding(v,key,f,()=>++count===1?now:v.expiresAt));
});

