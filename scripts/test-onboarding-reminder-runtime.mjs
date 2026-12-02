import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
const ID='11111111-1111-4111-8111-111111111111';
const INSTALL='22222222-2222-4222-8222-222222222222';
const TOKEN='a'.repeat(64);
const bundle=await build({entryPoints:['src/lib/onboardingReminders.ts'],bundle:true,platform:'node',format:'esm',write:false,
 define:{'import.meta.env.VITE_SUPABASE_URL':'"https://example.supabase.co"','import.meta.env.VITE_SUPABASE_ANON_KEY':'"synthetic-anon"'},
 plugins:[{name:'native-and-session-mocks',setup(build){
  build.onResolve({filter:/^@supabase\/supabase-js$/},()=>({path:pathToFileURL(createRequire(import.meta.url).resolve('@supabase/supabase-js')).href,external:true}));
  build.onResolve({filter:/^(@\/lib\/(supabase|secureStorage|pushNotifications)|@capacitor\/push-notifications)$/},args=>({path:args.path,namespace:'mock'}));
  build.onLoad({filter:/.*/,namespace:'mock'},args=>({loader:'js',contents:
   args.path.endsWith('/supabase')?`export const supabase={auth:{getSession:async()=>({data:{session:globalThis.__runtime.session}})}};`:
   args.path.endsWith('/secureStorage')?`export const secureStorageAdapter={getItem:async()=>globalThis.__runtime.installation};`:
   args.path.endsWith('/pushNotifications')?`export const currentAppBuild=async()=>198;export const getInstallationId=async()=>globalThis.__runtime.installation;export const getPushSystemStatus=async()=> 'allowed';export const isPushSupported=()=>globalThis.__runtime.supported;export const requestSystemPushPermission=async()=>{globalThis.__runtime.prompts++;return 'allowed'};export const subscribeToAppResume=async cb=>{globalThis.__runtime.resume=cb;return()=>globalThis.__runtime.removed++};`:
   `export const PushNotifications={addListener:async(name,cb)=>{globalThis.__runtime.listeners.push({name,cb});return{remove:async()=>globalThis.__runtime.removed++}},register:async()=>{globalThis.__runtime.registered++;for(const l of globalThis.__runtime.listeners)if(l.name==='registration')l.cb({value:'${TOKEN}'})}};`
  }));
 }}],
});
const mod=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text).toString('base64'));
function setup(){globalThis.__runtime={session:{user:{id:ID},access_token:'synthetic-A'},installation:INSTALL,supported:true,listeners:[],removed:0,registered:0,prompts:0};return globalThis.__runtime;}
const tick=()=>new Promise(resolve=>setImmediate(resolve));
const response=data=>new Response(JSON.stringify(data),{headers:{'Content-Type':'application/json'}});
async function network(mock,work){const old=globalThis.fetch;globalThis.fetch=mock;try{await work();}finally{globalThis.fetch=old;mod.cancelOnboardingReminderWork();}}

test('runtime uses only reminder RPCs, refreshes on resume, and removes its listeners',async()=>{
 const state=setup(),calls=[];
 await network(async(url,init)=>{calls.push({url,body:JSON.parse(init.body)});return response(url.endsWith('get_onboarding_reminder_status')?[]:null);},async()=>{
  const runtime=mod.startOnboardingReminders(ID,()=> 'en');
  await runtime.controller.reconcile();await tick();state.resume();await tick();
  assert.equal(calls.length,2);assert.ok(calls.every(c=>c.url.endsWith('get_onboarding_reminder_status')));
  assert.equal(state.prompts,0);assert.equal(state.registered,0);
  runtime.stop();await tick();assert.equal(state.removed,2);
 });
});
test('sign-out cancels pending work then deregisters before losing the session',async()=>{
 const state=setup();let statusSignal,cleanupAuth,calls=0;
 await network(async(url,init)=>{
  calls++;
  if(url.endsWith('get_onboarding_reminder_status')){statusSignal=init.signal;return new Promise((_,reject)=>init.signal.addEventListener('abort',()=>reject(Error('abort'))));}
  assert.equal(statusSignal.aborted,true);assert.ok(url.endsWith('deregister_onboarding_reminder_device'));
  assert.deepEqual(JSON.parse(init.body),{p_installation_id:INSTALL});cleanupAuth=new Headers(init.headers).get('authorization');return response(null);
 },async()=>{
  const runtime=mod.startOnboardingReminders(ID,()=> 'en');const pending=runtime.controller.reconcile();await tick();
  await mod.releaseOnboardingRemindersForSignOut(ID);await pending;
  assert.equal(calls,2);assert.equal(cleanupAuth,'Bearer synthetic-A');assert.equal(state.session.user.id,ID);
  runtime.stop();
 });
});
test('sign-out cleanup never uses a replacement account session',async()=>{
 const state=setup();state.session={user:{id:'other-account'},access_token:'synthetic-B'};let calls=0;
 await network(async()=>{calls++;return response(null);},async()=>{await mod.releaseOnboardingRemindersForSignOut(ID);assert.equal(calls,0);});
});
test('cleanup with no installation or on an unsupported platform performs no RPC',async()=>{
 for(const config of [{installation:null},{supported:false}]){
  Object.assign(setup(),config);let calls=0;
  await network(async()=>{calls++;return response(null);},async()=>{await mod.releaseOnboardingRemindersForSignOut(ID);assert.equal(calls,0);});
 }
});
test('cleanup failure remains best effort and does not alter activity push settings',async()=>{
 setup();const calls=[];
 await network(async(url)=>{calls.push(url);return new Response(JSON.stringify({message:'offline'}),{status:503});},async()=>{
  await mod.releaseOnboardingRemindersForSignOut(ID);
  assert.equal(calls.length,1);assert.ok(calls[0].endsWith('deregister_onboarding_reminder_device'));
 });
});
