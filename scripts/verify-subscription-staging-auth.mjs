#!/usr/bin/env node
// Client-only qualification. Real accounts are created/managed in the staging
// Dashboard. No AuthAdmin API, service key, forged JWT, email, SMS, or SQL here.
// Only aggregate output is printable; credentials/session/TOTP data stay in
// external 0600 files within a 0700 directory. See STAGING-AUTH-RUNBOOK.md.
import { constants } from 'node:fs';
import { lstat, open, realpath, rename, unlink } from 'node:fs/promises';
import { createHmac, createHash, randomBytes, randomUUID } from 'node:crypto';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import { setTimeout as delay } from 'node:timers/promises';
import { createClient } from '@supabase/supabase-js';

export const PROJECT_REF = 'axlfbhiedcrefyffmfvs';
export const ORIGIN = 'https://' + PROJECT_REF + '.supabase.co';
export const FUNCTION_SLUG = 'subscription-staging-api';
export const PHASES = ['baseline', 'mfa', 'signout', 'prepare-ban', 'check-ban', 'prepare-delete', 'check-delete'];
export const INVALID_JWT_FORMAT_CODE = 'UNAUTHORIZED_INVALID_JWT_FORMAT';
const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_RESPONSE = 65536;
const MAX_TOTP_ENROLLMENT_RESPONSE = 512 * 1024;
const require = createRequire(import.meta.url);
const RPCS = new Set(['billing_release_enabled', 'billing_check_active_session',
  'get_app_admin_role', 'get_my_family_adult_review', 'list_pending_family_adult_reviews']);
const SAFE_AUTH_CODES = new Set(['invalid_credentials', 'user_banned', 'user_not_found',
  'session_not_found', 'refresh_token_not_found', 'refresh_token_already_used',
  'mfa_verification_failed', 'mfa_challenge_expired', 'mfa_totp_enroll_not_enabled',
  'mfa_totp_verify_not_enabled', 'mfa_factor_not_found', 'over_request_rate_limit',
  'qualification_transport_failed']);

class QualificationError extends Error {}
function ensure(value, code) {
  if (!value) throw new QualificationError(code);
}
function keysExactly(value, keys) {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).sort().join('|') === [...keys].sort().join('|'));
}
function fingerprint(value) {
  return createHash('sha256').update(value).digest('hex');
}
function codeOf(error) {
  return SAFE_AUTH_CODES.has(error?.code) ? error.code : error ? 'unexpected_auth_error' : null;
}
export function validateConfig(config, now = Date.now()) {
  ensure(keysExactly(config, ['projectRef', 'origin', 'functionSlug', 'publishableKey',
    'preflight', 'accounts']), 'invalid_configuration');
  ensure(config.projectRef === PROJECT_REF && config.origin === ORIGIN &&
    config.functionSlug === FUNCTION_SLUG, 'staging_target_mismatch');
  ensure(typeof config.publishableKey === 'string' &&
    /^sb_publishable_[A-Za-z0-9_-]{12,300}$/.test(config.publishableKey), 'publishable_key_required');
  ensure(keysExactly(config.preflight, ['checkedAt', 'securityNotificationsOff',
    'authHooksAbsent', 'totpEnabled', 'smsDisabled']), 'invalid_preflight');
  const checked = Date.parse(config.preflight.checkedAt);
  ensure(Number.isFinite(checked) && checked <= now + 300000 && now - checked < 86400000 &&
    ['securityNotificationsOff', 'authHooksAbsent', 'totpEnabled', 'smsDisabled']
      .every((key) => config.preflight[key] === true), 'fresh_no_outbound_preflight_required');
  ensure(config.accounts && typeof config.accounts === 'object' && !Array.isArray(config.accounts) &&
    Object.keys(config.accounts).length >= 1 && Object.keys(config.accounts).length <= 2 &&
    Object.keys(config.accounts).every((key) => ['ordinary', 'owner'].includes(key)), 'invalid_accounts');
  const emails = new Set();
  for (const account of Object.values(config.accounts)) {
    ensure(keysExactly(account, ['email', 'password']), 'invalid_account');
    ensure(typeof account.email === 'string' &&
      /^solapath-qualification-[a-z0-9-]{8,80}@example\.invalid$/.test(account.email), 'synthetic_email_required');
    ensure(typeof account.password === 'string' && account.password.length >= 20 &&
      account.password.length <= 256, 'strong_synthetic_password_required');
    ensure(!emails.has(account.email), 'distinct_accounts_required');
    emails.add(account.email);
  }
  return config;
}

