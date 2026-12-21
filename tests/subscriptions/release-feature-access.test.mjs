import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
import {runInNewContext} from 'node:vm';
const b=await build({entryPoints:[fileURLToPath(new URL('./release-feature-access.ts',import.meta.url))],bundle:true,write:false,format:'esm',platform:'node'});
const {authorizeSubscriptionFeature:run}=await import('data:text/javascript;base64,'+Buffer.from(b.outputFiles[0].text).toString('base64'));
const uid='bb60bd46-25f0-4baa-abe0-bbd09ffb2bf7',family='bb60bd46-25f0-4baa-abe0-bbd09ffb2bf8',other='bb60bd46-25f0-4baa-abe0-bbd09ffb2bf9';
const deps={resolvePurchaser:async()=>'free',resolveSharedFamily:async()=>null,resolveComplimentary:async()=>false,isOwner:async()=>false,authorizeResource:async()=>true,authorizeChurchTranslation:async()=>false};
test('free and privacy rights do not depend on billing availability',async()=>{
 const d={...deps,resolvePurchaser:async()=>assert.fail('not needed'),isOwner:async()=>assert.fail('not needed')};
 for(const f of ['bible_reading','personal_prayer','read_existing_data','export_own_data','delete_own_data'])assert.equal((await run(uid,f,null,d)).allowed,true);
});
test('resource authorization takes priority even for app owner and paid users',async()=>{
 const d={...deps,isOwner:async()=>true,resolvePurchaser:async()=>'family',authorizeResource:async()=>false};
 assert.equal((await run(uid,'family_child_profiles',family,d)).reason,'resource_forbidden');
 assert.equal((await run(null,'bible_reading',null,d)).reason,'sign_in_required');
});
test('accepted shared family seat gives plus and household-scoped features only',async()=>{
 const d={...deps,resolveSharedFamily:async()=>family};
 assert.equal((await run(uid,'ask_solapath_advanced',null,d)).allowed,true);
 assert.equal((await run(uid,'family_catechism',family,d)).allowed,true);
 assert.equal((await run(uid,'family_catechism',other,d)).allowed,false);
 assert.equal((await run(uid,'live_translation_personal',null,d)).allowed,false);
});
test('personal complimentary grant never grants family or church translation',async()=>{
 const d={...deps,resolveComplimentary:async(_a,s)=>s==='subscription'};
 assert.equal((await run(uid,'advanced_study',null,d)).allowed,true);
 assert.equal((await run(uid,'family_child_profiles',family,d)).allowed,false);
 assert.equal((await run(uid,'live_translation_church',family,d)).allowed,false);
});
test('unavailable paid data fails closed; church translation is independent',async()=>{
 const d={...deps,resolvePurchaser:async()=>{throw Error('unavailable')},authorizeChurchTranslation:async()=>true};
 assert.equal((await run(uid,'ask_solapath_advanced',null,d)).reason,'access_unavailable');
 assert.equal((await run(uid,'live_translation_church',family,d)).allowed,true);
});

// Run the actual Ask gate and client with a local transport. No provider, user or API key.
const askBundle=await build({
 stdin:{contents:`
   export {generateReflectionResponse} from './src/lib/reflectionEngine.ts';
   export {fetchIntelligenceResponse} from './src/lib/intelligenceService.ts';
   export {authorizeAskRequest} from './supabase/functions/the-way-intelligence/subscriptionGate.ts';
 `,resolveDir:process.cwd()},
 bundle:true,write:false,format:'esm',platform:'node',
 define:{'import.meta.env.VITE_SUPABASE_URL':'"https://offline.invalid"','import.meta.env.VITE_SUPABASE_ANON_KEY':'"fixture"',fetch:'globalThis.__askTransport'},
 plugins:[{name:'ask-session',setup(ctx){
  ctx.onResolve({filter:/^(?:\.\/supabase|@\/lib\/supabase)$/},()=>({path:'session',namespace:'local'}));
  ctx.onLoad({filter:/.*/,namespace:'local'},()=>({contents:'export const supabase={auth:{getSession:async()=>({data:{session:{access_token:"fixture",user:{id:"bb60bd46-25f0-4baa-abe0-bbd09ffb2bf7"}}}})}}'}));
 }}],
});
const {fetchIntelligenceResponse:ask,authorizeAskRequest:gate,generateReflectionResponse:reflect}=await import('data:text/javascript;base64,'+Buffer.from(askBundle.outputFiles[0].text).toString('base64'));

