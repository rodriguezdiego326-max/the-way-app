import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const code=execFileSync(process.execPath,['tests/subscriptions/release-host/export-local-edge.mjs'],{encoding:'utf8'});
const consent={id:'A',memory_enabled:true,ai_processing_consent:true,ai_processing_consent_version:'2026-11-05-v1'};
const row={id:'one',user_id:'A',book:'Psalms',chapter:1,verse_start:1,verse_end:2,title:'Patience paciencia',
 created_at:'2026-11-01T00:00:00Z',description:'never-include',selected_text:'patience never-include'};
const defaults={prayers:[row],bible_highlights:[row],bible_bookmarks:[row]};
async function run(question,{first=consent,last=first,tables=defaults,auth=true,conversation_id,
 firstSession=true,lastSession=firstSession,permissionResponses}={}){
 const calls=[],routes=[],base='http://kong:8000';
 let handler,checks=0;
 const transport=async(u,options)=>{
  calls.push({u,options});
  const url=new URL(u),table=url.pathname.split('/').pop();
  if(table==='user')return auth?Response.json({id:'A'}):new Response(null,{status:401});
  if(table==='my_memory_retrieval_allowed_v1'){
   const index=checks++;
   if(permissionResponses?.[index]!==undefined){
    const reply=permissionResponses[index];
    if(reply instanceof Error)throw reply;
    return reply;
   }
   // Stand-in for the SQL contract, exercised separately against PostgreSQL.
   const profile=index?last:first, active=index?lastSession:firstSession;
   return Response.json(active===true&&profile?.id==='A'&&profile.memory_enabled===true
    &&profile.ai_processing_consent===true&&profile.ai_processing_consent_version===consent.ai_processing_consent_version);
  }
  if(table==='ask_conversations'){
   assert.equal(url.searchParams.get('archived_at'),'is.null');
   assert.ok(url.searchParams.get('select').split(',').includes('archived_at'));
  }
  routes.push(table);return Response.json(tables[table]??[]);
 };
 runInNewContext(code,{Deno:{serve:fn=>{handler=fn},env:{get:k=>k==='SUPABASE_URL'?base:'public'}},
  URL,fetch:transport,AbortSignal,Request,Response});
 const r=await handler(new Request(base,{method:'POST',headers:{Authorization:'Bearer fixture'},
  body:JSON.stringify({user_id:'B',question,conversation_id})}));
 assert.equal(r.headers.get('cache-control'),'no-store');
 for(const {u,options} of calls){
  const url=new URL(u);
  assert.equal(url.origin,base);assert.equal(options.redirect,'error');assert.ok(options.signal);
  assert.equal(options.headers.Authorization,'Bearer fixture');
  if(url.pathname==='/auth/v1/user')continue;
  if(url.pathname.endsWith('/rpc/my_memory_retrieval_allowed_v1')){
   assert.equal(options.method,'POST');assert.equal(options.body,'{}');
   assert.equal(options.headers.apikey,'public');assert.equal(url.search,'');
  }
  else{
   assert.equal(url.searchParams.get('user_id'),'eq.A');
   assert.ok(url.searchParams.get('select').startsWith('user_id,'));
   assert.ok(Number(url.searchParams.get('limit'))<=20);
  }
 }
 return {status:r.status,routes,checks,...await r.json()};
}
test('all seven retrieval sources use the verified caller and exclude raw highlight text',async()=>{
 const out=await run('Patience');
 assert.equal(out.routes.length,7);
 assert.equal(out.checks,2);assert.equal(out.evidence.length,2);
 assert.ok(out.evidence.some(r=>r.source_type==='highlight'&&r.factual_summary==='Highlighted Psalms 1:1–2'));
 assert.ok(!JSON.stringify(out.evidence).includes('never-include'));
});
test('missing login, wrong owner, stale consent or disabled Memory prevent reads',async()=>{
 const absent=await run('Patience',{auth:false});assert.equal(absent.status,401);assert.deepEqual(absent.routes,[]);
 for(const change of [{id:'B'},{memory_enabled:false},{memory_enabled:'true'},{ai_processing_consent:false},{ai_processing_consent_version:'old'}]){
  const first={...consent,...change};
  const denied=await run('Patience',{first});
  assert.deepEqual(denied.routes,[]);assert.deepEqual(denied.evidence,[]);
  const changed=await run('Patience',{last:first});
  assert.equal(changed.checks,2);assert.deepEqual(changed.evidence,[]);
 }
});
test('a mixed-owner result or missing owner suppresses that source',async()=>{
 for(const user_id of ['B',undefined]){
  assert.deepEqual((await run('prayer for patience',{tables:{prayers:[row,{...row,user_id}]}})).evidence,[]);
 }
});
test('generic prayer requests exclude personal titles, while a specific topic can match in either language',async()=>{
 for(const q of ['Please help me pray','Ayúdame a orar','Prayer for patience','Oración por paciencia']){
  const {evidence}=await run(q,{tables:{prayers:[row,{...row,title:'unrelated',description:'prayer today'}]}});
  assert.equal(evidence.length,/patience|paciencia/.test(q)?1:0);
  assert.ok(!JSON.stringify(evidence).includes('unrelated'));
 }
});
test('bookmark recall recognizes Spanish accents and avoids broad disclosure on a how-to question',async()=>{
 for(const question of ['What verse did I save?','¿Qué versículo guardé?','¿Qué versículo guardé?'.normalize('NFD')]){
  assert.equal((await run(question)).evidence[0].source_type,'bookmark');
 }
 assert.deepEqual((await run('How do I save a verse?')).evidence,[]);
});
test('retrieval consent version remains aligned with the app and generation handler',()=>{
 for(const path of ['src/lib/privacyConfig.ts','supabase/functions/the-way-intelligence/index.ts']){
  assert.equal(readFileSync(path,'utf8').match(/AI_PROCESSING_CONSENT_VERSION = ["']([^"']+)/)[1],consent.ai_processing_consent_version);
 }
 const sql=readFileSync('tests/subscriptions/release-host/customer-closure/memory-active.sql','utf8');
 assert.equal(sql.match(/ai_processing_consent_version='([^']+)'/)[1],consent.ai_processing_consent_version);
});

test('ended or expired session before retrieval prevents all seven reads',async()=>{
 const out=await run('Patience',{firstSession:false});assert.deepEqual(out.routes,[]);
 assert.equal(out.checks,1);assert.deepEqual(out.evidence,[]);
});
test('session ending after the seven reads suppresses every prepared source',async()=>{
 const out=await run('Patience',{lastSession:false});
 assert.equal(out.routes.length,7);assert.equal(out.checks,2);assert.deepEqual(out.evidence,[]);
});
test('permission RPC fails closed on unavailable, invalid or nonboolean responses without a fallback',async()=>{
 const invalid=()=>[new Response(null,{status:401}),new Response(null,{status:403}),new Response(null,{status:404}),
  new Response(null,{status:503}),new Response('not json'),Response.json('true'),Response.json([true]),
  Response.json({allowed:true}),Response.json(null),new Error('offline transport')];
 for(const reply of invalid()){
  const out=await run('Patience',{permissionResponses:[reply]});
  assert.deepEqual(out.routes,[]);assert.deepEqual(out.evidence,[]);assert.equal(out.checks,1);
 }
 for(const reply of invalid()){
  const out=await run('Patience',{permissionResponses:[Response.json(true),reply]});
  assert.equal(out.routes.length,7);assert.deepEqual(out.evidence,[]);assert.equal(out.checks,2);
 }
});

test('prior conversation evidence skips the open chat and requires explicit non-archive status',async()=>{
 const current='bc6da1b8-a6de-4880-a021-d96d5986dfc1';
 const previous={...row,archived_at:null};
 const tables={ask_conversations:[previous,
  {...previous,id:current,title:'Patience paciencia current'},
  {...previous,id:'hidden',archived_at:row.created_at,title:'Patience paciencia hidden'},
  {...row,id:'unknown',title:'Patience paciencia unknown'}]};
 for(const question of ['What did we discuss about patience?','¿De qué hablamos sobre paciencia?']){
  const out=await run(question,{conversation_id:current,tables});
  assert.deepEqual(out.evidence.map(e=>e.source_id),['one']);
  assert.doesNotMatch(JSON.stringify(out.evidence),/hidden|unknown|current/);
 }
 for(const invalid of [null,{},'invalid']){
  assert.deepEqual((await run('Patience',{conversation_id:invalid,tables})).evidence,[]);
 }
});
