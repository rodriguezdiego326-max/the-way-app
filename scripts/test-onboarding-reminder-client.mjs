import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { createClient } from '@supabase/supabase-js';
const result = await build({ stdin: { contents: `export * from './src/lib/onboardingReminders/controller.ts'; export * from './src/lib/onboardingReminders/rpc.ts'; export * from './src/lib/onboardingReminders/nativeRegistration.ts';`, resolveDir: process.cwd() }, bundle: true, write: false, format: 'esm', platform: 'node' });
const { OnboardingReminderController, parseReminderStatus, createSessionBoundRpc, registerReminderToken } = await import('data:text/javascript;base64,' + Buffer.from(result.outputFiles[0].text).toString('base64'));
const ID = '11111111-1111-4111-8111-111111111111';
const TOKEN = 'a'.repeat(64);
const row = { consent_active: true, state_status: 'enrolled', enrolled_at: '2026-12-02T00:00:00Z' };
const deferred = () => { let resolve, reject; const promise = new Promise((a,b) => {resolve=a; reject=b;}); return { promise, resolve, reject }; };
const tick = () => new Promise(resolve => setImmediate(resolve));
function fixture(overrides = {}) {
  const calls = [], states = [];
  const deps = {
    assertSession: async () => {},
    permission: async () => 'allowed',
    requestPermission: async () => { calls.push(['prompt']); return 'allowed'; },
    register: async () => { calls.push(['register']); return TOKEN; },
    installation: async () => ID, build: async () => 198,
    timezone: () => 'America/Chicago', language: () => 'en',
    rpc: async (name,args) => {
      calls.push([name,args]);
      if (name === 'get_onboarding_reminder_status') return [];
      if (name === 'enroll_onboarding_reminder') return 'enrolled';
      if (name === 'refresh_onboarding_reminder_device') return 'refreshed';
      return null;
    }, ...overrides,
  };
  const controller = new OnboardingReminderController(deps);
  controller.subscribe(s => states.push(s));
  return { controller, deps, calls, states, names: () => calls.map(c => c[0]), last: () => states.at(-1) };
}

