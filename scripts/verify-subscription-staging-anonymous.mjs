#!/usr/bin/env node
// Anonymous, read-only HTTPS checks for this one isolated staging project.
// Supply SOLAPATH_STAGING_PUBLISHABLE_KEY through a protected environment;
// never put a key in argv, source, a URL, or the captured report. No service key
// is accepted. No Auth account/session is created and no Edge route is invoked.
// Usage: node scripts/verify-subscription-staging-anonymous.mjs --dry-run
//        node scripts/verify-subscription-staging-anonymous.mjs --self-test
//        node scripts/verify-subscription-staging-anonymous.mjs
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';

export const STAGING_REF = 'ovtkhdsvbkvqjbkujrqw';
const ORIGIN = `https://${STAGING_REF}.supabase.co`;
const SYNTHETIC_ID = '71000000-0000-4000-8000-000000000099';
const READ_TABLES = ['profiles', 'family_profiles', 'family_members', 'family_walks',
  'family_account_memberships', 'family_invitations'];
export const CASES = [
  ...READ_TABLES.map((name) => ({
    name: `anonymous_${name}_read`, path: `/rest/v1/${name}?select=id&limit=1`,
    mode: 'denied',
  })),
  ...[
    ['billing_release_enabled', {}],
    ['billing_check_active_session', { p_account: SYNTHETIC_ID, p_session: SYNTHETIC_ID }],
    ['billing_resolve_purchaser', { p_account: SYNTHETIC_ID }],
    ['billing_list_family_seats', { p_actor: SYNTHETIC_ID }],
    ['get_app_admin_role', {}],
    ['get_my_family_adult_review', {}],
    ['list_pending_family_adult_reviews', {}],
  ].map(([name, body]) => ({
    name: `anonymous_${name}_denied`, path: `/rest/v1/rpc/${name}`, body, mode: 'denied',
  })),
  {
    name: 'anonymous_private_ledger_schema_denied',
    path: '/rest/v1/lineages?select=original_transaction_id&limit=1',
    profile: 'billing_candidate', mode: 'schema_denied',
  },
];

function requirePublishableKey(key) {
  if (typeof key !== 'string' || key.length < 20 || key.length > 4096 || /\s/.test(key)) {
    throw new Error('missing_or_invalid_publishable_key');
  }
  if (key.startsWith('sb_publishable_')) return;
  // Legacy anon JWTs are supported, but a service_role/user token is not.
  // Decoding here only rejects the wrong input type; it does not verify a JWT.
  try {
    const parts = key.split('.');
    if (parts.length !== 3) throw new Error();
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    if (payload.role === 'anon' && payload.ref === STAGING_REF) return;
  } catch { /* Return only a fixed error, never credential contents. */ }
  throw new Error('only_this_project_publishable_or_anon_key_allowed');
}

function safeCode(value) {
  return typeof value === 'string' && /^(?:[0-9A-Z]{5}|PGRST[0-9]{3})$/.test(value) ? value : null;
}

function evaluate(testCase, status, body) {
  const code = safeCode(body?.code);
  const denied = [401, 403].includes(status) && code === '42501';
  const hiddenSchema = status === 406 && code === 'PGRST106';
  return {
    name: testCase.name,
    httpStatus: status,
    errorCode: code,
    pass: testCase.mode === 'schema_denied' ? denied || hiddenSchema : denied,
  };
}

