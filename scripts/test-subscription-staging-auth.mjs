// Offline guard/flow tests only. Mock JWTs and Auth responses below never leave
// this process and are not genuine Auth, MFA, or hosted qualification evidence.
import assert from 'node:assert/strict';
import test from 'node:test';
import { chmod, lstat, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { PROJECT_REF, ORIGIN, FUNCTION_SLUG, validateConfig, tokenClaims,
  readPrivateJson, writePrivateJson, validateRequest, guardedFetch, totp,
  checkResponse, invalidBearerDenied, resultFor, runPhase } from './verify-subscription-staging-auth.mjs';

const SUBJECT = '71000000-0000-4000-8000-000000000001';
const SESSION = '71000000-0000-4000-8000-000000000002';
const FACTOR = '71000000-0000-4000-8000-000000000003';
const SECRET = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
const NOW = Math.floor(Date.now() / 30000) * 30000 + 10000;
const email = 'solapath-qualification-offline-tests@example.invalid';
const password = 'synthetic-unit-password-never-used-remotely';
const refreshToken = 'synthetic-unit-refresh-must-never-print';
const key = 'sb_publishable_synthetic_offline_tests_only';
const config = () => ({
  projectRef: PROJECT_REF, origin: ORIGIN, functionSlug: FUNCTION_SLUG, publishableKey: key,
  preflight: { checkedAt: new Date(NOW).toISOString(), securityNotificationsOff: true,
    authHooksAbsent: true, totpEnabled: true, smsDisabled: true },
  accounts: { ordinary: { email, password } },
});
const jwt = (changes = {}) => [Buffer.from('{"alg":"HS256","typ":"JWT"}').toString('base64url'),
  Buffer.from(JSON.stringify({ iss: ORIGIN + '/auth/v1', role: 'authenticated', sub: SUBJECT,
    session_id: SESSION, aal: 'aal1', exp: Math.floor(NOW / 1000) + 3600, ...changes })).toString('base64url'),
  'offline-unverified-signature'].join('.');
async function privateDir(t) {
  const dir = await mkdtemp(join(tmpdir(), 'solapath-auth-guards-'));
  await chmod(dir, 0o700);
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}
test('configuration pins one project/function and accepts only publishable keys', () => {
  validateConfig(config(), NOW);
  for (const change of [
    { projectRef: 'tmdozaxdvammarxsxjai' }, { origin: 'https://tmdozaxdvammarxsxjai.supabase.co' },
    { functionSlug: 'arbitrary-admin-function' }, { publishableKey: 'sb_secret_not_allowed_here' },
    { serviceRoleKey: 'not-allowed-even-as-extra-property' },
  ]) assert.throws(() => validateConfig({ ...config(), ...change }, NOW));
});
test('fresh no-outbound observations and disposable synthetic credentials are mandatory', () => {
  for (const field of ['securityNotificationsOff', 'authHooksAbsent', 'totpEnabled', 'smsDisabled']) {
    const c = config(); c.preflight[field] = false;
    assert.throws(() => validateConfig(c, NOW));
  }
  const old = config(); old.preflight.checkedAt = new Date(NOW - 86400001).toISOString();
  assert.throws(() => validateConfig(old, NOW));
  const personal = config(); personal.accounts.ordinary.email = 'real-person@example.com';
  assert.throws(() => validateConfig(personal, NOW));
  const weak = config(); weak.accounts.ordinary.password = 'short';
  assert.throws(() => validateConfig(weak, NOW));
});
test('session guards reject wrong issuer/role/identity and expired or near-expiry tokens', () => {
  assert.equal(tokenClaims(jwt(), NOW).sub, SUBJECT);
  for (const changes of [{ iss: 'https://tmdozaxdvammarxsxjai.supabase.co/auth/v1' },
    { role: 'service_role' }, { sub: 'not-uuid' }, { session_id: null },
    { exp: Math.floor(NOW / 1000) - 1 }, { exp: Math.floor(NOW / 1000) + 60 }])
    assert.throws(() => tokenClaims(jwt(changes), NOW));
});
test('private state is external, owned, 0600 and atomically replaceable', async (t) => {
  const dir = await privateDir(t);
  const path = join(dir, 'state.json');
  await writePrivateJson(path, { value: 'first' });
  assert.equal((await lstat(path)).mode & 0o777, 0o600);
  await writePrivateJson(path, { value: 'second' });
  assert.deepEqual(await readPrivateJson(path), { value: 'second' });
  assert.equal(await readPrivateJson(join(dir, 'missing.json'), true), null);
  await assert.rejects(writePrivateJson(resolve('tests/subscriptions/private-auth-state.json'), {}));
});
test('private files reject loose permissions and symlink destinations', async (t) => {
  const dir = await privateDir(t);
  const path = join(dir, 'state.json');
  await writeFile(path, '{}', { mode: 0o644 });
  await assert.rejects(readPrivateJson(path));
  await chmod(path, 0o600);
  const link = join(dir, 'alias.json');
  await symlink(path, link);
  await assert.rejects(readPrivateJson(link));
  await assert.rejects(writePrivateJson(link, {}));
  await chmod(dir, 0o755);
  await assert.rejects(readPrivateJson(path));
});
test('transport blocks production/foreign origins and all admin/mail/SMS routes', () => {
  assert.throws(() => validateRequest(new Request(ORIGIN + '/auth/v1/user')), /request_object_not_supported/);
  for (const url of ['https://tmdozaxdvammarxsxjai.supabase.co/auth/v1/user',
    'https://example.com/auth/v1/user', ORIGIN + '/auth/v1/admin/users',
    ORIGIN + '/auth/v1/signup', ORIGIN + '/auth/v1/otp', ORIGIN + '/auth/v1/recover',
    ORIGIN + '/rest/v1/profiles', ORIGIN + '/functions/v1/arbitrary']) {
    assert.throws(() => validateRequest(url, { method: 'POST' }));
  }
  assert.throws(() => validateRequest(ORIGIN + '/auth/v1/factors', {
    method: 'POST', body: JSON.stringify({ factor_type: 'phone', phone: '+1234567890' }),
  }));
  assert.throws(() => validateRequest(ORIGIN + '/auth/v1/user', {
    method: 'PUT', body: JSON.stringify({ email: 'different@example.invalid' }),
  }));
  assert.equal(validateRequest(ORIGIN + '/auth/v1/token?grant_type=password', { method: 'POST' }).origin, ORIGIN);
});
test('transport never follows redirects and caps response bytes', async () => {
  let requests = 0;
  const redirect = guardedFetch(async () => {
    requests += 1;
    return new Response(null, { status: 307, headers: { Location: 'https://example.com/' } });
  });
  await assert.rejects(redirect(ORIGIN + '/auth/v1/user'), /redirect_blocked/);
  assert.equal(requests, 1);
  const huge = guardedFetch(async () => new Response('x'.repeat(65537)));
  await assert.rejects(huge(ORIGIN + '/auth/v1/user'), /response_limit/);
});
test('only successful TOTP enrollment admits streamed responses over 64 KiB, capped at 512 KiB', async () => {
  const factors = ORIGIN + '/auth/v1/factors';
  const enroll = { method: 'POST', body: JSON.stringify({ factor_type: 'totp' }) };
  const flags = [];
  const streaming = (size, status = 200) => guardedFetch(async () => new Response(new ReadableStream({
    start(controller) {
      for (let left = size; left > 0; left -= 8192) controller.enqueue(new Uint8Array(Math.min(left, 8192)));
      controller.close();
    },
  }), { status, headers: { 'content-length': '1' } }), { onTotpEnrollment: (flag) => flags.push(flag) });
  for (const size of [65536, 65537, 512 * 1024]) {
    const response = await streaming(size)(factors, enroll);
    assert.equal((await response.arrayBuffer()).byteLength, size);
  }
  await assert.rejects(streaming(512 * 1024 + 1)(factors, enroll), /totp_enrollment_response_limit/);
  await assert.rejects(streaming(65537, 400)(factors, enroll), /response_limit/);
  for (const action of ['challenge', 'verify'])
    await assert.rejects(streaming(65537)(factors + '/' + FACTOR + '/' + action, { method: 'POST' }), /response_limit/);
  assert.deepEqual(flags, [false, true, true]);
});
test('TOTP matches independent RFC6238 SHA1 vectors, using six digits', () => {
  assert.equal(totp(SECRET, 59000), '287082');
  assert.equal(totp(SECRET, 1111111111000), '050471');
  assert.equal(totp(SECRET, 20000000000000), '353130');
});
test('disabled/denial assertions cannot pass for empty 200s or unrelated 401s', () => {
  assert.equal(checkResponse({ httpStatus: 200, body: { status: 'disabled', checkoutEnabled: false } },
    { httpStatus: 200, disabled: true }), true);
  for (const body of [null, [], false, { status: 'disabled' },
    { status: 'available', checkoutEnabled: true },
    { status: 'disabled', checkoutEnabled: false, unexpected: true }])
    assert.equal(checkResponse({ httpStatus: 200, body }, { httpStatus: 200, disabled: true }), false);
  assert.equal(checkResponse({ httpStatus: 401, body: { code: 401 } },
    { httpStatus: 401, status: 'unauthorized' }), false);
  assert.equal(checkResponse({ httpStatus: 200, body: { status: 'ok', result: true } },
    { httpStatus: 200, resultFalse: true }), false);
});
test('malformed bearer permits only known 401 denials and exposes no platform message', () => {
  const code = 'UNAUTHORIZED_INVALID_JWT_FORMAT';
  const response = { httpStatus: 401, body: { code, message: 'Invalid JWT' } };
  assert.equal(invalidBearerDenied(response), true);
  for (const body of [{ status: 'unauthorized' }, { code: 401 }])
    assert.equal(invalidBearerDenied({ httpStatus: 401, body }), true);
  for (const body of [null, {}, { code: '401' }, { code: 'UNAUTHORIZED_INVALID_JWT' },
    { code: code + '_OTHER' }, { code: password }, { message: 'Invalid JWT' }])
    assert.equal(invalidBearerDenied({ httpStatus: 401, body }), false);
  for (const httpStatus of [200, 403, 503])
    assert.equal(invalidBearerDenied({ ...response, httpStatus }), false);
  const withCanaries = { httpStatus: 401, body: { code, message: password, token: refreshToken, email } };
  assert.deepEqual(resultFor('invalid_bearer', withCanaries, true), {
    name: 'invalid_bearer', pass: true, httpStatus: 401, layer: 'platform_auth_preflight', responseCode: code,
  });
  for (const name of ['missing_bearer', 'signed_out_bearer_api_denied', 'banned_bearer_api_denied',
    'deleted_bearer_api_denied']) {
    assert.equal(resultFor(name, response, false).responseCode, null);
    assert.equal(resultFor(name, response, false).layer, 'auth_or_transport');
  }
  assert.equal(checkResponse(response, { httpStatus: 401, status: 'unauthorized' }), false);
});
test('aggregate reports strip response data, tokens, identifiers and arbitrary messages', () => {
  const data = { status: 'unauthorized', access_token: jwt(), refresh_token: refreshToken,
    email, message: password, id: SUBJECT };
  const output = JSON.stringify(resultFor('fixed_case_name', { httpStatus: 401, body: data }, true));
  for (const sensitive of [jwt(), refreshToken, email, password, SUBJECT]) assert.equal(output.includes(sensitive), false);
  assert.equal(resultFor('fixed', { httpStatus: 401, body: { code: 401 } }, true).layer, 'gateway');
  assert.equal(resultFor('fixed', { httpStatus: 403, body: { code: '42501' } }, true).layer, 'postgrest');
});

function mockPlatform() {
  const controls = { revoked: false, banned: false, deleted: false, available: false, requests: 0 };
  const user = { id: SUBJECT, email, aud: 'authenticated', role: 'authenticated',
    created_at: new Date(NOW).toISOString(), user_metadata: {} };
  const json = (body, status = 200) => Response.json(body, { status,
    headers: { 'x-supabase-api-version': '2024-01-01' } });
  const session = (aal = 'aal1') => ({ access_token: jwt({ aal }), refresh_token: refreshToken,
    token_type: 'bearer', expires_in: 3600, user });
  const fetchImpl = async (url, init) => {
    controls.requests += 1;
    assert.equal(url.origin, ORIGIN);
    assert.equal(init.redirect, 'manual');
    const headers = new Headers(init.headers);
    const path = url.pathname;
    let body;
    try { body = JSON.parse(init.body); } catch { body = null; }
    if (path === '/auth/v1/token') {
      if (url.search === '?grant_type=refresh_token') return controls.revoked || controls.deleted ?
        json({ code: 'refresh_token_not_found', msg: 'unit error containing ' + password }, 400) : json(session());
      if (controls.banned) return json({ code: 'user_banned', msg: 'unit only' }, 400);
      if (controls.deleted) return json({ code: 'invalid_credentials', msg: 'unit only' }, 400);
      controls.revoked = false;
      return json(session());
    }
    if (path === '/auth/v1/user') return json(user);
    if (path === '/auth/v1/logout') { controls.revoked = true; return new Response(null, { status: 204 }); }
    if (path === '/auth/v1/factors') return json({ id: FACTOR, type: 'totp', totp: { secret: SECRET, qr_code: 'unit-only' } });
    if (path.endsWith('/challenge')) return json({ id: FACTOR, expires_at: Math.floor(NOW / 1000) + 60 });
    if (path.endsWith('/verify')) return json(session('aal2'));
    if (path.startsWith('/rest/v1/rpc/')) {
      const name = path.split('/').at(-1);
      if (name === 'get_app_admin_role') return json(null);
      if (name === 'get_my_family_adult_review') return controls.revoked || controls.banned || controls.deleted ?
        json({ code: '42501', message: 'active_session_required' }, 403) : json(null);
      if (name === 'list_pending_family_adult_reviews') return json({ code: '42501', message: 'app_owner_required' }, 403);
      return json({ code: '42501' }, 403);
    }
    assert.equal(path, '/functions/v1/' + FUNCTION_SLUG);
    if (init.method === 'OPTIONS') return new Response(null, { status: 204 });
    if (init.method === 'GET') return json({ status: 'method_not_allowed' }, 405);
    if (headers.get('Authorization') === 'Bearer not-a-user-jwt')
      return json({ code: 'UNAUTHORIZED_INVALID_JWT_FORMAT', message: 'Invalid JWT' }, 401);
    if (!headers.get('Authorization') ||
      controls.revoked || controls.banned || controls.deleted) return json({ status: 'unauthorized' }, 401);
    if (headers.get('Content-Type') === 'text/plain') return json({ status: 'invalid_content_type' }, 415);
    if (init.body.length > 67584) return json({ status: 'too_large' }, 413);
    if (!body || (body.action === 'status' && Object.keys(body).length !== 1) || body.action === 'claim')
      return json({ status: 'invalid_request' }, 400);
    if (body.action === 'status') return controls.available ? json({ status: 'available', checkoutEnabled: true }) :
      json({ status: 'disabled', checkoutEnabled: false });
    if (body.action === 'family_revoke') return json({ status: 'ok', result: false });
    return json({ status: 'disabled' }, 403);
  };
  return { controls, fetchImpl };
}
test('offline phase model exercises native SDK, resume states and aggregate-only reporting', async (t) => {
  const path = join(await privateDir(t), 'state.json');
  const platform = mockPlatform();
  const options = { fetchImpl: platform.fetchImpl, now: () => NOW };
  for (const phase of ['baseline', 'mfa', 'signout', 'prepare-ban', 'check-ban', 'prepare-delete', 'check-delete']) {
    if (phase === 'check-ban') platform.controls.banned = true;
    if (phase === 'prepare-delete') platform.controls.banned = false;
    if (phase === 'check-delete') platform.controls.deleted = true;
    const report = await runPhase(config(), phase, 'ordinary', path, options);
    assert.equal(report.passed, report.total, 'offline model failed ' + phase);
    if (phase === 'mfa') assert.equal(report.enrollmentExceededDefaultLimit, false);
    else assert.equal('enrollmentExceededDefaultLimit' in report, false);
    if (phase === 'baseline') {
      assert.equal(report.results.find((item) => item.name === 'invalid_bearer').layer, 'platform_auth_preflight');
      assert.equal(report.results.find((item) => item.name === 'missing_bearer').layer, 'handler');
    }
    assert.equal(report.fullStageAQualified, false);
    const output = JSON.stringify(report);
    for (const sensitive of [password, email, key, SUBJECT, SESSION, FACTOR, SECRET, refreshToken, jwt()])
      assert.equal(output.includes(sensitive), false);
  }
  const state = JSON.parse(await readFile(path, 'utf8'));
  assert.equal(state.stage, 'delete_checked');
  assert.equal(platform.controls.requests > 0, true);
});
test('populated household or failed self-review control stops before metadata writes and MFA', async (t) => {
  for (const [body,status,code] of [
    [{membership_id: SUBJECT,state:'not_requested'},200,'ordinary_fixture_not_empty'],
    [{membership_id: SUBJECT,state:'pending'},200,'ordinary_fixture_not_empty'],
    [{unexpected: password},200,'ordinary_fixture_not_empty'],
    [[],200,'ordinary_fixture_not_empty'],
    [null,403,'ordinary_self_review_control_failed'],
  ]) {
    const path=join(await privateDir(t),'state.json');
    const platform=mockPlatform();
    const requests=[];
    const fetchImpl=async(url,init)=>{
      requests.push([url.pathname,init.method]);
      if(url.pathname==='/rest/v1/rpc/get_my_family_adult_review')return Response.json(body,{status});
      return platform.fetchImpl(url,init);
    };
    await assert.rejects(runPhase(config(),'baseline','ordinary',path,{fetchImpl,now:()=>NOW}),
      (error)=>error.message===code);
    assert.equal(requests.some(([route,method])=>route==='/auth/v1/user'&&method==='PUT'),false);
    assert.equal(requests.some(([route])=>route==='/auth/v1/factors'),false);
    assert.equal((await readPrivateJson(path)).stage,'baseline_in_progress');
  }
});
test('large inline QR reaches native challenge and verification, reporting only a size flag', async (t) => {
  const path = join(await privateDir(t), 'state.json');
  const platform = mockPlatform();
  const qr = '<svg><title>private-qr-canary</title>' + '<rect width="1" height="1" x="1" y="1"/>'.repeat(1800) + '</svg>';
  const enrollment = { id: FACTOR, type: 'totp', totp: { secret: SECRET, qr_code: qr, uri: 'otpauth://totp/private-uri-canary' } };
  const challengeId = '71000000-0000-4000-8000-000000000004';
  const calls = [];
  let currentTime = NOW;
  let verifiedBody;
  const fetchImpl = async (url, init) => {
    if (url.pathname.startsWith('/auth/v1/factors')) calls.push(url.pathname.split('/').at(-1));
    if (url.pathname === '/auth/v1/factors') return Response.json(enrollment);
    if (url.pathname.endsWith('/challenge')) {
      currentTime += 30000;
      return Response.json({ id: challengeId });
    }
    if (url.pathname.endsWith('/verify')) verifiedBody = JSON.parse(init.body);
    return platform.fetchImpl(url, init);
  };
  const options = { fetchImpl, now: () => currentTime };
  await runPhase(config(), 'baseline', 'ordinary', path, options);
  const report = await runPhase(config(), 'mfa', 'ordinary', path, options);
  assert.deepEqual(calls, ['factors', 'challenge', 'verify']);
  assert.deepEqual(verifiedBody, { code: totp(SECRET, NOW + 30000), challenge_id: challengeId });
  assert.equal(report.passed, 6);
  assert.equal(report.enrollmentExceededDefaultLimit, true);
  const text = JSON.stringify(report);
  for (const canary of ['private-qr-canary', 'private-uri-canary', SECRET, FACTOR, challengeId,
    String(Buffer.byteLength(JSON.stringify(enrollment))), password, refreshToken, email])
    assert.equal(text.includes(canary), false);
  const privateState = await readFile(path, 'utf8');
  assert.equal(privateState.includes('private-qr-canary'), false);
  assert.equal(privateState.includes('private-uri-canary'), false);
});
test('MFA failures expose fixed step codes and never log QR or SDK error canaries', async (t) => {
  const dir = await privateDir(t);
  const platform = mockPlatform();
  const basePath = join(dir, 'base.json');
  await runPhase(config(), 'baseline', 'ordinary', basePath, { fetchImpl: platform.fetchImpl, now: () => NOW });
  const baseline = await readPrivateJson(basePath);
  const previous = console.error;
  const printed = [];
  console.error = (...args) => printed.push(args);
  try {
    for (const [stage, diagnostic] of [
      ['large', 'totp_enrollment_response_limit'], ['enroll', 'totp_enroll_failed'],
      ['secret', 'invalid_totp_secret'], ['challenge', 'totp_challenge_failed'],
      ['bad-id', 'totp_challenge_failed'], ['verify', 'real_totp_verification_failed'],
    ]) {
      const path = join(dir, stage + '.json');
      await writePrivateJson(path, baseline);
      const steps = [];
      const fetchImpl = async (url, init) => {
        if (url.pathname.startsWith('/auth/v1/factors')) {
          const step = url.pathname.split('/').at(-1);
          steps.push(step);
          if (step === 'factors' && stage === 'large') return Response.json({ id: FACTOR,
            totp: { secret: SECRET, qr_code: '<svg>' + password.repeat(14000) + '</svg>' } });
          if (step === 'factors' && stage === 'secret') return Response.json({ id: FACTOR, totp: { secret: password } });
          if (step === 'challenge' && stage === 'bad-id') return Response.json({ id: password });
          if (step === stage || (step === 'factors' && stage === 'enroll'))
            return Response.json({ code: 'private-unknown', message: password + refreshToken + email }, { status: 400 });
        }
        return platform.fetchImpl(url, init);
      };
      await assert.rejects(runPhase(config(), 'mfa', 'ordinary', path, { fetchImpl, now: () => NOW }),
        (error) => error.message === diagnostic);
      assert.deepEqual(steps, stage === 'verify' ? ['factors', 'challenge', 'verify'] :
        ['challenge', 'bad-id'].includes(stage) ? ['factors', 'challenge'] : ['factors']);
    }
    assert.deepEqual(printed, []);
  } finally { console.error = previous; }
});
test('platform format rejection cannot prove missing-bearer denial or real signout', async (t) => {
  const dir = await privateDir(t);
  for (const phase of ['baseline', 'signout']) {
    const path = join(dir, phase + '.json');
    const platform = mockPlatform();
    if (phase === 'signout')
      await runPhase(config(), 'baseline', 'ordinary', path, { fetchImpl: platform.fetchImpl, now: () => NOW });
    const fetchImpl = async (url, init) => {
      if (url.pathname === '/functions/v1/' + FUNCTION_SLUG &&
        (!new Headers(init.headers).has('Authorization') || platform.controls.revoked))
        return Response.json({ code: 'UNAUTHORIZED_INVALID_JWT_FORMAT', message: 'Invalid JWT' }, { status: 401 });
      return platform.fetchImpl(url, init);
    };
    const report = await runPhase(config(), phase, 'ordinary', path, { fetchImpl, now: () => NOW });
    assert.deepEqual(report.results.filter((item) => !item.pass).map((item) => item.name),
      [phase === 'baseline' ? 'missing_bearer' : 'signed_out_bearer_api_denied']);
  }
});
test('expired retained bearer blocks before any revocation test request', async (t) => {
  const path = join(await privateDir(t), 'state.json');
  await writePrivateJson(path, { version: 1, projectRef: PROJECT_REF, functionSlug: FUNCTION_SLUG,
    alias: 'ordinary', emailHash: createHash('sha256').update(email).digest('hex'), stage: 'awaiting_ban',
    accessToken: jwt({ exp: Math.floor(NOW / 1000) - 1 }), refreshToken });
  let requests = 0;
  await assert.rejects(runPhase(config(), 'check-ban', 'ordinary', path, {
    now: () => NOW, fetchImpl: async () => { requests += 1; },
  }), /unexpired_session_required/);
  assert.equal(requests, 0);
});
test('an unexpectedly enabled candidate aborts before metadata or family actions', async (t) => {
  const path = join(await privateDir(t), 'state.json');
  const platform = mockPlatform();
  platform.controls.available = true;
  await assert.rejects(runPhase(config(), 'baseline', 'ordinary', path, {
    fetchImpl: platform.fetchImpl, now: () => NOW,
  }), /disabled_gate_control_failed/);
  assert.equal(platform.controls.requests, 3); // sign-in, verified user, disabled control
});
test('signout resumes its saved post-logout checkpoint without restoring an active session', async (t) => {
  const path = join(await privateDir(t), 'state.json');
  await writePrivateJson(path, { version: 1, projectRef: PROJECT_REF, functionSlug: FUNCTION_SLUG,
    alias: 'ordinary', emailHash: createHash('sha256').update(email).digest('hex'), stage: 'signout_in_progress',
    subject: SUBJECT, accessToken: jwt(), refreshToken });
  const platform = mockPlatform();
  platform.controls.revoked = true;
  const report = await runPhase(config(), 'signout', 'ordinary', path, {
    fetchImpl: platform.fetchImpl, now: () => NOW,
  });
  assert.equal(report.passed, report.total);
  assert.equal(platform.controls.requests, 3); // stale API, active-session RPC, rejected refresh
  assert.equal((await readPrivateJson(path)).stage, 'signout_complete');
});
test('native SDK cannot print a thrown transport exception containing credentials', async (t) => {
  const path = join(await privateDir(t), 'state.json');
  const previous = console.error;
  const printed = [];
  console.error = (...args) => printed.push(args);
  try {
    await assert.rejects(runPhase(config(), 'baseline', 'ordinary', path, {
      now: () => NOW, fetchImpl: async () => { throw new Error(password + refreshToken); },
    }), /real_password_sign_in_failed/);
    assert.deepEqual(printed, []);
  } finally { console.error = previous; }
});
test('failed prepare control cannot count as a later ban or deletion rejection', async (t) => {
  const dir = await privateDir(t);
  for (const action of ['ban', 'delete']) {
    const path = join(dir, action + '.json');
    await writePrivateJson(path, { version: 1, projectRef: PROJECT_REF, functionSlug: FUNCTION_SLUG,
      alias: 'ordinary', emailHash: createHash('sha256').update(email).digest('hex'), stage: 'signout_complete',
      subject: SUBJECT, accessToken: jwt(), refreshToken });
    const platform = mockPlatform();
    platform.controls.available = true;
    const options = { fetchImpl: platform.fetchImpl, now: () => NOW };
    await assert.rejects(runPhase(config(), 'prepare-' + action, 'ordinary', path, options), /disabled_gate_control_failed/);
    assert.equal((await readPrivateJson(path)).stage, 'prepare_' + action + '_in_progress');
    const before = platform.controls.requests;
    await assert.rejects(runPhase(config(), 'check-' + action, 'ordinary', path, options), /phase_order/);
    assert.equal(platform.controls.requests, before);
    // A successful retry must establish a fresh positive control before advancing.
    platform.controls.available = false;
    const retried = await runPhase(config(), 'prepare-' + action, 'ordinary', path, options);
    assert.equal(retried.passed, retried.total);
    assert.equal((await readPrivateJson(path)).stage, 'awaiting_' + action);
  }
});
