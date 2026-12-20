// Real Today storage/ownership/engine and selected callbacks with in-memory
// PostgREST-shaped fixtures. No real account, Supabase, provider or phone.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {registerHooks,stripTypeScriptTypes} from 'node:module';
import {readFileSync} from 'node:fs';
import {setImmediate as tick} from 'node:timers/promises';

const mock={
 './supabase':'export const supabase=globalThis.todayDB',
 '@/lib/supabase':'export const supabase=globalThis.todayDB',
 './intelligenceService':'export const fetchIntelligenceResponse=()=>{throw Error("unexpected provider call")}',
};
registerHooks({resolve(name,ctx,next){
 if(Object.hasOwn(mock,name))return {url:'data:text/javascript,'+encodeURIComponent(mock[name]),shortCircuit:true};
 if(['./ownedAskHistory','./sameLogin','./walkEngine','./passageParser','./bibleTypes'].includes(name))return next(name+'.ts',ctx);
 if(!/^(node:|file:|\.\.\/)/.test(name))throw Error('Unexpected import '+name);
 return next(name,ctx);
}});
const owner='fixture-owner', date='2026-12-20';
const identity=(sid='login-A',id=owner,refresh=0)=>({user:{id},access_token:'fixture.'+
 Buffer.from(JSON.stringify({sub:id,session_id:sid,refresh})).toString('base64url')+'.test'});
const walk={id:'fixture-walk',user_id:owner,walk_date:date,passage_reference:'John 1:5',reading_objective:'original',
 observation_prompt:'original question',estimated_minutes:7,status:'pending'};
const reflection={id:'fixture-reflection',user_id:owner,walk_id:walk.id,body:'Original private fixture',ai_response:{answer_summary:'fixture answer'}};
const rec={passage_reference:'John 2:1',reading_objective:'new objective',observation_prompt:'new question',estimated_minutes:5,reason:'fixture',reflection_question:'fixture'};
const checkin={mood:'steady',context_text:'Synthetic private text',remember_context:false};
let f;
function setup(){
 f={session:identity(),active:true,queries:[],tables:{walks:[{...walk}],walk_reflections:[],profiles:[{id:owner,memory_enabled:true}],daily_checkins:[],memories:[]},
  next:1,intercept:null};
 return f;
}
function perform(q){
 const rows=f.tables[q.table];assert.ok(rows,q.table);
 const match=row=>Object.entries(q.filters).every(([k,v])=>row[k]===v);
 if(q.action==='read'){
  const hits=rows.filter(match).slice(0,q.limit??Infinity);
  return {data:q.single?hits[0]??null:hits,error:null};
 }
 if(q.action==='insert'){
  const data={id:'fixture-row-'+f.next++,...q.payload};
  if(q.table==='walk_reflections')data.ai_response=null;
  rows.push(data);
  return {data:q.single?data:null,error:null};
 }
 const index=rows.findIndex(match);
 if(index===-1)return {data:null,error:null};
 const data={...rows[index],...q.payload};rows[index]=data;
 return {data:q.single?data:null,error:null};
}
globalThis.todayDB={
 auth:{getSession:async()=>({data:{session:f.session},error:null})},
 from(table){
  const q={table,filters:{},action:'read'};
  const dispatch=async single=>{q.single=single;f.queries.push(q);const override=await f.intercept?.(q);
   return override===undefined?perform(q):override;};
  const b={select(){return b},eq(k,v){q.filters[k]=v;return b},is(k,v){q.filters[k]=v;return b},
   order(){return b},limit(n){q.limit=n;return b},abortSignal(signal){q.signal=signal;return b},
   insert(payload){q.action='insert';q.payload=payload;return b},update(payload){q.action='update';q.payload=payload;return b},
   maybeSingle(){return dispatch(true)},then(resolve,reject){return dispatch(false).then(resolve,reject)}};
  return b;
 }
};
const {todayOwnership}=await import('../../../src/lib/todayOwnership.ts');
const {readTodayWalk,createTodayWalk,readTodayMemoryPreference,readRecentTodayWalks,updateTodayWalk,storeTodayCheckin,storeTodayMemory}=await import('../../../src/lib/todayStorage.ts');
const {saveUserReflection,updateUserReflectionById,isWalkPassageLocked,isSubstantiveReflection,loadWalkReflection}=await import('../../../src/lib/reflectionEngine.ts');
const {confirmAskLogin}=await import('../../../src/lib/ownedAskHistory.ts');
const {getTodayCopy}=await import('../../../src/lib/todayCopy.ts');
const guard=()=>todayOwnership(owner,{scope:{}},()=>f.active);
const writes=()=>f.queries.filter(q=>q.action!=='read');
const queries=(table)=>f.queries.filter(q=>q.table===table);

