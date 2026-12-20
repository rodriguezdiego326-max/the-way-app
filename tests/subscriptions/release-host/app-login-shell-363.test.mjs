// Exercise the actual App auth effect without React rendering, native plugins,
// Supabase calls, provider credentials, purchases or real accounts.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { setImmediate as tick } from 'node:timers/promises';
import { trackLogin } from '../../../src/lib/sameLogin.ts';
const source=readFileSync(new URL('../../../src/App.tsx',import.meta.url),'utf8');
const marker='    let receivedEvent = false;';
const i=source.indexOf(marker);
assert.ok(i>0&&i===source.lastIndexOf(marker));
const start=source.lastIndexOf('  useEffect(() => {',i);
const end=source.indexOf('\n  }, []);',i);
assert.ok(start>0&&end>i);
const effect=stripTypeScriptTypes('const run = () => {'+source.slice(start+'  useEffect(() => {'.length,end)+'\n};',{mode:'strip'})+'\nreturn run();';
const A='90000000-0000-4000-8000-000000000001',B='90000000-0000-4000-8000-000000000002';
const login=(id,sid,revision=0)=>({user:{id},access_token:'synthetic.'+
  Buffer.from(JSON.stringify({sub:id,session_id:sid,revision})).toString('base64url')+'.test'});
const one=login(A,'one'),refreshed=login(A,'one',1),two=login(A,'two'),other=login(B,'other');
const privateResets=['Profile','Overlay','ActiveTab','AskContext','ActiveAskConversationId','SermonAskRecordingId',
  'ActiveChurchId','AskKeyboardOpen','PendingPushActivityId'];
const setters=['Session','AuthLoading','ExitState','ProfileLanguageError','ProfileLoadError','SetupLanguage','AppState',
  'Profile','ProfileLoading','Overlay','ActiveTab','OnboardingError','OnboardingSaving','AskContext','ActiveAskConversationId','SermonAskRecordingId',
  'ActiveChurchId','AskKeyboardOpen','InviteRoute','PendingPushActivityId'];
