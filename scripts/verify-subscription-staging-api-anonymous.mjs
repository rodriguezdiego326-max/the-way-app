// Six bounded anonymous HTTP checks against the staging-locked adapter only.
// Native Auth sign-in/MFA and authenticated disabled behavior remain unqualified.
import assert from 'node:assert/strict';
import {readPrivateJson, guardedFetch, ORIGIN, PROJECT_REF, FUNCTION_SLUG} from './verify-subscription-staging-auth.mjs';

try {
  const keys = await readPrivateJson(process.env.SOLAPATH_STAGING_HTTP_KEYS);
  assert.match(keys.publishableKey, /^sb_publishable_[A-Za-z0-9_-]{12,300}$/);
  const anonymous = JSON.parse(Buffer.from(keys.anonymousJwt.split('.')[1], 'base64url').toString());
  assert.equal(anonymous.role, 'anon');
  assert.equal(anonymous.ref, PROJECT_REF);
  assert.ok(anonymous.exp * 1000 > Date.now());
  const request = guardedFetch();
  const cases = [
    {name: 'no_credentials_rejected', method: 'POST', key: false, token: null, status: 401},
    {name: 'publishable_key_is_not_user_auth', method: 'POST', key: true, token: null, status: 401},
    {name: 'malformed_bearer_rejected', method: 'POST', key: true, token: 'not-a-user-jwt', status: 401},
    {name: 'signed_anonymous_key_is_not_user_auth', method: 'POST', key: true, token: keys.anonymousJwt, status: 401, handler: 'unauthorized'},
    {name: 'reachable_handler_rejects_get', method: 'GET', key: true, token: keys.anonymousJwt, status: 405, handler: 'method_not_allowed'},
    {name: 'preflight_has_no_payload', method: 'OPTIONS', key: true, token: keys.anonymousJwt, status: 204},
  ];
  const results = [];
  for (const item of cases) {
    const headers = {'content-type': 'application/json'};
    if (item.key) headers.apikey = keys.publishableKey;
    if (item.token) headers.authorization = 'Bearer ' + item.token;
    const response = await request(ORIGIN + '/functions/v1/' + FUNCTION_SLUG, {
      method: item.method, headers,
      ...(item.method === 'POST' ? {body: JSON.stringify({action: 'status'})} : {}),
    });
    const raw = await response.text();
    let body = null;
    try { body = JSON.parse(raw); } catch { /* Empty response is expected only for OPTIONS. */ }
    const handler = ['unauthorized', 'method_not_allowed'].includes(body?.status) ? body.status : null;
    const pass = response.status === item.status &&
      (!item.handler || handler === item.handler) &&
      (item.method !== 'OPTIONS' || raw === '');
    results.push({name: item.name, pass, httpStatus: response.status,
      layer: handler ? 'handler' : body?.code === 401 ? 'gateway' : 'transport_or_preflight',
      handlerStatus: handler});
  }
  const report = {schemaVersion: 1, projectRef: PROJECT_REF, functionSlug: FUNCTION_SLUG,
    checkedAtUtc: new Date().toISOString(), scope: 'anonymous_adapter_denial_and_startup_only',
    realAuthSessionQualified: false, authenticatedDisabledStatusQualified: false,
    fullStageAQualified: false, passed: results.filter(r => r.pass).length,
    total: results.length, results};
  console.log(JSON.stringify(report, null, 2));
  if (report.passed !== report.total) process.exitCode = 1;
} catch {
  console.error(JSON.stringify({status: 'blocked', code: 'anonymous_staging_probe_failed', qualificationPass: false}));
  process.exitCode = 1;
}
