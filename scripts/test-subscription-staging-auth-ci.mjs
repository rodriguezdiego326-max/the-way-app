// Purely offline tests. Fake phase reports never qualify hosted Auth or MFA.
import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PHASE_ORDER, PHASE_CASES, PRIVATE_DIRECTORY, EVIDENCE_DIRECTORY,
  assertManualContext, sanitizePhaseReport, runManualQualification } from './run-subscription-staging-auth-ci.mjs';

const SOURCE = 'a'.repeat(40);
const WORKFLOW = 'b'.repeat(40);
const NOW = new Date();
const PASSWORD = 'private-ci-password-canary-never-printed';
const SHORT_PASSWORD = 'short-ci-canary';
const TOKEN = 'private-ci-session-canary-never-uploaded';
const EMAIL = 'solapath-qualification-ci-offline-test@example.invalid';
const OWNER_EMAIL = 'solapath-qualification-second-owner@example.invalid';
const KEY = 'sb_publishable_ci_offline_only_canary';
function configuration() {
  return { projectRef: 'axlfbhiedcrefyffmfvs', origin: 'https://axlfbhiedcrefyffmfvs.supabase.co',
    functionSlug: 'subscription-staging-api', publishableKey: KEY,
    preflight: { checkedAt: NOW.toISOString(), securityNotificationsOff: true,
      authHooksAbsent: true, totpEnabled: true, smsDisabled: true },
    accounts: { ordinary: { email: EMAIL, password: PASSWORD } } };
}
function report(phase) {
  return { projectRef: 'axlfbhiedcrefyffmfvs', functionSlug: 'subscription-staging-api',
    phase, accountKind: 'ordinary', scope: 'genuine_auth_and_disabled_candidate_only',
    ...(phase === 'mfa' ? { enrollmentExceededDefaultLimit: false } : {}),
    fullStageAQualified: false, appleLifecycleQualified: false, fullAppDeletionQualified: false,
    passed: PHASE_CASES[phase].length, total: PHASE_CASES[phase].length,
    results: PHASE_CASES[phase].map((name) => ({ name, pass: true, httpStatus: 200,
      layer: 'handler', responseCode: null })) };
}
function context(folder) {
  return { GITHUB_EVENT_NAME: 'workflow_dispatch', GITHUB_REF: 'refs/heads/codex/ios-subscription-release-integration',
    GITHUB_REPOSITORY: 'rodriguezdiego326-max/the-way-app', GITHUB_SHA: SOURCE,
    SOLAPATH_AUTH_WORKFLOW_SHA: WORKFLOW, GITHUB_RUN_ID: '1234', GITHUB_RUN_ATTEMPT: '1',
    SOLAPATH_RUN_STAGING_AUTH: 'true', RUNNER_TEMP: folder,
    SOLAPATH_STAGING_AUTH_CONFIG_JSON: JSON.stringify(configuration()) };
}
function temporary(t) {
  const folder = mkdtempSync(join(tmpdir(), 'solapath-auth-ci-offline-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  return folder;
}
function run(env, spawn) {
  return runManualQualification({ env, spawn, currentCommit: () => SOURCE, now: () => NOW });
}
function ensureNoSensitiveText(value) {
  for (const secret of [PASSWORD, SHORT_PASSWORD, TOKEN, EMAIL, OWNER_EMAIL, KEY])
    assert.equal(value.includes(secret), false);
}
function ensureNoSensitiveEvidence(folder) {
  const evidence = join(folder, EVIDENCE_DIRECTORY);
  for (const name of readdirSync(evidence)) {
    assert.match(name, /^(?:baseline|mfa|signout|run-summary)\.json$/);
    const value = readFileSync(join(evidence, name), 'utf8');
    ensureNoSensitiveText(value);
    assert.equal(statSync(join(evidence, name)).mode & 0o777, 0o600);
  }
  assert.equal(readdirSync(folder).includes(PRIVATE_DIRECTORY), false);
}
test('manual context requires explicit opt-in, exact repo/ref/event and checked-out SHA', () => {
  const env = context('/tmp/unused');
  assertManualContext(env, SOURCE);
  for (const changes of [{ GITHUB_EVENT_NAME: 'push' }, { GITHUB_EVENT_NAME: 'pull_request' },
    { GITHUB_REF: 'refs/heads/main' }, { GITHUB_REPOSITORY: 'someone/fork' },
    { SOLAPATH_RUN_STAGING_AUTH: 'false' }, { SOLAPATH_RUN_STAGING_AUTH: undefined },
    { GITHUB_SHA: 'c'.repeat(40) }])
    assert.throws(() => assertManualContext({ ...env, ...changes }, SOURCE));
});
test('report sanitizer strips extra data and rejects foreign identities, phases and codes', () => {
  const raw = report('baseline');
  raw.password = PASSWORD;
  raw.results[0].token = TOKEN;
  const clean = JSON.stringify(sanitizePhaseReport(JSON.stringify(raw), 'baseline'));
  assert.equal(clean.includes(PASSWORD), false);
  assert.equal(clean.includes(TOKEN), false);
  for (const mutate of [
    (value) => { value.accountKind = 'owner'; },
    (value) => { value.projectRef = 'tmdozaxdvammarxsxjai'; },
    (value) => { value.fullStageAQualified = true; },
    (value) => { value.results[0].name = PASSWORD; },
    (value) => { value.results[0].responseCode = TOKEN; },
    (value) => { value.passed -= 1; },
    (value) => { value.results.pop(); },
  ]) {
    const changed = report('baseline'); mutate(changed);
    assert.throws(() => sanitizePhaseReport(JSON.stringify(changed), 'baseline'));
  }
  assert.throws(() => sanitizePhaseReport(JSON.stringify(report('mfa')), 'baseline'));
});
test('the platform JWT-format pair only applies to the malformed token at HTTP 401', () => {
  const expected = { httpStatus: 401, layer: 'platform_auth_preflight', responseCode: 'UNAUTHORIZED_INVALID_JWT_FORMAT' };
  const sanitize = (phase, name, overrides = {}) => {
    const raw = report(phase);
    Object.assign(raw.results.find((item) => item.name === name), expected, overrides);
    return sanitizePhaseReport(JSON.stringify(raw), phase);
  };
  assert.deepEqual(sanitize('baseline', 'invalid_bearer').results.find((item) => item.name === 'invalid_bearer'),
    { name: 'invalid_bearer', pass: true, ...expected });
  for (const change of [{ httpStatus: 200 }, { httpStatus: 403 }, { layer: 'handler' }, { responseCode: null }])
    assert.throws(() => sanitize('baseline', 'invalid_bearer', change));
  assert.throws(() => sanitize('baseline', 'missing_bearer'));
  assert.throws(() => sanitize('signout', 'signed_out_bearer_api_denied'));
});
test('successful offline phase model runs only ordinary baseline/MFA/signout and removes private state', (t) => {
  const folder = temporary(t);
  const env = context(folder);
  const phases = [];
  const summary = run(env, (binary, args, options) => {
    assert.equal(binary, process.execPath);
    assert.equal(args.at(-1), 'ordinary');
    const phase = args.at(-2);
    phases.push(phase);
    assert.equal(options.env.SOLAPATH_STAGING_AUTH_CONFIG_JSON, undefined);
    const configPath = options.env.SOLAPATH_STAGING_AUTH_CONFIG;
    assert.equal(statSync(configPath).mode & 0o777, 0o600);
    assert.equal(statSync(join(folder, PRIVATE_DIRECTORY)).mode & 0o777, 0o700);
    assert.equal(JSON.parse(readFileSync(configPath, 'utf8')).accounts.ordinary.password, PASSWORD);
    writeFileSync(options.env.SOLAPATH_STAGING_AUTH_STATE, JSON.stringify({ accessToken: TOKEN }),
      { mode: 0o600 });
    const raw = report(phase);
    raw.results[0].unexpectedSecret = PASSWORD;
    return { status: 0, stdout: JSON.stringify(raw), stderr: TOKEN };
  });
  assert.deepEqual(phases, PHASE_ORDER);
  assert.equal(summary.status, 'passed');
  assert.equal(summary.currentSessionSignoutVerified, true);
  assert.equal(summary.privateFilesRemoved, true);
  assert.equal(summary.requiresDashboardUserCleanup, true);
  assert.equal(summary.dashboardUserDeletionVerified, false);
  assert.equal(summary.fullStageAQualified, false);
  assert.equal(env.SOLAPATH_STAGING_AUTH_CONFIG_JSON, undefined);
  ensureNoSensitiveEvidence(folder);
});
test('failed MFA stops before signout and honestly retains Dashboard cleanup obligation', (t) => {
  const folder = temporary(t);
  const phases = [];
  const summary = run(context(folder), (binary, args, options) => {
    const phase = args.at(-2); phases.push(phase);
    writeFileSync(options.env.SOLAPATH_STAGING_AUTH_STATE, TOKEN, { mode: 0o600 });
    return phase === 'baseline' ? { status: 0, stdout: JSON.stringify(report(phase)), stderr: '' } :
      { status: 1, stdout: '', stderr: PASSWORD + TOKEN };
  });
  assert.deepEqual(phases, ['baseline', 'mfa']);
  assert.equal(summary.status, 'failed');
  assert.equal(summary.mfaPhaseAttempted, true);
  assert.equal(summary.currentSessionSignoutVerified, false);
  assert.equal(summary.requiresDashboardUserCleanup, true);
  ensureNoSensitiveEvidence(folder);
});
test('MFA evidence accepts a boolean size indicator only; other phases drop it', () => {
  const clean = (phase, value) => sanitizePhaseReport(
    JSON.stringify({ ...report(phase), enrollmentExceededDefaultLimit: value }), phase);
  assert.equal(clean('mfa', true).enrollmentExceededDefaultLimit, true);
  assert.equal(clean('mfa', false).enrollmentExceededDefaultLimit, false);
  assert.equal(Object.hasOwn(clean('baseline', true), 'enrollmentExceededDefaultLimit'), false);
  for (const value of [TOKEN, 100000, undefined, null]) assert.throws(() => clean('mfa', value));
});
test('incomplete MFA can retain one fixed diagnostic only; malformed or sensitive text is discarded', (t) => {
  const label = 'totp_enrollment_response_limit';
  const blocked = { status: 'blocked', code: label, realAuthQualificationPass: false };
  const valid = { status: 1, stdout: '', stderr: JSON.stringify(blocked) + '\n' };
  for (const changes of [null, { status: null }, { signal: 'SIGTERM' }, { error: new Error(TOKEN) },
    { stdout: TOKEN }, { stderr: valid.stderr + PASSWORD }, { stderr: valid.stderr + ' '.repeat(512) },
    ...[{ code: TOKEN }, { raw: PASSWORD }, { realAuthQualificationPass: true }, { status: 'passed' }]
      .map((mod) => ({ stderr: JSON.stringify({ ...blocked, ...mod }) }))]) {
    const folder = temporary(t);
    const summary = run(context(folder), (_, args) => args.at(-2) === 'baseline'
      ? { status: 0, stdout: JSON.stringify(report('baseline')) } : { ...valid, ...changes });
    const saved = JSON.parse(readFileSync(join(folder, EVIDENCE_DIRECTORY, 'mfa.json'), 'utf8'));
    assert.equal(summary.status, 'failed');
    assert.equal(summary.phases[2].status, 'not_run');
    assert.equal(saved.reportValidated, false);
    assert.equal(saved.code, changes ? 'harness_did_not_return_a_valid_sanitized_report' : label);
    ensureNoSensitiveEvidence(folder);
  }
});
test('ordinary fixture failures retain only fixed diagnostics and never advance to MFA', (t) => {
  for(const label of ['ordinary_fixture_not_empty','ordinary_self_review_control_failed',TOKEN]){
    const folder=temporary(t);
    let calls=0;
    const summary=run(context(folder),()=>{
      calls++;
      return {status:1,stdout:'',stderr:JSON.stringify({status:'blocked',code:label,realAuthQualificationPass:false})};
    });
    const saved=JSON.parse(readFileSync(join(folder,EVIDENCE_DIRECTORY,'baseline.json'),'utf8'));
    assert.equal(calls,1);
    assert.equal(summary.status,'failed');
    assert.equal(summary.mfaPhaseAttempted,false);
    assert.equal(summary.currentSessionSignoutVerified,false);
    assert.equal(saved.code,label===TOKEN?'harness_did_not_return_a_valid_sanitized_report':label);
    ensureNoSensitiveEvidence(folder);
  }
});
test('raw child output, process errors and timeouts never reach artifacts or imply a pass', (t) => {
  for (const failure of [
    { status: 1, stdout: PASSWORD + TOKEN, stderr: EMAIL },
    { status: null, stdout: JSON.stringify(report('baseline')), stderr: TOKEN, error: new Error(PASSWORD) },
  ]) {
    const folder = temporary(t);
    const summary = run(context(folder), () => failure);
    assert.equal(summary.status, 'failed');
    assert.equal(summary.currentSessionSignoutVerified, false);
    ensureNoSensitiveEvidence(folder);
  }
  for (const message of [PASSWORD + TOKEN, 'strong_synthetic_password_required']) {
    const folder = temporary(t);
    const summary = run(context(folder), () => { throw new Error(message); });
    assert.equal(summary.status, 'blocked');
    assert.equal(summary.code, 'manual_staging_auth_precondition_failed');
    assert.equal(summary.privateFilesRemoved, true);
    ensureNoSensitiveText(JSON.stringify(summary));
    ensureNoSensitiveEvidence(folder);
  }
});
function changedConfiguration(change) {
  const value = configuration();
  change(value);
  return JSON.stringify(value);
}
for (const [label, code, serialized] of [
  ['missing secret', 'staging_auth_secret_missing', undefined],
  ['empty secret', 'staging_auth_secret_missing', ''],
  ['non-string secret', 'staging_auth_secret_invalid_type', { private: PASSWORD }],
  ['oversized secret', 'staging_auth_secret_too_large', PASSWORD + TOKEN + EMAIL + KEY + 'x'.repeat(32769)],
  ['malformed JSON with private canaries', 'staging_auth_configuration_invalid_json',
    JSON.stringify({ password: PASSWORD, token: TOKEN, email: EMAIL, key: KEY }).slice(0, -1)],
  ['invalid root fields', 'invalid_configuration',
    changedConfiguration((value) => { value[TOKEN] = PASSWORD; })],
  ['wrong staging target', 'staging_target_mismatch',
    changedConfiguration((value) => { value.projectRef = TOKEN; })],
  ['invalid publishable key', 'publishable_key_required',
    changedConfiguration((value) => { value.publishableKey = TOKEN; })],
  ['invalid preflight fields', 'invalid_preflight',
    changedConfiguration((value) => { value.preflight[TOKEN] = PASSWORD; })],
  ['stale preflight', 'fresh_no_outbound_preflight_required',
    changedConfiguration((value) => { value.preflight.checkedAt = new Date(NOW.getTime() - 86400001).toISOString(); })],
  ['unverified preflight', 'fresh_no_outbound_preflight_required',
    changedConfiguration((value) => { value.preflight.securityNotificationsOff = false; })],
  ['invalid accounts', 'invalid_accounts',
    changedConfiguration((value) => { value.accounts = { [TOKEN]: value.accounts.ordinary }; })],
  ['invalid account fields', 'invalid_account',
    changedConfiguration((value) => { value.accounts.ordinary[TOKEN] = PASSWORD; })],
  ['invalid synthetic email', 'synthetic_email_required',
    changedConfiguration((value) => { value.accounts.ordinary.email = TOKEN; })],
  ['short password', 'strong_synthetic_password_required',
    changedConfiguration((value) => { value.accounts.ordinary.password = SHORT_PASSWORD; })],
  ['long password', 'strong_synthetic_password_required',
    changedConfiguration((value) => { value.accounts.ordinary.password = PASSWORD.repeat(8); })],
  ['duplicate account identity', 'distinct_accounts_required',
    changedConfiguration((value) => { value.accounts.owner = { ...value.accounts.ordinary }; })],
  ['extra owner credentials', 'ordinary_account_only_required',
    changedConfiguration((value) => { value.accounts.owner = { email: OWNER_EMAIL, password: PASSWORD }; })],
  ['owner-only credentials', 'ordinary_account_only_required',
    changedConfiguration((value) => { value.accounts = { owner: value.accounts.ordinary }; })],
  ['unknown validation exception', 'manual_staging_auth_configuration_failed',
    changedConfiguration((value) => { value.preflight.checkedAt = { toString: PASSWORD, valueOf: TOKEN }; })],
]) {
  test('configuration failure exposes only its fixed code: ' + label, (t) => {
    const folder = temporary(t);
    const env = context(folder);
    env.SOLAPATH_STAGING_AUTH_CONFIG_JSON = serialized;
    let attempts = 0;
    const summary = run(env, () => { attempts += 1; });
    assert.equal(attempts, 0);
    assert.equal(summary.authPhaseAttempted, false);
    assert.equal(summary.mfaPhaseAttempted, false);
    assert.deepEqual(summary.phases, PHASE_ORDER.map((phase) => ({ phase, status: 'not_run' })));
    assert.equal(summary.status, 'blocked');
    assert.equal(summary.code, code);
    assert.equal(summary.preflightObservedAtUtc, undefined);
    assert.equal(summary.privateFilesRemoved, true);
    assert.equal(env.SOLAPATH_STAGING_AUTH_CONFIG_JSON, undefined);
    assert.deepEqual(readdirSync(join(folder, EVIDENCE_DIRECTORY)), ['run-summary.json']);
    assert.deepEqual(JSON.parse(readFileSync(join(folder, EVIDENCE_DIRECTORY, 'run-summary.json'), 'utf8')), summary);
    ensureNoSensitiveText(JSON.stringify(summary));
    ensureNoSensitiveEvidence(folder);
  });
}
test('nonmanual event never materializes the encrypted configuration', (t) => {
  const folder = temporary(t); const env = context(folder);
  env.GITHUB_EVENT_NAME = 'push';
  let attempts = 0;
  const summary = run(env, () => { attempts += 1; });
  assert.equal(summary.status, 'blocked');
  assert.equal(attempts, 0);
  assert.deepEqual(readdirSync(folder), []);
  assert.equal(env.SOLAPATH_STAGING_AUTH_CONFIG_JSON, undefined);
});