export async function verifyAnonymousApi(key, fetchImpl = fetch) {
  requirePublishableKey(key);
  const results = [];
  for (const testCase of CASES) {
    const url = new URL(testCase.path, ORIGIN);
    if (url.origin !== ORIGIN || url.username || url.password) {
      throw new Error('staging_origin_mismatch');
    }
    const headers = { apikey: key, Accept: 'application/json' };
    if (testCase.profile) headers['Accept-Profile'] = testCase.profile;
    if (testCase.body) headers['Content-Type'] = 'application/json';
    try {
      const response = await fetchImpl(url, {
        method: testCase.body ? 'POST' : 'GET',
        headers,
        ...(testCase.body ? { body: JSON.stringify(testCase.body) } : {}),
        redirect: 'manual',
        signal: AbortSignal.timeout(10000),
      });
      // Do not follow redirects or log responses/headers. Limit even an error
      // response before parsing so a misconfigured endpoint cannot dump data.
      const reader = response.body?.getReader();
      const chunks = [];
      let size = 0;
      if (reader) {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          size += value.byteLength;
          if (size > 65536) {
            await reader.cancel();
            throw new Error('response_limit');
          }
          chunks.push(value);
        }
      }
      let body = null;
      try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { /* A malformed response fails the case. */ }
      results.push(evaluate(testCase, response.status, body));
    } catch (error) {
      results.push({ name: testCase.name, httpStatus: null,
        errorCode: error?.name === 'TimeoutError' ? 'request_timeout' : 'request_failed', pass: false });
    }
  }
  return {
    projectRef: STAGING_REF,
    scope: 'anonymous_read_only_postgrest_denials_only',
    realAuthSessionQualified: false,
    passed: results.filter((result) => result.pass).length,
    total: results.length,
    results,
  };
}

async function selfTest() {
  const key = 'sb_publishable_synthetic_self_test_only';
  const seen = [];
  const report = await verifyAnonymousApi(key, async (url, init) => {
    assert.equal(url.origin, ORIGIN);
    assert.equal(init.redirect, 'manual');
    assert.equal(init.headers.apikey, key);
    assert.equal(init.headers.Authorization, undefined);
    seen.push(url.pathname);
    if (init.headers['Accept-Profile']) return Response.json({ code: 'PGRST106' }, { status: 406 });
    return Response.json({ code: '42501', message: 'private response must never be printed' }, { status: 401 });
  });
  assert.equal(report.passed, CASES.length);
  assert.equal(seen.length, CASES.length);
  assert.equal(JSON.stringify(report).includes(key), false);
  assert.equal(JSON.stringify(report).includes('private response'), false);
  assert.equal(evaluate(CASES[0], 200, [{ id: SYNTHETIC_ID }]).pass, false);
  assert.equal(evaluate(CASES[0], 200, []).pass, false);
  assert.equal(evaluate(CASES[6], 401, { message: 'invalid api key' }).pass, false);
  assert.equal(evaluate(CASES[6], 404, { code: 'PGRST202' }).pass, false);
  assert.equal(evaluate(CASES[6], 302, {}).pass, false);
  assert.equal(evaluate(CASES[6], 200, false).pass, false);
  assert.equal(evaluate(CASES.at(-1), 200, []).pass, false);
  let calls = 0;
  await assert.rejects(verifyAnonymousApi('sb_secret_synthetic_secret_key', async () => { calls += 1; }));
  await assert.rejects(verifyAnonymousApi('', async () => { calls += 1; }));
  const jwt = (payload) => `e30.${Buffer.from(JSON.stringify(payload)).toString('base64url')}.synthetic`;
  assert.throws(() => requirePublishableKey(jwt({ role: 'service_role', ref: STAGING_REF })));
  assert.throws(() => requirePublishableKey(jwt({ role: 'anon', ref: 'tmdozaxdvammarxsxjai' })));
  requirePublishableKey(jwt({ role: 'anon', ref: STAGING_REF }));
  assert.equal(calls, 0);
  const failed = await verifyAnonymousApi(key, async () => { throw new Error(key); });
  assert.equal(failed.passed, 0);
  assert.equal(JSON.stringify(failed).includes(key), false);
  console.log(JSON.stringify({ selfTest: 'PASS', networkRequests: 0, anonymousCases: CASES.length }));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const args = process.argv.slice(2);
    if (args.length === 1 && args[0] === '--self-test') await selfTest();
    else if (args.length === 1 && args[0] === '--dry-run') {
      console.log(JSON.stringify({ projectRef: STAGING_REF, networkRequests: 0,
        cases: CASES.map(({ name, mode }) => ({ name, mode })) }, null, 2));
    } else if (args.length === 0) {
      const report = await verifyAnonymousApi(process.env.SOLAPATH_STAGING_PUBLISHABLE_KEY);
      console.log(JSON.stringify(report, null, 2));
      if (report.passed !== report.total) process.exitCode = 1;
    } else throw new Error('unsupported_arguments');
  } catch {
    console.error(JSON.stringify({ status: 'blocked', code: 'invalid_configuration_or_self_test_failure' }));
    process.exitCode = 1;
  }
}
