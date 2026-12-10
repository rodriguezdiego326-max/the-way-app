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
const TOKEN = 'private-ci-session-canary-never-uploaded';
const EMAIL = 'solapath-qualification-ci-offline-test@example.invalid';
const KEY = 'sb_publishable_ci_offline_only_canary';
function configuration() {
  return { projectRef: 'ovtkhdsvbkvqjbkujrqw', origin: 'https://ovtkhdsvbkvqjbkujrqw.supabase.co',
    functionSlug: 'subscription-staging-api', publishableKey: KEY,
    preflight: { checkedAt: NOW.toISOString(), securityNotificationsOff: true,
      authHooksAbsent: true, totpEnabled: true, smsDisabled: true },
    accounts: { ordinary: { email: EMAIL, password: PASSWORD } } };
}
function report(phase) {
  return { projectRef: 'ovtkhdsvbkvqjbkujrqw', functionSlug: 'subscription-staging-api',
    phase, accountKind: 'ordinary', scope: 'genuine_auth_and_disabled_candidate_only',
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
function ensureNoSensitiveEvidence(folder) {
  const evidence = join(folder, EVIDENCE_DIRECTORY);
  for (const name of readdirSync(evidence)) {
    assert.match(name, /^(?:baseline|mfa|signout|run-summary)\.json$/);
    const value = readFileSync(join(evidence, name), 'utf8');
    for (const secret of [PASSWORD, TOKEN, EMAIL, KEY]) assert.equal(value.includes(secret), false);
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
  const folder = temporary(t);
  const summary = run(context(folder), () => { throw new Error(PASSWORD + TOKEN); });
  assert.equal(summary.status, 'blocked');
  assert.equal(summary.privateFilesRemoved, true);
  ensureNoSensitiveEvidence(folder);
});
test('missing/stale/unverified input and extra owner credentials fail before any Auth child', (t) => {
  for (const change of [
    (env) => { delete env.SOLAPATH_STAGING_AUTH_CONFIG_JSON; },
    (env, value) => { value.preflight.checkedAt = new Date(NOW.getTime() - 86400001).toISOString(); },
    (env, value) => { value.preflight.securityNotificationsOff = false; },
    (env, value) => { value.accounts.owner = { email: 'solapath-qualification-second-owner@example.invalid', password: PASSWORD }; },
  ]) {
    const folder = temporary(t); const env = context(folder); const value = configuration();
    change(env, value);
    if (env.SOLAPATH_STAGING_AUTH_CONFIG_JSON) env.SOLAPATH_STAGING_AUTH_CONFIG_JSON = JSON.stringify(value);
    let attempts = 0;
    const summary = run(env, () => { attempts += 1; });
    assert.equal(attempts, 0);
    assert.equal(summary.authPhaseAttempted, false);
    assert.equal(summary.status, 'blocked');
    assert.equal(summary.privateFilesRemoved, true);
    ensureNoSensitiveEvidence(folder);
  }
});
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