// A decoded claim is only an input/expiry guard. Auth getUser and actual server
// responses provide verification; this never signs or alters a token.
export function tokenClaims(token, now = Date.now()) {
  ensure(typeof token === 'string' && token.length < 8192, 'invalid_session');
  let value;
  try { value = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8')); }
  catch { throw new QualificationError('invalid_session'); }
  ensure(token.split('.').length === 3 && value.iss === ORIGIN + '/auth/v1' &&
    value.role === 'authenticated' && UUID.test(value.sub) && UUID.test(value.session_id) &&
    ['aal1', 'aal2'].includes(value.aal), 'session_project_or_identity_mismatch');
  ensure(Number.isFinite(value.exp) && value.exp * 1000 > now + 60000,
    'unexpired_session_required_repeat_prepare_phase');
  return value;
}

function isWithin(path, parent) {
  const rel = relative(parent, path);
  return rel === '' || (!rel.startsWith('..' + sep) && rel !== '..' && !isAbsolute(rel));
}
async function checkedPath(path, allowMissing = false) {
  ensure(typeof path === 'string' && isAbsolute(path), 'absolute_private_file_required');
  const parent = await realpath(dirname(path));
  const repo = await realpath(REPO);
  ensure(!isWithin(parent, repo), 'private_file_must_be_outside_repository');
  const directory = await lstat(parent);
  ensure(directory.isDirectory() && (directory.mode & 0o777) === 0o700 &&
    directory.uid === process.getuid(), 'private_directory_must_be_owned_mode_0700');
  const full = resolve(parent, path.split(sep).at(-1));
  let entry;
  try { entry = await lstat(full); }
  catch (error) { if (allowMissing && error.code === 'ENOENT') return full; throw error; }
  ensure(entry.isFile() && !entry.isSymbolicLink() && entry.nlink === 1 &&
    entry.uid === process.getuid() && (entry.mode & 0o777) === 0o600 &&
    entry.size <= 32768, 'private_file_must_be_owned_regular_mode_0600');
  return full;
}
export async function readPrivateJson(path, allowMissing = false) {
  const full = await checkedPath(path, allowMissing);
  let file;
  try { file = await open(full, constants.O_RDONLY | constants.O_NOFOLLOW); }
  catch (error) { if (allowMissing && error.code === 'ENOENT') return null; throw error; }
  try {
    const stat = await file.stat();
    ensure(stat.isFile() && stat.uid === process.getuid() &&
      (stat.mode & 0o777) === 0o600 && stat.nlink === 1 && stat.size <= 32768, 'unsafe_private_file');
    return JSON.parse(await file.readFile('utf8'));
  } finally { await file.close(); }
}
export async function writePrivateJson(path, value) {
  const full = await checkedPath(path, true);
  const temp = full + '.tmp-' + randomBytes(12).toString('hex');
  let file;
  try {
    file = await open(temp, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600);
    await file.writeFile(JSON.stringify(value));
    await file.sync();
    await file.close();
    file = null;
    await rename(temp, full);
  } finally {
    if (file) await file.close();
    await unlink(temp).catch(() => {});
  }
}

export function validateRequest(input, init = {}) {
  ensure(typeof input === 'string' || input instanceof URL, 'request_object_not_supported');
  const url = new URL(input);
  const method = (init.method ?? 'GET').toUpperCase();
  ensure(url.origin === ORIGIN && !url.username && !url.password && !url.hash, 'outbound_origin_blocked');
  const p = url.pathname;
  let allowed = false;
  if (p === '/auth/v1/token' && method === 'POST')
    allowed = ['?grant_type=password', '?grant_type=refresh_token'].includes(url.search);
  if (p === '/auth/v1/user' && ['GET', 'PUT'].includes(method) && !url.search) allowed = true;
  if (p === '/auth/v1/logout' && method === 'POST' && url.search === '?scope=local') allowed = true;
  if (p === '/auth/v1/factors' && method === 'POST' && !url.search) allowed = true;
  if (/^\/auth\/v1\/factors\/[0-9a-f-]{36}\/(?:challenge|verify)$/.test(p) &&
    method === 'POST' && !url.search) allowed = true;
  if (p.startsWith('/rest/v1/rpc/') && RPCS.has(p.slice('/rest/v1/rpc/'.length)) &&
    method === 'POST' && !url.search) allowed = true;
  if (p === '/functions/v1/' + FUNCTION_SLUG && ['POST', 'GET', 'OPTIONS'].includes(method) &&
    !url.search) allowed = true;
  ensure(allowed, 'outbound_route_blocked');
  if (p === '/auth/v1/user' && method === 'PUT') {
    let body;
    try { body = JSON.parse(init.body); } catch { throw new QualificationError('only_metadata_update_allowed'); }
    ensure(keysExactly(body, ['data']) || (keysExactly(body, ['data', 'code_challenge', 'code_challenge_method']) &&
      body.code_challenge === null && body.code_challenge_method === null), 'only_metadata_update_allowed');
  }
  if (p === '/auth/v1/factors' && method === 'POST') {
    let body;
    try { body = JSON.parse(init.body); } catch { throw new QualificationError('totp_only'); }
    ensure(body.factor_type === 'totp' && !('phone' in body), 'totp_only');
  }
  return url;
}
export function guardedFetch(fetchImpl = fetch, { onTotpEnrollment } = {}) {
  return async (input, init = {}) => {
    const url = validateRequest(input, init);
    const response = await fetchImpl(url, { ...init, redirect: 'manual', signal: AbortSignal.timeout(15000) });
    ensure(response.status < 300 || response.status >= 400, 'redirect_blocked');
    // Only this validated TOTP POST returns an inline SVG. Errors, challenge,
    // verify, and every other route keep the normal response bound.
    const enrollment = url.pathname === '/auth/v1/factors' && init.method?.toUpperCase() === 'POST' && response.ok;
    const limit = enrollment ? MAX_TOTP_ENROLLMENT_RESPONSE : MAX_RESPONSE;
    const reader = response.body?.getReader();
    const chunks = [];
    let size = 0;
    if (reader) while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) {
        try { await reader.cancel(); } catch { /* Preserve only the fixed size-limit diagnostic. */ }
        throw new QualificationError(enrollment ? 'totp_enrollment_response_limit' : 'response_limit');
      }
      chunks.push(value);
    }
    if (enrollment) onTotpEnrollment?.(size > MAX_RESPONSE);
    return new Response([204, 205, 304].includes(response.status) ? null : Buffer.concat(chunks),
      { status: response.status, statusText: response.statusText, headers: response.headers });
  };
}

