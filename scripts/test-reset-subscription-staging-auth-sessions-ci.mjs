// Offline only: the pinned SDK uses the fake transport below, never live Auth.
import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ORIGIN, PROJECT_REF, FUNCTION_SLUG } from './verify-subscription-staging-auth.mjs';
import { RESET_EVIDENCE, runSessionReset } from './reset-subscription-staging-auth-sessions-ci.mjs';

const SHA = '1'.repeat(40);
const NOW = new Date();
const EMAIL = 'solapath-qualification-cleanup-offline@example.invalid';
const PASSWORD = 'offline-only-password-canary-never-print';
const REFRESH = 'offline-refresh-canary';
const KEY = 'sb_publishable_offline_only_canary';
const SUBJECT = '71000000-0000-4000-8000-000000000001';
const SESSION = '71000000-0000-4000-8000-000000000002';
const MSG = 'offline-sensitive-message-canary';
const marker = { role: 'APP_OWNER', plan: 'family', adult_eligible: true };
const configuration = () => ({ projectRef: PROJECT_REF, origin: ORIGIN, functionSlug: FUNCTION_SLUG,
  publishableKey: KEY, preflight: { checkedAt: NOW.toISOString(), securityNotificationsOff: true,
    authHooksAbsent: true, totpEnabled: true, smsDisabled: true },
  accounts: { ordinary: { email: EMAIL, password: PASSWORD } } });

