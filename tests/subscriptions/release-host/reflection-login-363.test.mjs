// Real engine and selected screen/hook callbacks, with synthetic data only.
// No React WebView, provider, receipt, hosted table, or native API is exercised.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import {registerHooks,stripTypeScriptTypes} from 'node:module';
import {setImmediate as tick} from 'node:timers/promises';
const read=p=>readFileSync(new URL('../../../'+p,import.meta.url),'utf8');
const mock={
  './supabase':'export const supabase=globalThis.reflectionDB',
  '@/lib/supabase':'export const supabase=globalThis.reflectionDB',
  './intelligenceService':'export const fetchIntelligenceResponse=(...args)=>globalThis.reflectionFetch(...args)',
};
registerHooks({resolve(name,ctx,next){
  if(Object.hasOwn(mock,name))return {url:'data:text/javascript,'+encodeURIComponent(mock[name]),shortCircuit:true};
  if(['./passageParser','./bibleTypes','./ownedAskHistory','./sameLogin'].includes(name))return next(name+'.ts',ctx);
  if(!/^(node:|file:|\.\.\/)/.test(name))throw Error('Unexpected import '+name);
  return next(name,ctx);
}});
let f;
const identity=(sid='original',id='fixture-owner',revision=0)=>({user:{id},access_token:'fixture.'+
 Buffer.from(JSON.stringify({sub:id,session_id:sid,revision})).toString('base64url')+'.synthetic'});
const owner='fixture-owner', context={passageReference:'John 1:5',passageText:null,readingObjective:null,observationPrompt:null,reflectionQuestion:null};
const saved={id:'fixture-reflection',user_id:owner,walk_id:'fixture-walk',body:'Synthetic reflection',ai_response:null};
const good={answer_summary:'John 1:5 is the assigned passage.'};
const wrong={answer_summary:'Romans 8:28 is a different passage.',automatic_reflection_retry_allowed:true};
function setup(){
 const x=f={session:identity(),active:true,answers:[good],calls:[],dispatches:[],queries:[],readError:null,holdWrite:null,holdRead:null,returnRow:null};
 // Keep adapters stable across module imports. All queries are in memory.
 return x;
}
globalThis.reflectionDB={auth:{getSession:async()=>({data:{session:f.session},error:null})},from(table){
 const q={table,filters:{},action:'read'}; f.queries.push(q);
 const builder={abortSignal(signal){q.signal=signal;return builder},select(){return builder},eq(k,v){q.filters[k]=v;return builder},order(){return builder},limit(){return builder},
  update(v){q.action='update';q.value=v;return builder},insert(){assert.fail('AI must never insert reflection')},
  async maybeSingle(){
   if(q.action==='read'){if(f.holdRead)await f.holdRead.promise;return {data:f.returnRow??saved,error:f.readError};}
   if(f.holdWrite)await f.holdWrite.promise;
   if(f.writeError)return {data:null,error:f.writeError};
   if(f.noMatch)return {data:null,error:null};
   return {data:f.returnRow??{...saved,ai_response:q.value.ai_response},error:null};
  }};
 return builder;
}};
globalThis.reflectionFetch=async(...args)=>{
 f.calls.push(args);
 const check=args[8],current=args[9];
 if(!check?.(f.session)||!current?.())throw Error('changed before dispatch');
 f.dispatches.push(args);
 const answer=f.answers.shift();
 return typeof answer==='function'?answer():answer;
};
const {generateReflectionResponse,saveReflectionAndResponse,loadWalkReflection}=await import('../../../src/lib/reflectionEngine.ts');
const {trackLogin}=await import('../../../src/lib/sameLogin.ts');
const {confirmAskLogin}=await import('../../../src/lib/ownedAskHistory.ts');
function args(){return {reflection:saved.body,context,profile:{id:owner},theologicalDepth:'simple',
 responseLanguage:'en',turnLogin:trackLogin(f.session),stillCurrent:()=>f.active};}
