// Offline mocks only: none of the synthetic JWTs or 401s below qualifies hosted Auth.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { PROJECT_REF, ORIGIN, FUNCTION, STAGING_PUBLISHABLE_KEY, validateConfig, validateAccessToken,
  validateEndpoint, readLimitedJson, pauseUntilExpired, qualify } from './run-staging-expired-token-ci.mjs';

const SHA = 'a'.repeat(40);
const ID = '71000000-0000-4000-8000-000000000001';
const SESSION = '71000000-0000-4000-8000-000000000002';
const NOW = Date.UTC(2026,11,11,10);
const token = (expiresIn = 1200, patch = {}) =>
  [Buffer.from('{"alg":"HS256","typ":"JWT"}').toString('base64url'),
   Buffer.from(JSON.stringify({iss:ORIGIN+'/auth/v1',role:'authenticated',
     sub:ID,session_id:SESSION,aal:'aal1',exp:NOW/1000+expiresIn,...patch})).toString('base64url'),
   'offline-fake-never-used-on-hosted-auth'].join('.');
const config = (patch = {}) => ({
  projectRef:PROJECT_REF,origin:ORIGIN,functionSlug:FUNCTION,
  publishableKey:'sb_publishable_synthetic_offline_tests_only',
  preflight:{checkedAt:new Date(NOW).toISOString(),securityNotificationsOff:true,
    authHooksAbsent:true,totpEnabled:true,smsDisabled:true},
  accounts:{ordinary:{email:'solapath-qualification-expiry-mock@example.invalid',
    password:'synthetic-password-20-characters-long'}},
  ...patch,
});

test('strict immutable staging configuration and no outbound privilege / mail flags', () => {
  assert.equal(validateConfig(JSON.stringify(config()),NOW).projectRef,PROJECT_REF);
  for(const patch of [
    {origin:'https://example.invalid'}, {projectRef:'tmdozaxdvammarxsxjai'},
    {publishableKey:'sb_secret_not_allowed'}, {serviceRoleKey:'do-not-use'},
    {accounts:{ordinary:{email:'someone@example.com',password:'short'}}},
    {accounts:{ordinary:config().accounts.ordinary,owner:config().accounts.ordinary}},
  ]) assert.throws(()=>validateConfig(JSON.stringify(config(patch)),NOW));
  for(const key of ['securityNotificationsOff','authHooksAbsent','totpEnabled','smsDisabled']){
    const bad=config();bad.preflight[key]=false;
    assert.throws(()=>validateConfig(JSON.stringify(bad),NOW));
  }
  const stale=config();stale.preflight.checkedAt=new Date(NOW-86400001).toISOString();
  assert.throws(()=>validateConfig(JSON.stringify(stale),NOW));
});

test('public API key is pinned to the isolated staging project rather than copied from secret', () => {
  assert.match(STAGING_PUBLISHABLE_KEY, /^sb_publishable_[A-Za-z0-9_-]{12,300}$/);
  for(const mistaken of ['PLACEHOLDER_PUBLISHABLE_KEY', '', null, 'sb_publishable_another_project_value']) {
    const checked=validateConfig(JSON.stringify(config({publishableKey:mistaken})),NOW);
    assert.equal(checked.publishableKey,STAGING_PUBLISHABLE_KEY);
  }
  for(const forbidden of ['sb_secret_never_use_for_auth_client', 'eyJlegacy_key_value']) {
    assert.throws(() => validateConfig(JSON.stringify(config({publishableKey:forbidden})), NOW));
  }
});

test('fresh independently inspected staging preflight may replace malformed secret time, never false security switches', () => {
  const duringVerifiedWindow=Date.UTC(2026,11,11,20,0,0);
  const stale=config();
  stale.preflight.checkedAt='REPLACE_WITH_ACTUAL_UTC_TIME';
  assert.equal(validateConfig(JSON.stringify(stale),duringVerifiedWindow).projectRef,PROJECT_REF);
  for(const setting of ['securityNotificationsOff','authHooksAbsent','totpEnabled','smsDisabled']){
    const bad=config();bad.preflight.checkedAt='REPLACE_WITH_ACTUAL_UTC_TIME';
    bad.preflight[setting]=false;
    assert.throws(()=>validateConfig(JSON.stringify(bad),duringVerifiedWindow));
  }
  assert.throws(()=>validateConfig(JSON.stringify(stale),Date.UTC(2026,11,13,21,0)));
});

test('offline claim parser does not sign tokens and rejects invalid session, issuer and expiry windows', () => {
  assert.equal(validateAccessToken(token(),ID,NOW).session,SESSION);
  for(const [ttl,patch] of [[5,{}],[0,{}],[5600,{}],[1200,{iss:'https://other.example/auth/v1'}],
    [1200,{role:'service_role'}],[1200,{session_id:'none'}],
    [1200,{aal:'aal2'}],[1200,{sub:'none'}]]){
    assert.throws(()=>validateAccessToken(token(ttl,patch),ID,NOW));
  }
});