function harness(initial=one,{startup,digests}={}){
  const events=[],state={},generation={current:0},exitRef={current:null},exitDigestRef={current:null},onboardingLock={current:true};
  let listener,removed=false,digestCount=0;
  const bindings={supabase:{auth:{
    getSession:()=>startup?.promise??Promise.resolve({data:{session:initial}}),
    onAuthStateChange(fn){listener=fn;return {data:{subscription:{unsubscribe(){removed=true}}}}}
  }},exitRef,exitDigestRef,authGenerationRef:generation,trackLogin,onboardingLock,
    exitDigest:owner=>digests?.[digestCount++]?.promise??Promise.resolve('synthetic-digest-'+owner.slice(-1)),
    pendingExit:()=>null,clearSignInLanguage:()=>events.push(['clearSignInLanguage']),
    cancelOnboardingReminderWork:()=>events.push(['cancelReminders']),loadInviteRoute:()=>null};
  for(const name of setters)bindings['set'+name]=value=>{state[name]=value;events.push([name,value])};
  const dispose=Function(...Object.keys(bindings),effect)(...Object.values(bindings));
  assert.equal(typeof dispose,'function');
  return {events,state,generation,exitRef,onboardingLock,emit:(event,s)=>listener(event,s),dispose,removed:()=>removed,
    clear:()=>events.splice(0),settle:async()=>{await tick();await tick()}};
}
function reset(h){
  for(const name of privateResets)assert.ok(h.events.some(([key])=>key===name),'missing private reset: '+name);
  assert.equal(h.state.Profile,null);assert.deepEqual(h.state.Overlay,{type:'none'});
  assert.equal(h.state.ActiveTab,'today');assert.equal(h.state.AskContext,null);assert.equal(h.state.OnboardingSaving,false);assert.equal(h.onboardingLock.current,false);
  assert.equal(h.generation.current,1);
}
function noReset(h){
  assert.ok(!h.events.some(([key])=>privateResets.includes(key)));
  assert.ok(!h.events.some(([key,val])=>key==='AuthLoading'&&val===true));
  assert.equal(h.generation.current,0);assert.equal(h.onboardingLock.current,true);
}
test('Same-profile replacement immediately retires old Ask, Membership/Family and export views without dropping recording owner',async()=>{
  const h=harness();await h.settle();h.clear();
  h.emit('SIGNED_IN',two);
  reset(h);assert.equal(h.state.AuthLoading,true);
  assert.ok(!h.events.some(([key,value])=>key==='Session'&&value===null),'retain same account recording owner');
  await h.settle();assert.equal(h.state.Session,two);assert.equal(h.state.AuthLoading,false);h.dispose();
});
test('Token refresh within the same login does not close or clear private views',async()=>{
  const h=harness();await h.settle();h.clear();
  h.emit('TOKEN_REFRESHED',refreshed);await h.settle();noReset(h);assert.equal(h.state.Session,refreshed);h.dispose();
});
test('Duplicate sign-in notification for the same token is not a replacement',async()=>{
  const h=harness();await h.settle();h.clear();h.emit('SIGNED_IN',one);
  await h.settle();noReset(h);assert.equal(h.state.Session,one);h.dispose();
});
test('A different profile keeps the existing owner-change boundary',async()=>{
  const h=harness();await h.settle();h.clear();h.emit('SIGNED_IN',other);
  reset(h);assert.ok(h.events.some(([key,value])=>key==='Session'&&value===null));
  assert.equal(h.state.AuthLoading,true);await h.settle();assert.equal(h.state.Session,other);h.dispose();
});
for(const [event,value] of [['SIGNED_OUT',null],['TOKEN_REFRESHED',null]])test('Null login retires views: '+event,async()=>{
  const h=harness();await h.settle();h.clear();h.emit(event,value);reset(h);
  assert.equal(h.state.Session,null);assert.equal(h.state.AuthLoading,false);h.dispose();
});
test('Without a valid session identifier a changed token must not preserve private views',async()=>{
  const initial={user:{id:A},access_token:'synthetic-malformed-original'};
  const next={user:{id:A},access_token:'synthetic-malformed-replacement'};
  const h=harness(initial);await h.settle();h.clear();
  h.emit('SIGNED_IN',next);reset(h);assert.ok(!h.events.some(([key,value])=>key==='Session'&&value===null));
  await h.settle();assert.equal(h.state.Session,next);h.dispose();
});
test('A delayed startup read never supersedes an observed Auth event',async()=>{
  const startup=Promise.withResolvers(),h=harness(one,{startup});
  h.emit('SIGNED_IN',two);await h.settle();h.clear();
  startup.resolve({data:{session:one}});await h.settle();
  assert.equal(h.state.Session,two);assert.deepEqual(h.events,[]);h.dispose();
});
test('Latest replacement wins when the old identity check resolves out of order',async()=>{
  const first=Promise.withResolvers(),second=Promise.withResolvers(),third=Promise.withResolvers();
  const h=harness(one,{digests:[first,second,third]});
  await h.settle();first.resolve('first');await h.settle();h.clear();
  h.emit('SIGNED_IN',two);h.emit('SIGNED_IN',other);
  third.resolve('third');await h.settle();assert.equal(h.state.Session,other);
  const count=h.events.length;
  second.resolve('second');await h.settle();assert.equal(h.state.Session,other);assert.equal(h.events.length,count);h.dispose();
});
test('Pending sign-out still refuses a same-profile sign-in; another profile cancels old cleanup',async()=>{
  const h=harness();await h.settle();h.clear();
  const exit={owner:A,busy:true};h.exitRef.current=exit;
  h.emit('SIGNED_IN',two);await h.settle();assert.equal(h.exitRef.current,exit);assert.deepEqual(h.events,[]);
  h.emit('SIGNED_IN',other);assert.equal(h.exitRef.current,null);reset(h);
  await h.settle();assert.equal(h.state.Session,other);h.dispose();
});
test('Unmount detaches auth listener and discards a pending digest result',async()=>{
  const pending=Promise.withResolvers(),h=harness(one,{digests:[pending]});
  await h.settle();h.dispose();assert.ok(h.removed());h.clear();pending.resolve('late');
  await h.settle();h.emit('SIGNED_IN',two);assert.deepEqual(h.events,[]);
});
test('Profile loading must wait for the held replacement-session identity check',()=>{
  const p=source.indexOf('const loadProfile = useCallback');
  const begin=source.indexOf('  useEffect(() => {',p);
  const end=source.indexOf('\n  }, [',begin);
  assert.ok(p>0&&begin>p&&end>begin);
  const profileCallback=source.slice(p,begin);
  assert.match(profileCallback,/if\s*\([^)]*authLoading[^)]*profileLoading|if\s*\([^)]*profileLoading[^)]*authLoading/);
  const body=source.slice(begin+'  useEffect(() => {'.length,end);
  const invoke=Function('authLoading','appState','profile','profileLoading','profileLoadError','profileLanguageError','session','loadProfile',body);
  let reads=0;
  invoke(true,'app',null,false,false,false,one,()=>reads++);
  assert.equal(reads,0);
  invoke(false,'app',null,false,false,false,two,()=>reads++);
  assert.equal(reads,1);
  assert.match(source.slice(end,source.indexOf('    let receivedEvent = false;')),/\}, \[[^\]]*authLoading[^\]]*\]\);/);
});
test('Late startup rejection does not release the loading gate while the latest identity check is pending',async()=>{
  const startup=Promise.withResolvers(),identity=Promise.withResolvers();
  const h=harness(one,{startup,digests:[identity]});
  h.emit('SIGNED_IN',one);
  startup.reject(new Error('synthetic startup rejection'));
  await h.settle();
  assert.ok(!h.events.some(([key,val])=>key==='AuthLoading'&&val===false));
  identity.resolve('latest');await h.settle();
  assert.equal(h.state.AuthLoading,false);assert.equal(h.state.Session,one);h.dispose();
});
test('Regular restored or replacement session stays in loading view until the profile resolves',()=>{
  const start=source.search(/  const awaiting(?:Staging)?Profile = /);
  const end=source.indexOf(' {\n',source.indexOf('  if (authLoading ||',start));
  assert.ok(start>0&&end>start);
  const gate=Function('session','profileLoadError','profileLanguageError','authLoading','appState','profile','profileLoading','stagingRecovery',
    source.slice(start,end)+' return true; return false;');
  const evaluate=(...args)=>gate(...args,false);
  assert.equal(evaluate(two,false,false,false,'app',null,false),true);
  assert.equal(evaluate(two,false,false,false,'app',{ready:true},false),false);
  assert.equal(evaluate(two,true,false,false,'app',null,false),false);
  assert.equal(evaluate(two,false,true,false,'app',null,false),false);
  assert.equal(evaluate(null,false,false,false,'app',null,false),false);
  assert.equal(evaluate(two,false,false,true,'app',null,false),true);
});
const review=readFileSync(new URL('../APP-STORE-SUBMISSION-DRAFT.md',import.meta.url),'utf8');
test('English and Spanish recovery guidance explains reauthentication without encouraging duplicate mutations',()=>{
  const en=review.split('\n').find(line=>line.startsWith('**Why did a screen close'));
  const es=review.split('\n').find(line=>line.startsWith('**¿Por qué se cerró una pantalla'));
  assert.match(en,/Chat History.*Membership balance.*Family seats.*new export.*may still count or complete.*normal credential refresh.*Do not buy again/);
  assert.match(es,/Historial.*Membresía.*Familia.*nueva exportación.*contar o completarse.*renovación normal.*No vuelvas a comprar/);
});
test('Reviewer distinguishes offline owner continuity from signed native recording evidence',()=>{
  const row=review.split('\n').find(line=>line.startsWith('| Replace a login without changing profiles'));
  assert.match(row,/synthetic fixture.*Ask, Membership, Family and Privacy.*identity check.*credential refresh.*recording owner.*native recording continuity separately.*signed candidate.*Do not buy or change/);
});