function validateTotpSecret(secret) {
  ensure(typeof secret === 'string' && /^[A-Z2-7]+=*$/i.test(secret), 'invalid_totp_secret');
}
export function totp(secret, now = Date.now()) {
  validateTotpSecret(secret);
  let value = 0, bits = 0;
  const bytes = [];
  for (const char of secret.replace(/=+$/, '').toUpperCase()) {
    value = (value << 5) | 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(char);
    bits += 5;
    if (bits >= 8) { bytes.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(now / 30000)));
  const digest = createHmac('sha1', Buffer.from(bytes)).update(counter).digest();
  return String((digest.readUInt32BE(digest[19] & 15) & 0x7fffffff) % 1000000).padStart(6, '0');
}
export function checkResponse(response, expected) {
  return response.httpStatus === expected.httpStatus &&
    (expected.status === undefined || response.body?.status === expected.status) &&
    (expected.code === undefined || response.body?.code === expected.code) &&
    (expected.message === undefined || response.body?.message === expected.message) &&
    (expected.disabled !== true || (keysExactly(response.body, ['status', 'checkoutEnabled']) &&
      response.body.status === 'disabled' && response.body.checkoutEnabled === false)) &&
    (expected.resultFalse !== true || (response.body?.status === 'ok' && response.body.result === false));
}
// A platform format rejection is valid only for the deliberately malformed
// bearer case. Retained genuine sessions still require the handler's denial.
export function invalidBearerDenied(response) {
  return response.httpStatus === 401 && (response.body?.status === 'unauthorized' ||
    response.body?.code === 401 || response.body?.code === INVALID_JWT_FORMAT_CODE);
}
export function resultFor(name, response, pass) {
  const body = response?.body;
  const platformPreflight = name === 'invalid_bearer' && response?.httpStatus === 401 &&
    body?.code === INVALID_JWT_FORMAT_CODE;
  const handlerStatuses = ['disabled', 'unauthorized', 'invalid_request', 'too_large',
    'invalid_content_type', 'method_not_allowed', 'ok', 'unavailable', 'available'];
  return { name, pass: Boolean(pass), httpStatus: response?.httpStatus ?? null,
    layer: platformPreflight ? 'platform_auth_preflight' : handlerStatuses.includes(body?.status) ? 'handler' :
      typeof body?.code === 'string' && /^(42501|PGRST[0-9]{3})$/.test(body.code) ? 'postgrest' :
      body?.code === 401 ? 'gateway' : 'auth_or_transport',
    responseCode: platformPreflight ? INVALID_JWT_FORMAT_CODE : handlerStatuses.includes(body?.status) ? body.status :
      typeof body?.code === 'string' && /^(42501|PGRST[0-9]{3})$/.test(body.code) ? body.code : null };
}

