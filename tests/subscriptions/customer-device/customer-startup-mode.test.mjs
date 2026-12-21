// Source-level regression for the post-authenticated startup transition.
// Runs without npm, network, actual customer records or iOS signing. The
// isolation build's real socket constructor and actual activity hook are used;
// an instrumented SDK channel replaces the SDK/React/native runtime.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
import {runInNewContext} from 'node:vm';

const root = new URL('../../../', import.meta.url);
const read = name => readFileSync(new URL(name, root), 'utf8');
const app = read('src/App.tsx');
const push = read('src/lib/pushNotifications.ts');
const builder = read('scripts/build-customer-device-web.mjs');
const hook = read('src/hooks/useActivityUnread.ts');
const engine = read('src/lib/activityEngine.ts');
const boundary = read('src/components/ErrorBoundary.tsx');
const mode = builder.match(/options\.mode\s*=\s*'([^']+)'/)?.[1];
const fixture = {user:{id:'synthetic-fixture'}};
const modeChecks = app.match(/^const staging(?:CustomerDevice|Recovery) = .*;$/gm)?.join('\n');
const activityScope = app.match(/useActivityUnread\(\s*([^,]+),\s*renderAuthGeneration,/s)?.[1];
assert.ok(modeChecks);
assert.ok(activityScope);
const withEnv = body => body.replaceAll('import.meta.env?.MODE','buildMode');
const resolveScope = (buildMode, authLoading=false, session=fixture) =>
  runInNewContext(withEnv(modeChecks+'\n'+activityScope), {buildMode,authLoading,session});
const socket = builder.match(/class CustomerDeviceDeniedSocket \{[^\n]+\}/)?.[0];
assert.ok(socket);
const DeniedSocket = runInNewContext('('+socket+')');
const engineFunction=engine.slice(engine.indexOf('export function subscribeToActivity('));
assert.ok(engineFunction.startsWith('export function subscribeToActivity('));
const hookFunction=hook.split('\n').filter(line=>!line.startsWith('import ')).join('\n');
const source = stripTypeScriptTypes([engineFunction,hookFunction].join('\n').replaceAll('export function ', 'function '));

function invokeActivity(userId, Socket) {
  let attempts=0, refreshes=0, subscriptions=0, removals=0, visible=0;
  const supabase={
    channel(){
      attempts++;
      return {
        on(){return this;},
        subscribe(){new Socket();subscriptions++;return this;},
      };
    },
    async removeChannel(){removals++;},
  };
  let teardown;
  const context={
    userId, supabase,
    useCallback: cb=>cb,
    useEffect: cb=>{teardown=cb();},
    useRef: current=>({current}),
    useState: ()=>[null,()=>{}],
    fetchUnreadCounts: async()=>{refreshes++;return {};},
    document:{addEventListener(){visible++;},removeEventListener(){visible--;}},
  };
  runInNewContext(source+'\nuseActivityUnread(userId, 1);',context);
  teardown?.();
  return {attempts,refreshes,subscriptions,removals,visible};
}

test('actual customer-device mode keeps the declared realtime denial without aborting post-login entry',()=>{
  assert.equal(mode,'staging-customer-device');
  assert.throws(()=>new DeniedSocket(), /customer_fixture_realtime_disabled/);
  const scopedActivityUser = resolveScope(mode);
  let effects;
  assert.doesNotThrow(()=>{effects=invokeActivity(scopedActivityUser,DeniedSocket);});
  assert.equal(scopedActivityUser,null);
  assert.deepEqual(effects,{attempts:0,refreshes:0,subscriptions:0,removals:0,visible:0});
});

test('activity still works in regular signed-in mode and never runs before authentication',()=>{
  assert.equal(resolveScope('production'),fixture.user.id);
  class PermittedSocket {}
  assert.deepEqual(invokeActivity(resolveScope('production'),PermittedSocket),{attempts:1,refreshes:1,subscriptions:1,removals:1,visible:0});
  for(const buildMode of ['production','staging-recovery',mode]){
    assert.equal(resolveScope(buildMode,true),null);
    assert.equal(resolveScope(buildMode,false,null),null);
  }
  assert.equal(resolveScope('staging-recovery'),null);
});

test('actual app entry bounds the isolated profile read and skips receipt recovery',()=>{
  for(const buildMode of ['staging-recovery',mode]){
    assert.equal(runInNewContext(withEnv(modeChecks+'\nstagingRecovery'),{buildMode}),true);
  }
  assert.equal(runInNewContext(withEnv(modeChecks+'\nstagingRecovery'),{buildMode:'production'}),false);
  assert.match(app,/if \(!stagingRecovery\) return query\.maybeSingle\(\)/);
  assert.match(app,/staging_profile_timeout/);
  assert.match(app,/if \(stagingRecovery \|\| !signedInUserId\) return;\s*return watchCustomerRecovery\(signedInUserId\)/);
  assert.match(app,/setAppState\('app'\);\s*\/\/ Intro and full guide/);
});

test('isolated push support is disabled before accessing native push and normal iOS still reports support',()=>{
  const fn=push.match(/export function isPushSupported\(\): boolean \{[\s\S]*?\n\}/)?.[0];
  assert.ok(fn);
  const body=stripTypeScriptTypes(withEnv(fn.replace('export function','function')))+'\nisPushSupported()';
  for(const buildMode of ['staging-recovery',mode]){
    assert.equal(runInNewContext(body,{buildMode,Capacitor:{isNativePlatform(){throw Error('native push invoked');}}}),false);
  }
  assert.equal(runInNewContext(body,{buildMode:'production',Capacitor:{isNativePlatform:()=>true,getPlatform:()=> 'ios'}}),true);
});

test('only customer fixture startup gets a localized private error boundary and retry, not raw error detail',()=>{
  assert.match(app,/stagingCustomerDevice \? <CustomerDeviceStartupGuard>\{startup\}<\/CustomerDeviceStartupGuard> : startup/);
  assert.match(app,/<ErrorBoundary safeFallback=\{safeFallback\}>\{children\}<\/ErrorBoundary>/);
  assert.match(app,/No se pudo iniciar SOLAPATH/);
  assert.match(app,/Could not start SOLAPATH/);
  assert.match(boundary,/this\.props\.safeFallback\?\.message \?\? this\.state\.message/);
  assert.match(boundary,/if \(this\.props\.safeFallback\) \{[\s\S]*?console\.error\('\[ErrorBoundary\] Isolated startup failed'\);/);
  assert.match(boundary,/onClick=\{\(\) => this\.setState\(\{ hasError: false, message: '' \}\)\}/);
});
