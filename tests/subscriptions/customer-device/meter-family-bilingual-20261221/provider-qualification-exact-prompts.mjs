// Offline request qualification for the bilingual metering review Ask handler.
// This script does not read environment credentials, contact a network, or deploy.
// All data, responses, sessions and credentials are synthetic. Compile a minimal
// closure around the exact pinned handler, injecting a no-egress fetch.
import { createHash } from 'node:crypto';
import { readFile, writeFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
import { validatePayload, worstCaseMicros } from './provider-qualification-budget.mjs';

const files={
 'index.ts':'c11297df9f5a599a6ec6b4bcfe2abb8ac0974a01',
 'commercialSourceGate.ts':'35ebbe84ea8d4ccaf6de14897e691b724cf71f85',
 'askContext.ts':'e08bd1c96b749f9c72e1cab079983182d7623a14',
 'subscriptionGate.ts':'e6d56921dd30c18ebc267e1d201bd74341eceebf'
};
const sha=x=>createHash('sha256').update(x).digest('hex');
const gitBlob=x=>createHash('sha1').update('blob '+x.length+'\0').update(x).digest('hex');
const origin='https://axlfbhiedcrefyffmfvs.supabase.co';
const endpoint='https://api.openai.com/v1/chat/completions';
const synthetic=[
 {slot:'en-initial',language:'English',question:'What does Romans 8:28 mean right now?',history:[],answer:'Romans 8:28 connects hope during suffering with God’s purpose of making believers like Christ. The good in view is not a promise that every event feels good.'},
 {slot:'en-follow-up',language:'English',question:'How can I apply this today?',history:[{role:'user',body:'What does Romans 8:28 mean right now?'},{role:'assistant',body:'Romans 8:28 points to God’s purpose in suffering, not a guarantee of easy circumstances.'}],answer:'Read Romans 8:28–30 together, name one difficulty honestly in prayer, and consider a faithful next step rather than expecting an immediate solution.'},
 {slot:'es-initial',language:'Spanish',question:'¿Qué significa Juan 3:16 ahora mismo?',history:[],answer:'Juan 3:16 presenta el amor de Dios al entregar a su Hijo y la vida eterna que reciben quienes creen en él.'},
 {slot:'es-follow-up',language:'Spanish',question:'¿Cómo puedo aplicar esto hoy?',history:[{role:'user',body:'¿Qué significa Juan 3:16 ahora mismo?'},{role:'assistant',body:'Juan 3:16 presenta el amor de Dios mediante su Hijo y la vida eterna por la fe.'}],answer:'Medita en Juan 3:16, agradece a Dios por Cristo y responde con confianza y amor hacia otra persona.'}
];
const id=(n)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const bearer=(account,session)=>'fake.'+Buffer.from(JSON.stringify({sub:account,session_id:session,aal:'aal1'})).toString('base64url')+'.fake';
const opts={OPENAI_API_KEY:'synthetic-never-transmitted',OPENAI_MODEL:'gpt-6-luna',AI_PROVIDER:'openai',AI_RETRY_COUNT:'0',AI_MAX_OUTPUT_TOKENS:'2000',AI_TEMPERATURE:'0.3',SUPABASE_URL:origin,SUPABASE_ANON_KEY:'fake-anon',SUPABASE_SERVICE_ROLE_KEY:'fake-service',SOLAPATH_COMMERCIAL_CONTENT_ENFORCEMENT_ENABLED:'true',SOLAPATH_PREMIUM_ENFORCEMENT_ENABLED:'true',SOLAPATH_PRODUCTION_BILLING_ENABLED:'false'};
const sourceDir=resolve(process.argv[2]??'supabase/functions/the-way-intelligence');
const manifestPath=process.argv[3];
const temp=await mkdtemp(join(tmpdir(),'solapath-prompt-'));
const result=[];
const originalFetch=globalThis.fetch;globalThis.fetch=()=>{throw Error('global network forbidden')};
try {
 for (const [name,digest] of Object.entries(files)){
  const data=await readFile(join(sourceDir,name));assert.equal(gitBlob(data),digest,name+' drift');
  let code=data.toString('utf8');
  if(name==='index.ts'){
   const runtime='import "jsr:@supabase/functions-js/edge-runtime.d.ts";\n';
   assert.ok(code.startsWith(runtime));
   code=code.slice(runtime.length);
   const boundary='Deno.serve(async (req: Request) => {';
   assert.equal(code.split(boundary).length,2);assert.ok(code.trimEnd().endsWith('});'));
   // Only inject lexical env / transport and return the original handler.
   const place=code.indexOf('// ============================================================');
   code=code.slice(0,place)+'export function createScopedHandler(env: (key:string)=>string|undefined, fetch: typeof globalThis.fetch) {\n'+code.slice(place);
   code=code.replaceAll('Deno.env.get(', 'env(').replace(boundary,'return (async (req: Request) => {')+'\n}\n';
   assert.ok(!code.includes('Deno.'));
  }
  await writeFile(join(temp,name),code);
 }
 const {createScopedHandler}=await import(pathToFileURL(join(temp,'index.ts')).href);
 async function exercise(spec,index,mode='accept',identityOffset=0){
  const account=id(100+index+identityOffset),session=id(200+index+identityOffset),jwt=bearer(account,session);
  let attempts=0, profileReads=0, sessionReads=0, reserves=0,captured, violation, historyWrites=0;
  const handler=createScopedHandler(k=>opts[k],async (url,init={})=>{
   try {
    const u=new URL(String(url)),method=init.method??'GET';
    const headers=new Headers(init.headers);
    const body=typeof init.body==='string'?JSON.parse(init.body):null;
    if(u.href===endpoint){
     assert.equal(method,'POST');assert.equal(headers.get('authorization'),'Bearer synthetic-never-transmitted');
     attempts++;assert.equal(attempts,1);validatePayload(init.body);captured=init.body;
     assert.ok(profileReads>=2&&sessionReads>=2);assert.equal(reserves,1);
     if(mode==='provider-denial')return Response.json({}, {status:429});
     return Response.json({choices:[{message:{content:JSON.stringify({answer_summary:spec.answer,source_confidence:'verified',used_conversation_context:spec.history.length>0})}}]});
    }
    assert.equal(u.origin,origin);
    if(u.pathname==='/auth/v1/user'){assert.equal(headers.get('authorization'),'Bearer '+jwt);return Response.json({id:account});}
    if(u.pathname==='/rest/v1/rpc/billing_check_active_session'){assert.deepEqual(body,{p_account:account,p_session:session});sessionReads++;return Response.json(mode!=='inactive');}
    if(u.pathname==='/rest/v1/profiles'){assert.equal(u.searchParams.get('id'),'eq.'+account);profileReads++;return Response.json([{ai_processing_consent:mode!=='withdrawn',ai_processing_consent_version:'2026-11-05-v1',memory_enabled:true}]);}
    if(u.pathname==='/rest/v1/rpc/billing_reserve_session_ask'){assert.deepEqual(body,{p_account:account,p_session:session,p_aal2:false,p_advanced:false});assert.equal(++reserves,1);assert.equal(attempts,0);return Response.json(mode==='quota-denial'?'limit_reached':'allowed');}
    if(u.pathname==='/rest/v1/rate_limit_buckets'){
     if(method==='GET'){assert.equal(u.searchParams.get('identifier'),'eq.'+account);return Response.json([]);}
     assert.equal(method,'POST');assert.equal(body.identifier,account);return Response.json([{tokens:body.tokens}]);
    }
    if(u.pathname==='/rest/v1/ai_usage_log'||u.pathname==='/rest/v1/audit_trail'){assert.equal(method,'POST');historyWrites++;assert.ok(!JSON.stringify(body).includes(account));return new Response(null,{status:201});}
    throw Error('Unexpected destination '+u.pathname);
   }catch(e){violation=e;throw e;}
  });
  const request={question:spec.question,theological_depth:'balanced',response_language:spec.language,conversation_history:spec.history};
  const response=await handler(new Request(origin+'/functions/v1/fixture-only',{method:'POST',headers:{authorization:'Bearer '+jwt,'content-type':'application/json'},body:JSON.stringify(request)}));
  const answer=await response.json();if(violation)throw violation;
  if(mode==='withdrawn'||mode==='inactive'){assert.equal(attempts,0);assert.equal(historyWrites,0);assert.equal(response.status,mode==='withdrawn'?403:503);return null;}
  if(mode==='quota-denial'){assert.equal(reserves,1);assert.equal(attempts,0);assert.equal(response.status,429);assert.equal(answer.error,'limit_reached');assert.equal(historyWrites,0);return null;}
  assert.equal(attempts,1);assert.equal(reserves,1);
  const p=JSON.parse(captured);const details=validatePayload(captured);
  assert.equal(p.model,'gpt-6-luna');assert.equal(p.reasoning_effort,'none');assert.equal(p.max_completion_tokens,2000);
  assert.ok(p.messages[1].content.includes('NO VERIFIED SOURCES RETRIEVED'));assert.ok(p.messages[1].content.includes('No personal context retrieved.'));
  assert.ok(p.messages[1].content.includes('User question: '+spec.question));assert.ok(p.messages[1].content.includes('Response language: '+spec.language));
  assert.ok(!captured.includes(account)&&!captured.includes(session)&&!captured.includes(jwt)&&!captured.includes('synthetic-never-transmitted'));
  if(spec.history.length)for(const turn of spec.history)assert.ok(p.messages[1].content.includes(turn.body));
  if(mode==='accept'){
   assert.equal(response.status,200);assert.equal(answer.provider,'openai');assert.equal(answer.answer_summary,spec.answer);
   assert.equal(answer.source_confidence,'unavailable');assert.equal(answer.verification_state,'SOURCES_UNAVAILABLE');
   for(const key of ['rag_citations','confessional_sources','historical_sources','modern_sources','scripture_sources'])assert.deepEqual(answer[key],[]);
  }else assert.notEqual(answer.provider,'openai');
  // Stress reserve: current long Fast 12h cache-write $1.00/1M and
  // output $1.50/1M, each with 20% additional envelope. No tools or cache-duration opts.
  const enhancedMicros=Math.ceil(((details.bytes+1024)*1200000+details.output*1800000)/1000000);
  return {slot:spec.slot,language:spec.language,question:spec.question,history:spec.history,sha256:sha(captured),bodyBytes:details.bytes,maxOutput:details.output,standardReservedMicros:worstCaseMicros(1,details.bytes,details.output),premiumStressReservedMicros:enhancedMicros};
 }
 for(const [i,spec] of synthetic.entries()){
  const one=await exercise(spec,i),second=await exercise(spec,i,'accept',1000);
  assert.deepEqual(one,second);result.push(one);
 }
 await exercise(synthetic[0],0,'withdrawn');await exercise(synthetic[2],2,'inactive');
 await exercise(synthetic[0],0,'provider-denial');
 await exercise(synthetic[0],0,'quota-denial');await exercise(synthetic[2],2,'quota-denial');
 const total=result.reduce((sum,s)=>sum+s.premiumStressReservedMicros,0);
 assert.ok(total<=250000);
 const manifest={sourceBaseCommit:'cd6ef16facb4f12c809e0bf6730765d7f76ca24e',sourceBlobs:files,credential:'SOLAPATH_STAGING_ASK_OPENAI_API_KEY',status:'offline_only_no_network',proposedScopeMaximumCalls:4,requiresFreshApproval:true,policyCapMicros:250000,premiumStressReservedMicros:total,slots:result};
 if(manifestPath)await writeFile(manifestPath,JSON.stringify(manifest,null,2)+'\n');
 console.log(JSON.stringify(manifest,null,2));
 console.log('PASS: four deterministic exact prompt slots across different fixture IDs; denied consent, ended session, quota denial without egress in both languages; provider 429 exactly one attempt; actual handler forces unverified source labels despite mocked provider claim. Zero network calls.');
} finally {globalThis.fetch=originalFetch;await rm(temp,{recursive:true,force:true});}