test('Ask gate preserves safety and disabled paths without reserving daily usage',async()=>{
 let calls=0;
 for(const [enabled,safetySupport] of [[true,true],[false,false]]){
  assert.equal(await gate({enabled,safetySupport,advanced:true,account:uid,
   verifiedBearer:'',reserve:async()=>{calls++;return 'limit_reached'}}),'allowed');
 }
 assert.equal(calls,0);
});
for(const lang of ['English','Spanish']){
 const es=lang==='Spanish';
 test(lang+' Ask explains the daily reset, study access and service outages without retrying',async t=>{
  t.after(()=>delete globalThis.__askTransport);
  let calls=0;
  for(const [result,status,message] of [
   ['limit_reached',429,es?/límite diario.*00:00 UTC/:/daily limit.*00:00 UTC/],
   ['upgrade_required',403,es?/estudio profundo.*nivel/i:/deep study.*level/i],
   ['disabled',503,es?/verificar tu acceso/:/verify your access/]
  ]){
   const error=await gate({enabled:true,safetySupport:false,advanced:true,account:uid,
    verifiedBearer:'fixture.'+Buffer.from(JSON.stringify({sub:uid,session_id:other,aal:'aal1'})).toString('base64url')+'.fixture',
    reserve:async args=>{
     assert.deepEqual(args,{p_account:uid,p_session:other,p_aal2:false,p_advanced:true});
     return result;
    }});
   globalThis.__askTransport=async()=>{calls++;return Response.json({error,message:'private fixture'},{status})};
   await assert.rejects(ask('question',null,'deep_study',[],undefined,lang),message);
  }
  assert.equal(calls,3);
 });
 test(lang+' Ask separates brief throttling, consent and success from daily exhaustion',async t=>{
  t.after(()=>delete globalThis.__askTransport);
  const send=()=>ask('question',null,'simple',[],undefined,lang);
  for(const [error,status,message] of [
   ['rate_check_unavailable',503,es?/verificar tu acceso/:/verify your access/],
   ['Consent check unavailable',503,es?/verificar tu permiso/:/verify your AI permission/],
   ['Unauthorized',401,es?/Inicia sesión/:/sign in/],
   ['Rate limit exceeded',429,es?/un momento/:/a moment/],
   ['ai_consent_required',403,es?/permiso/:/permission/],
   ['ask_session_unavailable',503,es?/confirmar tu sesión/:/confirm your session/],
   ['ask_settings_changed',403,es?/consultas disponibles/:/remaining requests/],
   ['ask_settings_unavailable',503,es?/consultas disponibles/:/remaining requests/],
   ['limit_reached',503,es?/Membresía/:/Membership/]
  ]){
   globalThis.__askTransport=async()=>Response.json({error},{status});
   await assert.rejects(send(),message);
  }
  const valid={answer_summary:'ok',validation_passed:true};
  globalThis.__askTransport=async()=>Response.json({...valid,_provider_error:'private fixture'});
  assert.deepEqual(await send(),valid);
 });
 test(lang+' Ask protects history from rejected answers and private service errors',async t=>{
  t.after(()=>delete globalThis.__askTransport);
  const send=()=>ask('question',null,'simple',[],undefined,lang);
  for(const reply of [
   ()=>Response.json({message:'private fixture'},{status:503}),
   ()=>Response.json({message:'private fixture'},{status:500}),
   ()=>{throw Error('private fixture')},
   ()=>new Response('private fixture'),
   ()=>Response.json({answer_summary:'private fixture',validation_passed:false}),
   ()=>Response.json({answer_summary:'private fixture'}),
   ()=>Response.json({answer_summary:' ',validation_passed:true}),
  ]){
   globalThis.__askTransport=async()=>reply();
   await assert.rejects(send(),es?/^Error: No se pudo confirmar.*límite diario.*Membresía/:/^Error: We couldn’t confirm.*daily limit.*Membership/);
  }
 });
}

