import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parse} from 'yaml';
import {configuration, checkKey, checkBytes, restrictedFetch, origin} from './build-staging-ios.mjs';

const key = 'sb_publishable_' + 'fixture'.repeat(5);
const config = {
  CM_BRANCH: 'codex/ios-subscription-release-integration', BUNDLE_ID: 'com.rfgforge.solapath.staging',
  SOLAPATH_STAGING_PROJECT: 'axlfbhiedcrefyffmfvs', SOLAPATH_STAGING_PUBLISHABLE_KEY: key,
};
const fixture = {email: 'test-deletion@example.invalid', app_metadata: {solapath_fixture: 'deletion-v1'}};
const post = data => ({method:'POST', body:JSON.stringify(data)});
const auth = origin + '/auth/v1/';

test('staging is manual, separately provisioned and cannot publish', () => {
  const job = parse(readFileSync('codemagic.yaml', 'utf8')).workflows['solapath-ios-staging-recovery'];
  assert.deepEqual(job.environment.groups, ['solapath_staging_ios_client']);
  assert.equal(job.environment.ios_signing.bundle_identifier, config.BUNDLE_ID);
  assert.equal(job.environment.vars.BUNDLE_ID, config.BUNDLE_ID);
  assert.equal(job.environment.vars.SOLAPATH_STAGING_PROJECT, config.SOLAPATH_STAGING_PROJECT);
  assert.deepEqual(job.artifacts, ['verified-staging-ios/SOLAPATH-Staging.ipa']);
  assert.ok(!('publishing' in job) && !('triggering' in job));
  assert.doesNotMatch(JSON.stringify(job.scripts), /enable-internal-checkout|app-store-connect publish|--upload/);
});

test('no inherited client, server, other branch, project or privileged key', () => {
  assert.equal(configuration(config), key);
  for (const override of [{CM_BRANCH:'main'}, {BUNDLE_ID:'other'}, {SOLAPATH_STAGING_PROJECT:'other'},
    {VITE_SUPABASE_URL:origin}, {VITE_ENCODER_GATEWAY_ENABLED:'true'}, {SUPABASE_SERVICE_ROLE_KEY:'x'},
    {SOLAPATH_STAGING_PUBLISHABLE_KEY:'sb_secret_' + 'x'.repeat(20)}]) {
    assert.throws(() => configuration({...config, ...override}));
  }
});

test('an opaque key requires acceptance from only the pinned settings endpoint', async () => {
  const response = {url:origin+'/auth/v1/settings', status:200, json:async()=>({external:{email:true}})};
  await checkKey(key, async (url, options) => {
    assert.equal(url, response.url);
    assert.equal(options.redirect, 'error');
    return options.headers.apikey === key ? response : {...response, status:401};
  });
  await assert.rejects(checkKey(key, async()=>response),/invalid-key control/);
  for (const override of [{status:401}, {url:'https://other.invalid'}, {redirected:true},
    {json:async()=>({external:{email:false}})}]) {
    await assert.rejects(checkKey(key, async(_, options)=>options.headers.apikey === key
      ? {...response, ...override} : {...response, status:401}));
  }
});

test('UTF-8 and UTF-16 package checks reject other hosts, secrets, keys, old storage and gateway', () => {
  checkBytes(Buffer.from(origin + ' ' + key), key);
  for (const str of ['other.supabase.co','*.supabase.co', origin+'.other', key+'x', 'sb_secret_'+'x'.repeat(22),
    'solapath_auth_', 'test.railway.app','encoder.solapath.app']) {
    for (const enc of ['utf8','utf16le']) assert.throws(()=>checkBytes(Buffer.from(str,enc),key));
  }
});

test('the native client only accepts disposable fixture sessions and sends the bounded routes', async () => {
  const requests = [];
  const send = restrictedFetch(origin, async req=>{
    assert.equal(req.redirect,'error');
    assert.equal(req.credentials,'omit');
    requests.push(req.url);
    return Response.json(req.url.includes('/token?') ? {user:fixture} : fixture);
  });
  await send(auth+'token?grant_type=password', post({email:fixture.email,password:'fixture'}));
  await send(auth+'token?grant_type=refresh_token', post({refresh_token:'fixture'}));
  await send(auth+'user');
  await send(origin+'/rest/v1/profiles?select=id');
  await send(origin+'/functions/v1/delete-account',post({appVersion:'test'}));
  await send(auth+'logout?scope=local',post({}));
  assert.equal(requests.length,6);
  const wrong = restrictedFetch(origin, async()=>Response.json({user:{email:fixture.email}}));
  await assert.rejects(wrong(auth+'token?grant_type=password',post({email:fixture.email,password:'fixture'})),
    /staging_ios_fixture_required/);
});

test('signup, phone, nonfixture emails, OTP, mail, gateway, other writes and other hosts fail locally', async () => {
  let calls=0;
  const send = restrictedFetch(origin,async()=>{ calls++; });
  for (const path of ['signup','otp','recover','resend','invite','admin/users','verify']) {
    await assert.rejects(send(auth+path,post({})), /request_denied/);
  }
  for (const body of [{phone:'invalid'}, {email:'real@example.org'}, {email:fixture.email, phone:'invalid'}]) {
    await assert.rejects(send(auth+'token?grant_type=password',post({...body,password:'fixture'})), /request_denied/);
  }
  for (const path of [origin+'/rest/v1/profiles',origin+'/functions/v1/other','https://other.invalid/functions/v1/delete-account']) {
    await assert.rejects(send(path,post({})),/request_denied/);
  }
  for (const table of ['activity_notifications','walks','push_preferences']) {
    await assert.rejects(send(origin+'/rest/v1/'+table), /request_denied/);
  }
  assert.equal(calls,0);
});