test('walk reads are owner/date scoped; unrelated rows cannot be returned',async()=>{
 setup();f.tables.walks.unshift({...walk,id:'foreign',user_id:'foreign-owner'});
 assert.equal((await readTodayWalk(date,guard())).id,walk.id);
 assert.deepEqual(f.queries[0].filters,{user_id:owner,walk_date:date});
 f.intercept=()=>({data:{...walk,user_id:'foreign-owner'},error:null});
 await assert.rejects(readTodayWalk(date,guard()));
});
test('create explicitly binds owner and canonical date; no second insert on ambiguous outcome',async()=>{
 setup();f.tables.walks=[];const created=await createTodayWalk(date,rec,guard());
 assert.equal(created.user_id,owner);assert.equal(created.walk_date,date);
 assert.equal(writes().length,1);assert.equal(writes()[0].payload.user_id,owner);
 setup();f.intercept=()=>({data:null,error:{code:'unknown'}});
 await assert.rejects(createTodayWalk(date,rec,guard()));assert.equal(writes().length,1);assert.equal(f.queries.length,1);
});
test('only confirmed uniqueness conflict permits reading the canonical winner',async()=>{
 setup();f.intercept=q=>q.action==='insert'?{data:null,error:{code:'23505'}}:undefined;
 assert.equal((await createTodayWalk(date,rec,guard())).id,walk.id);
 assert.deepEqual(f.queries.map(q=>q.action),['insert','read']);
 assert.deepEqual(f.queries[1].filters,{user_id:owner,walk_date:date});
});
test('replacement login after read suppresses late publication and additional dispatch',async()=>{
 setup();const hold=Promise.withResolvers();f.intercept=()=>hold.promise;
 const g=guard(),pending=readTodayWalk(date,g);await tick();f.session=identity('login-B');
 hold.resolve({data:walk,error:null});await assert.rejects(pending);
 await assert.rejects(createTodayWalk(date,rec,g));assert.equal(writes().length,0);
});
test('recent walk history never accepts a foreign row; fresh Memory preference fails closed',async()=>{
 setup();assert.equal(await readTodayMemoryPreference(guard()),true);
 f.tables.profiles[0].memory_enabled=false;assert.equal(await readTodayMemoryPreference(guard()),false);
 f.intercept=q=>q.table==='walks'?{data:[{...walk,user_id:'foreign'}],error:null}:undefined;
 await assert.rejects(readRecentTodayWalks(guard()));
 f.intercept=()=>({data:{id:'foreign',memory_enabled:true},error:null});assert.equal(await readTodayMemoryPreference(guard()),false);
});
test('walk update filters exact owner, date, passage and pending status; no update for begun walk',async()=>{
 setup();const updated=await updateTodayWalk(walk,rec,guard());assert.equal(updated.passage_reference,rec.passage_reference);
 assert.deepEqual(writes()[0].filters,{id:walk.id,user_id:owner,walk_date:date,passage_reference:walk.passage_reference,status:'pending'});
 await assert.rejects(updateTodayWalk({...walk,status:'in_progress'},rec,guard()));assert.equal(writes().length,1);
 setup();f.tables.walks[0].passage_reference='Changed elsewhere';await assert.rejects(updateTodayWalk(walk,rec,guard()));
});
test('check-in save needs a returned matching owner and exact fields',async()=>{
 setup();await storeTodayCheckin(checkin,guard());assert.equal(f.tables.daily_checkins.length,1);
 assert.equal(writes()[0].payload.user_id,owner);
 for(const result of [null,{id:'row',user_id:'foreign',...checkin},{id:'row',user_id:owner,...checkin,mood:'other'}]){
  setup();f.intercept=()=>({data:result,error:null});await assert.rejects(storeTodayCheckin(checkin,guard()));
 }
});
test('remembering requires freshly enabled permission and binds the memory payload to owner',async()=>{
 setup();f.tables.profiles[0].memory_enabled=false;assert.equal(await storeTodayMemory(checkin.context_text,guard()),false);
 assert.equal(writes().length,0);
 f.tables.profiles[0].memory_enabled=true;assert.equal(await storeTodayMemory(checkin.context_text,guard()),true);
 assert.equal(writes()[0].payload.user_id,owner);assert.equal(writes()[0].payload.content,checkin.context_text);
});
test('reflection read failure is not empty and never results in insertion',async()=>{
 setup();f.intercept=()=>({data:null,error:{code:'unavailable'}});
 await assert.rejects(saveUserReflection(walk.id,checkin.context_text,guard()));assert.equal(writes().length,0);
});
test('existing authored or AI-bearing reflection is preserved',async()=>{
 for(const row of [reflection,{...reflection,body:'',ai_response:{answer_summary:'old'}}]){
  setup();f.tables.walk_reflections=[row];assert.equal(await saveUserReflection(walk.id,checkin.context_text,guard()),null);
  assert.equal(writes().length,0);
 }
});
test('new reflection is owner scoped; empty placeholder is updated only if still blank and answerless',async()=>{
 setup();let row=await saveUserReflection(walk.id,checkin.context_text,guard());assert.equal(row.user_id,owner);
 setup();f.tables.walk_reflections=[{...reflection,body:'',ai_response:null}];
 row=await saveUserReflection(walk.id,checkin.context_text,guard());assert.equal(row.id,reflection.id);
 assert.deepEqual(writes()[0].filters,{id:reflection.id,user_id:owner,walk_id:walk.id,body:'',ai_response:null});
 setup();f.tables.walk_reflections=[{...reflection,body:'',ai_response:null}];
 f.intercept=q=>{if(q.action==='update')f.tables.walk_reflections[0].body='Edited elsewhere';};
 await assert.rejects(saveUserReflection(walk.id,checkin.context_text,guard()));
 assert.equal(f.tables.walk_reflections[0].body,'Edited elsewhere');
});
test('edit never overwrites a concurrent different body or recreates a deleted row',async()=>{
 for(const rows of [[{...reflection,body:'Newer saved body'}],[]]){
  setup();f.tables.walk_reflections=rows;await assert.rejects(updateUserReflectionById(reflection,'My edited body',guard()));
  assert.equal(writes().length,1);assert.equal(writes()[0].action,'update');assert.equal(writes()[0].filters.body,reflection.body);
 }
});
test('successful edit clears outdated AI; unchanged body does not mutate; wrong owner refused',async()=>{
 setup();f.tables.walk_reflections=[{...reflection}];let row=await updateUserReflectionById(reflection,reflection.body,guard());
 assert.equal(row.ai_response,reflection.ai_response);assert.equal(writes().length,0);
 row=await updateUserReflectionById(reflection,'My edited body',guard());assert.equal(row.ai_response,null);
 assert.equal(row.body,'My edited body');assert.equal(writes()[0].filters.user_id,owner);
 await assert.rejects(updateUserReflectionById({...reflection,user_id:'foreign'},'My edited body',guard()));
 assert.equal(writes().length,1);
});
test('passage lock scans owned rows including placeholders and fails closed on unavailable read',async()=>{
 setup();assert.equal(await isWalkPassageLocked(walk.id,guard()),false);
 f.tables.walk_reflections=[{...reflection,body:'',ai_response:null}];
 assert.equal(await isWalkPassageLocked(walk.id,guard()),true);
 assert.deepEqual(queries('walk_reflections').at(-1).filters,{user_id:owner,walk_id:walk.id});
 f.intercept=()=>({data:null,error:{code:'unavailable'}});await assert.rejects(isWalkPassageLocked(walk.id,guard()));
});
test('transport stall aborts local wait and never repeats a write',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});setup();const hold=Promise.withResolvers();f.intercept=()=>hold.promise;
 const pending=storeTodayCheckin(checkin,guard()),rejected=assert.rejects(pending);
 await tick();assert.equal(writes().length,1);t.mock.timers.tick(12000);await rejected;
 assert.equal(writes()[0].signal.aborted,true);hold.resolve({data:{id:'late',...checkin,user_id:owner},error:null});
 await tick();assert.equal(writes().length,1);
});