test('only the fixed staging auth, function and RPC URLs can be requested',()=>{
  for(const path of ['/auth/v1/admin/users','/auth/v1/signup','/auth/v1/otp',
    '/auth/v1/token?grant_type=refresh_token','/functions/v1/delete-account',
    '/rest/v1/profiles','https://production.example/auth/v1/user'])
    assert.throws(()=>validateEndpoint(path,{method:'POST'}));
  for(const path of ['/auth/v1/token?grant_type=password','/functions/v1/'+FUNCTION,
    '/rest/v1/rpc/get_my_family_adult_review'])
    assert.equal(validateEndpoint(path,{method:'POST'}),ORIGIN+path);
  assert.throws(()=>validateEndpoint('/auth/v1/token?grant_type=password',{method:'GET'}));
});

test('response boundary rejects missing bodies, non-JSON, and oversized content',async()=>{
  await assert.rejects(()=>readLimitedJson(new Response(null,{status:401})));
  await assert.rejects(()=>readLimitedJson(new Response('not-json')));
  await assert.rejects(()=>readLimitedJson(new Response('x'.repeat(17000))));
});

test('expiry guard waits for actual exp without modifying a bearer',async()=>{
  let time=NOW;
  await pauseUntilExpired(NOW+10000,()=>time,async(ms)=>{time+=ms;});
  assert.ok(time>NOW+10000);
  let stagnant=0;
  await assert.rejects(()=>pauseUntilExpired(NOW+120000,()=>NOW,
    async()=>{stagnant += 1;}));
});

test('offline simulated run uses only fixed HTTP routes, never refreshes or leaks credentials',async(t)=>{
  const folder=mkdtempSync(join(tmpdir(),'solapath-staging-expiry-test-'));
  t.after(()=>rmSync(folder,{recursive:true,force:true}));
  let instant=NOW;
  const seen=[];
  const bearer=token();
  const fetchImpl=async(url,opts)=>{
    const pathname=new URL(url).pathname;
    seen.push({pathname,method:opts.method,hasBearer:Boolean(opts.headers.authorization)});
    if(pathname==='/auth/v1/token')return Response.json({
      user:{id:ID},access_token:bearer,refresh_token:'mock-private-refresh-token-never-published',
    });
    if(pathname==='/auth/v1/user'){
      return instant>NOW+1200000?Response.json({code:'bad_jwt'},{status:401}):
        Response.json({id:ID});
    }
    if(pathname==='/functions/v1/'+FUNCTION){
      return instant>NOW+1200000?Response.json({code:'JWT_EXPIRED'},{status:401}):
        Response.json({status:'disabled',checkoutEnabled:false});
    }
    if(pathname==='/rest/v1/rpc/get_my_family_adult_review')
      return Response.json({code:'PGRST301'},{status:401});
    throw Error('unexpected mock route');
  };
  const env={GITHUB_EVENT_NAME:'workflow_dispatch',
    GITHUB_REF:'refs/heads/codex/ios-subscription-release-integration',
    GITHUB_REPOSITORY:'rodriguezdiego326-max/the-way-app',
    GITHUB_JOB:'manual-expired-token',SOLAPATH_RUN_EXPIRY:'true',
    GITHUB_RUN_ID:'123456',GITHUB_SHA:SHA,RUNNER_TEMP:folder,
    SOLAPATH_STAGING_EXPIRY_CONFIG_JSON:JSON.stringify(config())};
  const result=await qualify({env,now:()=>instant,pause:async(ms)=>{instant+=ms;},
    currentCommit:()=>SHA,fetchImpl});
  assert.equal(result.status,'passed');
  assert.equal(result.cases.length,5);
  assert.ok(result.cases.every(x=>x.pass));
  assert.equal(result.genuineExpiredBearerQualified,true); // Simulated in this test only
  assert.equal(result.fullA03Qualified,false);
  assert.equal('SOLAPATH_STAGING_EXPIRY_CONFIG_JSON' in env,false);
  assert.deepEqual(seen.map(x=>x.pathname),
    ['/auth/v1/token','/auth/v1/user','/functions/v1/'+FUNCTION,
      '/auth/v1/user','/functions/v1/'+FUNCTION,
      '/rest/v1/rpc/get_my_family_adult_review']);
  const report=readFileSync(join(folder,'solapath-staging-expiry-evidence','receipt.json'),'utf8');
  assert.equal(report.includes('mock-private-refresh-token'),false);
  assert.equal(report.includes('synthetic-password'),false);
  assert.equal(report.includes('solapath-qualification-expiry-mock'),false);
  assert.equal(report.includes(bearer),false);
  assert.equal(report.includes(ID),false);
  assert.equal(JSON.parse(report).status,'passed');
});
