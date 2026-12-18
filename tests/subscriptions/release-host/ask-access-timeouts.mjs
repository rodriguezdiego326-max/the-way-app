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
