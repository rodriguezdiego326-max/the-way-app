import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {build} from 'esbuild';
import {JSDOM} from 'jsdom';
import {createClient} from '@supabase/supabase-js';
import {STAGING_PUBLISHABLE_KEY} from './run-staging-expired-token-ci.mjs';

const stage = 'https://axlfbhiedcrefyffmfvs.supabase.co';
const audience = 'solapath-staging-family-expiry-v1';
const options = {auth: {persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}};
const client = createClient(stage, STAGING_PUBLISHABLE_KEY, options);
const require = createRequire(import.meta.url);
let phase = 'oidc';
let sessionStarted = false;
let root;
let act;
let dom;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function bootstrap() {
  const request = new URL(process.env.ACTIONS_ID_TOKEN_REQUEST_URL);
  assert.ok(request.protocol === 'https:' && request.hostname.endsWith('.actions.githubusercontent.com'));
  request.searchParams.set('audience', audience);
  const oidc = await fetch(request, {
    headers:{Authorization:'Bearer '+process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN},
    redirect:'error',signal:AbortSignal.timeout(15000),
  });
  if (!oidc.ok) throw Error('oidc_http_' + oidc.status);
  const {value} = await oidc.json();
  phase = 'fixture_auth';
  const response = await fetch(stage+'/functions/v1/staging-family-expiry-fixture', {
    method:'POST',headers:{Authorization:'Bearer '+value,apikey:STAGING_PUBLISHABLE_KEY},
    redirect:'error',signal:AbortSignal.timeout(30000),
  });
  if (!response.ok) {
    const status = (await response.json().catch(()=>null))?.status;
    const statusName = ['fixture_closed','fixture_account_unavailable','fixture_session_unavailable',
      'fixture_arm_unavailable','fixture_unavailable','unauthorized'].includes(status) ? status : 'unknown';
    throw Error('fixture_http_' + response.status + '_' + statusName);
  }
  return response.json();
}

async function renderedScreen() {
  dom = new JSDOM('<div id="root"></div>',{url:'https://staging-app.example.invalid'});
  for (const key of ['window','document','navigator','HTMLElement','Node']) Object.defineProperty(
    globalThis,key,{value:key==='window'?dom.window:dom.window[key],configurable:true});
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.__familyExpiryStageClient = client;
  const {createElement,act:renderAct} = await import('react');
  const {createRoot} = await import('react-dom/client');
  act = renderAct;
  const imports = {
    '@/lib/i18n': "export const useLanguage=()=>({language:'en'});",
    '@/lib/supabase': 'export const supabase=globalThis.__familyExpiryStageClient;',
    '@/lib/privacyConfig':'export const openPrivacyPolicy=()=>{};',
    '@/lib/appAdminEngine':'export const getAppAdminRole=async()=>null;',
    '@capacitor/core': "export const Capacitor={getPlatform:()=> 'web'};export const registerPlugin=()=>({});",
    '@capacitor/browser': 'export const Browser={open:async()=>{throw Error("unexpected_external_link")}};',
  };
  const built = await build({
    entryPoints:['src/screens/MembershipScreen.tsx'],bundle:true,write:false,format:'esm',
    platform:'node',mainFields:['module','main'],jsx:'automatic',
    define:{'import.meta.env':JSON.stringify({MODE:'staging-recovery',VITE_SUPABASE_URL:stage})},
    plugins:[{name:'staging-e2e',setup(b){
      b.onResolve({filter:/^react(?:\/|$)/},args=>({path:pathToFileURL(require.resolve(args.path)).href,external:true}));
      b.onResolve({filter:/^(@\/|@capacitor\/)/},args=>{
        if (imports[args.path]) return {path:args.path,namespace:'staging-e2e'};
        if (args.path.startsWith('@/')) return b.resolve(resolve('src',args.path.slice(2)),{kind:args.kind});
      });
      b.onLoad({filter:/.*/,namespace:'staging-e2e'},args=>({contents:imports[args.path],loader:'js'}));
    }}],
  });
  const {default:Screen}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].text).toString('base64'));
  root=createRoot(document.getElementById('root'));
  await act(async()=>root.render(createElement(Screen,{onBack:()=>{}})));
}

async function waitForPlan(expected, deadline) {
  while (Date.now()<deadline) {
    const badge = document.querySelector('[data-testid="staging-membership-plan"]');
    if (badge?.textContent?.trim() === expected) return true;
    await act(async()=>{await sleep(150);});
  }
  return false;
}
const checkoutLocked = () => [...document.querySelectorAll('button')]
  .some(button=>button.textContent==='Subscriptions coming soon' && button.disabled);

try {
  const fixture = await bootstrap();
  const authorization = await client.auth.setSession({
    access_token:fixture.accessToken,refresh_token:fixture.refreshToken,
  });
  assert.ok(!authorization.error && authorization.data.user?.id === fixture.accountId);
  sessionStarted=true;
  const expiry = Date.parse(fixture.expiresAt);
  assert.ok(expiry>Date.now());
  phase = 'pre_expiry_rpc';
  const before = await client.rpc('get_my_staging_sandbox_membership');
  assert.equal(before.error,null);
  assert.equal(before.data?.plan,'family');
  assert.equal(before.data?.familyAccess,true);
  phase = 'pre_expiry_screen';
  await renderedScreen();
  assert.ok(await waitForPlan('Sandbox plan: Family Monthly', expiry-1500));
  assert.ok(checkoutLocked());
  console.log(JSON.stringify({phase:'before_expiration',appPlan:'Family Monthly',familyAccess:true,expiresAt:fixture.expiresAt}));

  phase = 'post_expiry_screen';
  assert.ok(await waitForPlan('Sandbox plan: Free',expiry+20000));
  assert.ok(checkoutLocked());
  phase = 'post_expiry_rpc';
  const after = await client.rpc('get_my_staging_sandbox_membership');
  assert.equal(after.error,null);
  assert.equal(after.data?.plan,'free');
  assert.equal(after.data?.familyAccess,false);
  assert.equal(after.data?.expiresAt,before.data?.expiresAt);
  assert.equal((await client.auth.getSession()).data.session?.user.id,fixture.accountId);
  const anonymous = await createClient(stage,STAGING_PUBLISHABLE_KEY,options).rpc('get_my_staging_sandbox_membership');
  assert.ok(anonymous.error);
  phase = 'session_signout';
  assert.equal((await client.auth.signOut({scope:'local'})).error,null);
  sessionStarted=false;
  console.log(JSON.stringify({status:'STAGING_MEMBERSHIP_DOWNGRADE_VERIFIED',appPlan:'Free',
    familyAccess:false,serverEvaluatedAt:after.data.evaluatedAt,checkoutLocked:true,anonymousDenied:true,sameAccount:true}));
} catch (error) {
  const detail = /^(fixture_http_[1-5][0-9]{2}_[a-z_]+|oidc_http_[1-5][0-9]{2})$/.test(error?.message ?? '') ? error.message : undefined;
  console.error(JSON.stringify({status:'STAGING_MEMBERSHIP_DOWNGRADE_STOPPED',phase,detail}));
  process.exitCode=1;
} finally {
  if (root) await act(async()=>root.unmount());
  if (sessionStarted) await client.auth.signOut({scope:'local'}).catch(()=>{});
  dom?.window.close();
}
