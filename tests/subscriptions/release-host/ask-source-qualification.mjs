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
async function ask({flag=content,rights=[approved],sources=[source],chunks=[chunk],question='What is faith?',language='English',real=false}={}){
 const env={SUPABASE_URL:'https://offline.invalid',SUPABASE_ANON_KEY:'fixture',SUPABASE_SERVICE_ROLE_KEY:'fixture',
  [flag]:'true',AI_PROVIDER:'openai',OPENAI_API_KEY:'fixture',AI_RETRY_COUNT:'0'};
 const requests=[],external=[],output=[];
 let handler,prompt;
 const transport=async(target,options={})=>{
  const url=new URL(target);
  if(target==='https://api.openai.com/v1/chat/completions'){
   prompt=options.body;
   return Response.json({choices:[{message:{content:'{"answer_summary":"Fixture response."}'}}]});
  }
  if(url.origin!==env.SUPABASE_URL){external.push(target);throw Error('external call')}
  switch(url.pathname){
   case '/auth/v1/user':return Response.json({id:crypto.randomUUID()});
   case '/rest/v1/profiles':return Response.json([{ai_processing_consent:true,ai_processing_consent_version:'2026-11-05-v1'}]);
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
 const response=await handler(new Request(env.SUPABASE_URL,{method:'POST',headers:{authorization:'Bearer fixture'},
  body:JSON.stringify({question,response_language:language,conversation_history:[],commercialSourceClearances:[approved],commercial:false})}));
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
 return {body,requests,prompt};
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
  {expiresAt:'2001-01-01T00:00:00Z'},{expiresAt:'invalid'},null]){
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