export async function runPhase(config, phase, alias, statePath, { fetchImpl = fetch, now = () => Date.now() } = {}) {
  validateConfig(config, now());
  ensure(PHASES.includes(phase) && ['ordinary', 'owner'].includes(alias) && config.accounts[alias],
    'invalid_phase_or_account');
  ensure(require('@supabase/supabase-js/package.json').version === '2.57.4', 'pinned_sdk_version_required');
  const account = config.accounts[alias];
  let enrollmentExceededDefaultLimit;
  let enrollmentLimitFailed = false;
  const fetcher = guardedFetch(fetchImpl, {
    onTotpEnrollment: (exceeded) => { enrollmentExceededDefaultLimit = exceeded; },
  });
  const results = [];
  // auth-js logs thrown transport errors even with debug:false. Return a fixed,
  // non-retryable error response to that SDK boundary so no exception containing
  // request credentials/server data can reach its console logger.
  const sdkFetch = async (...args) => {
    try { return await fetcher(...args); }
    catch (error) {
      if (error instanceof QualificationError && error.message === 'totp_enrollment_response_limit')
        enrollmentLimitFailed = true;
      return Response.json({ code: 'qualification_transport_failed', message: 'qualification transport failed' },
        { status: 400, headers: { 'x-supabase-api-version': '2024-01-01' } });
    }
  };
  const client = () => createClient(ORIGIN, config.publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, debug: false },
    global: { fetch: sdkFetch },
  });
  const request = async (path, token, body, options = {}) => {
    const headers = { apikey: config.publishableKey, Accept: 'application/json' };
    if (token) headers.Authorization = 'Bearer ' + token;
    if (options.contentType !== null) headers['Content-Type'] = options.contentType ?? 'application/json';
    const response = await fetcher(ORIGIN + path, { method: options.method ?? 'POST', headers,
      ...(['GET', 'OPTIONS'].includes(options.method) ? {} :
        { body: options.raw ?? JSON.stringify(body) }) });
    let parsed = null;
    try { parsed = await response.json(); } catch { /* Invalid JSON cannot satisfy an expected body. */ }
    return { httpStatus: response.status, body: parsed };
  };
  const api = (token, body, options) => request('/functions/v1/' + FUNCTION_SLUG, token, body, options);
  const rpc = (token, name, body = {}) => request('/rest/v1/rpc/' + name, token, body);
  const record = (name, response, expected) => results.push(resultFor(name, response,
    typeof expected === 'function' ? expected(response) : checkResponse(response, expected)));
  let state = await readPrivateJson(statePath, true);
  const save = async () => {
    state.updatedAt = new Date(now()).toISOString();
    await writePrivateJson(statePath, state);
  };
  if (state) ensure(state.version === 1 && state.projectRef === PROJECT_REF &&
    state.functionSlug === FUNCTION_SLUG && state.alias === alias &&
    state.emailHash === fingerprint(account.email), 'saved_state_identity_mismatch');
  if (phase === 'baseline') ensure(!state, 'baseline_requires_new_state_file');
  else ensure(state, 'saved_phase_state_required');

  async function freshSession(stage) {
    const c = client();
    const login = await c.auth.signInWithPassword(account);
    ensure(!login.error && login.data?.session, 'real_password_sign_in_failed');
    const session = login.data.session;
    const claims = tokenClaims(session.access_token, now());
    const verified = await c.auth.getUser(session.access_token);
    ensure(!verified.error && verified.data.user?.id === claims.sub &&
      verified.data.user.email?.toLowerCase() === account.email && claims.aal === 'aal1',
      'real_session_verification_failed');
    state = { ...(state ?? {}), version: 1, projectRef: PROJECT_REF, functionSlug: FUNCTION_SLUG,
      alias, emailHash: fingerprint(account.email), stage, subject: claims.sub,
      accessToken: session.access_token, refreshToken: session.refresh_token };
    await save();
    results.push({ name: 'real_password_session_aal1', pass: true, httpStatus: 200,
      layer: 'auth', responseCode: null });
    return c;
  }
  async function restoreSession() {
    tokenClaims(state.accessToken, now());
    const c = client();
    const restored = await c.auth.setSession({ access_token: state.accessToken, refresh_token: state.refreshToken });
    ensure(!restored.error && restored.data.user?.id === state.subject, 'saved_session_restore_failed');
    return c;
  }
  async function statusDisabled(token, name = 'valid_session_disabled_status') {
    record(name, await api(token, { action: 'status' }), { httpStatus: 200, disabled: true });
    ensure(results.at(-1).pass, 'disabled_gate_control_failed');
  }
  async function ownerBoundary(token, level) {
    const role = await rpc(token, 'get_app_admin_role');
    record('server_owned_role_' + level, role, (r) => r.httpStatus === 200 &&
      r.body === (alias === 'owner' ? 'APP_OWNER' : null));
    const pending = await rpc(token, 'list_pending_family_adult_reviews');
    const denied = alias !== 'owner' || level !== 'aal2';
    record('owner_review_boundary_' + level, pending, denied ?
      { httpStatus: 403, code: '42501', message: alias === 'owner' ? 'mfa_required' : 'app_owner_required' } :
      (r) => r.httpStatus === 200 && Array.isArray(r.body));
  }
  async function staleDenied(label) {
    tokenClaims(state.accessToken, now());
    record(label + '_bearer_api_denied', await api(state.accessToken, { action: 'status' }),
      { httpStatus: 401, status: 'unauthorized' });
    record(label + '_active_session_rpc_denied', await rpc(state.accessToken, 'get_my_family_adult_review'),
      { httpStatus: 403, code: '42501', message: 'active_session_required' });
  }
  async function rejectLogin(expectedCode) {
    const c = client();
    const login = await c.auth.signInWithPassword(account);
    // A surprising success must not leave an additional test session behind.
    if (login.data?.session) await c.auth.signOut({ scope: 'local' });
    results.push({ name: 'new_password_sign_in_denied', pass: codeOf(login.error) === expectedCode &&
      !login.data?.session, httpStatus: login.error?.status ?? null,
      layer: 'auth', responseCode: codeOf(login.error) });
  }

  if (phase === 'baseline') {
    const c = await freshSession('baseline_in_progress');
    await statusDisabled(state.accessToken);
    await ownerBoundary(state.accessToken, 'aal1');
    const selfReview = await rpc(state.accessToken, 'get_my_family_adult_review');
    record('active_session_self_review_read', selfReview,
      (r) => r.httpStatus === 200 && r.body === null);
    // This ordinary baseline requires an account outside all households. A
    // populated A-14 fixture must not be mutated by the metadata/negative suite.
    ensure(selfReview.httpStatus !== 200 || selfReview.body === null, 'ordinary_fixture_not_empty');
    ensure(results.at(-1).pass, 'ordinary_self_review_control_failed');
    // Metadata is deliberately untrusted. Change only this disposable user's
    // user_metadata, then verify the actual server role remains unchanged.
    const metadata = await c.auth.updateUser({ data: { role: 'APP_OWNER', plan: 'family', adult_eligible: true } });
    results.push({ name: 'synthetic_user_metadata_update', pass: !metadata.error &&
      metadata.data.user?.id === state.subject, httpStatus: metadata.error?.status ?? 200,
      layer: 'auth', responseCode: codeOf(metadata.error) });
    const refreshed = await c.auth.refreshSession();
    ensure(!refreshed.error && refreshed.data.session, 'session_refresh_failed');
    tokenClaims(refreshed.data.session.access_token, now());
    state.accessToken = refreshed.data.session.access_token;
    state.refreshToken = refreshed.data.session.refresh_token;
    await save();
    await ownerBoundary(state.accessToken, 'metadata');
    record('preflight_options', await api(state.accessToken, null, { method: 'OPTIONS' }), { httpStatus: 204 });
    record('unsupported_method', await api(state.accessToken, null, { method: 'GET' }),
      { httpStatus: 405, status: 'method_not_allowed' });
    record('missing_bearer', await api(null, { action: 'status' }), (r) => r.httpStatus === 401 &&
      (r.body?.status === 'unauthorized' || r.body?.code === 401));
    record('invalid_bearer', await api('not-a-user-jwt', { action: 'status' }), invalidBearerDenied);
    record('content_type_rejected', await api(state.accessToken, { action: 'status' }, { contentType: 'text/plain' }),
      { httpStatus: 415, status: 'invalid_content_type' });
    record('malformed_json_rejected', await api(state.accessToken, null, { raw: '{' }),
      { httpStatus: 400, status: 'invalid_request' });
    record('oversize_rejected', await api(state.accessToken, null, { raw: ' '.repeat(67585) }),
      { httpStatus: 413, status: 'too_large' });
    record('extra_actor_rejected', await api(state.accessToken, { action: 'status', accountId: randomUUID() }),
      { httpStatus: 400, status: 'invalid_request' });
    record('invalid_claim_shape_rejected', await api(state.accessToken, { action: 'claim' }),
      { httpStatus: 400, status: 'invalid_request' });
    for (const body of [{ action: 'family_list' },
      { action: 'family_invite', familyId: randomUUID(), recipientId: randomUUID() },
      { action: 'family_accept', invitationId: randomUUID() }])
      record(body.action + '_disabled', await api(state.accessToken, body), { httpStatus: 403, status: 'disabled' });
    record('unrelated_family_revoke_false', await api(state.accessToken,
      { action: 'family_revoke', invitationId: randomUUID() }), { httpStatus: 200, resultFalse: true });
    for (const [name, args] of [['billing_release_enabled', {}],
      ['billing_check_active_session', { p_account: state.subject, p_session: tokenClaims(state.accessToken, now()).session_id }]])
      record('ordinary_direct_' + name + '_denied', await rpc(state.accessToken, name, args),
        { httpStatus: 403, code: '42501' });
    if (results.every((r) => r.pass)) state.stage = 'baseline_complete';
  } else if (phase === 'mfa') {
    ensure(['baseline_complete', 'mfa_in_progress'].includes(state.stage), 'mfa_phase_order');
    const c = await restoreSession();
    const priorAal1 = state.accessToken;
    ensure(tokenClaims(priorAal1, now()).aal === 'aal1', 'fresh_aal1_session_required');
    if (!state.factor) {
      const enrolled = await c.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'Staging qualification only' });
      ensure(!enrollmentLimitFailed, 'totp_enrollment_response_limit');
      ensure(!enrolled.error && enrolled.data?.totp?.secret && UUID.test(enrolled.data.id), 'totp_enroll_failed');
      state.factor = { id: enrolled.data.id, secret: enrolled.data.totp.secret, enrollmentExceededDefaultLimit };
      state.stage = 'mfa_in_progress';
      try { await save(); } catch { throw new QualificationError('totp_enrollment_checkpoint_failed'); }
    }
    validateTotpSecret(state.factor.secret);
    const challenge = await c.auth.mfa.challenge({ factorId: state.factor.id });
    ensure(!challenge.error && typeof challenge.data?.id === 'string' && UUID.test(challenge.data.id),
      'totp_challenge_failed');
    const remaining = 30000 - now() % 30000;
    if (remaining < 4000) await delay(remaining + 100);
    const verified = await c.auth.mfa.verify({ factorId: state.factor.id, challengeId: challenge.data.id,
      code: totp(state.factor.secret, now()) });
    ensure(!verified.error && verified.data?.access_token, 'real_totp_verification_failed');
    const claims = tokenClaims(verified.data.access_token, now());
    const user = await c.auth.getUser(verified.data.access_token);
    ensure(!user.error && user.data.user?.id === state.subject && claims.sub === state.subject &&
      claims.aal === 'aal2', 'real_aal2_session_required');
    state.accessToken = verified.data.access_token;
    state.refreshToken = verified.data.refresh_token;
    state.stage = 'mfa_complete';
    await save();
    results.push({ name: 'real_totp_aal2_session', pass: true, httpStatus: 200, layer: 'auth', responseCode: null });
    await statusDisabled(state.accessToken, 'aal2_disabled_status');
    await ownerBoundary(state.accessToken, 'aal2');
    await ownerBoundary(priorAal1, 'aal1');
  } else if (phase === 'signout') {
    ensure(['baseline_complete', 'mfa_complete', 'signout_in_progress'].includes(state.stage), 'signout_phase_order');
    if (state.stage !== 'signout_in_progress') {
      const c = await restoreSession();
      await statusDisabled(state.accessToken, 'before_signout_disabled_status');
      ensure(results.every((r) => r.pass), 'pre_signout_control_failed');
      const signedOut = await c.auth.signOut({ scope: 'local' });
      ensure(!signedOut.error, 'client_signout_failed');
      state.stage = 'signout_in_progress';
      await save();
    }
    await staleDenied('signed_out');
    const refreshing = client();
    const refresh = await refreshing.auth.refreshSession({ refresh_token: state.refreshToken });
    if (refresh.data?.session) await refreshing.auth.signOut({ scope: 'local' });
    results.push({ name: 'signed_out_refresh_denied',
      pass: !refresh.data?.session && ['refresh_token_not_found', 'session_not_found'].includes(codeOf(refresh.error)),
      httpStatus: refresh.error?.status ?? null, layer: 'auth', responseCode: codeOf(refresh.error) });
    if (results.every((r) => r.pass)) state.stage = 'signout_complete';
  } else if (phase === 'prepare-ban' || phase === 'prepare-delete') {
    const allowed = phase === 'prepare-ban' ? ['signout_complete', 'awaiting_ban', 'prepare_ban_in_progress'] :
      ['signout_complete', 'ban_checked', 'awaiting_delete', 'prepare_delete_in_progress'];
    ensure(allowed.includes(state.stage), 'prepare_phase_order');
    await freshSession(phase === 'prepare-ban' ? 'prepare_ban_in_progress' : 'prepare_delete_in_progress');
    await statusDisabled(state.accessToken, 'before_dashboard_action_disabled_status');
    // A later denial is meaningful only after this exact retained session has
    // passed the positive candidate control. A failed prepare cannot advance.
    state.stage = phase === 'prepare-ban' ? 'awaiting_ban' : 'awaiting_delete';
  } else if (phase === 'check-ban') {
    ensure(state.stage === 'awaiting_ban', 'ban_phase_order');
    await staleDenied('banned');
    await rejectLogin('user_banned');
    if (results.every((r) => r.pass)) state.stage = 'ban_checked';
  } else if (phase === 'check-delete') {
    ensure(state.stage === 'awaiting_delete', 'delete_phase_order');
    await staleDenied('deleted');
    await rejectLogin('invalid_credentials');
    const refreshing = client();
    const refresh = await refreshing.auth.refreshSession({ refresh_token: state.refreshToken });
    if (refresh.data?.session) await refreshing.auth.signOut({ scope: 'local' });
    results.push({ name: 'deleted_refresh_denied',
      pass: !refresh.data?.session && ['refresh_token_not_found', 'user_not_found', 'session_not_found'].includes(codeOf(refresh.error)),
      httpStatus: refresh.error?.status ?? null, layer: 'auth', responseCode: codeOf(refresh.error) });
    if (results.every((r) => r.pass)) state.stage = 'delete_checked';
  }
  await save();
  return { projectRef: PROJECT_REF, functionSlug: FUNCTION_SLUG, phase, accountKind: alias,
    scope: 'genuine_auth_and_disabled_candidate_only', fullStageAQualified: false,
    appleLifecycleQualified: false, fullAppDeletionQualified: false,
    ...(phase === 'mfa' && typeof state.factor?.enrollmentExceededDefaultLimit === 'boolean' ?
      { enrollmentExceededDefaultLimit: state.factor.enrollmentExceededDefaultLimit } : {}),
    passed: results.filter((r) => r.pass).length, total: results.length, results };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const args = process.argv.slice(2);
    if (args.length === 1 && args[0] === '--dry-run') {
      console.log(JSON.stringify({ projectRef: PROJECT_REF, functionSlug: FUNCTION_SLUG,
        networkRequests: 0, phases: PHASES, realAuthSessionQualified: false }, null, 2));
    } else {
      ensure(args.length === 2, 'phase_and_account_required');
      const config = await readPrivateJson(process.env.SOLAPATH_STAGING_AUTH_CONFIG);
      const statePath = process.env.SOLAPATH_STAGING_AUTH_STATE;
      const report = await runPhase(config, args[0], args[1], statePath);
      console.log(JSON.stringify(report, null, 2));
      if (report.passed !== report.total) process.exitCode = 1;
    }
  } catch (error) {
    // SDK/server/file error messages may contain credentials or identifiers.
    console.error(JSON.stringify({ status: 'blocked',
      code: error instanceof QualificationError ? error.message : 'configuration_phase_or_request_failed',
      realAuthQualificationPass: false }));
    process.exitCode = 1;
  }
}
