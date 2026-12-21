import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {customerFixtureFetchV2} from './customer-network-v2.mjs';
const root = 'https://axlfbhiedcrefyffmfvs.supabase.co';
const A='a54596bf-7248-4e60-a144-2312b631bfb0', B='b54596bf-7248-4e60-a144-2312b631bfb0',
 C='c54596bf-7248-4e60-a144-2312b631bfb0', F='d54596bf-7248-4e60-a144-2312b631bfb0',
 G='e54596bf-7248-4e60-a144-2312b631bfb0';
const idEmail=new Map([[A,'solapath-owner-features-auditowner@example.invalid'],[B,'solapath-owner-features-auditadult@example.invalid'],[C,'solapath-owner-features-auditpeer@example.invalid']]);
const specFile=readFileSync(new URL('../../../src/lib/dataExportPersonal.ts',import.meta.url),'utf8');
const raw=specFile.slice(specFile.indexOf('= {')+2,specFile.indexOf('\n};')+2);
const personal=JSON.parse(raw);
const exportFile=readFileSync(new URL('../../../src/lib/dataExport.ts',import.meta.url),'utf8');
const array = name => [...exportFile.match(new RegExp('const '+name+' = \\[([\\s\\S]*?)\\] as const;'))[1].matchAll(/'([^']+)'/g)].map(m=>m[1]);
const direct=[
 ['profiles','id','id','*'],
 ...array('USER_TABLES').map(t=>[t,'user_id','id','*']),
 ...array('PROFILE_TABLES').map(t=>[t,'profile_id','id','*']),
 ['family_account_memberships','profile_id','id','id,profile_id,family_profile_id,role'],
 ['family_profiles','id','id','*'],
 ...array('FAMILY_TABLES').map(t=>[t,'family_profile_id','id','*']),
 ...Object.entries(personal).map(([name,spec])=>[name,spec.owner,spec.key,[...new Set([spec.key,spec.owner,...Object.keys(spec.fields)])].join(',')])
];
const proj=['push_records','billing_records','community_records','former_household_invitations','communication_preferences','communication_email_history'];
function harness(id) {
 const calls=[]; const token='header.body.'+id;
 const f=customerFixtureFetchV2(root,async req=>{
  const u=new URL(req.url);calls.push({url:u,method:req.method,credentials:req.credentials,redirect:req.redirect});
  if(u.pathname==='/auth/v1/token') return Response.json({user:{id,email:idEmail.get(id),app_metadata:{solapath_fixture:'customer-device-qualification-v1'}},access_token:token});
  if(u.pathname==='/auth/v1/user') return Response.json({id,email:idEmail.get(id),app_metadata:{solapath_fixture:'customer-device-qualification-v1'}});
  if(u.pathname==='/rest/v1/family_profiles')return Response.json([{id:F,profile_id:A}]);
  if(u.pathname==='/rest/v1/family_account_memberships')return Response.json(id===C?[]:[{id:G,profile_id:id,family_profile_id:F,role:id===A?'OWNER':'ADULT'}]);
  if(u.pathname.startsWith('/rest/v1/rpc/')) return Response.json({schema_version:1});
  return Response.json([],{headers:{'content-range':'*/0'}});
 },{fixtures:Object.fromEntries([...idEmail].map(([k,v])=>[v,k])),families:{[F]:[A,B]}});
 const login=()=>f(root+'/auth/v1/token?grant_type=password',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({email:idEmail.get(id),password:'synthetic'})});
 const send=(u,method='GET',body)=>f(u,{method,headers:{authorization:'Bearer '+token,prefer:'count=exact',...(body?{'content-type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
 return{calls,login,send};
}
function req([table,column,key,selection],value,offset=0) {
 const u=new URL(root+'/rest/v1/'+table);
 for(const [k,v] of [['select',selection],[column,'eq.'+value],['order',key+'.asc'],['offset',String(offset)],['limit','250']])u.searchParams.set(k,v);
 return u;
}
test('contract catalog is exact and contains no duplicate direct table names',()=>{
 assert.equal(direct.length, direct.map(v=>v[0]).filter((x,i,a)=>a.indexOf(x)===i).length);
 assert.equal(direct.length,49); // 1 profile + 7 user + 8 profile + 2 household + 3 family + 28 personal = 49
});
for(const actor of [A,B,C]) {
 const role=actor===A?'owner':actor===B?'adult':'nonmember';
 test(role+' native v9 direct request coverage and cross-account or household rejection',async()=>{
  const {calls,login,send}=harness(actor); await login();
  for(const row of direct) {
   const [table,column]=row; const family=column==='family_profile_id'||table==='family_profiles';
   const value=family?F:actor, wrong=family?G:actor===A?B:A;
   const valid=req(row,value); const before=calls.length;
   if(family&&actor===C) {await assert.rejects(send(valid));assert.equal(calls.length,before);continue;}
   await send(valid);assert.equal(calls.at(-1).url.searchParams.get(column),'eq.'+value,table);
   const next=req(row,value,250);await send(next);assert.equal(calls.at(-1).url.searchParams.get('offset'),'250',table);
   const beforeWrong=calls.length;
   await assert.rejects(send(req(row,wrong)),table);assert.equal(calls.length,beforeWrong,table);
   const duplicate=req(row,value);duplicate.searchParams.append(column,'eq.'+wrong);
   await assert.rejects(send(duplicate));assert.equal(calls.length,beforeWrong);
  }
  for(const route of proj){
   const u=root+'/rest/v1/rpc/export_my_'+route+'_v1';
   await send(u,'POST',{});const before=calls.length;
   await assert.rejects(send(u,'POST',{profile_id:actor===A?B:A}));assert.equal(calls.length,before);
  }
  assert.ok(calls.every(x=>x.credentials==='omit'&&x.redirect==='error'));
 });
}