for(const responseLanguage of ['en','es']){
 const es=responseLanguage==='es';
 const args={responseLanguage,profile:null,theologicalDepth:'simple',reflection:'Saved reflection',
  context:{passageReference:'John 1:5',passageText:null,readingObjective:null,observationPrompt:null,reflectionQuestion:null}};
 const valid=es?'En Juan 1:4–6 la luz de Dios está con nosotros en nuestra vida.':'The light shines in John 1:4–6.';
 const invalid=es?'En Juan 1:50 el Señor está con nosotros en la vida.':'Consider John 1:50 instead.';
 const fixture=(t,replies)=>{
  t.after(()=>delete globalThis.__askTransport);
  const calls=[];
  globalThis.__askTransport=async(_,opts)=>{
   calls.push(JSON.parse(opts.body));
   return Response.json({validation_passed:true,...replies[calls.length-1]});
  };
  return calls;
 };
 test(responseLanguage+' Today accepts overlapping passages and preserves human support in one request',async t=>{
  for(const answer of [{answer_summary:valid},{answer_summary:invalid,human_support_recommended:true}]){
   const calls=fixture(t,[answer]);
   assert.equal((await reflect(args)).response.answer_summary,answer.answer_summary);
   assert.equal(calls.length,1);
  }
 });
 test(responseLanguage+' Today never silently spends a second daily attempt',async t=>{
  for(const flag of [false,undefined,'true']){
   for(const text of es?[invalid,'The light is with you in John 1:5.']:[invalid]){
    const calls=fixture(t,[{answer_summary:text,automatic_reflection_retry_allowed:flag}]);
    await assert.rejects(reflect(args),es?/sigue guardada.*otra consulta diaria/:/still saved.*another daily Ask/);
    assert.equal(calls.length,1);
   }
  }
 });
 test(responseLanguage+' Today rechecks the single unmetered correction and never accepts another mismatch',async t=>{
  for(const final of [invalid,valid]){
   const calls=fixture(t,[{answer_summary:invalid,automatic_reflection_retry_allowed:true},
    {answer_summary:final,automatic_reflection_retry_allowed:true}]);
   if(final===valid)assert.equal((await reflect(args)).response.answer_summary,valid);
   else await assert.rejects(reflect(args),es?/sigue guardada/:/still saved/);
   assert.equal(calls.length,2);
   assert.ok(calls[1].question.includes(args.reflection));
  }
 });
}

const actorBundle=await build({entryPoints:['src/lib/intelligenceService.ts'],bundle:true,write:false,
 platform:'neutral',format:'iife',globalName:'askApp',
 define:{'import.meta.env.VITE_SUPABASE_URL':'"https://offline.invalid"','import.meta.env.VITE_SUPABASE_ANON_KEY':'"fixture"'},
 plugins:[{name:'session-change',setup(ctx){
  ctx.onResolve({filter:/^(?:\.\/supabase|@\/lib\/supabase)$/},()=>({path:'session',namespace:'actor'}));
  ctx.onLoad({filter:/.*/,namespace:'actor'},()=>({contents:'export const supabase=client;'}));
 }}]});
