// The transport and clock are synthetic. Run the actual server entry point.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {runInNewContext} from 'node:vm';
import {bundleHandler} from './ask-session-checks.mjs';

const source=(await bundleHandler()).outputFiles[0].text;
const account=crypto.randomUUID();
const token='fixture.'+Buffer.from(JSON.stringify({sub:account,session_id:crypto.randomUUID(),aal:'aal1'})).toString('base64url')+'.fixture';
const env={SUPABASE_URL:'https://offline.invalid',SUPABASE_ANON_KEY:'anon-fixture',SUPABASE_SERVICE_ROLE_KEY:'service-fixture',
 SOLAPATH_PREMIUM_ENFORCEMENT_ENABLED:'true',AI_PROVIDER:'openai',OPENAI_API_KEY:'fixture',AI_RETRY_COUNT:'0'};
const steps=[
 ['GET /auth/v1/user',{id:account},'unavailable'],
 ['POST /rest/v1/rpc/billing_check_active_session',true,'unavailable'],
 ['GET /rest/v1/profiles',[{ai_processing_consent:true,ai_processing_consent_version:'2026-11-05-v1'}],'Consent check unavailable'],
 ['GET /rest/v1/rate_limit_buckets',[],'rate_check_unavailable'],
 ['POST /rest/v1/rate_limit_buckets',[{tokens:19}],'rate_check_unavailable'],
 ['POST /rest/v1/rpc/billing_reserve_session_ask','allowed','unavailable'],
];

async function failAt(index,fault){
 let handler;
 const timers=new Map(),seen=[];
 const transport=async(target,opts={})=>{
  const url=new URL(target);
  const current=seen.length;
  seen.push([url.origin,(opts.method??'GET')+' '+url.pathname,opts.redirect,opts.signal?.aborted]);
  const data=steps[current]?.[1];
  if(current!==index)return Response.json(data);
  const expire=()=>{
   const [[timer,ms]]=[...timers];
   timer();
   seen.push([ms,opts.signal.aborted]);
  };
  if(fault==='headers'){
   expire();
   throw Error('fixture network failure');
  }
  if(fault==='body')return {ok:true,status:200,json:async()=>{expire();return data}};
  if(fault==='invalid')return new Response('private diagnostic');
  return new Response('private diagnostic',{status:fault});
 };
 runInNewContext(source,{Deno:{env:{get:k=>env[k]},serve:fn=>{handler=fn}},fetch:transport,
  Request,Response,URL,TextEncoder,TextDecoder,crypto,atob,btoa,AbortController,
  setTimeout:(fn,ms)=>{timers.set(fn,ms);return fn},clearTimeout:fn=>timers.delete(fn)});
 const result=await handler(new Request(env.SUPABASE_URL,{method:'POST',headers:{authorization:'Bearer '+token},
  body:JSON.stringify({question:'What is hope?',conversation_history:[]})}));
 const expected=steps.slice(0,index+1).map(([path])=>[env.SUPABASE_URL,path,'error',false]);
 if(fault==='headers'||fault==='body')expected.push([5000,true]);
 assert.deepEqual(seen,expected);
 assert.equal(timers.size,0);
 const body=await result.json();
 assert.doesNotMatch(JSON.stringify(body),/fixture|diagnostic/);
 return [result.status,body.error];
}
for(const [index,[path,,error]] of steps.entries()){
 test('Ask stops before generation on stalled, late, malformed or unavailable '+path,async()=>{
  for(const fault of ['headers','body','invalid',503]){
   assert.deepEqual(await failAt(index,fault),[503,error],String(fault));
  }
 });
}
test('Ask distinguishes rejected credentials from a temporary authentication outage',async()=>{
 for(const status of [401,403])assert.deepEqual(await failAt(0,status),[401,'Unauthorized']);
 for(const status of [429,500])assert.deepEqual(await failAt(0,status),[503,'unavailable']);
});

