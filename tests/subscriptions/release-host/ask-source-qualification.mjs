// Offline only. Synthetic clearances exist solely in the isolated test bundle.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {runInNewContext} from 'node:vm';
import {readFileSync} from 'node:fs';
import {bundleHandler} from './ask-session-checks.mjs';
const gate='supabase/functions/the-way-intelligence/commercialSourceGate.ts';
const approved={sourceId:'reviewed-source',title:'Approved fixture',commercialAI:true,worldwide:true,
 rightsReference:'synthetic',expiresAt:'2099-01-01T00:00:00Z'};
const source={id:approved.sourceId,title:approved.title,public_domain:true,verified:true,content_status:'verified',
 copyright_status:'public_domain',license_type:'public_domain_text',authority_level:1,source_type:'scripture'};
const chunk={source_id:source.id,verified:true,doctrine_tags:['soteriology_faith']};
const restricted='unreviewed-marker';
const normal=(await bundleHandler()).outputFiles[0].text;
const qualified=(await bundleHandler(false,[{name:'test-source-rights',setup(ctx){
 ctx.onLoad({filter:/commercialSourceGate\.ts$/},()=>{
  const text=readFileSync(gate,'utf8');
  assert.ok(text.includes('Object.freeze([])'));
  return {loader:'ts',contents:text.replace('Object.freeze([])','Object.freeze(globalThis.fixtureRights)')};
 });
}}])).outputFiles[0].text;
const content='SOLAPATH_COMMERCIAL_CONTENT_ENFORCEMENT_ENABLED',billing='SOLAPATH_PRODUCTION_BILLING_ENABLED';
async function ask({memory,used=[],extra={},flag=content,rights=[approved],sources=[source],chunks=[chunk],question='What is faith?',language='English',real=false}={}){
 const env={SUPABASE_URL:'https://offline.invalid',SUPABASE_ANON_KEY:'fixture',SUPABASE_SERVICE_ROLE_KEY:'fixture',
  [flag]:'true',AI_PROVIDER:'openai',OPENAI_API_KEY:'fixture',AI_RETRY_COUNT:'0'};
 const requests=[],external=[],output=[];
 const user=crypto.randomUUID(),sid=crypto.randomUUID();
 const token='local.'+Buffer.from(JSON.stringify({sub:user,session_id:sid,aal:'aal1'})).toString('base64url')+'.fixture';
 let handler,prompt;
 const transport=async(target,options={})=>{
  const url=new URL(target);
  if(target==='https://api.openai.com/v1/chat/completions'){
   prompt=options.body;
   return Response.json({choices:[{message:{content:JSON.stringify({answer_summary:"Fixture response.",used_memory_ids:used})}}]});
  }
  if(url.origin!==env.SUPABASE_URL){external.push(target);throw Error('external call')}
  switch(url.pathname){
   case '/auth/v1/user':return Response.json({id:user});
   case '/rest/v1/rpc/billing_check_active_session':
    assert.deepEqual(JSON.parse(options.body),{p_account:user,p_session:sid});
    assert.equal(options.headers.Authorization,'Bearer fixture');
    return Response.json(true);
   case '/rest/v1/profiles':assert.ok(url.searchParams.get('select').split(',').includes('memory_enabled'));return Response.json([{memory_enabled:memory,ai_processing_consent:true,ai_processing_consent_version:'2026-11-05-v1'}]);
   case '/rest/v1/rate_limit_buckets':return Response.json(options.method?[{tokens:19}]:[]);
   case '/rest/v1/library_sources':requests.push(url);return Response.json(sources);
   case '/rest/v1/source_chunks':requests.push(url);return chunks===null?new Response(null,{status:503}):Response.json(chunks);
   case '/rest/v1/ai_usage_log':
   case '/rest/v1/audit_trail':output.push(options.body);return Response.json([]);
   default:external.push(url.pathname);throw Error('unexpected route');
  }
 };
 runInNewContext(real?normal:qualified,{fixtureRights:rights,Deno:{env:{get:k=>env[k]},serve:fn=>{handler=fn}},
  fetch:transport,Request,Response,URL,TextEncoder,TextDecoder,crypto,atob,btoa,AbortController,setTimeout,clearTimeout});
 const response=await handler(new Request(env.SUPABASE_URL,{method:'POST',headers:{authorization:'Bearer '+token},
  body:JSON.stringify({conversation_history:[],...extra,question,response_language:language,commercialSourceClearances:[approved],commercial:false})}));
 const body=await response.json();
 assert.deepEqual(external,[]);assert.equal(response.status,200);assert.equal(body.provider,'openai');
 assert.equal(typeof prompt,'string');
 assert.ok(!JSON.stringify([body,requests,prompt,output]).includes(restricted));
 for(const url of requests){
  const q=url.searchParams;
  if(url.pathname.endsWith('/library_sources'))assert.equal(q.get('id'),'in.(reviewed-source)');
  else{
   assert.equal(q.get('source_id'),'in.(reviewed-source)');
   assert.equal(q.get('select'),'source_id,verified,doctrine_tags');
  }
 }
 return {body,requests,prompt,output};
}
function absent({body,prompt}){
 assert.deepEqual(body.rag_citations,[]);assert.deepEqual(body.rag_retrieved_source_ids,[]);
 assert.equal(body.verification_state,'SOURCES_UNAVAILABLE');
 assert.match(prompt,/NO VERIFIED SOURCES RETRIEVED/);
}
test('Commercial Ask with the actual empty clearance list skips source and cache reads under either switch',async()=>{
 for(const flag of [content,billing]){
  const result=await ask({flag,real:true});
  assert.equal(result.requests.length,0);absent(result);
 }
});
test('Expired, ambiguous, invalid and incomplete commercial clearances cannot initiate library requests',async()=>{
 for(const change of [{worldwide:false},{commercialAI:false},{rightsReference:' '},{sourceId:'bad,scope'},
  {expiresAt:'2001-01-01T00:00:00Z'},{expiresAt:'invalid'},{expiresAt:'2099-02-29T12:00:00Z'},
  {expiresAt:'2099-01-01'},{expiresAt:'2099-01-01T00:00:00'},null]){
  const rights=change?[{...approved,...change}]:[approved,approved];
  const r=await ask({rights});assert.equal(r.requests.length,0);absent(r);
 }
});
test('Title and rights mismatches stop before any passage query',async()=>{
 for(const change of [{id:restricted},{title:'Revised edition'},{verified:false},{content_status:'pending'},
  {license_type:['public_domain_text']},{public_domain:false},{copyright_status:'restricted'}]){
  const r=await ask({sources:[{...source,...change}]});assert.equal(r.requests.length,1);absent(r);
 }
});
test('Catalog membership alone and unrelated or unavailable results cannot verify an answer',async()=>{
 for(const chunks of [null,[],[{...chunk,source_id:restricted}],[{...chunk,verified:false}],[{...chunk,doctrine_tags:['other']}]]){
  const r=await ask({chunks});assert.equal(r.requests.length,2);absent(r);
 }
 const unrelated=await ask({question:'Hello'});assert.equal(unrelated.requests.length,0);absent(unrelated);
});
test('Only approved matching metadata reaches the provider, history and audit log',async()=>{
 for(const flag of [content,billing]){
  const r=await ask({flag,sources:[source,{...source,id:restricted,title:restricted}],
   chunks:[{...chunk,source_id:restricted},{...chunk,body:restricted},chunk]});
  assert.deepEqual(r.body.rag_retrieved_source_ids,[source.id]);
  assert.equal(r.body.rag_citations.length,1);assert.match(r.prompt,/Approved fixture/);
  assert.equal(r.body.verification_state,'SCRIPTURE_VERIFIED');
 }
});
test('An unrelated source cannot establish an attribution to the requested teacher',async()=>{
 const {body}=await ask({question:'What did Calvin teach about faith?'});
 assert.equal(body.source_unavailable,true);assert.equal(body.verification_state,'SOURCES_UNAVAILABLE');
});