const actorClient=new Function('client','fetch',actorBundle.outputFiles[0].text+'\nreturn askApp');
for(const phase of ['wrong-profile','before-memory','during-memory','during-answer','refresh']){
 test('Ask binds account data and in-flight answers to one profile / '+phase,async()=>{
  const loginToken=label=>'fixture.'+Buffer.from(JSON.stringify({sub:uid,session_id:other})).toString('base64url')+'.'+label;
  let owner=phase==='wrong-profile'?other:uid,token=loginToken('first');
  const routes=[];
  const client={
   auth:{getSession:async()=>({data:{session:{access_token:token,user:{id:owner}}}})},
   from(table){
    const filters=[];
    return {select(){return this},eq(k,v){filters.push([k,v]);return this},order(){return this},
     async maybeSingle(){
      assert.equal(table,'profiles');assert.deepEqual(filters,[['id',uid]]);
      return {data:{memory_enabled:true}};
     },
     async limit(){
      assert.equal(table,'memories');assert.deepEqual(filters,[['user_id',uid],['active',true]]);
      if(phase==='before-memory')owner=other;
      return {data:[{category:'prayer',content:'private prayer for patience'}]};
     }};
   }};
  const app=actorClient(client,async(url,init)=>{
   routes.push(new URL(url).pathname.split('/').pop());
   if(routes.at(-1)==='memory-retrieval'){
    assert.equal(init.headers.Authorization,'Bearer '+loginToken('first'));
    if(phase==='during-memory')owner=other;
    if(phase==='refresh')token=loginToken('renewed');
    return Response.json({evidence:[]});
   }
   assert.equal(init.headers.Authorization,'Bearer '+token);
   assert.equal(JSON.parse(init.body).relevant_memories[0].content,'private prayer for patience');
   if(phase==='during-answer')owner=other;
   return Response.json({validation_passed:true,answer_summary:'Synthetic answer'});
  });
  const sent=app.fetchIntelligenceResponse('prayer for patience',{id:uid},'simple',[],undefined,'Spanish');
  if(phase==='refresh')assert.equal((await sent).answer_summary,'Synthetic answer');
  else await assert.rejects(sent,/sesión cambió/);
  assert.deepEqual(routes,['refresh','during-answer'].includes(phase)?['memory-retrieval','the-way-intelligence']:
    phase==='during-memory'?['memory-retrieval']:[]);
 });
}

for(const memory_enabled of [true,false,null,'true']){
 test('Ask minimizes follow-up data before transmission / '+JSON.stringify(memory_enabled),async()=>{
  const app=actorClient({
   auth:{getSession:async()=>({data:{session:{access_token:'test',user:{id:uid}}}})},
   from(){return {select(){return this},eq(){return this},order(){return this},
    maybeSingle:async()=>({data:{memory_enabled}}),limit:async()=>({data:[]})}}
  },async(url,init)=>{
   if(url.endsWith('memory-retrieval'))return Response.json({evidence:[]});
   const sent=JSON.parse(init.body);
   assert.equal(sent.question,'Which verse did you mention?');
   assert.equal(sent.last_assistant_context.topic,'');
   assert.equal(sent.last_assistant_context.scripture_references[0].canonical_book,'John');
   assert.ok(!init.body.includes('never-send'));
   assert.deepEqual(sent.conversation_history,memory_enabled===true?[{role:'user',body:'most recent'}]:[]);
   return Response.json({validation_passed:true,answer_summary:'Synthetic answer'});
  });
  const history=[{role:'user',body:'never-send'},{role:'assistant',body:'never-send'.repeat(201)},
   {role:'user',body:'most recent',extra:'never-send'}];
  const prior={topic:'never-send',scripture_references:[{canonical_book:'John',chapter:1,verse_start:5,verse_end:5,role:'primary',detail:'never-send'}]};
  const answer=await app.fetchIntelligenceResponse('Which verse did you mention?',{id:uid,display_name:'never-send'},'simple',history,undefined,'English',prior);
  assert.equal(answer.answer_summary,'Synthetic answer');
 });
}