const result={response:good,reflectionPrompt:'synthetic prompt'};
const persist=(row=saved,check=trackLogin(identity()))=>saveReflectionAndResponse(row,owner,result,context,'en',check,()=>f.active);
test('both permitted provider attempts preserve the exact login check and active-operation guard',async()=>{
 setup(); f.answers=[()=>{f.session=identity('original',owner,1);return wrong},good];const a=args();
 assert.equal((await generateReflectionResponse(a)).response,good);assert.equal(f.calls.length,2);
 for(const call of f.calls){assert.equal(call[8],a.turnLogin);assert.equal(call[9],a.stillCurrent);}
});
test('an unconfirmed replacement login cannot receive a correction or a successful first response persistence',async()=>{
 for(const replacement of [identity('replacement'),identity('other','other-owner'),null]){
  setup();const a=args();f.answers=[()=>{f.session=replacement;return wrong},good];
  await assert.rejects(generateReflectionResponse(a));assert.equal(f.calls.length,2);
  assert.equal(f.dispatches.length,1);
  assert.equal(f.queries.length,0);
  // The second attempt entered the adapter but its dispatch guard refused it.
  assert.equal(f.calls[1][8](replacement),false);
  await assert.rejects(persist());assert.equal(f.queries.length,0);
 }
});
test('retired operation cannot retry or expose the result, even with a valid same login',async()=>{
 for(const answer of [good,wrong]){
  setup();f.answers=[()=>{f.active=false;return answer}];await assert.rejects(generateReflectionResponse(args()));
  assert.equal(f.calls.length,1);assert.equal(f.queries.length,0);
 }
});
test('no automatic retry when server did not explicitly allow an unmetered correction',async()=>{
 for(const flag of [false,undefined]){
  setup();f.answers=[{...wrong,automatic_reflection_retry_allowed:flag}];
  await assert.rejects(generateReflectionResponse(args()),/daily Ask request/);assert.equal(f.calls.length,1);
 }
});
test('signed-in reflection caller must bind both continuity checks',async()=>{
 setup();const a=args();delete a.turnLogin;await assert.rejects(generateReflectionResponse(a));
 assert.equal(f.calls.length,0);
});
test('save updates only the known owner, walk, row and unchanged original body',async()=>{
 setup();const row=await persist();assert.equal(row.body,saved.body);assert.equal(f.queries.length,1);
 assert.deepEqual(f.queries[0].filters,{user_id:owner,walk_id:saved.walk_id,id:saved.id,body:saved.body});
 assert.deepEqual(Object.keys(f.queries[0].value),['ai_response']);
});
test('save refuses missing/foreign original owner and the server-deleted or changed row',async()=>{
 for(const row of [{...saved,user_id:'other'}, {...saved,user_id:undefined}]){
  setup();await assert.rejects(persist(row));assert.equal(f.queries.length,0);
 }
 setup();f.noMatch=true;await assert.rejects(persist());assert.equal(f.queries.length,1);
 setup();f.writeError=Error('private');await assert.rejects(persist(),/Membership/);assert.equal(f.queries.length,1);
});
test('late response from exact-row update never surfaces after logout or replacement',async()=>{
 for(const next of [identity('replacement'),null]){
  setup();f.holdWrite=Promise.withResolvers();const task=persist();await tick();assert.equal(f.queries.length,1);
  f.session=next;f.holdWrite.resolve();await assert.rejects(task);assert.equal(f.queries.length,1);
 }
});
test('late or malformed server row cannot be accepted as a confirmed response',async()=>{
 for(const row of [{...saved,user_id:'other'},{...saved,body:'other edit'},{...saved,id:'different'},saved]){
  setup();f.returnRow=row;await assert.rejects(persist());assert.equal(f.queries.length,1);
 }
});
test('hydration is owner and walk scoped, and fails closed on unexpected row or read error',async()=>{
 setup();assert.equal(await loadWalkReflection(saved.walk_id,owner),saved);
 assert.deepEqual(f.queries[0].filters,{user_id:owner,walk_id:saved.walk_id});
 for(const row of [{...saved,user_id:'other'},{...saved,walk_id:'other'}]){
  setup();f.returnRow=row;await assert.rejects(loadWalkReflection(saved.walk_id,owner));
 }
 setup();f.readError=Error('private');await assert.rejects(loadWalkReflection(saved.walk_id,owner));
 assert.equal(f.queries[0].action,'read');
});
const today=read('src/screens/TodayScreen.tsx');
const start=today.indexOf('  async function handleReflectWithSolapath()');
const end=today.indexOf('\n  function handleRetryReflection()',start);
const callback=stripTypeScriptTypes(today.slice(start,end));
function screen(){
 const h={scope:{current:{}},request:{current:null},version:{current:0},consent:Promise.withResolvers(),calls:[],states:[],writes:0};
 const wrap={
  profile:{id:owner},savedReflection:saved,todayWalk:{id:saved.walk_id,passage_reference:context.passageReference},
  reflectionScopeRef:h.scope,reflectionRequestRef:h.request,reflectionLoadVersion:h.version,hasSavedReflection:true,
  todayScopeRef:{current:{}},todayRequestRef:{current:null},
  editingReflection:false,savingEdit:false,confirmAskLogin,ensureAiConsent:async()=>h.consent.promise,
  vibrate(){},setReflecting:x=>h.states.push(['reflecting',x]),setReflectionError:x=>h.states.push(['error',x]),
  setReflectionResponse:x=>h.states.push(['response',x]),setSavedReflection:x=>h.states.push(['row',x]),
  reflLang:'en',language:'en',scriptureText:null,localizeReadingObjective:x=>x,localizeObservationPrompt:x=>x,
  generateReflectionResponse:async a=>{h.calls.push(a);return generateReflectionResponse(a)},
  saveReflectionAndResponse:async(...args)=>{h.writes++;return saveReflectionAndResponse(...args)},
  requestAnimationFrame:fn=>fn(),reflectionSectionRef:{current:null},
 };
 return {...h,run:Function(...Object.keys(wrap),callback+'\nreturn handleReflectWithSolapath;')(...Object.values(wrap)),stats:h};
}
test('screen locks duplicate taps before consent and keeps original owner through successful save',async()=>{
 setup();const h=screen();const a=h.run();await tick();await h.run();
 assert.equal(h.calls.length,0);h.consent.resolve(true);await a;
 assert.equal(h.calls.length,1);assert.equal(h.stats.writes,1);assert.equal(h.request.current,null);
});
test('same-profile replaced login while consent is open prevents any request or write',async()=>{
 setup();const h=screen();const a=h.run();await tick();f.session=identity('replacement');h.consent.resolve(true);await a;
 assert.equal(h.calls.length,0);assert.equal(h.stats.writes,0);
});
test('retired screen during response cannot save or publish into its replacement',async()=>{
 setup();const response=Promise.withResolvers();f.answers=[()=>response.promise];
 const h=screen(),a=h.run();h.consent.resolve(true);await tick();assert.equal(h.calls.length,1);
 h.request.current=null;h.scope.current={};const before=h.states.length;response.resolve(good);await a;
 assert.equal(h.stats.writes,0);assert.equal(h.states.length,before);
});
test('hydration masks stale content without a destructive database mutation',()=>{
 const block=today.slice(today.indexOf('  useLayoutEffect(() => {\n    const owner'),today.indexOf('  useLayoutEffect(() => {\n    const el = heroScriptureRef'));
 assert.match(block,/loadWalkReflection\(walkId!, owner!\)/);
 assert.match(block,/ai\?\.passage_reference === walkPassage/);
 assert.doesNotMatch(block,/\.update\(|\.insert\(|\.delete\(/);
});

// Execute the real gate logic with synthetic hook cells; only JSX is replaced
// by its actual callback bindings. This is not a rendered-dialog test.
const gateSource=read('src/hooks/useAiConsentGate.tsx');
const gStart=gateSource.indexOf('type ConsentRequest');
const jsxStart=gateSource.indexOf('  const consentDialog = (');
const jsxEnd=gateSource.indexOf('\n  return { ensureAiConsent, consentDialog };',jsxStart);
const gateCode=stripTypeScriptTypes(gateSource.slice(gStart,jsxStart).replace('export function','function')+
 '  const consentDialog={open:dialog!==null,onAllow:handleAllow,onNotNow:()=>{if(dialog&&!dialog.granting)settle(dialog,false)}};\n'+
 gateSource.slice(jsxEnd))+'\nreturn useAiConsentGate;';
function gateHarness(){
 const cells=[];let cursor=0,effect=null;
 const h={grants:[],updates:0,grant:async()=>{}};
 const useState=initial=>{const i=cursor++;if(!(i in cells))cells[i]=initial;return [cells[i],value=>{cells[i]=value}]};
 const useRef=initial=>{const i=cursor++;if(!(i in cells))cells[i]={current:initial};return cells[i]};
 const useCallback=fn=>{cursor++;return fn};
 const useLayoutEffect=(fn,deps)=>{
  cursor++;if(!effect||deps.some((d,i)=>d!==effect.deps[i])){
   effect?.cleanup?.();effect={deps,cleanup:fn()};
  }
 };
 const make=Function('useState','useRef','useCallback','useLayoutEffect','grantAiConsent','hasCurrentAiConsent',gateCode);
 const hook=make(useState,useRef,useCallback,useLayoutEffect,async id=>{h.grants.push(id);await h.grant()},p=>p?.consent===true);
 h.render=p=>{cursor=0;return hook(p,()=>h.updates++)};
 h.unmount=()=>{effect?.cleanup?.();effect=null};
 return h;
}
test('consent gate refuses a second pending caller without stealing the original resolution',async()=>{
 const h=gateHarness(),p={id:owner};
 const first=h.render(p).ensureAiConsent(async()=>true);
 assert.equal(await h.render(p).ensureAiConsent(async()=>true),false);
 await h.render(p).consentDialog.onAllow();
 assert.equal(await first,true);assert.deepEqual(h.grants,[owner]);assert.equal(h.updates,1);
});
test('consent dismissal or unmount always resolves its original caller false',async()=>{
 for(const unmount of [false,true]){
  const h=gateHarness(),p={id:owner};const ask=h.render(p).ensureAiConsent(async()=>true);
  if(unmount)h.unmount();else h.render(p).consentDialog.onNotNow();
  assert.equal(await ask,false);assert.equal(h.grants.length,0);
 }
});
test('stale consent callback cannot grant or settle the next account’s pending request',async()=>{
 const h=gateHarness(),p={id:owner},other={id:'other'};
 const first=h.render(p).ensureAiConsent(async()=>true);
 const old=h.render(p).consentDialog;
 h.render(other);assert.equal(await first,false);
 const second=h.render(other).ensureAiConsent(async()=>true);
 const current=h.render(other).consentDialog;
 await old.onAllow();old.onNotNow();assert.equal(h.grants.length,0);
 await current.onAllow();assert.equal(await second,true);assert.deepEqual(h.grants,['other']);
});
test('grant already in flight cannot complete a different prompt or refresh the replacement profile',async()=>{
 const h=gateHarness(),p={id:owner},other={id:'other'},held=Promise.withResolvers();
 h.grant=()=>held.promise;
 const first=h.render(p).ensureAiConsent(async()=>true);
 const old=h.render(p).consentDialog,allow=old.onAllow();await tick();
 assert.deepEqual(h.grants,[owner]);h.render(other);assert.equal(await first,false);
 const second=h.render(other).ensureAiConsent(async()=>true);
 held.resolve();await allow;assert.equal(h.updates,0);
 h.render(other).consentDialog.onNotNow();assert.equal(await second,false);
});
test('consent requires the caller’s same-login check before grant and after its completion',async()=>{
 const h=gateHarness(),p={id:owner};
 const canceled=h.render(p).ensureAiConsent(async()=>false);await h.render(p).consentDialog.onAllow();
 assert.equal(await canceled,false);assert.equal(h.grants.length,0);
 let checks=0;const changed=h.render(p).ensureAiConsent(async()=>++checks===1);
 await h.render(p).consentDialog.onAllow();assert.equal(await changed,false);
 assert.deepEqual(h.grants,[owner]);assert.equal(h.updates,0);
});
test('stalled answer persistence times out locally and never dispatches a second write',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});setup();f.holdWrite=Promise.withResolvers();
 const task=persist(),rejected=assert.rejects(task,/Membership/);await tick();
 assert.equal(f.queries.length,1);t.mock.timers.tick(12000);await rejected;
 assert.equal(f.queries[0].signal.aborted,true);f.holdWrite.resolve();await tick();
 assert.equal(f.queries.length,1);
});
