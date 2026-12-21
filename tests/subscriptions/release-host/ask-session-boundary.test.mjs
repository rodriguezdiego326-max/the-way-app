// Actual bundled handler; no live credentials, provider or hosted requests.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {runInNewContext} from 'node:vm';
import {bundleHandler} from './ask-session-checks.mjs';

const bundled=(await bundleHandler(true)).outputFiles[0].text;
const account=crypto.randomUUID(),session=crypto.randomUUID();
const token='fixture.'+Buffer.from(JSON.stringify({sub:account,session_id:session,aal:'aal1'})).toString('base64url')+'.fixture';
async function ask({billing=false,provider='openai',safety=false,denyAt=0,denial=false}={}){
 const env={SUPABASE_URL:'https://offline.invalid',SUPABASE_ANON_KEY:'anon-fixture',SUPABASE_SERVICE_ROLE_KEY:'service-fixture',
 SOLAPATH_PREMIUM_ENFORCEMENT_ENABLED:String(billing),SOLAPATH_COMMERCIAL_CONTENT_ENFORCEMENT_ENABLED:'true',
 AI_PROVIDER:provider,OPENAI_API_KEY:'fixture',AI_RETRY_COUNT:'0'};
 let handler,checks=0,profiles=0,reserves=0,rate=0,remote=0,local=0;
 const logs=[],unexpected=[];
 const question=safety?'I am in immediate danger.':'What is hope?';
 const fetch=async(target,options={})=>{
  if(target==='https://api.openai.com/v1/chat/completions'){
   remote++;return Response.json({choices:[{message:{content:'{"answer_summary":"A local fixture answer."}'}}]});
  }
  const {origin,pathname:path}=new URL(target);
  assert.equal(origin,env.SUPABASE_URL);
  if(path==='/auth/v1/user')return Response.json({id:account});
  if(path==='/rest/v1/rpc/billing_check_active_session'){
   assert.equal(options.headers.Authorization,'Bearer service-fixture');
   assert.deepEqual(JSON.parse(options.body),{p_account:account,p_session:session});
   checks++;
   if(checks===denyAt)return denial===503?new Response(null,{status:503}):Response.json(denial);
   return Response.json(true);
  }
  if(path==='/rest/v1/profiles'){profiles++;return Response.json([{ai_processing_consent:true,ai_processing_consent_version:'2026-11-05-v1',memory_enabled:true}]);}
  if(path==='/rest/v1/rate_limit_buckets'){rate++;return Response.json(options.method==='POST'?[{tokens:19}]:[]);}
  if(path==='/rest/v1/rpc/billing_reserve_session_ask'){reserves++;return Response.json('allowed');}
  if(/^\/rest\/v1\/(retrieval_cache|library_sources|source_chunks)$/.test(path))return Response.json([]);
  if(path==='/rest/v1/ai_usage_log'||path==='/rest/v1/audit_trail'){logs.push(JSON.parse(options.body));return new Response(null,{status:201});}
  unexpected.push(path);throw Error('unexpected fixture call');
 };
 const context={Deno:{env:{get:k=>env[k]},serve:fn=>{handler=fn}},fetch,Request,Response,URL,TextEncoder,TextDecoder,crypto,atob,btoa,AbortController,setTimeout,clearTimeout,
 console:{log(){},warn(){},error(){}}};
 runInNewContext(bundled,context);
 const original=context.fixtureFallback.generateStructured;
 context.fixtureFallback.generateStructured=async function(...args){local++;return original.apply(this,args)};
 const response=await handler(new Request(env.SUPABASE_URL,{method:'POST',headers:{authorization:'Bearer '+token},body:JSON.stringify({question,conversation_history:[]})}));
 const body=await response.json();
 assert.deepEqual(unexpected,[]);
 for(const log of logs){assert.equal(JSON.stringify(log).includes(token),false);assert.equal(JSON.stringify(log).includes(account),false);assert.equal(JSON.stringify(log).includes(question),false);}
 return {status:response.status,body,checks,profiles,reserves,rate,remote,local,logs:logs.length};
}
for(const config of [{provider:'development'},{provider:'openai'},{billing:true,provider:'openai'},{billing:true,provider:'development',safety:true}]){
 test('Ask session boundary: '+JSON.stringify(config),async()=>{
  const ok=await ask(config);
  assert.equal(ok.status,200);assert.equal(ok.checks,4);assert.equal(ok.reserves,config.billing&&!config.safety?1:0);
  for(const denial of [false,null,'true',503]){
   const first=await ask({...config,denyAt:1,denial});
   assert.deepEqual([first.status,first.body.error,first.profiles,first.reserves,first.rate,first.remote,first.local,first.logs],[503,'unavailable',0,0,0,0,0,0]);
  }
  for(const denyAt of [2,3,4]){
   const denied=await ask({...config,denyAt});
   assert.equal(denied.status,503);assert.equal(denied.body.error,'ask_session_unavailable');assert.equal(denied.checks,denyAt);
   assert.equal(denied.reserves,config.billing&&!config.safety?1:0);
   assert.equal(denied.remote+denied.local,denyAt===2?0:1);
   assert.equal(denied.logs,denyAt===4?2:0);
   assert.equal(Object.hasOwn(denied.body,'answer_summary'),false);
  }
 });
}