// Join the actual app request builder to the bundled Edge handler, replacing
// only its data sources and the final AI endpoint with disposable fixtures.
const retrievalSource=execFileSync(process.execPath,['tests/subscriptions/release-host/export-local-edge.mjs'],{encoding:'utf8'});
for(const [language,question,specific] of [
 ['English','Please help me pray',false],['Spanish','Ayúdame a orar',false],
 ['English','Prayer for patience',true],['Spanish','Oración por paciencia',true],
]){
 test('Ask forwards one filtered response from the retrieval handler / '+question,async()=>{
  const calls=[],answers=[],profile={id:uid,memory_enabled:true,ai_processing_consent:true,ai_processing_consent_version:'2026-11-05-v1'};
  const prayers=['Patience paciencia','unrelated-private'].map((title,i)=>({
   title,id:'p'+i,user_id:uid,description:'private-body',status:'active',created_at:'2026-11-01T00:00:00Z'
  }));
  let handler,permissionChecks=0;
  runInNewContext(retrievalSource,{URL,Request,Response,AbortSignal,
   Deno:{serve:fn=>{handler=fn},env:{get:key=>key==='SUPABASE_URL'?'http://kong:8000':'fixture'}},
   fetch:async (url,options)=>{
    const table=new URL(url).pathname.split('/').pop();
    if(table==='user')return Response.json({id:uid});
    if(table==='my_memory_retrieval_allowed_v1'){
     permissionChecks++;
     assert.equal(options.method,'POST');assert.equal(options.body,'{}');
     assert.equal(options.headers.Authorization,'Bearer test');assert.equal(options.headers.apikey,'fixture');
     assert.equal(new URL(url).search,'');
     return Response.json(profile.memory_enabled===true&&profile.ai_processing_consent===true&&profile.ai_processing_consent_version==='2026-11-05-v1');
    }
    return Response.json(table==='prayers'?prayers:[]);
   }});
  const app=actorClient({
   auth:{getSession:async()=>({data:{session:{access_token:'test',user:{id:uid}}}})},
   from(){return {select(){return this},eq(){return this},order(){return this},maybeSingle:async()=>({data:profile}),
    limit:async()=>({data:prayers.map(p=>({category:'PRAYER_CONTEXT',content:p.title}))})}}
  },async(url,init)=>{
   calls.push(new URL(url).pathname.split('/').pop());
   if(calls.at(-1)==='memory-retrieval')return handler(new Request(url,init));
   answers.push(JSON.parse(init.body));
   return Response.json({validation_passed:true,answer_summary:'Synthetic answer'});
  });
  await app.fetchIntelligenceResponse(question,{id:uid},'simple',[],undefined,language);
  assert.deepEqual(calls,['memory-retrieval','the-way-intelligence']);
  // No results means nothing can be returned. Recheck permission before releasing a match.
  assert.equal(permissionChecks,specific?2:1);
  assert.equal(answers.length,1);
  const [body]=answers;
  assert.doesNotMatch(JSON.stringify(body),/unrelated-private|private-body|study_memory_evidence/);
  assert.deepEqual(body.memory_evidence?.map(e=>e.source_id)??[],specific?['p0']:[]);
  assert.deepEqual(body.relevant_memories.map(m=>m.content),specific?['Patience paciencia']:[]);
 });
}

