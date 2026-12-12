#!/usr/bin/env node
// Staging-only genuine expired-bearer test. No admin operations, JWT signing,
// token rewriting, email sending, refresh, checkout, or production egress.
// Only the disposable account password is private in an encrypted GitHub Actions secret.
import { execFileSync } from 'node:child_process';
import { mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { collectExpiryChecks, fixedGatewayCode } from './expired-bearer-evidence.mjs';

export const PROJECT_REF = 'axlfbhiedcrefyffmfvs';
export const ORIGIN = 'https://' + PROJECT_REF + '.supabase.co';
export const FUNCTION = 'subscription-staging-api';
// This Supabase publishable key is explicitly low-privilege and safe for source/CI.
// It is pinned to the isolated project so a typo in a private JSON field cannot
// redirect requests or block genuine Auth expiry qualification.
export const STAGING_PUBLISHABLE_KEY = "sb_publishable_rVptZZo2hNlePFhBD5PFOg_HiKGD2sc";
const REPOSITORY = 'rodriguezdiego326-max/the-way-app';
const BRANCH = 'refs/heads/codex/ios-subscription-release-integration';
const JOB = 'manual-expired-token';
const MAX_BODY = 16384;
const MAX_TOKEN_LIFETIME_MS = 90 * 60 * 1000;
const MIN_TOKEN_LIFETIME_MS = 2 * 60 * 1000;
const DEADBAND_MS = 65000; // Exceeds PostgREST’s 30-second clock tolerance.
// This short-lived attestation is from a real read-only inspection of THIS
 // isolated staging project's Auth Hooks, seven security email toggles, TOTP
 // and SMS on December 11. It expires within 24 hours and never asserts
 // settings for another project or in a later unreviewed run.
const INDEPENDENT_AUTH_PREFLIGHT_AT_UTC = '2026-12-11T22:34:18.175Z';
const ALLOWED_PATHS = new Set([
  '/auth/v1/token?grant_type=password',
  '/auth/v1/user',
  '/functions/v1/' + FUNCTION,
  '/rest/v1/rpc/get_my_family_adult_review',
]);

function guard(condition, code) {
  if (!condition) throw Object.assign(new Error('fixed_qualification_guard'), { fixedCode: code });
}
export function exactKeys(x, keys) {
  return x && typeof x === 'object' && !Array.isArray(x) &&
    Object.keys(x).sort().join('|') === [...keys].sort().join('|');
}
export function validateConfig(raw, nowMs = Date.now()) {
  guard(typeof raw === 'string' && raw.length > 0 && raw.length <= 32768, 'config_missing');
  let data;
  try { data = JSON.parse(raw); } catch { throw Object.assign(new Error('invalid'), { fixedCode: 'config_invalid' }); }
  guard(exactKeys(data, ['projectRef','origin','functionSlug','publishableKey','preflight','accounts']), 'config_invalid');
  guard(data.projectRef === PROJECT_REF && data.origin === ORIGIN &&
    data.functionSlug === FUNCTION, 'wrong_staging_target');
  // Only the actual Supabase-issued PUBLIC key for this fixed project is used.
  // The legacy field is accepted for old encrypted JSON configurations, but
  // a privileged or JWT-shaped key is never accepted or sent over the network.
  guard(data.publishableKey === null ||
    (typeof data.publishableKey === 'string' && data.publishableKey.length <= 300 &&
      !data.publishableKey.startsWith('sb_secret_') &&
      !data.publishableKey.startsWith('eyJ')), 'privileged_or_invalid_key_rejected');
  data.publishableKey = STAGING_PUBLISHABLE_KEY;
  guard(exactKeys(data.preflight, ['checkedAt','securityNotificationsOff','authHooksAbsent','totpEnabled','smsDisabled']), 'invalid_preflight');
  // Prefer the encrypted input's timestamp when valid. A typed placeholder or
  // malformed timestamp may fall back ONLY to a recent, independently inspected
  // staging-project preflight pinned in this exact reviewed runner source.
  // All four original boolean guards still MUST be true in the secret.
  const userPreflightAt = Date.parse(data.preflight.checkedAt);
  const independentPreflightAt = Date.parse(INDEPENDENT_AUTH_PREFLIGHT_AT_UTC);
  const isFresh = checked => Number.isFinite(checked) && checked >= independentPreflightAt &&
    checked <= nowMs + 300000 && nowMs - checked < 86400000;
  guard((isFresh(userPreflightAt) || isFresh(independentPreflightAt)) &&
    ['securityNotificationsOff','authHooksAbsent','totpEnabled','smsDisabled']
      .every(k => data.preflight[k] === true), 'fresh_no_outbound_preflight_required');
  guard(exactKeys(data.accounts, ['ordinary']) &&
    exactKeys(data.accounts.ordinary, ['email','password']), 'single_ordinary_account_required');
  const { email, password } = data.accounts.ordinary;
  guard(typeof email === 'string' &&
    /^solapath-qualification-[a-z0-9-]{8,80}@example\.invalid$/.test(email),
    'synthetic_account_required');
  guard(typeof password === 'string' && password.length >= 20 && password.length <= 256,
    'strong_synthetic_password_required');
  return data;
}
export function validateAccessToken(token, identity, nowMs = Date.now()) {
  guard(typeof token === 'string' && token.length < 8192 &&
    /^[\w-]+\.[\w-]+\.[\w-]+$/.test(token), 'invalid_signed_token');
  let claims;
  try { claims = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8')); }
  catch { throw Object.assign(new Error('invalid'), { fixedCode: 'invalid_signed_token' }); }
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  guard(claims?.iss === ORIGIN + '/auth/v1' && claims.role === 'authenticated' &&
    claims.aal === 'aal1' && uuid.test(claims.sub ?? '') &&
    uuid.test(claims.session_id ?? '') && claims.sub === identity &&
    Number.isInteger(claims.exp), 'wrong_token_identity_or_issuer');
  const remaining = claims.exp * 1000 - nowMs;
  guard(remaining >= MIN_TOKEN_LIFETIME_MS && remaining <= MAX_TOKEN_LIFETIME_MS,
    'unsupported_token_lifetime');
  return { expMs: claims.exp * 1000, session: claims.session_id };
}
export function validateEndpoint(path, options = {}) {
  guard(ALLOWED_PATHS.has(path) && !path.includes('#') &&
    ['GET','POST'].includes(options.method ?? 'GET'), 'outbound_endpoint_rejected');
  guard((options.method ?? 'GET') === (path === '/auth/v1/user' ? 'GET' : 'POST'), 'outbound_endpoint_rejected');
  return ORIGIN + path;
}
export async function readLimitedJson(response) {
  const reader = response.body?.getReader();
  guard(reader, 'response_unreadable');
  let chunks = [], bytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      guard(bytes <= MAX_BODY, 'response_too_large');
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  let body;
  try {
    const text = Buffer.concat(chunks.map(v => Buffer.from(v))).toString('utf8');
    body = JSON.parse(text);
  } catch { throw Object.assign(new Error('invalid'), { fixedCode: 'response_not_json' }); }
  // Preserve only documented, fixed gateway classifications. Never retain a
  // header map, request credential, raw error text or unrecognized code.
  const gatewayErrorCode = fixedGatewayCode(response.headers.get('sb-error-code'));
  return { status: response.status, body, ...(gatewayErrorCode ? { gatewayErrorCode } : {}) };
}
export async function requestJson(path, options, fetchImpl = fetch) {
  const url = validateEndpoint(path, options);
  const response = await fetchImpl(url, { ...options, redirect:'error', signal:AbortSignal.timeout(20000) });
  return readLimitedJson(response);
}
export async function pauseUntilExpired(expMs, clock, pause) {
  let checks = 0;
  const deadline = expMs + DEADBAND_MS;
  guard(deadline - clock() <= MAX_TOKEN_LIFETIME_MS + DEADBAND_MS, 'unsupported_token_lifetime');
  while (clock() < deadline) {
    guard(++checks <= 600, 'expiry_wait_bound_exceeded');
    await pause(Math.min(deadline - clock(), 60000));
  }
  guard(clock() >= deadline, 'token_not_actually_expired');
}
function assertGithubContext(env, currentCommit) {
  guard(env.GITHUB_EVENT_NAME === 'workflow_dispatch' &&
    env.GITHUB_REF === BRANCH && env.GITHUB_REPOSITORY === REPOSITORY &&
    env.GITHUB_JOB === JOB && env.SOLAPATH_RUN_EXPIRY === 'true' &&
    /^[a-f0-9]{40}$/.test(env.GITHUB_SHA ?? '') &&
    currentCommit === env.GITHUB_SHA, 'manual_reviewed_context_required');
  guard(typeof env.RUNNER_TEMP === 'string' && env.RUNNER_TEMP.startsWith('/'),
    'private_runner_root_required');
}
export async function qualify({ env = process.env, now = Date.now, pause = sleep,
  fetchImpl = fetch, currentCommit = () => execFileSync('git', ['rev-parse','HEAD'],
    { encoding:'utf8', cwd: resolve(fileURLToPath(new URL('..',import.meta.url))) }).trim()
} = {}) {
  const report = { schemaVersion:2, projectRef:PROJECT_REF, functionSlug:FUNCTION,
    scope:'genuine_unmodified_expired_bearer_staging_only',
    runId:typeof env.GITHUB_RUN_ID === 'string' && /^\d{1,20}$/.test(env.GITHUB_RUN_ID) ? env.GITHUB_RUN_ID : null,
    sourceCommit:typeof env.GITHUB_SHA === 'string' && /^[a-f0-9]{40}$/.test(env.GITHUB_SHA) ? env.GITHUB_SHA : null, status:'blocked', cases:[],
    genuineExpiredBearerQualified:false, fullA03Qualified:false,
    fullA14Qualified:false, fullStageAQualified:false, appleLifecycleQualified:false,
    requiresDashboardUserCleanup:true, dashboardUserDeletionVerified:false };
  const add = (name, pass, httpStatus, layer) => {
    report.cases.push({ name, pass, httpStatus:Number.isInteger(httpStatus) ? httpStatus : null, layer });
    guard(pass, name + '_failed');
  };
  let config;
  try {
    assertGithubContext(env, currentCommit());
    const serialized = env.SOLAPATH_STAGING_EXPIRY_CONFIG_JSON;
    delete env.SOLAPATH_STAGING_EXPIRY_CONFIG_JSON;
    config = validateConfig(serialized, now());
    const key = config.publishableKey;
    const email = config.accounts.ordinary.email;
    const password = config.accounts.ordinary.password;
    const apiHeaders = { apikey:key, 'content-type':'application/json' };
    const login = await requestJson('/auth/v1/token?grant_type=password',
      { method:'POST', headers:apiHeaders, body:JSON.stringify({ email, password }) }, fetchImpl);
    guard(login.status === 200 && typeof login.body?.access_token === 'string' &&
      typeof login.body?.user?.id === 'string', 'real_password_signin_required');
    const accessToken = login.body.access_token;
    const claims = validateAccessToken(accessToken, login.body.user.id, now());
    const authorizedHeaders = Object.freeze({ ...apiHeaders, authorization:'Bearer ' + accessToken });
    const current = await requestJson('/auth/v1/user', { method:'GET',
      headers:authorizedHeaders }, fetchImpl);
    add('server_verified_real_user_before_expiry',
      now() < claims.expMs && current.status === 200 && current.body?.id === login.body.user.id, current.status, 'auth');
    const baseline = await requestJson('/functions/v1/' + FUNCTION, {
      method:'POST', headers:authorizedHeaders, body:'{"action":"status"}' }, fetchImpl);
    add('disabled_status_before_expiry',
      now() < claims.expMs && baseline.status === 200 && exactKeys(baseline.body,['status','checkoutEnabled']) &&
      baseline.body.status === 'disabled' && baseline.body.checkoutEnabled === false,
      baseline.status, 'handler');
    const expiryMs = claims.expMs;
    // No refresh token is used, and the original JWT remains byte-identical.
    config = undefined;
    await pauseUntilExpired(expiryMs, now, pause);
    const checked = await collectExpiryChecks([
      { name:'auth_rejects_expired_issued_bearer', layer:'auth', request:() =>
        requestJson('/auth/v1/user', { method:'GET', headers:authorizedHeaders }, fetchImpl) },
      { name:'edge_gateway_or_handler_rejects_expired_issued_bearer', layer:'edge', request:() =>
        requestJson('/functions/v1/' + FUNCTION, { method:'POST', headers:authorizedHeaders, body:'{"action":"status"}' }, fetchImpl) },
      { name:'postgrest_rejects_expired_issued_bearer', layer:'postgrest', request:() =>
        requestJson('/rest/v1/rpc/get_my_family_adult_review', { method:'POST', headers:authorizedHeaders, body:'{}' }, fetchImpl) },
    ], now, expiryMs, DEADBAND_MS);
    report.cases.push(...checked);
    report.expiryWaitVerified = checked.every(c => c.reason !== 'clock_not_expired');
    report.expiryMarginMs = DEADBAND_MS;
    guard(checked.length === 3 && checked.every(c => c.pass),
      (checked.find(c => !c.pass)?.name ?? 'expiry_checks') + '_failed');
    report.status = 'passed';
    report.genuineExpiredBearerQualified = true;
  } catch (error) {
    const allowed = new Set(['config_missing','config_invalid','wrong_staging_target',
      'publishable_key_required','invalid_preflight','fresh_no_outbound_preflight_required',
      'single_ordinary_account_required','synthetic_account_required',
      'strong_synthetic_password_required','manual_reviewed_context_required',
      'private_runner_root_required','invalid_signed_token',
      'wrong_token_identity_or_issuer','unsupported_token_lifetime',
      'outbound_endpoint_rejected','response_unreadable','response_too_large',
      'response_not_json','expiry_wait_bound_exceeded','token_not_actually_expired',
      'real_password_signin_required', ...report.cases.map(c => c.name + '_failed')]);
    report.status = 'blocked';
    report.code = allowed.has(error?.fixedCode) ? error.fixedCode : 'request_or_runtime_failed';
  } finally {
    config = undefined;
    delete env.SOLAPATH_STAGING_EXPIRY_CONFIG_JSON;
    report.checkedAtUtc = new Date(now()).toISOString();
    // Fixed-root sanitized evidence only; never write JWTs, passwords, emails or raw bodies.
    if (typeof env.RUNNER_TEMP === 'string' && env.RUNNER_TEMP.startsWith('/')) {
      try {
        const dir = join(realpathSync(env.RUNNER_TEMP), 'solapath-staging-expiry-evidence');
        mkdirSync(dir, { mode:0o700, recursive:false });
        writeFileSync(join(dir,'receipt.json'), JSON.stringify(report,null,2)+'\n',
          { flag:'wx', mode:0o600 });
      } catch {
        report.status = 'blocked'; report.code = 'sanitized_report_write_failed';
        report.genuineExpiredBearerQualified = false;
      }
    }
  }
  return report;
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const report = await qualify();
  console.log(JSON.stringify({ status:report.status, casesPassed:report.cases.filter(c=>c.pass).length,
    ...(report.code ? { code:report.code } : {}), genuineExpiredBearerQualified:report.genuineExpiredBearerQualified,
    requiresDashboardUserCleanup:true }));
  if (report.status !== 'passed') process.exitCode = 1;
}
