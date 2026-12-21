import test from 'node:test';
import assert from 'node:assert/strict';
import {customerFixtureFetchV2} from './customer-network-v2.mjs';
const target='https://axlfbhiedcrefyffmfvs.supabase.co';
const owner='a54596bf-7248-4e60-a144-2312b631bfb0';
const adult='af4596bf-7248-4e60-a144-2312b631bfb0';
const foreign='f04596bf-7248-4e60-a144-2312b631bfb0';
const family='b14596bf-7248-4e60-a144-2312b631bfb0';
const ownerEmail='solapath-owner-features-synthetic1@example.invalid';
const adultEmail='solapath-owner-features-synthetic2@example.invalid';
function harness(subject=owner){
 const calls=[]; const token='mock.fixture.jwt';
 const email=subject===owner?ownerEmail:adultEmail;
 const fixture={id:subject,email,app_metadata:{solapath_fixture:'customer-device-qualification-v1'}};
 const transport=customerFixtureFetchV2(target,async req=>{
  const url=new URL(req.url);calls.push({path:url.pathname,method:req.method,query:url.searchParams});
  if(url.pathname==='/auth/v1/user')return Response.json(fixture);
  return Response.json([]);
 },{fixtures:{[ownerEmail]:owner,[adultEmail]:adult},families:{[family]:[owner,adult]}});
 const send=(path,method='GET',body)=>transport(target+path,{method,headers:{authorization:'Bearer '+token,'content-type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})});
 return {calls,send};
}
test('Today own exact read reaches fenced mock; cross-account filter does not',async()=>{
 const {calls,send}=harness(); await send('/rest/v1/walks?select=*&user_id=eq.'+owner+'&walk_date=eq.2026-12-21');
 assert.equal(calls[1].path,'/rest/v1/walks');assert.equal(calls[1].query.get('user_id'),'eq.'+owner);
 await assert.rejects(send('/rest/v1/walks?select=*&user_id=eq.'+foreign+'&walk_date=eq.2026-12-21'),/customer_fixture_request_denied/);
 assert.equal(calls.length,2);
});
test('Today new walk cannot be created through the Build 365 scope',async()=>{
 const {calls,send}=harness();await send('/rest/v1/walks?select=*&user_id=eq.'+owner+'&walk_date=eq.2026-12-21');
 await assert.rejects(send('/rest/v1/walks?select=*','POST',{user_id:owner,walk_date:'2026-12-21',passage_reference:'Romans 8:28',reading_objective:'Read in context',observation_prompt:'What is the good?',estimated_minutes:7,status:'pending'}),/customer_fixture_request_denied/);
 assert.equal(calls.length,2);
});
for(const subject of [owner,adult])test(`Pending invitations are outside the fixture scope (${subject===owner?'owner':'adult'})`,async()=>{
 const {calls,send}=harness(subject);
 await send('/rest/v1/family_members?family_profile_id=eq.'+family);
 const params=new URLSearchParams({select:'id,invite_code,expires_at,created_at',family_profile_id:'eq.'+family,accepted_at:'is.null',revoked_at:'is.null',order:'created_at.desc'});
 await assert.rejects(send('/rest/v1/family_invitations?'+params),/customer_fixture_request_denied/);
 assert.equal(calls.length,2);
});
test('Family production status and adult review are out of the fixture scope',async()=>{
 const {calls,send}=harness();await send('/rest/v1/profiles?select=id');
 await assert.rejects(send('/functions/v1/apple-subscription-production','POST',{action:'status',termsVersion:1}),/customer_fixture_request_denied/);
 await assert.rejects(send('/rest/v1/rpc/get_my_family_adult_review','POST',{}),/customer_fixture_request_denied/);
 assert.equal(calls.length,2);
});