async function changedDuringSend({fault,firstStatus,initialMemory=true}){
 let handler,reads=0,sends=0,reserves=0,checks=0;
 const transport=async(target,opts={})=>{
  if(target==='https://api.openai.com/v1/chat/completions'){
   sends++;
   if(firstStatus)return new Response(null,{status:firstStatus});
   return Response.json({choices:[{message:{content:'{"answer_summary":"Synthetic answer."}'}}]});
  }
  const path=new URL(target).pathname;
  if(path==='/auth/v1/user')return Response.json({id:account});
  if(path==='/rest/v1/profiles'){
   const granted={ai_processing_consent:true,ai_processing_consent_version:'2026-11-05-v1',memory_enabled:initialMemory};
   if(++reads<=(firstStatus?2:1))return Response.json([granted]);
   if(fault==='offline')return new Response(null,{status:503});
   if(fault==='empty')return Response.json([]);
   if(fault==='duplicate')return Response.json([granted,granted]);
   return Response.json([{...granted,...fault}]);
  }
  if(path==='/rest/v1/rate_limit_buckets')return Response.json(opts.method?[{tokens:19}]:[]);
  if(path==='/rest/v1/rpc/billing_check_active_session'){
   assert.equal(opts.headers.Authorization,'Bearer service-fixture');
   const expected=JSON.parse(Buffer.from(token.split('.')[1],'base64url'));
   assert.deepEqual(JSON.parse(opts.body),{p_account:account,p_session:expected.session_id});
   if(++checks<=(firstStatus?2:1))return Response.json(true);
   if(fault==='ended')return Response.json(false);
   if(fault==='bad-session')return Response.json('true');
   if(fault==='check-down')return new Response(null,{status:503});
   return Response.json(true);
  }
  if(path==='/rest/v1/rpc/billing_reserve_session_ask'){reserves++;return Response.json('allowed')}
  return Response.json([]);
 };
 const settings={...env,AI_RETRY_COUNT:'1',SOLAPATH_COMMERCIAL_CONTENT_ENFORCEMENT_ENABLED:'true'};
 runInNewContext(source,{Deno:{env:{get:k=>settings[k]},serve:fn=>{handler=fn}},fetch:transport,
  Request,Response,URL,TextEncoder,TextDecoder,crypto,atob,btoa,AbortController,setTimeout,clearTimeout});
 const result=await handler(new Request(env.SUPABASE_URL,{method:'POST',headers:{authorization:'Bearer '+token},
  body:JSON.stringify({question:'What is hope?',conversation_history:[{role:'user',body:'private fixture'}]})}));
 const body=await result.json();
 assert.equal(reserves,1);
 assert.equal(reads,result.ok?4:firstStatus?3:2);
 if(!result.ok)assert.deepEqual(Object.keys(body),['error']);
 return [result.status,body.error,sends];
}
for(const firstStatus of [0,500,429])test('permission check before '+({0:'initial send',500:'provider retry',429:'local fallback'})[firstStatus],async()=>{
 for(const fault of ['empty',{ai_processing_consent:false},{ai_processing_consent_version:'superseded'},{memory_enabled:false}]){
  assert.deepEqual(await changedDuringSend({fault,firstStatus}),[403,'ask_settings_changed',firstStatus?1:0]);
 }
 for(const fault of ['ended','bad-session','check-down']){
  assert.deepEqual(await changedDuringSend({fault,firstStatus}),[503,'ask_session_unavailable',firstStatus?1:0]);
 }
 for(const fault of ['offline','duplicate']){
  assert.deepEqual(await changedDuringSend({fault,firstStatus}),[503,'ask_settings_unavailable',firstStatus?1:0]);
 }
});
test('enabling Memory mid-request leaves an already limited prompt usable',async()=>{
 assert.deepEqual(await changedDuringSend({fault:{memory_enabled:true},initialMemory:false}),[200,undefined,1]);
});