async function simulate(t, options = {}) {
  const temp = mkdtempSync(join(tmpdir(), 'solapath-reset-offline-'));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const config = configuration();
  options.change?.(config);
  const env = { GITHUB_EVENT_NAME: 'workflow_dispatch', GITHUB_REF: 'refs/heads/codex/ios-subscription-release-integration',
    GITHUB_REPOSITORY: 'rodriguezdiego326-max/the-way-app', GITHUB_SHA: SHA, SOLAPATH_AUTH_WORKFLOW_SHA: SHA,
    GITHUB_RUN_ID: '123456', GITHUB_RUN_ATTEMPT: '1', SOLAPATH_RESET_STAGING_AUTH_SESSIONS: 'true',
    SOLAPATH_RUN_STAGING_AUTH: 'false', RUNNER_TEMP: temp,
    SOLAPATH_STAGING_AUTH_CONFIG_JSON: JSON.stringify(config), ...options.env };
  const claims = { iss: ORIGIN + '/auth/v1', role: 'authenticated', sub: SUBJECT, session_id: SESSION,
    aal: 'aal1', exp: Math.floor(NOW.getTime() / 1000) + 3600, ...options.claims };
  const token = 'e30.' + Buffer.from(JSON.stringify(claims)).toString('base64url') + '.offline';
  const user = { id: SUBJECT, email: EMAIL, user_metadata: marker, aud: 'authenticated', role: 'authenticated' };
  let userCalls = 0;
  const calls = [];
  const fetchImpl = async (url, init) => {
    const route = url.pathname + url.search;
    const headers = new Headers(init.headers);
    calls.push({ route, method: init.method, origin: url.origin, redirect: init.redirect,
      ownToken: headers.get('authorization') === 'Bearer ' + token,
      keyMatches: headers.get('apikey') === KEY, noBody: init.body === undefined });
    if (route === '/auth/v1/token?grant_type=password') {
      if (options.throwTransport) throw new Error(MSG + PASSWORD);
      if (options.redirect) return new Response(null, { status: 307, headers: { Location: 'https://example.com' } });
      if (options.badPassword) return Response.json({ msg: MSG + PASSWORD }, { status: 400 });
      return Response.json({ access_token: token, refresh_token: REFRESH, token_type: 'bearer', expires_in: 3600, user });
    }
    if (route === '/auth/v1/user') {
      userCalls += 1;
      return Response.json({ ...user, ...options.user, ...(userCalls === 2 ? options.secondUser : {}) });
    }
    if (route === '/rest/v1/rpc/get_app_admin_role') {
      if (options.invalidJson) return new Response(MSG, { status: 200 });
      return Response.json(options.role ?? null, { status: options.roleStatus ?? 200 });
    }
    if (route === '/rest/v1/rpc/get_my_family_adult_review') return Response.json(options.review ?? null);
    if (route === '/auth/v1/logout?scope=global') {
      if (options.logoutThrows) throw new Error(MSG + token);
      const status = options.logoutStatus ?? 204;
      return new Response(status === 204 ? null : MSG + PASSWORD, { status });
    }
    throw new Error('Unexpected mock route');
  };
  let gitReceivedSecret = false;
  const summary = await runSessionReset({ env, fetchImpl, now: () => NOW,
    currentCommit: () => {
      gitReceivedSecret = Object.hasOwn(env, 'SOLAPATH_STAGING_AUTH_CONFIG_JSON');
      return options.commit ?? SHA;
    } });
  assert.equal(gitReceivedSecret, false);
  assert.equal(Object.hasOwn(env, 'SOLAPATH_STAGING_AUTH_CONFIG_JSON'), false);
  const noSecrets = (value) => {
    for (const canary of [EMAIL, PASSWORD, REFRESH, KEY, SUBJECT, SESSION, token, MSG])
      assert.equal(value.includes(canary), false);
  };
  noSecrets(JSON.stringify(summary));
  assert.equal(summary.requiresIndependentSessionInventory, true);
  assert.equal(summary.sessionRemovalVerified, false);
  assert.equal(summary.dashboardUserDeletionVerified, false);
  assert.equal(summary.credentialsWrittenToDisk, false);
  assert.equal(summary.qualificationPhasesRun, false);
  assert.equal(summary.fullStageAQualified || summary.fullAppDeletionQualified || summary.appleLifecycleQualified, false);
  if (summary.code === 'manual_reset_precondition_failed') assert.deepEqual(readdirSync(temp), []);
  else {
    assert.deepEqual(readdirSync(temp), [RESET_EVIDENCE]);
    const dir = join(temp, RESET_EVIDENCE);
    assert.equal(statSync(dir).mode & 0o777, 0o700);
    assert.deepEqual(readdirSync(dir).sort(), ['cleanup.json', 'run-summary.json']);
    for (const name of readdirSync(dir)) {
      const content = readFileSync(join(dir, name), 'utf8');
      noSecrets(content);
      assert.equal(statSync(join(dir, name)).mode & 0o777, 0o600);
      const value = JSON.parse(content);
      if (name === 'run-summary.json') assert.deepEqual(value, summary);
      else {
        assert.equal(value.privateStateFilesCreated, false);
        assert.equal(value.requiresDashboardUserCleanup, true);
        assert.equal(value.sessionRemovalVerified, false);
      }
    }
  }
  return { calls, summary };
}