test('loading an unenrolled account only reads status; no prompt/registration/writes', async () => {
  const f = fixture(); await f.controller.reconcile();
  assert.deepEqual(f.names(), ['get_onboarding_reminder_status']); assert.equal(f.last().view,'off');
});
test('explicit opt-in prompts only when permission is not requested and uses exact self-service arguments', async () => {
  const f = fixture({ permission: async () => 'not_requested', language: () => 'es' });
  await f.controller.enable();
  assert.deepEqual(f.names(), ['get_onboarding_reminder_status','prompt','register','enroll_onboarding_reminder']);
  assert.deepEqual(f.calls.at(-1)[1], { p_installation_id: ID, p_token: TOKEN, p_environment:'production', p_app_build:198, p_timezone:'America/Chicago', p_app_language:'es' });
  assert.equal(f.last().view,'on');
});
test('denied permission never writes or registers and does not re-prompt a denied user', async () => {
  for (const permission of ['not_requested','off_in_settings']) {
    const f=fixture({ permission: async()=>permission, requestPermission: async()=>{f.calls.push(['prompt']);return 'off_in_settings';} });
    await f.controller.enable(); assert.equal(f.last().view,'denied');
    assert.ok(!f.names().includes('register')); assert.ok(!f.names().includes('enroll_onboarding_reminder'));
    assert.equal(f.names().includes('prompt'),permission==='not_requested');
  }
});
test('active consent refresh uses refresh endpoint without enrollment or prompting', async () => {
  const f=fixture(); const rpc=f.deps.rpc;
  f.deps.rpc=async(name,args)=>name==='get_onboarding_reminder_status'?[row]:rpc(name,args);
  await f.controller.reconcile();
  assert.deepEqual(f.names(),['register','refresh_onboarding_reminder_device']); assert.equal(f.last().view,'on');
});
test('withdrawal between status read and refresh never falls back to enrollment', async () => {
  const f=fixture({rpc:async name=>name==='get_onboarding_reminder_status'?[row]:'not_enrolled'});
  let enrollment=0; const rpc=f.deps.rpc;
  f.deps.rpc=async(name,args)=>{if(name==='enroll_onboarding_reminder')enrollment++;return rpc(name,args);};
  await f.controller.reconcile(); assert.equal(f.last().view,'off'); assert.equal(enrollment,0);
});
test('inactive device pauses; resume never re-enables it automatically', async () => {
  const f=fixture({rpc:async name=>name==='get_onboarding_reminder_status'?[row]:'device_inactive'});
  await f.controller.reconcile(); assert.equal(f.last().view,'paused');
});
test('revoked system permission deregisters only this reminder device', async () => {
  const f=fixture({permission:async()=> 'off_in_settings'}); const rpc=f.deps.rpc;
  f.deps.rpc=async(name,args)=>name==='get_onboarding_reminder_status'?[row]:rpc(name,args);
  await f.controller.reconcile(); assert.deepEqual(f.names(),['deregister_onboarding_reminder_device']);
  assert.equal(f.last().view,'paused');
});
test('completed account never prompts, registers, or enrolls', async () => {
  const f=fixture({rpc:async()=>[{...row,state_status:'completed'}]});
  await f.controller.enable(); await f.controller.reconcile(); assert.equal(f.last().view,'completed'); assert.deepEqual(f.calls,[]);
});
test('status parser rejects malformed responses instead of inventing consent', () => {
  for (const data of [null, {}, [row,row], [null], [{state_status:'enrolled',consent_active:'true'}], [{...row,state_status:'unexpected'}]]) assert.throws(()=>parseReminderStatus(data));
  assert.equal(parseReminderStatus([]),'off'); assert.equal(parseReminderStatus([row]),'on');
});
test('failed status load exposes retry/error and does not prompt', async () => {
  const f=fixture({rpc:async()=>{throw Error('sensitive detail');}}); await f.controller.enable();
  assert.equal(f.last().view,'error'); assert.ok(!JSON.stringify(f.states).includes('sensitive'));
});
test('enrollment transport failure is uncertain; never falsely shows enabled', async () => {
  const f=fixture(); const rpc=f.deps.rpc;
  f.deps.rpc=async(name,args)=>{if(name==='enroll_onboarding_reminder')throw Error('network');return rpc(name,args);};
  await f.controller.enable(); assert.equal(f.last().view,'error');
});
test('account-wide withdrawal uses only the withdraw RPC and changes UI after success', async () => {
  const f=fixture(); await f.controller.withdraw(); assert.deepEqual(f.names(),['withdraw_onboarding_reminder']); assert.equal(f.last().view,'off');
});
test('failed withdrawal does not claim reminders are off', async () => {
  const f=fixture({rpc:async()=>{throw Error('offline');}}); await f.controller.withdraw(); assert.equal(f.last().view,'error');
});
test('late permission approval after disposal cannot register or enroll', async () => {
  const pending=deferred(); const f=fixture({permission:async()=> 'not_requested',requestPermission:()=>pending.promise});
  const action=f.controller.enable(); await tick(); f.controller.dispose(); pending.resolve('allowed'); await action;
  assert.deepEqual(f.names(),['get_onboarding_reminder_status']);
});
test('late token after account change cannot enroll', async () => {
  let current=true; const pending=deferred();
  const f=fixture({assertSession:async()=>{if(!current)throw Error('session changed');},register:()=>pending.promise});
  const action=f.controller.enable(); await tick(); current=false; pending.resolve(TOKEN); await action;
  assert.deepEqual(f.names(),['get_onboarding_reminder_status']);
});
test('late RPC completion after disposal never updates UI', async () => {
  const pending=deferred(); const f=fixture({rpc:()=>pending.promise});
  const action=f.controller.reconcile(); await tick(); f.controller.dispose(); const count=f.states.length;
  pending.resolve([row]); await action; assert.equal(f.states.length,count); assert.deepEqual(f.calls,[]);
});
test('operations serialize: requested withdrawal follows in-flight enrollment', async () => {
  const pending=deferred(); const f=fixture(); const rpc=f.deps.rpc;
  f.deps.rpc=async(name,args)=>{if(name==='enroll_onboarding_reminder'){f.calls.push([name,args]);return pending.promise;}return rpc(name,args);};
  const enable=f.controller.enable(); await tick(); const off=f.controller.withdraw(); await tick();
  assert.ok(!f.names().includes('withdraw_onboarding_reminder')); pending.resolve('enrolled'); await Promise.all([enable,off]);
  assert.equal(f.names().at(-1),'withdraw_onboarding_reminder'); assert.equal(f.last().view,'off');
});
test('native token event consumed by explicit registration does not queue duplicate writes', async () => {
  const f=fixture(); f.deps.register=async()=>{await f.controller.tokenChanged(TOKEN);return TOKEN;};
  await f.controller.enable(); assert.equal(f.names().filter(n=>n==='enroll_onboarding_reminder').length,1);
  assert.ok(!f.names().includes('refresh_onboarding_reminder_device'));
});
test('rotation event uses new token only through refresh RPC', async () => {
  const f=fixture(); const rpc=f.deps.rpc; f.deps.rpc=async(name,args)=>name==='get_onboarding_reminder_status'?[row]:rpc(name,args);
  await f.controller.tokenChanged('b'.repeat(64)); assert.equal(f.calls[0][0],'refresh_onboarding_reminder_device');
  assert.equal(f.calls[0][1].p_token,'b'.repeat(64)); assert.ok(!f.names().includes('register'));
});
test('invalid native token and build are never sent to enrollment', async () => {
  for (const override of [{register:async()=> 'invalid'}, {build:async()=>100001}]) {
    const f=fixture(override); await f.controller.enable(); assert.equal(f.last().view,'error'); assert.ok(!f.names().includes('enroll_onboarding_reminder'));
  }
});

