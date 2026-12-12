// Offline mocks only: none of the synthetic JWTs or 401s below qualifies hosted Auth.
import test from 'node:test';
import { consistentReceipt } from './check-staging-expiry-receipt.mjs';
import './test-expired-bearer-evidence.mjs';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { PROJECT_REF, ORIGIN, FUNCTION, STAGING_PUBLISHABLE_KEY, validateConfig, validateAccessToken,
  validateEndpoint, readLimitedJson, pauseUntilExpired, qualify } from './run-staging-expired-token-ci.mjs';

const SHA = 'a'.repeat(40);
const ID = '71000000-0000-4000-8000-000000000001';
const SESSION = '71000000-0000-4000-8000-000000000002';
const NOW = Date.UTC(2026,11,13,10);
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

test('unaltered Run 15 evidence remains blocked after diagnostic improvements',()=>{
  const raw=readFileSync(new URL('../tests/subscriptions/evidence/STAGING-EXPIRY-RUN-48897827768/receipt.json',import.meta.url),'utf8');
  const receipt=JSON.parse(raw);
  assert.equal(consistentReceipt(raw,'48897827768','d3957cc5f48b6ea46d3323b2fdb3955794c692a0'),false);
  assert.equal(receipt.status,'blocked');
  assert.equal(receipt.cases[3].reason,'unclassified_denial');
  assert.deepEqual(receipt.cases.map(c=>c.pass),[true,true,true,false,true]);
  assert.equal(receipt.genuineExpiredBearerQualified,false);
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
  const duringVerifiedWindow=Date.UTC(2026,11,11,23,0,0);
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

test('response boundary preserves only fixed gateway codes, never arbitrary headers', async () => {
  for (const code of ['UNAUTHORIZED_ASYMMETRIC_JWT', 'UNAUTHORIZED_LEGACY_JWT',
    'UNAUTHORIZED_NO_AUTH_HEADER', 'UNAUTHORIZED_INVALID_JWT_FORMAT',
    'UNAUTHORIZED_UNSUPPORTED_TOKEN_ALGORITHM', 'private sentinel', 'JWT_EXPIRED',
    'UNAUTHORIZED_ASYMMETRIC_JWT, private sentinel']) {
    const response = await readLimitedJson(Response.json({message:'Invalid JWT'}, {
      status:401, headers:{'sb-error-code':code, authorization:'private sentinel',
        'set-cookie':'private sentinel', 'x-provider-detail':'private sentinel'},
    }));
    const allowed = code.startsWith('UNAUTHORIZED_') && !code.includes(',');
    assert.deepEqual(response, {status:401,body:{message:'Invalid JWT'},
      ...(allowed ? {gatewayErrorCode:code} : {})});
    assert.ok(!JSON.stringify(response).includes('private sentinel'));
  }
});

test('expiry guard waits for actual exp without modifying a bearer',async()=>{
  let time=NOW;
  await pauseUntilExpired(NOW+10000,()=>time,async(ms)=>{time+=ms;});
  assert.ok(time>NOW+10000);
  let stagnant=0;
  await assert.rejects(()=>pauseUntilExpired(NOW+120000,()=>NOW,
    async()=>{stagnant += 1;}));
  assert.equal(stagnant,600);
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
      return instant>NOW+1200000?Response.json({error_code:'bad_jwt',msg:'invalid JWT: unable to parse or verify signature, token has invalid claims: token is expired'},{status:403}):
        Response.json({id:ID});
    }
    if(pathname==='/functions/v1/'+FUNCTION){
      return instant>NOW+1200000?Response.json({code:'JWT_EXPIRED'},{status:401}):
        Response.json({status:'disabled',checkoutEnabled:false});
    }
    if(pathname==='/rest/v1/rpc/get_my_family_adult_review')
      return Response.json({code:'PGRST301',message:'JWT expired'},{status:401});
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
  assert.equal(consistentReceipt(report,env.GITHUB_RUN_ID,SHA),true);
  assert.equal(consistentReceipt(report,'98765',SHA),false);
  assert.equal(consistentReceipt(report,env.GITHUB_RUN_ID,'b'.repeat(40)),false);
  for (const mutate of [
    r => r.cases.pop(), r => r.cases.reverse(), r => r.cases.push(r.cases[0]),
    r => r.cases[2].reason = 'unclassified_denial', r => r.cases[3].httpStatus = 200,
    r => r.cases[4].pass = false, r => r.cases[0].raw = 'private sentinel',
    r => r.fullA03Qualified = true, r => r.dashboardUserDeletionVerified = true,
    r => r.projectRef = 'different', r => r.expiryMarginMs = 4000,
  ]) {
    const edited = JSON.parse(report);
    mutate(edited);
    assert.equal(consistentReceipt(JSON.stringify(edited,null,2)+'\n',env.GITHUB_RUN_ID,SHA),false);
  }
});

// Exercise the complete runner and the on-disk receipt with one faulty layer at a time.
for (const [label,index,fault,reason] of [
  ['generic 403',3,()=>Response.json({msg:'private sentinel'},{status:403}),'unclassified_denial'],
  ['network failure',3,()=>{ throw Error('private sentinel'); },'request_failed'],
  ['invalid JSON',3,()=>new Response('private sentinel',{status:403}),'malformed_response'],
  ['handler denial',4,()=>Response.json({status:'unauthorized'},{status:401}),'unclassified_denial'],
  ['generic asymmetric gateway denial',4,()=>Response.json({code:'UNAUTHORIZED_ASYMMETRIC_JWT',message:'Invalid JWT'},{status:401}),'gateway_asymmetric_jwt_rejected'],
  ['generic legacy gateway denial',4,()=>Response.json({code:'UNAUTHORIZED_LEGACY_JWT',message:'Invalid JWT'},{status:401}),'gateway_legacy_jwt_rejected'],
  ['allowlisted gateway header',4,()=>Response.json({code:401,message:'Invalid JWT'},{status:401,headers:{'sb-error-code':'UNAUTHORIZED_ASYMMETRIC_JWT'}}),'gateway_asymmetric_jwt_rejected'],
  ['unknown gateway header',4,()=>Response.json({code:401,message:'private sentinel'},{status:401,headers:{'sb-error-code':'private sentinel'}}),'unclassified_denial'],
  ['conflicting gateway header',4,()=>Response.json({code:'JWT_EXPIRED'},{status:401,headers:{'sb-error-code':'UNAUTHORIZED_ASYMMETRIC_JWT'}}),'inconsistent_response'],
  ['asymmetric gateway denial',4,()=>Response.json({code:'UNAUTHORIZED_ASYMMETRIC_JWT',
    message:'Invalid JWT'},{status:401,headers:{'sb-error-code':'UNAUTHORIZED_ASYMMETRIC_JWT',
      'x-provider-detail':'private sentinel'}}),'gateway_asymmetric_jwt_rejected'],
  ['accepted expired RPC',5,()=>Response.json({data:'private sentinel'}),'unexpected_success'],
  ['accepted expired Auth',3,()=>Response.json({id:ID}),'unexpected_success'],
  ['accepted expired Edge',4,()=>Response.json({status:'disabled'}),'unexpected_success'],
  ['explicit expiry',-1,null,null],
]) test('runner records all three layers after ' + label, async t => {
  const folder = mkdtempSync(join(tmpdir(),'a03-offline-'));
  t.after(()=>rmSync(folder,{recursive:true,force:true}));
  const env = {
    GITHUB_EVENT_NAME:'workflow_dispatch', GITHUB_RUN_ID:'1234', GITHUB_SHA:SHA,
    GITHUB_REF:'refs/heads/codex/ios-subscription-release-integration',
    GITHUB_REPOSITORY:'rodriguezdiego326-max/the-way-app', GITHUB_JOB:'manual-expired-token',
    SOLAPATH_RUN_EXPIRY:'true', RUNNER_TEMP:folder,
    SOLAPATH_STAGING_EXPIRY_CONFIG_JSON:JSON.stringify(config()),
  };
  const bearer = token(120);
  const seen = [];
  let time = NOW;
  const fetchImpl = async (url,opts) => {
    const i = seen.length;
    seen.push({url,opts,time});
    if (i === index) return fault();
    return Response.json([
      {access_token:bearer,user:{id:ID},refresh_token:'private sentinel'},
      {id:ID}, {status:'disabled',checkoutEnabled:false},
      {code:'bad_jwt',message:'token is expired'}, {code:'JWT_EXPIRED'},
      {code:'PGRST303',message:'JWT expired'},
    ][i],{status:i < 3 ? 200 : 401});
  };
  const report = await qualify({env,now:()=>time,pause:async ms=>{time+=ms;},currentCommit:()=>SHA,fetchImpl});
  assert.equal(seen.length,6);
  const edge = '/functions/v1/'+FUNCTION;
  const paths = ['/auth/v1/token?grant_type=password','/auth/v1/user',edge,
    '/auth/v1/user',edge,'/rest/v1/rpc/get_my_family_adult_review'];
  for (const [i,{url,opts,time:at}] of seen.entries()) {
    assert.equal(url,ORIGIN+paths[i]);
    assert.equal(opts.redirect,'error');
    assert.equal(opts.method,paths[i] === '/auth/v1/user' ? 'GET' : 'POST');
    assert.ok(opts.headers.apikey === STAGING_PUBLISHABLE_KEY);
    assert.ok(opts.headers.authorization === (i ? 'Bearer '+bearer : undefined));
    if (i) assert.equal(opts.body,paths[i] === edge ? '{"action":"status"}' : i === 5 ? '{}' : undefined);
    if (i >= 3) assert.equal(at,NOW+120000+65000);
  }
  const raw = readFileSync(join(folder,'solapath-staging-expiry-evidence','receipt.json'),'utf8');
  for (const value of [bearer,ID,SESSION,'private sentinel','synthetic-password','example.invalid',STAGING_PUBLISHABLE_KEY]) {
    assert.ok(!raw.includes(value));
  }
  assert.deepEqual(JSON.parse(raw),report);
  assert.equal(consistentReceipt(raw,env.GITHUB_RUN_ID,SHA),index < 0);
  assert.equal(report.schemaVersion,2);
  assert.equal(report.status,index < 0 ? 'passed' : 'blocked');
  assert.equal(report.genuineExpiredBearerQualified,index < 0);
  assert.equal(report.fullA03Qualified,false);
  assert.equal(report.cases.length,5);
  if (index >= 0) assert.equal(report.cases[index-1].reason,reason);
  if (label === 'asymmetric gateway denial') {
    assert.equal(report.cases[3].gatewayErrorCode,'UNAUTHORIZED_ASYMMETRIC_JWT');
    assert.equal(report.cases[3].pass,false);
    assert.equal(report.genuineExpiredBearerQualified,false);
  }
  assert.deepEqual(report.cases.slice(2).map(c=>c.pass),[3,4,5].map(i=>i !== index));
});

test('invalid workflow metadata is omitted even on blocked preflight', async () => {
  const env = {GITHUB_RUN_ID:'private sentinel',GITHUB_SHA:'private sentinel'};
  let calls = 0;
  const report = await qualify({env,currentCommit:()=>SHA,fetchImpl:async()=>{calls++;}});
  assert.equal(calls,0);
  assert.equal(report.status,'blocked');
  assert.ok(!JSON.stringify(report).includes('private sentinel'));
});