test('only an exact manual dispatch on reviewed source; no joint qualification input', async (t) => {
  for (const options of [{ commit: '2'.repeat(40) }, ...[
    { GITHUB_EVENT_NAME: 'push' }, { GITHUB_EVENT_NAME: 'pull_request' }, { GITHUB_REF: 'refs/heads/main' },
    { GITHUB_REPOSITORY: 'not/the-repository' }, { SOLAPATH_AUTH_WORKFLOW_SHA: '2'.repeat(40) },
    { SOLAPATH_RESET_STAGING_AUTH_SESSIONS: 'false' }, { SOLAPATH_RUN_STAGING_AUTH: 'true' },
    { SOLAPATH_RUN_STAGING_AUTH: undefined }, { GITHUB_RUN_ID: MSG },
  ].map((env) => ({ env }))]) {
    const { calls, summary } = await simulate(t, options);
    assert.equal(summary.code, 'manual_reset_precondition_failed');
    assert.deepEqual(calls, []);
  }
});
test('invalid protected input never makes a request', async (t) => {
  for (const options of [{ env: { SOLAPATH_STAGING_AUTH_CONFIG_JSON: MSG + PASSWORD } }, ...[
    (c) => { c.origin = 'https://example.com'; },
    (c) => { c.accounts.owner = { email: 'solapath-qualification-owner-cleanup@example.invalid', password: PASSWORD }; },
    (c) => { c.accounts.ordinary.email = 'other@example.org'; },
    (c) => { c.preflight.checkedAt = new Date(NOW.getTime() - 86400000).toISOString(); },
    (c) => { c.preflight.authHooksAbsent = false; },
    (c) => { c.publishableKey = 'sb_secret_' + MSG; },
  ].map((change) => ({ change }))]) {
    const { calls, summary } = await simulate(t, options);
    assert.equal(summary.code, 'ordinary_staging_configuration_required');
    assert.deepEqual(calls, []);
  }
});
test('only the verified, marked, ordinary, factor-free account reaches the global logout route', async (t) => {
  const { calls, summary } = await simulate(t);
  assert.equal(summary.status, 'accepted_pending_independent_inventory', summary.code);
  assert.equal(summary.globalSignoutHttpStatus, 204);
  assert.equal(summary.globalSignoutAccepted, true);
  assert.deepEqual(calls.map((call) => call.method + ' ' + call.route), [
    'POST /auth/v1/token?grant_type=password', 'GET /auth/v1/user', 'GET /auth/v1/user',
    'POST /rest/v1/rpc/get_app_admin_role', 'POST /rest/v1/rpc/get_my_family_adult_review',
    'POST /auth/v1/logout?scope=global',
  ]);
  assert.ok(calls.every((call) => call.origin === ORIGIN && call.redirect === 'manual' && call.keyMatches));
  assert.ok(calls.slice(1).every((call) => call.ownToken));
  assert.equal(calls.at(-1).noBody, true);
});
test('identity, marker, factor or authority failures refuse global sign-out', async (t) => {
  for (const options of [
    { claims: { iss: 'https://example.com/auth/v1' } }, { claims: { aal: 'aal2' } },
    { claims: { role: 'service_role' } }, { claims: { exp: 123 } },
    { user: { email: 'another@example.invalid' } }, { user: { id: SESSION } },
    { user: { user_metadata: {} } }, { user: { user_metadata: { ...marker, adult_eligible: false } } },
    { user: { factors: [{ factor_type: 'totp', status: 'unverified' }] } },
    { secondUser: { factors: [{ factor_type: 'totp', status: 'verified' }] } },
    { secondUser: { factors: [{ factor_type: 'phone', status: 'unverified' }] } },
    { role: 'APP_OWNER' }, { role: 'ADMIN' }, { roleStatus: 403 }, { invalidJson: true },
    { review: { status: 'pending' } }, { badPassword: true }, { throwTransport: true }, { redirect: true },
  ]) {
    const { calls, summary } = await simulate(t, options);
    assert.equal(summary.status, 'blocked');
    assert.equal(summary.globalSignoutAttempted, false);
    assert.equal(summary.globalSignoutAccepted, false);
    assert.equal(calls.some((call) => call.route.includes('logout')), false);
    if (options.redirect) assert.equal(calls.length, 1);
  }
});
test('a transport exception, redirect or ignored auth-js denial is never accepted', async (t) => {
  for (const options of [{ logoutThrows: true }, ...[307, 400, 401, 403, 404, 500].map((logoutStatus) => ({ logoutStatus }))]) {
    const { calls, summary } = await simulate(t, options);
    assert.equal(summary.status, 'blocked');
    assert.equal(summary.globalSignoutAttempted, true);
    assert.equal(summary.code, 'global_signout_not_confirmed');
    assert.equal(summary.globalSignoutHttpStatus, options.logoutStatus ?? null);
    assert.equal(summary.globalSignoutAccepted, false);
    assert.equal(calls.length, 6);
  }
});