function boundRpc(fetch, getSession=async()=>({user:{id:ID},access_token:'synthetic-A'}), ms=100) {
  return createSessionBoundRpc(ID,getSession,token=>createClient('https://example.supabase.co','synthetic-anon',{
    accessToken:async()=>token,global:{fetch},
  }),ms);
}
test('real Supabase client uses captured account token, POST and exact args', async () => {
  let captured;
  const rpc=boundRpc(async(url,init)=>{captured={url,init};return new Response('"refreshed"');});
  assert.equal(await rpc('refresh_onboarding_reminder_device',{p_token:TOKEN},new AbortController().signal),'refreshed');
  assert.equal(captured.url,'https://example.supabase.co/rest/v1/rpc/refresh_onboarding_reminder_device');
  assert.equal(new Headers(captured.init.headers).get('authorization'),'Bearer synthetic-A');
  assert.deepEqual(JSON.parse(captured.init.body),{p_token:TOKEN}); assert.ok(captured.init.signal instanceof AbortSignal);
});
test('account mismatch makes zero fetch calls', async () => {
  let calls=0; const rpc=boundRpc(async()=>{calls++;return new Response('[]');},async()=>({user:{id:'B'},access_token:'synthetic-B'}));
  await assert.rejects(rpc('get_onboarding_reminder_status',{},new AbortController().signal)); assert.equal(calls,0);
});
test('RPC deadline aborts fetch, exposes only fixed error, and never retries', async () => {
  let calls=0,signal;
  const rpc=boundRpc((_url,init)=>{calls++;signal=init.signal;return new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(Error('secret'))));},undefined,15);
  await assert.rejects(rpc('withdraw_onboarding_reminder',{},new AbortController().signal),e=>!e.message.includes('secret'));
  assert.equal(calls,1); assert.equal(signal.aborted,true);
});
test('pre-aborted operation cannot read session or send', async () => {
  let reads=0; const signal=new AbortController();signal.abort();
  const rpc=boundRpc(async()=>{throw Error('no fetch');},async()=>{reads++;return null;});
  await assert.rejects(rpc('get_onboarding_reminder_status',{},signal.signal));assert.equal(reads,0);
});
test('late session read after cancellation cannot start a request', async () => {
  const pending=deferred();let calls=0;
  const rpc=boundRpc(async()=>{calls++;return new Response('[]');},()=>pending.promise);
  const signal=new AbortController();const action=rpc('get_onboarding_reminder_status',{},signal.signal);signal.abort();
  await assert.rejects(action);pending.resolve({user:{id:ID},access_token:'late'});await tick();assert.equal(calls,0);
});

test('native listeners are attached before registration and removed afterward', async () => {
  const calls=[]; let deliver;
  const native={token:async cb=>{deliver=cb;calls.push('token');return{remove:async()=>calls.push('removeToken')};},error:async()=>{calls.push('error');return{remove:async()=>calls.push('removeError')};},register:async()=>{calls.push('register');deliver(TOKEN);}};
  assert.equal(await registerReminderToken(new AbortController().signal,native,100),TOKEN);
  assert.deepEqual(calls,['token','error','register','removeToken','removeError']);
});
test('native timeout cleans listeners and does not leave registration pending', async () => {
  let removed=0;
  const native={token:async()=>({remove:async()=>removed++}),error:async()=>({remove:async()=>removed++}),register:()=>new Promise(()=>{})};
  await assert.rejects(registerReminderToken(new AbortController().signal,native,15));assert.equal(removed,2);
});
test('late listener handle after cancellation is still removed; register is never called', async () => {
  const pending=deferred(); let removed=0,registered=0;const signal=new AbortController();
  const native={token:()=>pending.promise,error:async()=>({remove:async()=>{}}),register:async()=>registered++};
  const action=registerReminderToken(signal.signal,native,100);signal.abort();await assert.rejects(action);
  pending.resolve({remove:async()=>removed++});await tick();assert.equal(removed,1);assert.equal(registered,0);
});