const screenSource=readFileSync(new URL('../../../src/screens/TodayScreen.tsx',import.meta.url),'utf8');
function extract(name){
 const start=screenSource.indexOf('  async function '+name+'(');
 const end=screenSource.indexOf('\n  }\n',start)+4;
 assert.ok(start>0&&end>start,name);
 return screenSource.slice(start,end);
}
const names=['fetchTodayWalk','updateWalkRecommendation','saveCheckin','handleSaveEditedReflection'];
const code=stripTypeScriptTypes(names.map(extract).join('\n'))+'\nreturn {'+names.join(',')+'};';
function screen(overrides={}){
 const h={state:{},scope:{current:{}},request:{current:null},reflectScope:{current:{}},reflectRequest:{current:null},unconfirmed:{current:false},committed:{current:false},version:{current:0}};
 const bindings={
  todayScopeRef:h.scope,todayRequestRef:h.request,reflectionScopeRef:h.reflectScope,reflectionRequestRef:h.reflectRequest,
  checkinUnconfirmedRef:h.unconfirmed,checkinCommittedRef:h.committed,reflectionLoadVersion:h.version,
  profile:{id:owner},todayWalk:walk,selectedMood:'steady',contextText:checkin.context_text,rememberContext:true,
  editingReflection:false,language:'en',reflLang:'en',editText:'My edited reflection',
  savedReflection:reflection,editOriginalRef:{current:null},todayOwnership,readTodayWalk,createTodayWalk,readTodayMemoryPreference,
  readRecentTodayWalks,updateTodayWalk,storeTodayCheckin,storeTodayMemory,saveUserReflection,isWalkPassageLocked,
  updateUserReflectionById,isSubstantiveReflection,localDateKey:()=>date,recommendTodayWalk:async g=>{await g.confirm();return rec;},
  vibrate(){},requestAnimationFrame:fn=>fn(),reflectionSectionRef:{current:null},...overrides,
 };
 for(const s of ['Loading','WalkError','WalkReason','TodayWalk','Regenerating','CheckinError','ContextSaved','CheckinUnconfirmed','SavedReflection','ReflectionResponse','SavingEdit','ReflectionError','EditingReflection','EditText']){
  bindings['set'+s]=value=>{h.state[s]=value};
 }
 h.callbacks=Function(...Object.keys(bindings),code)(...Object.values(bindings));
 return h;
}