test('Spanish tags match accents, punctuation and whole terms without turning the preposition sin into a doctrine',async()=>{
 for(const [question,tag] of [['¿Qué es la FE?', 'soteriology_faith'],['Justificación y justificacion','soteriology_justification'],
  ['¿Cómo orar sin distracciones?', 'christian_life_prayer'],['¿Qué es el pecado?', 'hamartiology_original_sin']]){
  const r=await ask({question,language:'Spanish',chunks:[{...chunk,doctrine_tags:[tag]}]});
  assert.deepEqual(r.body.rag_retrieved_source_ids,[source.id]);
  const terms=JSON.parse(r.requests[1].searchParams.get('doctrine_tags').slice(3).replace('{','[').replace('}',']'));
  assert.ok(terms.includes(tag));assert.equal(new Set(terms).size,terms.length);
  if(question.includes(' sin '))assert.ok(!terms.some(t=>t.startsWith('hamartiology')));
 }
 for(const [language,question] of [['English','sing since last spring'],['Spanish','fecha sin definir'],['es','sin fecha']]){
  const r=await ask({question,language});assert.equal(r.requests.length,0);absent(r);
 }
});
test('Spanish questions about Calvin cannot credit an unrelated work',async()=>{
 const {body}=await ask({language:'Spanish',question:'¿Qué enseñó Calvino sobre la fe?'});
 assert.equal(body.source_unavailable,true);assert.equal(body.verification_state,'SOURCES_UNAVAILABLE');
});

