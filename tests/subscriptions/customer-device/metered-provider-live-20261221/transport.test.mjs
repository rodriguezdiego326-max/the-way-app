import test from 'node:test';
import assert from 'node:assert/strict';
import { createScopedHandler } from './ask-handler.ts';
import {createFixtureFence,ORIGIN,ENDPOINT} from './transport.mjs';
import manifest from './provider-qualification-prompt-manifest.json' with {type:'json'};
const fixture={id:'00000000-0000-4000-8000-000000000001',session:'00000000-0000-4000-8000-000000000002'};
fixture.token='mock.'+Buffer.from(JSON.stringify({sub:fixture.id,session_id:fixture.session,aal:'aal1'})).toString('base64url')+'.mock';
const key='mock-key-never-transmitted-to-network',service='mock-service',anon='mock-anon';
const env={OPENAI_API_KEY:key,OPENAI_MODEL:'gpt-6-luna',AI_PROVIDER:'openai',AI_RETRY_COUNT:'0',AI_MAX_OUTPUT_TOKENS:'2000',AI_TEMPERATURE:'0.3',SUPABASE_URL:ORIGIN,SUPABASE_ANON_KEY:anon,SUPABASE_SERVICE_ROLE_KEY:service,SOLAPATH_COMMERCIAL_CONTENT_ENFORCEMENT_ENABLED:'true',SOLAPATH_PREMIUM_ENFORCEMENT_ENABLED:'true',SOLAPATH_PRODUCTION_BILLING_ENABLED:'false'};
function instance(slot,{dryRun=false,wrongHash=false,lateWithdraw=false,rateLimit=false,shared=new Set(),quotaDenial=false}={}){
 let sends=0,claims=0,checks=0,records=0;
 const f=createFixtureFence({fixture,slot:wrongHash?{...slot,sha256:'f'.repeat(64)}:slot,service,anon,key,expires:Date.now()+60000,dryRun,quotaDenial,
  reserve:async()=>quotaDenial?'limit_reached':'allowed',
  check:async()=>{checks++;return !(lateWithdraw&&checks===2);},
  claim:async(_,s)=>{claims++;if(shared.has(s.slot))return false;shared.add(s.slot);return true},
  recordHTTP:async(status,p,c)=>{records++;assert.equal(status,rateLimit?429:200);if(!rateLimit)assert.deepEqual([p,c],[1000,250]);},
  send:async(url,init)=>{
   const u=new URL(url),method=init.method??'GET';
   if(url===ENDPOINT){sends++;assert.equal(init.redirect,'error');assert.equal(init.credentials,'omit');return rateLimit?Response.json({}, {status:429}):Response.json({model:'gpt-6-luna',usage:{prompt_tokens:1000,completion_tokens:250,total_tokens:1250},choices:[{message:{content:JSON.stringify({answer_summary:'Synthetic test answer with sufficient length for response validation.',source_confidence:'verified'})}}]});}
   assert.equal(u.origin,ORIGIN);
   if(u.pathname==='/auth/v1/user')return Response.json({id:fixture.id});
   if(u.pathname==='/rest/v1/rpc/billing_check_active_session')return Response.json(true);
   if(u.pathname==='/rest/v1/profiles')return Response.json([{ai_processing_consent:true,ai_processing_consent_version:'2026-11-05-v1',memory_enabled:true}]);
   if(u.pathname==='/rest/v1/rate_limit_buckets')return method==='GET'?Response.json([]):Response.json([{tokens:JSON.parse(init.body).tokens}]);
   throw Error('unexpected network request');
  }});
 const handler=createScopedHandler(k=>env[k],f.fetch);
 return {f,counters:()=>({sends,claims,checks,records}),run:()=>handler(new Request(ORIGIN+'/functions/v1/fixture-only',{method:'POST',headers:{authorization:'Bearer '+fixture.token,'content-type':'application/json'},body:JSON.stringify({question:slot.question,theological_depth:'balanced',response_language:slot.language,conversation_history:slot.history})}))};
}
for(const slot of manifest.slots)test('exact manifest '+slot.slot+' dry and live mock',async()=>{
 const d=instance(slot,{dryRun:true});await d.run();assert.deepEqual(d.counters(),{sends:0,claims:0,checks:0,records:0});assert.deepEqual(d.f.status(),{attempted:true,captured:slot.sha256,violation:false,reserved:true,reserveCalled:true});
 const l=instance(slot);const body=await (await l.run()).json();assert.equal(body.provider,'openai');assert.equal(body.verification_state,'SOURCES_UNAVAILABLE');assert.equal(body.source_confidence,'unavailable');assert.deepEqual(l.counters(),{sends:1,claims:1,checks:2,records:1});assert.equal(l.f.status().violation,false);
});
test('wrong digest denies before claim',async()=>{const i=instance(manifest.slots[0],{wrongHash:true});await i.run();assert.equal(i.counters().sends,0);assert.equal(i.counters().claims,0);assert.equal(i.f.status().violation,true);});
test('consent/session lost after claim denies egress',async()=>{const i=instance(manifest.slots[0],{lateWithdraw:true});await i.run();assert.equal(i.counters().claims,1);assert.equal(i.counters().sends,0);});
test('cross-isolate durable replay mock denies second send',async()=>{const shared=new Set(),quotaDenial=false;const a=instance(manifest.slots[0],{shared});const b=instance(manifest.slots[0],{shared});await Promise.all([a.run(),b.run()]);assert.equal(a.counters().sends+b.counters().sends,1);});
test('429 no retries and count preserved',async()=>{const i=instance(manifest.slots[0],{rateLimit:true});await i.run();assert.equal(i.counters().claims,1);assert.equal(i.counters().sends,1);assert.equal(i.counters().records,1);});
test('forbidden destination and cross-identity profile blocked',async()=>{const i=instance(manifest.slots[0]);await assert.rejects(i.f.fetch(ORIGIN+'/rest/v1/library_sources'));await assert.rejects(i.f.fetch(ORIGIN+'/rest/v1/profiles?id=eq.00000000-0000-4000-8000-000000000099&select=ai_processing_consent,ai_processing_consent_version,memory_enabled&limit=1',{headers:{authorization:'Bearer '+service,apikey:service}}));assert.equal(i.counters().sends,0);});

test('quota denial prevents provider',async()=>{const i=instance(manifest.slots[0],{quotaDenial:true});assert.equal((await i.run()).status,429);assert.equal(i.counters().sends,0);assert.equal(i.f.status().reserveCalled,true);assert.equal(i.f.status().reserved,false);});
