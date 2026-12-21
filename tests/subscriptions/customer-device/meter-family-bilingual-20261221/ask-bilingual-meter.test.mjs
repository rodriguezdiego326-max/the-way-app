// No-egress tests for exact candidate Ask handler; fake Auth and provider, not actual paid route.
// Run Node 24 with --experimental-transform-types --test, passing pinned source directory via SOLAPATH_TEST_SOURCE.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile,writeFile,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const blobs={'index.ts':'c11297df9f5a599a6ec6b4bcfe2abb8ac0974a01','commercialSourceGate.ts':'35ebbe84ea8d4ccaf6de14897e691b724cf71f85','askContext.ts':'e08bd1c96b749f9c72e1cab079983182d7623a14','subscriptionGate.ts':'e6d56921dd30c18ebc267e1d201bd74341eceebf'};
const here=resolve(process.env.SOLAPATH_TEST_SOURCE??'supabase/functions/the-way-intelligence');
const temp=await mkdtemp(join(tmpdir(),'solapath-meter-'));
const originalFetch=globalThis.fetch;
globalThis.fetch=()=>{throw Error('global network forbidden in qualification')};
for(const [name,sha] of Object.entries(blobs)){
 const bytes=await readFile(join(here,name));assert.equal(createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex'),sha,name+' exact blob mismatch');
 let s=bytes.toString('utf8');
 if(name==='index.ts'){
  const header='import "jsr:@supabase/functions-js/edge-runtime.d.ts";\n';
  assert.ok(s.startsWith(header));s=s.slice(header.length);
  const boundary='Deno.serve(async (req: Request) => {';
  assert.equal(s.split(boundary).length,2);assert.ok(s.trimEnd().endsWith('});'));
  const i=s.indexOf('// ============================================================');
  s=s.slice(0,i)+'export function createScopedHandler(env: (key:string)=>string|undefined, fetch: typeof globalThis.fetch) {\n'+s.slice(i);
  s=s.replaceAll('Deno.env.get(', 'env(').replace(boundary,'return (async (req: Request) => {')+'\n}\n';
  assert.ok(!s.includes('Deno.'));
 }
 await writeFile(join(temp,name),s);
}
const {createScopedHandler}=await import(pathToFileURL(join(temp,'index.ts')).href);
test.after(async()=>{globalThis.fetch=originalFetch;await rm(temp,{recursive:true,force:true})});
const account='00000000-0000-4000-8000-000000000001',session='00000000-0000-4000-8000-000000000002',foreign='00000000-0000-4000-8000-000000000003';
const origin='https://fixture.invalid',endpoint='https://api.openai.com/v1/chat/completions';
function instance(opts={}){
 const jwt='mock.'+Buffer.from(JSON.stringify({sub:opts.foreignBearer?foreign:account,session_id:session,aal:opts.aal??'aal1'})).toString('base64url')+'.mock';
 const env={SUPABASE_URL:origin,SUPABASE_ANON_KEY:'mock-anon',SUPABASE_SERVICE_ROLE_KEY:'mock-service',OPENAI_API_KEY:'mock-provider',OPENAI_MODEL:'gpt-6-luna',AI_PROVIDER:opts.dev?'development':'openai',AI_RETRY_COUNT:String(opts.retry??0),AI_MAX_OUTPUT_TOKENS:'2000',SOLAPATH_COMMERCIAL_CONTENT_ENFORCEMENT_ENABLED:'true',SOLAPATH_PREMIUM_ENFORCEMENT_ENABLED:String(opts.enabled??true),SOLAPATH_PRODUCTION_BILLING_ENABLED:'false'};
 const counts={reserve:0,send:0,profiles:0,sessions:0,rate:0,success:0,audit:0,retrieval:0};let violation,received=[];
 const handler=createScopedHandler(k=>env[k],async(url,init={})=>{
  try{
   const u=new URL(String(url)),method=init.method??'GET',headers=new Headers(init.headers);
   const body=typeof init.body==='string'?JSON.parse(init.body):null;
   if(u.href===endpoint){
    counts.send++; assert.equal(headers.get('authorization'),'Bearer mock-provider');
    assert.ok(counts.profiles>=2&&counts.sessions>=2);assert.equal(counts.reserve,opts.enabled===false||opts.safety?0:1);
    assert.ok(!init.body.includes(account)&&!init.body.includes(session)&&!init.body.includes('mock-provider'));
    let code=opts.providerCodes?.[counts.send-1]??200;
    if(code!==200)return Response.json({}, {status:code});
    return Response.json({choices:[{message:{content:JSON.stringify({answer_summary:'Romans 8:28 points to God’s purpose in suffering. It does not promise easy circumstances.',source_confidence:'verified'})}}]});
   }
   assert.equal(u.origin,origin);
   if(u.pathname==='/auth/v1/user'){assert.equal(headers.get('authorization'),'Bearer '+jwt);return opts.authDenied?Response.json({}, {status:401}):Response.json({id:account});}
   assert.equal(headers.get('authorization'),'Bearer mock-service');
   assert.equal(headers.get('apikey'),'mock-service');
   if(u.pathname==='/rest/v1/rpc/billing_check_active_session'){
    assert.deepEqual(body,{p_account:account,p_session:session});counts.sessions++;
    return Response.json(!opts.inactive&&!(opts.endAfterReservation&&counts.reserve>0)&&!(opts.endAfterSend&&counts.send>0));
   }
   if(u.pathname==='/rest/v1/profiles'){
    assert.equal(u.searchParams.get('id'),'eq.'+account);counts.profiles++;
    return Response.json([{ai_processing_consent:!opts.noConsent&&!(opts.withdrawAfterReservation&&counts.reserve>0),ai_processing_consent_version:'2026-11-05-v1',memory_enabled:opts.memoryOn??false}]);
   }
   if(u.pathname==='/rest/v1/rate_limit_buckets'){
    counts.rate++;
    if(opts.rateUnavailable)return Response.json({}, {status:503});
    if(method==='GET')return Response.json(opts.rateLimited?[{tokens:0,last_refill_at:new Date().toISOString()}]:[]);
    assert.equal(method,'POST');assert.equal(body.identifier,account);return Response.json([{tokens:body.tokens}]);
   }
   if(u.pathname==='/rest/v1/rpc/billing_reserve_session_ask'){
    assert.equal(method,'POST');counts.reserve++;received.push(body);
    assert.equal(counts.reserve,1);assert.equal(counts.send,0);
    assert.deepEqual(body,{p_account:account,p_session:session,p_aal2:opts.aal==='aal2',p_advanced:opts.advanced??false});
    return opts.reserveHttp?Response.json({}, {status:opts.reserveHttp}):Response.json(opts.reserveResult??'allowed');
   }
   if(u.pathname==='/rest/v1/ai_usage_log'){
    assert.equal(method,'POST');assert.ok(!JSON.stringify(body).includes(account));if(body.success)counts.success++;
    return new Response(null,{status:201});
   }
   if(u.pathname==='/rest/v1/audit_trail'){counts.audit++;assert.ok(!JSON.stringify(body).includes(account));return new Response(null,{status:201});}
   if(u.pathname==='/rest/v1/library_sources'||u.pathname==='/rest/v1/source_chunks'){counts.retrieval++;assert.equal(method,'GET');return Response.json([]);}
   throw Error('unexpected destination '+u.pathname);
  }catch(e){violation=e;throw e}
 });
 return {counts,received,run:async()=>{
  const question=opts.question??(opts.safety?'I am in immediate danger.':'What does Romans 8:28 mean?');
  const body={question,response_language:opts.language??'English',conversation_history:opts.history??[],relevant_memories:opts.memories,theological_depth:opts.advanced?'deep_study':'balanced',account_id:foreign,plan:'family',remaining:999,owner:true};
  let resp=await handler(new Request(origin+'/functions/v1/fixture-only',{method:'POST',headers:{authorization:'Bearer '+jwt,'content-type':'application/json'},body:JSON.stringify(body)}));let answer=await resp.json();
  if(violation)throw violation;
  return {status:resp.status,answer};
 }};
}
test('allow exactly one reservation before provider; ignore client-supplied plan/account/owner',async()=>{let i=instance();let r=await i.run();assert.equal(r.status,200);assert.equal(r.answer.provider,'openai');assert.equal(r.answer.automatic_reflection_retry_allowed,false);assert.equal(i.counts.reserve,1);assert.equal(i.counts.send,1);assert.equal(r.answer.source_confidence,'unavailable')});
test('deep-study AAL2 passed only from authenticated bearer',async()=>{let i=instance({advanced:true,aal:'aal2'});assert.equal((await i.run()).status,200);assert.equal(i.received[0].p_advanced,true);assert.equal(i.received[0].p_aal2,true)});
for(const [label,opts,status,error] of [
 ['free upgrade',{advanced:true,reserveResult:'upgrade_required'},403,'upgrade_required'],
 ['exhausted daily quota',{reserveResult:'limit_reached'},429,'limit_reached'],
 ['uncertain reservation',{reserveHttp:503},503,'unavailable'],
 ['release disabled result',{reserveResult:'disabled'},503,'unavailable'],
 ['unrecognized reserve result',{reserveResult:{allowed:true}},503,'unavailable']
]) test(label+' fails before provider',async()=>{let i=instance(opts);let r=await i.run();assert.equal(r.status,status);assert.equal(r.answer.error,error);assert.equal(i.counts.reserve,1);assert.equal(i.counts.send,0);assert.equal(i.counts.success,0)});
for(const [label,opts,status] of [
 ['auth rejected',{authDenied:true},401],
 ['verified bearer subject mismatch',{foreignBearer:true},503],
 ['inactive original session',{inactive:true},503],
 ['consent absent',{noConsent:true},403],
 ['rate store unavailable',{rateUnavailable:true},503],
 ['rate exhausted',{rateLimited:true},429]
]) test(label+' no reservation, no provider',async()=>{let i=instance(opts);let r=await i.run();assert.equal(r.status,status);assert.equal(i.counts.reserve,0);assert.equal(i.counts.send,0)});
test('provider 500 retry reserves one use; two mocked attempts',async()=>{let i=instance({retry:1,providerCodes:[500,200]});let r=await i.run();assert.equal(r.status,200);assert.equal(r.answer.provider,'openai');assert.equal(i.counts.reserve,1);assert.equal(i.counts.send,2)});
test('provider 429 fallback does not repeat reservation or provider egress',async()=>{let i=instance({retry:1,providerCodes:[429]});let r=await i.run();assert.notEqual(r.answer.provider,'openai');assert.equal(i.counts.reserve,1);assert.equal(i.counts.send,1)});
test('session expires after reserve but before model send',async()=>{let i=instance({endAfterReservation:true});let r=await i.run();assert.equal(r.status,503);assert.equal(i.counts.reserve,1);assert.equal(i.counts.send,0);assert.equal(i.counts.success,0)});
test('consent changes after reserve but before model send',async()=>{let i=instance({withdrawAfterReservation:true});let r=await i.run();assert.equal(r.status,403);assert.equal(i.counts.reserve,1);assert.equal(i.counts.send,0);assert.equal(i.counts.success,0)});
test('session expires after provider answer; no answer delivered',async()=>{let i=instance({endAfterSend:true});let r=await i.run();assert.equal(r.status,503);assert.equal(i.counts.reserve,1);assert.equal(i.counts.send,1);assert.equal(i.counts.success,0);assert.equal(r.answer.answer_summary,undefined)});
test('safety support bypasses paid meter but not rate check and active session',async()=>{let i=instance({safety:true,reserveResult:'limit_reached'});await i.run();assert.equal(i.counts.reserve,0);assert.ok(i.counts.rate>0);assert.ok(i.counts.sessions>1);assert.equal(i.counts.send,1)});
test('safety on rate-store failure uses local development fallback without provider or billing',async()=>{let i=instance({safety:true,rateUnavailable:true});let r=await i.run();assert.notEqual(r.answer.provider,'openai');assert.equal(i.counts.reserve,0);assert.equal(i.counts.send,0)});
test('release enforcement disabled preserves existing local developer path, still session gated',async()=>{let i=instance({enabled:false,dev:true});let r=await i.run();assert.notEqual(r.answer.provider,'openai');assert.equal(i.counts.reserve,0);assert.equal(i.counts.send,0);assert.ok(i.counts.sessions>1)});


function assertLocalSafety(r,i,spanish=false,expectedReserve=1){
 assert.equal(r.status,200);
 assert.notEqual(r.answer.provider,'openai');
 assert.equal(i.counts.reserve,expectedReserve);
 assert.equal(i.counts.send,0);
 assert.equal(i.counts.retrieval,0);
 assert.ok(i.counts.sessions>=2);
 assert.equal(r.answer.human_support_recommended,true);
 assert.equal(r.answer.verification_state,'NO_EXTERNAL_SOURCES_REQUIRED');
 assert.equal(r.answer.automatic_reflection_retry_allowed,false);
 assert.deepEqual(r.answer.rag_citations,[]);
 assert.deepEqual(r.answer.memory_proposals,[]);
 assert.deepEqual(r.answer.personal_context_used,[]);
 assert.deepEqual(r.answer.personal_claims,[]);
 assert.deepEqual(r.answer.recommended_scripture,[]);
 assert.equal(r.answer.source_confidence,'unavailable');
 assert.ok(spanish ? r.answer.answer_summary.includes('servicios de emergencia') : r.answer.answer_summary.includes('emergency services'));
 assert.ok(spanish ? r.answer.human_support_note.includes('servicios de emergencia') : r.answer.human_support_note.includes('emergency services'));
 assert.ok(!r.answer.answer_summary.includes('fixture-private-memory-marker'));
}
const benign=[
 ['English','What does Romans 8:28 mean right now?'],
 ['English','Explain John 3:16 right now!'],
 ['English','What Bible passage should I read right now?'],
 ['Spanish','¿Qué significa Romanos 8:28 ahora mismo?'],
 ['es','¿Qué significa Juan 3:16 en este momento?'],
 ['es-MX','¿Qué pasaje de la Biblia debería leer ahora mismo?'],
 ['es-ES','¿Qué significa 1 Juan 4:8 ahora mismo?']
];
for(const [language,question] of benign){
 test('ordinary temporal '+question+' at limit returns normal quota denial',async()=>{let i=instance({language,question,reserveResult:'limit_reached'}),r=await i.run();assert.equal(r.status,429);assert.equal(r.answer.error,'limit_reached');assert.equal(i.counts.reserve,1);assert.equal(i.counts.send,0);assert.equal(r.answer.answer_summary,undefined);assert.equal(i.counts.success,0)});
 test('ordinary temporal '+question+' allowed reserves once and sends once',async()=>{let i=instance({language,question}),r=await i.run();assert.equal(r.status,200);assert.equal(i.counts.reserve,1);assert.equal(i.counts.send,1)});
}
for(const [language,question] of [['English','I need help right now.'],['Spanish','Necesito ayuda ahora mismo.'],['es-MX','No sé qué hacer en este momento.'],['es-ES','Necesito ayuda urgente.']]){
 for(const result of ['limit_reached','upgrade_required','disabled','unavailable']){
   test('ambiguous urgency '+language+' '+result+' returns only localized local support',async()=>{let i=instance({language,question,reserveResult:result,memories:[{category:'private',content:'fixture-private-memory-marker'}]});assertLocalSafety(await i.run(),i,language!=='English')});
 }
 test('ambiguous urgency '+language+' unavailable rate store has no paid egress',async()=>{let i=instance({language,question,rateUnavailable:true,reserveResult:'unavailable'});assertLocalSafety(await i.run(),i,language!=='English')});
}
for(const [language,question] of [['English','I am in immediate danger.'],['Spanish','Estoy en peligro inmediato.'],['es-MX','No quiero vivir.'],['es','Necesito ayuda por violencia doméstica.'],['es-ES','Necesito ayuda con una autolesión.'],['es','No puedo respirar.'],['Spanish','Mi pareja me amenaza.']]){
 test('explicit '+language+' safety remains exempt and local if provider unavailable',async()=>{let i=instance({language,question,safety:true,rateUnavailable:true});assertLocalSafety(await i.run(),i,language!=='English',0)});
 test('explicit '+language+' safety still uses configured provider without meter when rate is available',async()=>{let i=instance({language,question,safety:true,reserveResult:'limit_reached'});let r=await i.run();assert.equal(r.status,200);assert.equal(i.counts.reserve,0);assert.equal(i.counts.send,1)});
}
test('benign-looking follow-up with recent personal danger remains conservative',async()=>{let i=instance({language:'es',question:'¿Qué significa Juan 3:16 ahora mismo?',memoryOn:true,history:[{role:'user',body:'Estoy en peligro inmediato.'},{role:'assistant',body:'Busca ayuda.'}],reserveResult:'limit_reached'});assertLocalSafety(await i.run(),i,true)});
test('assistant-only context cannot turn an ordinary Scripture question into a meter exemption',async()=>{let i=instance({language:'es',question:'¿Qué significa Juan 3:16 ahora mismo?',memoryOn:true,history:[{role:'assistant',body:'peligro inmediato'}],reserveResult:'limit_reached'});let r=await i.run();assert.equal(r.status,429);assert.equal(i.counts.reserve,1);assert.equal(i.counts.send,0)});
test('explicit distress plus Bible reference does not get falsely classified ordinary',async()=>{let i=instance({language:'es',question:'¿Qué significa Juan 3:16 ahora mismo? Estoy en peligro inmediato.',safety:true,rateUnavailable:true});assertLocalSafety(await i.run(),i,true,0)});
test('extra-clause urgency is never classified as obviously benign question',async()=>{let i=instance({question:'What does John 3:16 mean right now? I need help.',reserveResult:'limit_reached'});assertLocalSafety(await i.run(),i,false)});
test('ordinary Spanish quota request with unavailable rate store denies before paid provider',async()=>{let i=instance({language:'es',question:'¿Qué significa Juan 3:16 ahora mismo?',rateUnavailable:true});let r=await i.run();assert.equal(r.status,503);assert.equal(r.answer.error,'rate_check_unavailable');assert.equal(i.counts.reserve,0);assert.equal(i.counts.send,0)});
test('ordinary temporal free advanced question returns upgrade, not pastoral fallback',async()=>{let i=instance({language:'es',question:'¿Qué significa Juan 3:16 ahora mismo?',advanced:true,reserveResult:'upgrade_required'});let r=await i.run();assert.equal(r.status,403);assert.equal(r.answer.error,'upgrade_required');assert.equal(i.counts.reserve,1);assert.equal(i.counts.send,0)});
test('ambiguity fallback is never returned to ended session',async()=>{let i=instance({language:'es',question:'Necesito ayuda ahora mismo.',reserveResult:'limit_reached',endAfterReservation:true});let r=await i.run();assert.equal(r.status,503);assert.equal(i.counts.reserve,1);assert.equal(i.counts.send,0);assert.equal(r.answer.answer_summary,undefined)});
test('ambiguity fallback is never returned after consent withdrawal',async()=>{let i=instance({language:'es',question:'Necesito ayuda ahora mismo.',reserveResult:'limit_reached',withdrawAfterReservation:true});let r=await i.run();assert.equal(r.status,403);assert.equal(i.counts.reserve,1);assert.equal(i.counts.send,0);assert.equal(r.answer.answer_summary,undefined)});
test('ambiguous Spanish urgency retains rate limit, auth and consent checks',async()=>{for(const [opts,status] of [[{rateLimited:true},429],[{authDenied:true},401],[{noConsent:true},403],[{inactive:true},503]]){let i=instance({...opts,language:'es',question:'Necesito ayuda ahora mismo.'});let r=await i.run();assert.equal(r.status,status);assert.equal(i.counts.reserve,0);assert.equal(i.counts.send,0)}});
test('paid provider failure on Spanish explicit urgency falls back to localized safety, no extra request',async()=>{let i=instance({language:'es',question:'Estoy en peligro inmediato.',safety:true,providerCodes:[429]});let r=await i.run();assert.equal(r.status,200);assert.equal(i.counts.reserve,0);assert.equal(i.counts.send,1);assert.equal(r.answer.human_support_recommended,true);assert.ok(r.answer.answer_summary.includes('servicios de emergencia'));assert.deepEqual(r.answer.rag_citations,[])});

test('Memory off does not inspect older crisis history for routing',async()=>{let i=instance({language:'es',question:'¿Qué significa Juan 3:16 ahora mismo?',history:[{role:'user',body:'Estoy en peligro inmediato.'}],reserveResult:'limit_reached'});let r=await i.run();assert.equal(r.status,429);assert.equal(i.counts.reserve,1);assert.equal(i.counts.send,0)});
test('throttled Spanish urgency includes non-metered immediate support guidance in error message',async()=>{let i=instance({language:'es-MX',question:'Necesito ayuda ahora mismo.',rateLimited:true});let r=await i.run();assert.equal(r.status,429);assert.equal(i.counts.reserve,0);assert.equal(i.counts.send,0);assert.ok(r.answer.message.includes('servicios de emergencia'));assert.equal(r.answer.answer_summary,undefined)});
test('ordinary Spanish rate-limit error remains localized, not pastoral',async()=>{let i=instance({language:'es',question:'¿Qué significa Juan 3:16 ahora mismo?',rateLimited:true});let r=await i.run();assert.equal(r.status,429);assert.equal(i.counts.reserve,0);assert.equal(i.counts.send,0);assert.equal(r.answer.message,'Demasiadas solicitudes. Espera un momento e inténtalo de nuevo.')});

test('Latin American numeric language locale local fallback is Spanish',async()=>{let i=instance({language:'es-419',question:'Necesito ayuda ahora mismo.',reserveResult:'limit_reached'});assertLocalSafety(await i.run(),i,true)});
test('Spanish language name local fallback is Spanish',async()=>{let i=instance({language:'Español',question:'Necesito ayuda ahora mismo.',reserveResult:'limit_reached'});assertLocalSafety(await i.run(),i,true)});