test('only server-confirmed Memory opt-in permits cached profile, memories and both evidence channels',async()=>{
 const extra={memory_enabled:true,profile:{display_name:'privateName',current_study:'privateLesson'},
  relevant_memories:[{category:'study',content:'faith? privateContent'}],
  memory_evidence:[{source_id:'one',source_type:'study',created_at:'2026-01-01',factual_summary:'privateTopic'}],
  study_memory_evidence:[{id:'two',source_type:'study',created_at:'2026-01-02',summary:'privateStudy'}]};
 for(const memory of [true,false,'true',1,undefined,null]){
  const {prompt,body,output}=await ask({real:true,memory,extra});
  assert.ok(!prompt.includes('privateName'));
  for(const marker of ['privateLesson','privateContent','privateTopic','privateStudy']){
   assert.equal(prompt.includes(marker),memory===true,marker);
   assert.ok(!JSON.stringify(output).includes(marker));
   if(memory!==true)assert.ok(!JSON.stringify(body).includes(marker));
  }
  assert.ok(prompt.includes('What is faith?'));
 }
});

test('a stale full thread reaches neither provider nor logs when Memory is off and is bounded when on',async()=>{
 const conversation_history=Array.from({length:8},(_,i)=>({role:i%2?'assistant':'user',body:'threadMarker'+i}));
 for(const memory of [true,false,'true',null]){
  const {body,prompt,output}=await ask({memory,real:true,extra:{conversation_history}});
  for(let i=0;i<8;i++){
   const marker='threadMarker'+i;
   assert.equal(prompt.includes(marker),memory===true&&i>=4);
   assert.ok(!JSON.stringify([body,output]).includes(marker));
  }
  assert.ok(prompt.includes('What is faith?'));
 }
});

test('Ask attributes evidence by position without sending names or stable personal record IDs',async()=>{
 const id=crypto.randomUUID();
 const extra={profile:{display_name:'fixture-name'},memory_evidence:[
  {source_type:'prayer',source_id:id,factual_summary:'First item',created_at:'2026-12-01'},
  {source_type:'study',source_id:id,factual_summary:'Second item',created_at:'2026-12-02'}],
  study_memory_evidence:[{source_type:'study',id:'internal-study-key',summary:'Third item',created_at:'2026-12-03'}]};
 for(const [used,expected] of [[['context-2','context-2','context-99'],['Second item']],
   [[id,'internal-study-key',1],[]],[['context-1','context-3'],['First item','Third item']]]){
  const {prompt,body,output}=await ask({real:true,memory:true,used,extra});
  for(const marker of [id,'internal-study-key','fixture-name'])assert.ok(!JSON.stringify([prompt,body,output]).includes(marker));
  for(const n of [1,2,3])assert.ok(prompt.includes('[source_id=context-'+n+']'));
  assert.deepEqual(body.personal_context_items.map(e=>e.factual_summary),expected);
 }
});