test('screen does not create a walk after an unavailable read, and duplicate refreshes are locked',async()=>{
 setup();const held=Promise.withResolvers();f.intercept=()=>held.promise;const h=screen();
 const first=h.callbacks.fetchTodayWalk();await tick();await h.callbacks.fetchTodayWalk();
 held.resolve({data:null,error:{code:'unavailable'}});await first;
 assert.equal(f.queries.length,1);assert.equal(writes().length,0);assert.match(h.state.WalkError,/Could not confirm/);
});
test('check-in is not reported saved on insert rejection and cannot be repeated just to check',async()=>{
 setup();f.intercept=q=>q.table==='daily_checkins'?{data:null,error:{code:'unavailable'}}:undefined;
 const h=screen();await h.callbacks.saveCheckin();await h.callbacks.saveCheckin();
 assert.notEqual(h.state.ContextSaved,true);assert.equal(h.state.CheckinUnconfirmed,true);assert.match(h.state.CheckinError,/may have been saved/);
 assert.equal(writes().length,1);assert.equal(queries('memories').length,0);assert.equal(queries('walk_reflections').length,0);
});
test('duplicate taps before primary result and old successful callback cannot create another check-in',async()=>{
 setup();const h=screen();const hold=Promise.withResolvers();
 f.intercept=q=>q.table==='daily_checkins'?hold.promise:undefined;
 const first=h.callbacks.saveCheckin();await tick();await h.callbacks.saveCheckin();
 const q=writes()[0];assert.equal(q.table,'daily_checkins');
 hold.resolve({data:{id:'row',...q.payload},error:null});await first;
 await h.callbacks.saveCheckin();assert.equal(h.state.ContextSaved,true);
 assert.equal(queries('daily_checkins').length,1);
});
test('fresh disabled Memory skips memory and leaves the check-in remember flag false',async()=>{
 setup();f.tables.profiles[0].memory_enabled=false;const h=screen();await h.callbacks.saveCheckin();
 assert.equal(h.state.ContextSaved,true);assert.equal(queries('daily_checkins')[0].payload.remember_context,false);
 assert.equal(queries('memories').length,0);assert.match(h.state.CheckinError,/Remembering/);
});
test('revoked memory between check-in and optional write is checked again, not granted from stale props',async()=>{
 setup();f.intercept=q=>{if(q.table==='daily_checkins')f.tables.profiles[0].memory_enabled=false};
 const h=screen();await h.callbacks.saveCheckin();assert.equal(h.state.ContextSaved,true);
 assert.equal(queries('profiles').length,2);assert.equal(queries('memories').length,0);assert.match(h.state.CheckinError,/Remembering/);
});
test('confirmed primary check-in survives an optional failure without inviting resubmission',async()=>{
 setup();f.intercept=q=>q.table==='memories'?{data:null,error:{code:'unavailable'}}:undefined;
 const h=screen({language:'es'});await h.callbacks.saveCheckin();await h.callbacks.saveCheckin();
 assert.equal(h.state.ContextSaved,true);assert.match(h.state.CheckinError,/Registro guardado.*No vuelvas/);
 assert.equal(queries('daily_checkins').length,1);
});
test('auth replacement after primary dispatch cannot dispatch optional writes or publish success',async()=>{
 setup();const hold=Promise.withResolvers();f.intercept=q=>q.table==='daily_checkins'?hold.promise:undefined;
 const h=screen(),pending=h.callbacks.saveCheckin();await tick();const q=writes()[0];
 f.session=identity('login-B');hold.resolve({data:{id:'late',...q.payload},error:null});await pending;
 assert.notEqual(h.state.ContextSaved,true);assert.equal(writes().length,1);
});
test('walk recommendation cannot rewrite a passage when lock read fails',async()=>{
 setup();f.intercept=q=>q.table==='walk_reflections'?{data:null,error:{code:'unavailable'}}:undefined;
 const h=screen({rememberContext:false,contextText:''});await h.callbacks.saveCheckin();
 assert.equal(h.state.ContextSaved,true);assert.equal(writes().filter(q=>q.table==='walks').length,0);
});
test('new authored reflection protects assigned walk during check-in',async()=>{
 setup();const h=screen({rememberContext:false});await h.callbacks.saveCheckin();
 assert.equal(h.state.ContextSaved,true);assert.equal(f.tables.walk_reflections.length,1);
 assert.equal(writes().filter(q=>q.table==='walks').length,0);
});
test('edit screen keeps draft on collision and doesn’t publish an unconfirmed response',async()=>{
 setup();f.tables.walk_reflections=[{...reflection,body:'Concurrent body'}];const h=screen({reflLang:'es',editOriginalRef:{current:reflection}});
 await h.callbacks.handleSaveEditedReflection();assert.match(h.state.ReflectionError,/No se confirmó/);
 assert.equal(h.state.EditText,undefined);assert.equal(h.state.SavedReflection,undefined);
 assert.equal(f.tables.walk_reflections[0].body,'Concurrent body');
});
test('duplicate edit taps are locked and retired screen cannot publish a late verified answer',async()=>{
 setup();const hold=Promise.withResolvers();f.intercept=()=>hold.promise;const h=screen({editOriginalRef:{current:reflection}});
 const pending=h.callbacks.handleSaveEditedReflection();await tick();await h.callbacks.handleSaveEditedReflection();
 assert.equal(writes().length,1);h.reflectScope.current=null;h.reflectRequest.current=null;
 hold.resolve({data:{...reflection,body:'My edited reflection',ai_response:null},error:null});await pending;
 assert.equal(h.state.SavedReflection,undefined);assert.equal(h.state.EditText,undefined);
});
test('new login while edit write awaits keeps old draft and never dispatches another write',async()=>{
 setup();const hold=Promise.withResolvers();f.intercept=()=>hold.promise;const h=screen({editOriginalRef:{current:reflection}});
 const pending=h.callbacks.handleSaveEditedReflection();await tick();f.session=identity('login-B');
 hold.resolve({data:{...reflection,body:'My edited reflection',ai_response:null},error:null});await pending;
 assert.equal(writes().length,1);assert.equal(h.state.SavedReflection,undefined);assert.match(h.state.ReflectionError,/not confirmed/);
});
test('normal same-login token refresh retains the original edit and publishes verified new body',async()=>{
 setup();f.tables.walk_reflections=[{...reflection}];f.intercept=q=>{if(q.action==='update')f.session=identity('login-A',owner,1)};
 const h=screen({editOriginalRef:{current:reflection}});await h.callbacks.handleSaveEditedReflection();
 assert.equal(h.state.SavedReflection.body,'My edited reflection');assert.equal(h.state.ReflectionResponse,null);assert.equal(h.state.EditText,'');
});
test('remember control copy accurately qualifies Memory permission in both languages',()=>{
 assert.match(getTodayCopy('en').rememberOn,/if Memory is enabled/);assert.match(getTodayCopy('es').rememberOn,/si la Memoria está activada/);
});
test('no signed-in owner or retired scope cannot initiate private read or mutation',async()=>{
 setup();const h=screen({profile:null});
 await h.callbacks.fetchTodayWalk();await h.callbacks.saveCheckin();await h.callbacks.handleSaveEditedReflection();
 assert.equal(f.queries.length,0);assert.equal(h.state.Loading,false);
 f.active=false;await assert.rejects(readTodayWalk(date,guard()));assert.equal(f.queries.length,0);
});
test('unchanged edit only displays the read-back response when passage and language match',async()=>{
 setup();f.tables.walk_reflections=[{...reflection,ai_response:{
   passage_reference:walk.passage_reference,response_language:'es',structured:{answer_summary:'Different language'}}}];
 const h=screen({editOriginalRef:{current:reflection},editText:reflection.body});await h.callbacks.handleSaveEditedReflection();
 assert.equal(h.state.ReflectionResponse,null);assert.equal(writes().length,0);
});