for(const [language,question] of [['English','What did we discuss about patience?'],['Spanish','¿De qué hablamos sobre paciencia?']]){
 test('only an earlier active chat reaches Ask / '+language,async()=>{
  const current='bc6da1b8-a6de-4880-a021-d96d5986dfc1';
  const profile={id:uid,memory_enabled:true,ai_processing_consent:true,ai_processing_consent_version:'2026-11-05-v1'};
  const prior={user_id:uid,id:'prior',title:'Patience paciencia',archived_at:null,created_at:'2026-11-01T00:00:00Z'};
  let handler,path,lookup,sent;
  runInNewContext(retrievalSource,{URL,Request,Response,AbortSignal,
   Deno:{serve:fn=>{handler=fn},env:{get:key=>key==='SUPABASE_URL'?'http://kong:8000':'fixture'}},
   fetch:async (url,options)=>{
    const table=new URL(url).pathname.split('/').pop();
    if(table==='user')return Response.json({id:uid});
    if(table==='my_memory_retrieval_allowed_v1'){
     assert.equal(options.method,'POST');assert.equal(options.body,'{}');
     assert.equal(options.headers.Authorization,'Bearer test');assert.equal(options.headers.apikey,'fixture');
     assert.equal(new URL(url).search,'');
     return Response.json(profile.memory_enabled===true&&profile.ai_processing_consent===true&&profile.ai_processing_consent_version==='2026-11-05-v1');
    }
    if(table!=='ask_conversations')return Response.json([]);
    path=new URL(url);
    return Response.json([prior,{...prior,id:current,title:'Patience paciencia open-private'},
     {...prior,id:'hidden',title:'Patience paciencia archive-private',archived_at:prior.created_at}]);
   }});
  const app=actorClient({
   auth:{getSession:async()=>({data:{session:{access_token:'test',user:{id:uid}}}})},
   from(){return {select(){return this},eq(){return this},order(){return this},maybeSingle:async()=>({data:profile}),limit:async()=>({data:[]})}}
  },async(url,init)=>{
   if(url.endsWith('memory-retrieval')){
    lookup=JSON.parse(init.body);
    return handler(new Request(url,init));
   }
   sent=JSON.parse(init.body);
   return Response.json({validation_passed:true,answer_summary:'Synthetic answer'});
  });
  await app.fetchIntelligenceResponse(question,{id:uid},'simple',[],undefined,language,undefined,current);
  assert.deepEqual(lookup,{question,conversation_id:current});
  assert.equal(path.searchParams.get('id'),'neq.'+current);
  assert.equal(path.searchParams.get('archived_at'),'is.null');
  assert.deepEqual(sent.memory_evidence.map(e=>e.source_id),['prior']);
  assert.ok(!JSON.stringify(sent).includes(current));
  assert.doesNotMatch(JSON.stringify(sent),/archive-private|open-private/);
 });
}

for(const language of ['English','Spanish'])for(const phase of ['headers','body','complete']){
 test('one Ask request with a bounded response / '+language+' / '+phase,async()=>{
  const received=Promise.withResolvers(),pending=Promise.withResolvers();
  let calls=0,alarm,clears=[],signal;
  const good={validation_passed:true,answer_summary:'fixture answer'};
  const client={auth:{getSession:async()=>({data:{session:{access_token:'local',user:{id:uid}}}})}};
  const app=runInNewContext(actorBundle.outputFiles[0].text+'\naskApp',{
   client,AbortController,
   setTimeout(fn,ms){assert.ok([15000,120000].includes(ms));if(ms===120000)alarm=fn;return ms},
   clearTimeout(id){clears.push(id)},
   fetch:async(url,init)=>{
    calls++;
    signal=init.signal;
    assert.equal(init.redirect,'error');
    if(phase==='headers'){received.resolve();return pending.promise}
    return {ok:true,json:async()=>{received.resolve();return phase==='body'?pending.promise:good}};
   }
  });
  const reply=app.fetchIntelligenceResponse('Question',null,'simple',[],undefined,language);
  await Promise.race([received.promise,reply]);
  if(phase==='complete'){
   assert.equal((await reply).answer_summary,good.answer_summary);
   assert.equal(signal.aborted,false);
  }else{
   alarm();
   await assert.rejects(reply,language==='Spanish'?/podría contar.*Membresía/:/may count.*Membership/);
   assert.ok(signal.aborted);
   pending.resolve(phase==='headers'?Response.json(good):good);
   await new Promise(resolve=>setImmediate(resolve));
  }
  assert.deepEqual(clears,[15000,120000]);
  assert.equal(calls,1);
 });
}
