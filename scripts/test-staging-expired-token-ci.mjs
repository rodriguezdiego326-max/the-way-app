// Offline mocks only: none of the synthetic JWTs or 401s below qualifies hosted Auth.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { PROJECT_REF, ORIGIN, FUNCTION, validateConfig, validateAccessToken,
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