// Execute the actual private hydration effect, without React or a real
// service. The language contract guards this effect as well as edit readback.
const hydrationStart=screenSource.indexOf('  useLayoutEffect(() => {\n    const owner = profile?.id;\n    const walkId');
const hydrationEnd=screenSource.indexOf('  }, [profile?.id, todayWalk?.id, todayWalk?.passage_reference, activeTranslation, language]);',hydrationStart);
assert.ok(hydrationStart>=0&&hydrationEnd>hydrationStart);
const hydrationSource=screenSource.slice(hydrationStart+'  useLayoutEffect('.length,hydrationEnd+3);
const hydrationCode=stripTypeScriptTypes('const effect = '+hydrationSource+';')+'\nreturn effect();';
function hydrate(language='en',options={}){
 const state={};
 const bindings={profile:{id:owner},todayWalk:walk,savedReflection:reflection,language,
  reflectionLoadVersion:{current:0},confirmAskLogin,loadWalkReflection,
  setSavedReflection:v=>{state.row=v},setReflectionResponse:v=>{state.response=v},
  setReflectionError:v=>{state.error=v},...options};
 const cleanup=new Function(...Object.keys(bindings),hydrationCode)(...Object.values(bindings));
 return {state,cleanup};
}
const cached=(lang='en',passage=walk.passage_reference)=>({
 ...reflection,ai_response:{passage_reference:passage,response_language:lang,
 structured:{answer_summary:'Synthetic saved answer'}}
});
test('hydration displays a saved answer for the matching passage and language in both locales',async()=>{
 for(const lang of ['en','es']){
  setup();const row=cached(lang);f.tables.walk_reflections=[row];
  const h=hydrate(lang);await tick();
  assert.deepEqual(h.state.response,row.ai_response.structured);
  assert.equal(h.state.row,row);assert.equal(writes().length,0);
  h.cleanup();
 }
});
test('hydration keeps the authored reflection but hides mismatched or untagged cached AI',async()=>{
 for(const row of [cached('es'),cached('en','John 2:1'),{...reflection,ai_response:{structured:{answer_summary:'Untagged fixture'}}}]){
  setup();f.tables.walk_reflections=[row];const h=hydrate();await tick();
  assert.equal(h.state.row,row);assert.equal(h.state.response,null);assert.equal(writes().length,0);
  h.cleanup();
 }
});
test('hydration ignores old-language completion after a replacement effect',async()=>{
 setup();const hold=Promise.withResolvers();f.intercept=q=>q.table==='walk_reflections'?hold.promise:undefined;
 const old=hydrate('en');await tick();old.cleanup();
 f.intercept=null;const row=cached('es');f.tables.walk_reflections=[row];
 const current=hydrate('es');await tick();
 hold.resolve({data:cached('en'),error:null});await tick();
 assert.equal(old.state.response,null);
 assert.deepEqual(current.state.response,row.ai_response.structured);
 assert.equal(writes().length,0);current.cleanup();
});
test('hydration cannot publish a held response after the original login changes',async()=>{
 setup();const hold=Promise.withResolvers();f.intercept=q=>q.table==='walk_reflections'?hold.promise:undefined;
 const h=hydrate();await tick();
 f.session=identity('login-B');hold.resolve({data:cached(),error:null});await tick();
 assert.equal(h.state.response,null);assert.equal(h.state.row,undefined);assert.equal(writes().length,0);h.cleanup();
});
