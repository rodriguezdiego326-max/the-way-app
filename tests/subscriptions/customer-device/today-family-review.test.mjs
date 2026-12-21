import test from 'node:test';
import assert from 'node:assert/strict';
import {customerFixtureFetchTodayFamilyReview as fence} from './customer-network-today-family-review.mjs';
const target='https://axlfbhiedcrefyffmfvs.supabase.co';
const a='a54596bf-7248-4e60-a144-2312b631bfb0', b='af4596bf-7248-4e60-a144-2312b631bfb0', c='f04596bf-7248-4e60-a144-2312b631bfb0';
const fa='b14596bf-7248-4e60-a144-2312b631bfb0', fc='b24596bf-7248-4e60-a144-2312b631bfb0';
const day='2026-12-21', id='d14596bf-7248-4e60-a144-2312b631bfb0';
const emails=Object.fromEntries([a,b,c].map((x,i)=>['solapath-owner-features-synthetic'+i+'@example.invalid',x]));
const makeConfig=()=>({fixtures:emails,families:{[fa]:[a,b],[fc]:[c]},dailyFamilyScope:{expiresAt:Date.now()+120000,day,passages:{[a]:['Romans 8:28'],[b]:['John 3:16']},owners:{[fa]:a,[fc]:c}}});
const walk={id,user_id:a,walk_date:day,passage_reference:'Romans 8:28'};
const body={user_id:a,walk_date:day,passage_reference:'Romans 8:28',reading_objective:'Read the surrounding passage',observation_prompt:'What does this passage teach?',estimated_minutes:7,status:'pending'};
const read=(actor=a,date=day)=>'/rest/v1/walks?'+new URLSearchParams({select:'*',user_id:'eq.'+actor,walk_date:'eq.'+date});
const list=(f=fa)=>'/rest/v1/family_invitations?'+new URLSearchParams({select:'id,invite_code,expires_at,created_at',family_profile_id:'eq.'+f,accepted_at:'is.null',revoked_at:'is.null',order:'created_at.desc'});
const invitation={id,invite_code:'a'.repeat(32),expires_at:null,created_at:'2026-12-21T16:00:00Z'};
function harness(subject=a,options={}){
 const {result,config=makeConfig(),responseError}=options;const calls=[];
 const f=fence(target,async req=>{
  const u=new URL(req.url);calls.push({path:u.pathname,method:req.method,query:u.searchParams});
  if(u.pathname==='/auth/v1/user')return Response.json({id:subject,email:Object.keys(emails).find(e=>emails[e]===subject),app_metadata:{solapath_fixture:'customer-device-qualification-v1'}});
  if(responseError)throw Error('uncertain result');
  if(typeof result==='function')return result(req);
  return Response.json(result===undefined?(u.pathname.endsWith('family_invitations')?[invitation]:walk):result);
 },config);
 const send=(path,method='GET',data)=>f(target+path,{method,headers:{authorization:'Bearer mock.fixture.jwt','content-type':'application/json'},...(data===undefined?{}:{body:JSON.stringify(data)})});
 return {send,calls};
}
const denied=/customer_fixture_request_denied/;
test('exact scope required, bounded expiry and valid owner mapping',()=>{
 for(const mutate of [x=>delete x.dailyFamilyScope,x=>x.dailyFamilyScope.expiresAt=Date.now()-1,x=>x.dailyFamilyScope.expiresAt=Date.now()+3600000,x=>x.dailyFamilyScope.owners[fa]='other',x=>x.dailyFamilyScope.passages[a]=['x!']]){
  const x=makeConfig();mutate(x);assert.throws(()=>fence(target,()=>{},x),denied);
 }
});
test('approved same-day own read and create',async()=>{
 const {send,calls}=harness();assert.equal((await send(read())).status,200);assert.equal((await send('/rest/v1/walks?select=*','POST',body)).status,200);assert.equal(calls.length,3);
});
test('missing walk response supports initial creation',async()=>{const {send}=harness(a,{result:null});assert.equal(await (await send(read())).json(),null)});
test('foreign, wrong date, recent/unbounded, and duplicate query denied',async()=>{
 const {send,calls}=harness();for(const p of [read(b),read(a,'2026-12-22'),'/rest/v1/walks?select=*&user_id=eq.'+a+'&order=created_at.desc&limit=10',read()+'&walk_date=eq.'+day])await assert.rejects(send(p),denied);assert.equal(calls.length,1);
});
test('unbound fixture cannot read/create Today',async()=>{const {send,calls}=harness(c);await assert.rejects(send(read(c)),denied);await assert.rejects(send('/rest/v1/walks?select=*','POST',{...body,user_id:c}),denied);assert.equal(calls.length,1)});
test('wrong actor, day, passage, status, extra key and malformed insert denied',async()=>{
 const {send,calls}=harness();for(const item of [{user_id:b},{walk_date:'2026-12-22'},{passage_reference:'John 3:16'},{status:'complete'},{extra:'x'},{reading_objective:''},{estimated_minutes:61}])await assert.rejects(send('/rest/v1/walks?select=*','POST',{...body,...item}),denied);assert.equal(calls.length,1)
});
test('walk result outside approved owner/day/passage rejected',async()=>{
 for(const patch of [{user_id:b},{walk_date:'2026-12-22'},{passage_reference:'John 3:16'}]){const {send}=harness(a,{result:{...walk,...patch}});await assert.rejects(send(read()),denied)}
});
test('no automatic resend on uncertain create',async()=>{const {send,calls}=harness(a,{responseError:true});await assert.rejects(send('/rest/v1/walks?select=*','POST',body),/uncertain result/);assert.equal(calls.filter(x=>x.path==='/rest/v1/walks').length,1)});
test('confirmed uniqueness conflict preserved for existing app reload path',async()=>{const {send,calls}=harness(a,{result:req=>req.method==='POST'?Response.json({code:'23505'},{status:409}):Response.json(walk)});const r=await send('/rest/v1/walks?select=*','POST',body);assert.equal(r.status,409);assert.equal((await r.json()).code,'23505');await send(read());assert.equal(calls.filter(x=>x.method==='POST').length,1)});
test('owner pending exact list accepted, other household and broadened query denied',async()=>{
 const {send,calls}=harness();assert.equal((await send(list())).status,200);for(const p of [list(fc),list().replace('accepted_at=is.null&',''),list()+'&limit=25',list().replace('select=id%2Cinvite_code%2Cexpires_at%2Ccreated_at','select=*')])await assert.rejects(send(p),denied);assert.equal(calls.length,2);
});
test('same-family adult cannot see codes; foreign owner only own family',async()=>{
 const x=harness(b);await assert.rejects(x.send(list()),denied);assert.equal(x.calls.length,1);
 const y=harness(c);await assert.rejects(y.send(list()),denied);assert.equal((await y.send(list(fc))).status,200);
});
test('pending invitation response cannot include unexpected fields or malformed code',async()=>{
 for(const patch of [{family_profile_id:fc},{invite_code:'bad'}]){const {send}=harness(a,{result:[{...invitation,...patch}]});await assert.rejects(send(list()),denied)}
});
test('direct invite writes, Today edits, paid adapter and paid adult review remain denied',async()=>{
 const {send,calls}=harness();for(const [p,m,o] of [[list(),'POST',invitation],[list(),'PATCH',invitation],[list(),'DELETE'],[read(),'PATCH',body],[read(),'DELETE'],['/rest/v1/rpc/create_family_invitation','POST',{}],['/functions/v1/apple-subscription-production','POST',{}],['/rest/v1/rpc/get_my_family_adult_review','POST',{}]])await assert.rejects(send(p,m,o),denied);assert.equal(calls.length,1);
});
test('scope expiry drops in-flight response; no later egress',async()=>{
 const now=Date.now;let tick=now();
 Date.now=()=>tick;
 try{
  const config=makeConfig(),{send,calls}=harness(a,{config,result:()=>{tick=config.dailyFamilyScope.expiresAt;return Response.json(walk)}});
  await assert.rejects(send(read()),denied);await assert.rejects(send(read()),denied);assert.equal(calls.length,2)
 }finally{Date.now=now}
});
