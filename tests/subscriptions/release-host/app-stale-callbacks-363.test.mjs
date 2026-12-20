// Execute selected real App callbacks under a synthetic render generation.
// No native React rendering, actual profile changes, provider calls or host access.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { setImmediate as tick } from 'node:timers/promises';
const source=readFileSync(new URL('../../../src/App.tsx',import.meta.url),'utf8');
const names=['handleGuideComplete','handleTranslationChange','handleOpenActivity','handleOnboardingComplete','handleSignOut'];
function functionSource(name){
  const start=source.indexOf('  async function '+name+'(');
  const end=source.indexOf('\n  }\n',start)+4;
  assert.ok(start>0&&end>start);
  return source.slice(start,end);
}
const loadStart=source.indexOf('  const loadProfile = useCallback(');
const loadEnd=source.indexOf(']);',source.indexOf('\n  }, [',loadStart))+3;
assert.ok(loadStart>0&&loadEnd>loadStart);
const callbackCode=stripTypeScriptTypes(names.map(functionSource).join('\n')+'\n'+source.slice(loadStart,loadEnd),{mode:'strip'})+'\nreturn {'+names.join(',')+',loadProfile};';
const pushMarker='    const activityId = pendingPushActivityId;';
const pushMarkerIndex=source.indexOf(pushMarker);
const pushStart=source.lastIndexOf('    if (',pushMarkerIndex);
const pushEnd=source.indexOf('\n  }, [',pushStart);
assert.ok(pushStart>0&&pushEnd>pushStart);
const pushCode='const run = () => {\n'+source.slice(pushStart,pushEnd)+'\n};\nreturn run();';
const A={id:'fixture-A',name:'old',app_language:'en',preferred_translation:'WEB',guide_completed_at:null};
const B={id:'fixture-B',name:'new',app_language:'es',preferred_translation:'RV1909',guide_completed_at:null};
const familyItem={id:'family-event',kind:'family'};
const circleItem={id:'circle-event',kind:'circle',circleId:'fixture-circle'};
const delay=()=>Promise.withResolvers();
function shell(){
  const gen={current:0},lock={current:false},exitRef={current:null},exitDigestRef={current:null};
  const state={Profile:{...A},Overlay:{type:'app_guide'},OnboardingSaving:false};
  const writes=[], reads=[], overlays=[], storage=[], notifications=[];
  let outcome=delay(), circle=delay(), setup=delay(), fetched=delay(), marked=delay();
  const profileQuery={update(payload){writes.push(payload);return this},eq(key,id){writes.push([key,id]);return this},select(){return this},maybeSingle(){return outcome.promise},then(resolve,reject){return outcome.promise.then(resolve,reject)}};
  const supabase={from(table){assert.equal(table,'profiles');return profileQuery},auth:{getSession:async()=>({data:{session:null}}),signOut:async()=>{notifications.push('signout');return {error:null}}}};
  const disk={setItem:(key,value)=>storage.push([key,value]),removeItem:()=>{},getItem:()=>null};
  const setters=['Profile','Overlay','GlobalTranslation','Language','ProfileLoading','ProfileLoadError','ProfileLanguageError',
    'AppState','ActiveTab','OnboardingSaving','OnboardingError','ExitState','Session','SetupLanguage','PendingPushActivityId','AuthLoading','InviteRoute','AskContext','ActiveAskConversationId','SermonAskRecordingId','ActiveChurchId','AskKeyboardOpen'];
  const shared={authGenerationRef:gen,onboardingLock:lock,exitRef,exitDigestRef,supabase,
    localStorage:disk,window:{localStorage:disk},console:{error:()=>{}},useCallback:fn=>fn,
    clearSignInLanguage:()=>{},requestedSignInLanguage:()=>null,pendingProfileRemoval:async()=>false,
    readEntryProfile:id=>{reads.push(id);return outcome.promise},
    resolveActivityDestination:item=>item.kind==='family'?{kind:'family'}:{kind:'circle',circleId:item.circleId},
    loadCircleForActivity:id=>{reads.push(id);return circle.promise},
    finishSetup:()=>setup.promise,PendingProfileRemoval:class extends Error{},
    pendingExitKey:'synthetic',pendingExit:()=>null,loadInviteRoute:()=>null,
    releaseOnboardingRemindersForSignOut:async()=>{notifications.push('cleanup')},releasePushForSignOut:async()=>{},
    fetchActivityById:()=>fetched.promise,markActivityRead:()=>marked.promise,
    refreshActivityRef:{current:()=>notifications.push('refresh')},
  };
  for(const key of setters)shared['set'+key]=value=>{
    if(typeof value==='function')value=value(state[key]);
    state[key]=value;if(key==='Overlay')overlays.push(value);
  };
  function render(profile=state.Profile){
    const generationSource=source.match(/  const renderAuthGeneration = [^;]*;\n  const currentView = [^;]*;/)?.[0];
    const {renderAuthGeneration,currentView}=generationSource
      ? Function('authGenerationRef',generationSource+'\nreturn {renderAuthGeneration,currentView};')(gen)
      : {renderAuthGeneration:gen.current,currentView:()=>true};
    const bindings={...shared,profile,session:{user:{id:profile.id}},signedInUserId:profile.id,
      authLoading:false,profileLoading:false,onboardingSaving:state.OnboardingSaving,renderAuthGeneration,currentView};
    const callbacks=Function(...Object.keys(bindings),callbackCode)(...Object.values(bindings));
    return {...callbacks,push:()=>Function(...Object.keys(bindings),'pendingPushActivityId','inviteRoute','handleOpenActivity',pushCode)(...Object.values(bindings),'fixture-event',null,callbacks.handleOpenActivity)};
  }
  function replace(profile){
    gen.current++;state.Profile={...profile};state.Overlay={type:'privacy_center'};
    // Simulate the observed root auth reset's private-screen and setup-state retirement.
    lock.current=false;state.OnboardingSaving=false;
  }
  return {gen,lock,state,writes,reads,overlays,storage,notifications,render,replace,
    outcome:()=>outcome,circle:()=>circle,setup:()=>setup,fetched:()=>fetched,marked:()=>marked,
    newSetup(){setup=delay();return setup;}};
}
test('A delayed guide save cannot replace another profile or close its Privacy view',async()=>{
  const h=shell(),old=h.render(),pending=old.handleGuideComplete();
  h.replace(B);h.outcome().resolve({data:{...A,guide_completed_at:'saved'},error:null});await pending;
  assert.deepEqual(h.state.Profile,B);assert.equal(h.state.Overlay.type,'privacy_center');
});
test('A delayed guide save after same-profile reauthentication cannot close Membership',async()=>{
  const h=shell(),old=h.render(),pending=old.handleGuideComplete();
  h.replace(A);h.state.Overlay={type:'membership'};h.outcome().resolve({data:{...A,guide_completed_at:'saved'},error:null});await pending;
  assert.equal(h.state.Profile.guide_completed_at,null);assert.equal(h.state.Overlay.type,'membership');
});
test('Current guide saves merge confirmed field without overwriting a newer preference',async()=>{
  const h=shell(),pending=h.render().handleGuideComplete();
  h.state.Profile={...A,name:'edited',preferred_translation:'RV1909'};
  h.outcome().resolve({data:{...A,guide_completed_at:'saved'},error:null});await pending;
  assert.equal(h.state.Profile.guide_completed_at,'saved');assert.equal(h.state.Profile.name,'edited');assert.equal(h.state.Profile.preferred_translation,'RV1909');
});
test('A returned row for another profile is not allowed to replace the current profile',async()=>{
  const h=shell(),pending=h.render().handleGuideComplete();
  h.outcome().resolve({data:{...B,guide_completed_at:'saved'},error:null});await pending;
  assert.deepEqual(h.state.Profile,A);
});
test('A previous-render translation callback cannot dispatch or persist a preference in the new view',async()=>{
  const h=shell(),old=h.render();h.replace(B);
  h.outcome().resolve({error:null});await old.handleTranslationChange('WEB');
  assert.equal(h.writes.length,0);assert.equal(h.storage.length,0);assert.deepEqual(h.state.Profile,B);
});
test('A translation already sent cannot overwrite the next account when its reply arrives',async()=>{
  const h=shell(),pending=h.render().handleTranslationChange('WEB');
  h.replace(B);h.outcome().resolve({error:null});await pending;
  assert.deepEqual(h.state.Profile,B);
});
test('A current-login translation still updates the local preference and the matching profile',async()=>{
  const h=shell(),pending=h.render().handleTranslationChange('RV1909');h.outcome().resolve({error:null});await pending;
  assert.equal(h.state.Profile.preferred_translation,'RV1909');assert.equal(h.state.GlobalTranslation,'RV1909');
  assert.deepEqual(h.storage,[['solapath_translation','RV1909']]);assert.deepEqual(h.writes,[{preferred_translation:'RV1909'},['id',A.id]]);
});
test('A former child callback cannot start another profile read after switching accounts',async()=>{
  const h=shell(),old=h.render();h.replace(B);h.outcome().resolve({data:null,error:null});
  await old.loadProfile();assert.deepEqual(h.reads,[]);assert.deepEqual(h.state.Profile,B);
});
test('A delayed Family activity callback from an old screen cannot open Family on the new login',async()=>{
  const h=shell(),old=h.render();h.replace(B);await old.handleOpenActivity(familyItem);
  assert.equal(h.state.Overlay.type,'privacy_center');assert.deepEqual(h.reads,[]);
});
test('A circle already requested cannot reopen its private overlay after the login changes',async()=>{
  const h=shell(),pending=h.render().handleOpenActivity(circleItem);
  h.replace(B);h.circle().resolve({id:'fixture-circle'});await pending;
  assert.equal(h.state.Overlay.type,'privacy_center');
});
test('A current circle read opens the expected overlay',async()=>{
  const h=shell(),pending=h.render().handleOpenActivity(circleItem);
  h.circle().resolve({id:'fixture-circle'});await pending;
  assert.deepEqual(h.state.Overlay,{type:'circle_home',circle:{id:'fixture-circle'}});
});
test('Push activity completing its mark-read after a login change cannot refresh or navigate the new app',async()=>{
  const h=shell();h.render().push();h.fetched().resolve(familyItem);await tick();
  h.replace(B);h.marked().resolve();await tick();await tick();
  assert.equal(h.state.Overlay.type,'privacy_center');assert.deepEqual(h.notifications,[]);
});
test('Late onboarding completion cannot unlock another login’s current onboarding request',async()=>{
  const h=shell(),old=h.render(),oldResult=h.setup(),pending=old.handleOnboardingComplete({app_language:'en'});
  h.replace(B);const freshResult=h.newSetup(),fresh=h.render(),freshPending=fresh.handleOnboardingComplete({app_language:'es'});
  assert.equal(h.lock.current,true);assert.equal(h.state.OnboardingSaving,true);
  oldResult.resolve({...A,onboarding_completed:true});await pending;
  assert.equal(h.lock.current,true);assert.equal(h.state.OnboardingSaving,true);assert.deepEqual(h.state.Profile,B);
  freshResult.resolve({...B,onboarding_completed:true});await freshPending;
  assert.equal(h.lock.current,false);assert.equal(h.state.OnboardingSaving,false);
});
test('A stale onboarding callback cannot start a setup request under a replacement login',async()=>{
  const h=shell(),old=h.render();h.replace(B);h.setup().resolve({...A,onboarding_completed:true});
  await old.handleOnboardingComplete({app_language:'en'});
  assert.equal(h.state.OnboardingSaving,false);assert.deepEqual(h.state.Profile,B);
});
test('A delayed sign-out callback from a prior render does not sign out the new login',async()=>{
  const h=shell(),old=h.render();h.replace(B);await old.handleSignOut();
  assert.deepEqual(h.notifications,[]);assert.equal(h.state.Overlay.type,'privacy_center');assert.deepEqual(h.state.Profile,B);
});
test('A current sign-out still runs confirmed cleanup and retires the private profile',async()=>{
  const h=shell();await h.render().handleSignOut();
  assert.deepEqual(h.notifications,['cleanup','signout']);assert.equal(h.state.Profile,null);
  assert.equal(h.state.Overlay.type,'none');assert.equal(h.state.ExitState,'idle');
});
test('A current profile read still enters the app after the matching result arrives',async()=>{
  const h=shell(),pending=h.render().loadProfile();
  h.outcome().resolve({data:{...A,onboarding_completed:true},error:null});await pending;
  assert.deepEqual(h.reads,[A.id]);assert.equal(h.state.Profile.id,A.id);assert.equal(h.state.AppState,'app');
});
test('Review rehearsal distinguishes local simulation, an already dispatched save and signed device evidence',()=>{
  const doc=readFileSync(new URL('../APP-STORE-SUBMISSION-DRAFT.md',import.meta.url),'utf8');
  const row=doc.split('\n').find(line=>line.startsWith('| Finish an earlier screen action after a login replacement'));
  assert.match(row,/synthetic fixture.*new profile.*Old activity badges.*same login.*already dispatched.*signed candidate.*without purchasing or changing/);
});
