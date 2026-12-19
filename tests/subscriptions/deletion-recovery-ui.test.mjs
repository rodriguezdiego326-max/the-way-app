// Actual React screens and productionEngine, with offline Auth, function and device adapters.
import {after, beforeEach, test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import {build} from 'esbuild';
import {JSDOM, VirtualConsole} from 'jsdom';

const channel = new VirtualConsole();
const dom = new JSDOM('<div id="root"></div>', {url: 'https://offline.invalid', virtualConsole: channel});
const browserErrors = [];
let reloads = 0;
channel.on('jsdomError', error => {
  // A successful local exit reloads the WebView. JSDOM does not implement navigation.
  if (/Not implemented: navigation/.test(error.message)) reloads++;
  else browserErrors.push(error);
});
for (const key of ['window', 'document', 'HTMLElement', 'Node', 'localStorage']) {
  Object.defineProperty(globalThis, key, {value: dom.window[key], configurable: true});
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const {createElement, act} = await import('react');
const {createRoot} = await import('react-dom/client');
const require = createRequire(import.meta.url);
const api = globalThis.__deletionApi = {auth: {}, functions: {}};
const mocks = {
  '@/lib/supabase': 'export const supabase=globalThis.__deletionApi',
  '@/lib/sermonAccountErasure': 'export class SermonAccountErasureError extends Error{}; export async function withSermonAccountErasure(owner,token,close){if(globalThis.__deletionApi.failDevice)throw new SermonAccountErasureError();return close();}',
  '@/lib/i18n': "const setLanguage=()=>{}; export const useLanguage=()=>({language:'en',setLanguage}); export const LanguageProvider=({children})=>children;",
  '@/components/ErrorBoundary': 'export default ({children})=>children',
  '@/components/OfflineReadingBoundary': 'export default ({renderApp})=>renderApp(()=>{})',
  '@/components/SplashScreen': "import {useEffect} from 'react'; export default function Splash({onComplete}){useEffect(onComplete,[]);return null}",
  '@/screens/TodayScreen': "export default ({profile})=>profile?.display_name??'loading'",
  '@/components/PurposeFilmPlayer': 'export default ()=>null; export const PURPOSE_FILM_SOURCES={}',
  '@/hooks/useOnboardingReminders': 'export const useOnboardingReminders=()=>({supported:false})',
  '@/hooks/useOwnerLibraryAccess': "export const useOwnerLibraryAccess=()=> 'denied'",
  '@/hooks/useActivityUnread': 'export const useActivityUnread=()=>({counts:{},refresh(){}})',
  '@/lib/onboardingReminders': 'export function cancelOnboardingReminderWork(){} export function releaseOnboardingRemindersForSignOut(){}',
  '@/lib/pushNotifications': 'export async function releasePushForSignOut(){} export async function refreshPushState(){} export async function startPushRuntime(){return ()=>{}}',
  '@/lib/inviteRouter': 'export function startInviteLinkListener(){} export function clearPendingInvite(){} export const loadInviteRoute=()=>null',
  '@/lib/activityEngine': 'export function fetchActivityById(){} export function markActivityRead(){}',
  '@/lib/activityRouter': 'export function loadCircleForActivity(){} export function resolveActivityDestination(){}',
  '@/lib/utils': 'export function vibrate(){}',
  '@/lib/privacyConfig': 'export function openPrivacyPolicy(){}',
  '@/lib/aiConsent': 'export function grantAiConsent(){} export function withdrawAiConsent(){} export function hasCurrentAiConsent(){return false}',
  '@/lib/dataExportFile': 'export function deliverDataExport(){} export class ExportFileError extends Error {}',
  '@/lib/dataExportSanitizer': 'export function sanitizeUserExport(){}',
  '@/components/AIProcessingConsentDialog': 'export default function Dialog(){return null}',
  '@/components/DeleteAllMemoriesDialog': 'export default function Dialog(){return null}',
  '@capacitor/app': "export const App={getInfo:async()=>({version:'test',build:'offline'})}",
  '@capacitor/browser': 'export const Browser={open:async()=>{throw Error("offline")}}',
};
const bundle = await build({
  stdin: {contents: "export {default as App} from './src/App.tsx'; export {default as RecordingProvider} from './src/components/SermonRecordingProvider.tsx'; export {default as Setup} from './src/components/Onboarding.tsx'; export {default as Privacy} from './src/screens/PrivacyCenterScreen.tsx';", resolveDir: process.cwd()},
  define: {'import.meta.env.VITE_SOLAPATH_ACCOUNT_EXPORT':'undefined','import.meta.env.DEV':'false','import.meta.env.VITE_SUPABASE_URL':'"https://offline.invalid"','import.meta.env.VITE_SUPABASE_ANON_KEY':'"synthetic"'},
  tsconfig: 'tsconfig.app.json', bundle: true, write: false, format: 'esm', platform: 'node', jsx: 'automatic',
  plugins: [{name: 'isolated-deletion', setup(b) {
    b.onResolve({filter: /^(react(?:\/|$)|lucide-react$)/}, a => ({path: pathToFileURL(require.resolve(a.path)).href, external: true}));
    b.onResolve({filter: /^(?:@\/|@capacitor\/)/}, a => Object.hasOwn(mocks,a.path) ? {path:a.path,namespace:'offline'} : undefined);
    b.onResolve({filter: /^@\/(components|screens)\//}, a =>
      a.importer.endsWith('/src/App.tsx') && !['@/components/Onboarding','@/screens/PrivacyCenterScreen'].includes(a.path)
        ? {path:a.path,namespace:'other-screen'} : undefined);
    b.onLoad({filter: /.*/,namespace:'other-screen'}, () => ({contents:'export default ()=>null'}));
    b.onLoad({filter: /.*/,namespace:'offline'}, a => ({contents:mocks[a.path]}));
  }}],
});
const bundleUrl='data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].text).toString('base64');
let App, Setup, Privacy, RecordingProvider, instance=0;
const account = {id: '00000000-0000-4000-8000-000000000001', email: 'fixture@example.invalid'};
const current = {user: account, access_token: 'synthetic-a'};
const other = {user: {id:'00000000-0000-4000-8000-000000000002'}, access_token: 'synthetic-b'};
const ok = {data:{ok:true},error:null};
const failure = step => ({error:{context:Response.json({step},{status:500})}});
let state;
beforeEach(async () => {
  // Keep one test's pending closure from blocking later independent scenarios.
  ({App, Setup, Privacy, RecordingProvider}=await import(bundleUrl+'#'+(++instance)));
  reloads = 0;
  delete api.rpc;
  api.failDevice=false;
  localStorage.clear();
  state = {session:current, calls:[], signouts:[], saves:0, tableCalls:0, send:async()=>ok};
  api.from = () => {state.tableCalls++; throw Error('No profile write allowed');};
  api.auth.getSession = async () => ({data:{session:state.session},error:null});
  api.auth.getUser = async token => ({data:{user:token===current.access_token ? account : null},error:null});
  api.auth.onAuthStateChange = () => ({data:{subscription:{unsubscribe(){}}}});
  api.functions.invoke = async (name,options) => {state.calls.push({name,options}); return state.send();};
  api.auth.signOut = async options => {state.signouts.push(options); state.session=null; return {error:null};};
});
after(() => {dom.window.close(); assert.deepEqual(browserErrors,[]);});

const host = document.getElementById('root');
const button = label => [...host.querySelectorAll('button')].find(b => b.textContent.trim() === label);
async function click(label) {
  const b=button(label);
  assert.ok(b && !b.disabled, 'Expected enabled button ' + label);
  await act(async () => b.click());
}
async function enter(text) {
  const field=host.querySelector('#account-deletion-confirmation');
  await act(async () => {
    Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype,'value').set.call(field,text);
    field.dispatchEvent(new dom.window.Event('input',{bubbles:true}));
  });
}
async function mount(fn, privacy=false) {
  const root=createRoot(host);
  try {
    const screen = privacy ? createElement(Privacy,{profile:account,onBack:()=>{}}) :
      createElement(Setup,{key:account.id,account,existingProfile:null,onComplete:()=>state.saves++,reminders:{supported:false}});
    await act(async()=>root.render(screen));
    await fn();
    assert.equal(state.saves,0);
    assert.equal(state.tableCalls,0);
  } finally {await act(async()=>root.unmount());}
}
// App awaits a per-account sign-out digest after the auth event. Wait for
// React to render the expected account before interacting with the screen.
async function untilVisible(matches) {
  const deadline=Date.now()+3000;
  while(!matches()){
    assert.ok(Date.now()<deadline,'account screen did not finish loading');
    await act(async()=>new Promise(resolve=>setTimeout(resolve,10)));
  }
}
async function openSetup(es=false) {
  if (es) await click('Español');
  const summary=host.querySelector('summary');
  assert.equal(summary.textContent,es?'Opciones de cuenta':'Account options');
  await act(async()=>summary.click());
  assert.ok(host.querySelector('details').open);
  await click(es?'Eliminar mi cuenta':'Delete My Account');
  assert.ok(host.textContent.includes(account.email));
}
async function confirm() {
  await openSetup();
  await click('I Understand, Continue');
  await enter('DELETE');
  await click('Delete My Account');
}

test('an Auth-step failure in Privacy can be retried after relaunch without recreating a profile', async()=>{
  state.send=async()=>failure('auth');
  await mount(async()=>{
    const row=[...host.querySelectorAll('button')].find(b=>b.textContent.includes('Delete My Account'));
    await act(async()=>row.click());
    await click('I Understand, Continue');
    await enter('DELETE');
    await click('Delete My Account');
    assert.match(host.querySelector('[role=alert]').textContent,/Account options/);
    assert.equal(button('Delete My Account').disabled,true);
    assert.equal(state.calls.length,1);
    assert.equal(state.signouts.length,0);
  }, true);
  state.send=async()=>ok;
  await mount(async()=>{
    assert.equal(state.calls.length,1);
    await confirm();
    assert.deepEqual(state.calls,Array(2).fill({name:'delete-account',options:{
      headers:{Authorization:'Bearer synthetic-a'},body:{appVersion:'test (offline)'},
    }}));
    assert.deepEqual(state.signouts,[{scope:'local'}]);
    assert.equal(reloads,1);
  });
});
for(const es of [false,true])test((es?'Spanish':'English')+' discloses retained purchases before confirmation even when Apple cannot open',()=>mount(async()=>{
  await openSetup(es);
  const copy=host.textContent;
  assert.match(copy,es?/identificador de la cuenta original/:/original account ID/);
  assert.match(copy,es?/mismo correo/:/same email/);
  assert.match(copy,es?/sin cancelar la suscripción/:/without cancelling/);
  assert.equal(host.querySelector('#account-deletion-confirmation'),null);
  await click(es?'Administrar suscripciones de Apple':'Manage Apple subscriptions');
  assert.match(host.querySelector('[role=alert]').textContent,es?/Puedes continuar/:/still continue/);
  await click(es?'Ayuda con una compra':'Get help with a purchase');
  assert.ok(host.textContent.includes('solapath.app/support'));
  await click(es?'Entiendo, continuar':'I Understand, Continue');
  assert.equal(host.querySelector('#account-deletion-confirmation').value,'');
  assert.equal(state.calls.length,0);
  assert.equal(state.signouts.length,0);
}));
test('Spanish recovery keeps the Apple disclosure, requires ELIMINAR, and clears confirmation when cancelled',()=>mount(async()=>{
  await openSetup(true);
  assert.match(host.textContent,/no cancela una suscripción de Apple/);
  await click('Administrar suscripciones de Apple');
  assert.match(host.textContent,/Puedes continuar/);
  await click('Entiendo, continuar');
  await enter('DELETE');
  assert.equal(button('Eliminar mi cuenta').disabled,true);
  await enter('ELIMINAR');
  await click('Cancelar');
  await click('Entiendo, continuar');
  assert.equal(host.querySelector('input').value,'');
  assert.equal(state.calls.length,0);
  state.send=async()=>failure('auth');
  await enter('ELIMINAR');
  await click('Eliminar mi cuenta');
  assert.match(host.querySelector('[role=alert]').textContent,/Se eliminó tu perfil.*Opciones de cuenta/);
  assert.equal(state.signouts.length,0);
}));
test('no session, mismatched identity or a session changed during verification cannot delete',async()=>{
  for(const mode of ['missing','wrong-account','changed','wrong-token']){
    state.session=mode==='missing'?null:mode==='wrong-account'?other:current;
    api.auth.getUser=async()=>{
      if(mode==='changed')state.session=other;
      return {data:{user:mode==='wrong-token'?other.user:account},error:null};
    };
    await mount(async()=>{
      await confirm();
      assert.match(host.querySelector('[role=alert]').textContent,/could not verify/);
      assert.equal(state.calls.length,0);
      assert.equal(state.signouts.length,0);
    });
  }
});
test('a lost response, a data error and a malformed success all require a new manual confirmation',()=>mount(async()=>{
  state.send=async()=>{throw Error('private details')};
  await confirm();
  assert.match(host.textContent,/could not confirm/);
  assert.doesNotMatch(host.textContent,/private details/);
  for(const [send,expected] of [[async()=>failure('data'),/removing your data/],[async()=>({data:{ok:'true'}}),/could not confirm/]]){
    state.send=send;
    assert.equal(button('Delete My Account').disabled,true);
    await enter('DELETE');
    await click('Delete My Account');
    assert.match(host.querySelector('[role=alert]').textContent,expected);
  }
  assert.equal(state.calls.length,3);
  assert.equal(state.signouts.length,0);
}));
test('duplicate taps are blocked and a failed device sign-out retries only the local exit',()=>mount(async()=>{
  const pending=Promise.withResolvers();
  state.send=()=>pending.promise;
  api.auth.signOut=async opts=>{state.signouts.push(opts);throw Error('offline')};
  await openSetup();
  await click('I Understand, Continue');
  await enter('DELETE');
  const submit=button('Delete My Account');
  await act(async()=>{submit.click();submit.click();});
  assert.equal(state.calls.length,1);
  assert.ok(button('Cancel').disabled);
  assert.ok(host.querySelector('[aria-label=Back]').disabled);
  await act(async()=>pending.resolve(ok));
  assert.match(host.textContent,/Account deleted/);
  assert.equal(state.signouts.length,1);
  api.auth.signOut=async opts=>{state.signouts.push(opts);state.session=null;return {error:null}};
  assert.match(host.querySelector('[role=alert]').textContent,/won’t send another deletion request/);
  await click('Retry device cleanup');
  assert.deepEqual(state.signouts,[{scope:'local'},{scope:'local'}]);
  assert.equal(state.calls.length,1);
  assert.equal(reloads,1);
}));
test('account switch after sending preserves the next session and other local drafts',()=>mount(async()=>{
  const mine='theway_draft_00000000-0000-4000-8000-000000000001_note', theirs='theway_draft_00000000-0000-4000-8000-000000000002_note';
  for (const key of [mine,theirs,'solapath_active_ask_conv','solapath.transcriptionConsent.00000000-0000-4000-8000-000000000001'])localStorage.setItem(key,'synthetic');
  state.send=async()=>{state.session=other;return ok};
  await confirm();
  assert.equal(state.calls.length,1);
  assert.equal(state.signouts.length,0);
  assert.equal(localStorage.getItem(mine),null);
  assert.equal(localStorage.getItem('solapath.transcriptionConsent.00000000-0000-4000-8000-000000000001'),null);
  assert.equal(localStorage.getItem(theirs),'synthetic');
  assert.equal(localStorage.getItem('solapath_active_ask_conv'),'synthetic');
  assert.equal(reloads,0);
}));

test('Spanish relaunch starts with a fresh confirmation and offers a way back before deletion',async()=>{
  state.send=async()=>failure('auth');
  await mount(async()=>{
    await openSetup(true);
    await click('Entiendo, continuar');
    await enter('ELIMINAR');
    await click('Eliminar mi cuenta');
    assert.match(host.textContent,/Se eliminó tu perfil/);
  });
  state.send=async()=>ok;
  await mount(async()=>{
    await openSetup(true);
    await act(async()=>host.querySelector('[aria-label=Volver]').click());
    assert.equal(state.calls.length,1);
    await openSetup(true);
    await click('Entiendo, continuar');
    assert.equal(button('Eliminar mi cuenta').disabled,true);
    await enter('ELIMINAR');
    await click('Eliminar mi cuenta');
    assert.equal(state.calls.length,2);
    assert.equal(reloads,1);
  });
});

test('App routes a missing profile to recovery, resets a stale confirmation on account switch and ignores delayed startup',async()=>{
  const startup=Promise.withResolvers();
  const reads=[];
  let authEvent;
  api.auth.getSession=()=>startup.promise;
  api.auth.onAuthStateChange=fn=>{
    authEvent=fn;
    return {data:{subscription:{unsubscribe(){}}}};
  };
  api.from=table=>{
    assert.equal(table,'profiles');
    return {select:()=>({eq:(column,id)=>({maybeSingle:async()=>{
      assert.equal(column,'id');
      reads.push(id);
      const data=id===account.id?null:{id,display_name:'Other profile',onboarding_completed:true,app_language:'en'};
      return {data,error:null};
    }})})};
  };
  const root=createRoot(host);
  try {
    await act(async()=>root.render(createElement(RecordingProvider,null,createElement(App))));
    await act(async()=>authEvent('SIGNED_IN',current));
    await untilVisible(()=>host.querySelector('summary'));
    await openSetup();
    await click('I Understand, Continue');
    await enter('DELETE');
    await act(async()=>authEvent('TOKEN_REFRESHED',current));
    assert.equal(button('Delete My Account').disabled,false);
    await act(async()=>authEvent('SIGNED_IN',other));
    await act(async()=>startup.resolve({data:{session:current}}));
    await untilVisible(()=>host.textContent==='Other profile');
    assert.equal(host.textContent,'Other profile');
    assert.deepEqual(reads,[account.id,other.user.id]);
    await act(async()=>authEvent('SIGNED_IN',current));
    await untilVisible(()=>host.querySelector('summary'));
    assert.ok(host.querySelector('summary'));
    assert.equal(host.querySelector('input'),null);
    assert.equal(state.calls.length,0);
    assert.equal(state.signouts.length,0);
  } finally {await act(async()=>root.unmount());}
});

test('device recording erasure failure explains local retry and never sends account closure',()=>mount(async()=>{
  api.failDevice=true;
  await confirm();
  assert.match(host.textContent,/could not finish removing your recordings from this device/i);
  assert.equal(state.calls.length,0);
  api.failDevice=false;
  await enter('DELETE');
  await click('Delete My Account');
  assert.equal(state.calls.length,1);
}));

for(const es of [false,true])test((es?'Spanish':'English')+' overlapping deletion explains the wait and never confirms closure',()=>mount(async()=>{
  state.send=async()=>({error:{context:Response.json({ok:false,error:'deletion_in_progress'},{status:409})}});
  await openSetup(es);
  await click(es?'Entiendo, continuar':'I Understand, Continue');
  await enter(es?'ELIMINAR':'DELETE');
  const submit=es?'Eliminar mi cuenta':'Delete My Account';
  await click(submit);
  assert.match(host.querySelector('[role=alert]').textContent,es?/en curso.*dos minutos/:/already in progress.*two minutes/);
  assert.equal(button(submit).disabled,true);
  assert.equal(host.querySelector('#account-deletion-confirmation').value,'');
  assert.equal(state.calls.length,1);
  assert.equal(state.signouts.length,0);
  assert.equal(reloads,0);
}));

for(const [status,body] of [[409,{ok:false,error:'other'}],[500,{ok:false,error:'deletion_in_progress'}],
  [409,{ok:true,error:'deletion_in_progress'}],[409,{ok:false,error:'deletion_in_progress',step:'auth'}]]){
  test('unconfirmed closure stays unknown / '+status+' '+JSON.stringify(body),()=>mount(async()=>{
    state.send=async()=>({error:{context:Response.json(body,{status})}});
    await confirm();
    assert.match(host.querySelector('[role=alert]').textContent,/could not confirm/);
    assert.equal(state.signouts.length,0);
    assert.equal(reloads,0);
  }));
}

for(const [es,closing] of [[false,true],[true,true],[false,false]]){
 test('profile write conflict in setup / '+(es?'es':'en')+' / '+(closing?'pending removal':'unrelated conflict'),async()=>{
  let authEvent,writes=0;
  api.auth.getSession=()=>new Promise(()=>{});
  api.auth.onAuthStateChange=fn=>{authEvent=fn;return {data:{subscription:{unsubscribe(){}}}};};
  api.from=table=>{
   assert.equal(table,'profiles');
   return {
    select:()=>({eq:()=>({maybeSingle:async()=>({data:null,error:null})})}),
    insert:payload=>{
     writes++;
     assert.equal(payload.id,account.id);
     return {select:()=>({maybeSingle:async()=>({data:null,error:{
      code:'PT409',message:closing?'account closure pending':'unrelated conflict'
     }})})};
    }
   };
  };
  const root=createRoot(host);
  try {
   await act(async()=>root.render(createElement(RecordingProvider,null,createElement(App))));
   await act(async()=>authEvent('SIGNED_IN',current));
   await untilVisible(()=>host.querySelector('summary'));
   if(es)await click('Español');
   await click(es?'Continuar':'Continue');
   const field=host.querySelector('input[type=text]');
   await act(async()=>{
    Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype,'value').set.call(field,'Sample');
    field.dispatchEvent(new dom.window.Event('input',{bubbles:true}));
   });
   await click(es?'Continuar':'Continue');
   const save=es?'Comienza tu camino':'Begin your journey';
   await click(save);
   await untilVisible(()=>host.querySelector('[role=alert]'));
   const review=es?'Revisar la eliminación de la cuenta':'Review account deletion';
   assert.equal(writes,1);
   assert.equal(state.calls.length,0);
   if(!closing){
    assert.ok(host.textContent.includes('Could not confirm your profile'));
    assert.ok(!host.textContent.includes(review));
    return;
   }
   assert.ok(!host.textContent.includes(save));
   assert.ok(host.textContent.includes(es?'no cancela tu suscripción':'does not cancel your Apple subscription'));
   await click(review);
   assert.ok(host.textContent.includes(account.email));
   assert.equal(host.querySelector('#account-deletion-confirmation'),null);
   assert.equal(state.calls.length,0);
   assert.equal(writes,1);
   await act(async()=>authEvent('SIGNED_IN',other));
   await untilVisible(()=>!host.textContent.includes(account.email));
   assert.ok(!host.textContent.includes(review));
  }finally{await act(async()=>root.unmount());}
 });
}

for(const mode of ['active','ordinary','unavailable','invalid','switch']){
 test('missing profile on relaunch / '+mode,async()=>{
  const pending=Promise.withResolvers();
  let authEvent,reads=0;
  api.auth.getSession=()=>new Promise(()=>{});
  api.auth.onAuthStateChange=fn=>{authEvent=fn;return {data:{subscription:{unsubscribe(){}}}};};
  api.from=table=>{
   assert.equal(table,'profiles');
   return {select:()=>({eq:()=>({maybeSingle:async()=>({data:null,error:null})})})};
  };
  api.rpc=(...args)=>{
   assert.deepEqual(args,['my_account_removal_pending_v1']);
   ++reads;
   return {abortSignal:signal=>{
    assert.equal(signal.aborted,false);
    if(mode==='switch'&&reads===1)return pending.promise;
    if(mode==='unavailable')return Promise.reject(new Error('offline'));
    return Promise.resolve({error:null,data:mode==='invalid'?'true':mode==='active'});
   }};
  };
  const root=createRoot(host);
  try{
   await act(async()=>root.render(createElement(RecordingProvider,null,createElement(App))));
   await act(async()=>authEvent('SIGNED_IN',current));
   await untilVisible(()=>reads>0);
   if(mode==='switch'){
    await act(async()=>authEvent('SIGNED_IN',other));
    await untilVisible(()=>reads===2&&host.querySelector('summary'));
    await act(async()=>pending.resolve({data:true,error:null}));
   }
   if(mode==='active'){
    await untilVisible(()=>button('Review account deletion'));
    assert.ok(!host.querySelector('summary'));
    await click('Español');
    await click('Revisar la eliminación de la cuenta');
    assert.ok(host.textContent.includes(account.email));
    assert.ok(button('Entiendo, continuar'));
    assert.equal(host.querySelector('#account-deletion-confirmation'),null);
   }else{
    await untilVisible(()=>host.querySelector('summary'));
    assert.ok(!host.textContent.includes('Review account deletion'));
   }
   assert.equal(state.calls.length,0);
   assert.equal(state.signouts.length,0);
   assert.equal(reads,mode==='switch'?2:1);
  }finally{await act(async()=>root.unmount());}
 });
}
