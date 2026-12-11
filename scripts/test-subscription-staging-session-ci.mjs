// Offline boundary tests only. These synthetic reports/tokens are never sent
// to hosted Auth and cannot qualify A-03 or any genuine account/session case.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash } from 'node:crypto';
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync,
  readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse as parseYaml } from 'yaml';
import { PROJECT_REF, ORIGIN, FUNCTION_SLUG } from './verify-subscription-staging-auth.mjs';
import { PHASE_CASES } from './run-subscription-staging-auth-ci.mjs';
import { PRIVATE_DIRECTORY, EVIDENCE_DIRECTORY, MAX_WAIT_MS, POLL_MS,
  PREPARATION_PHASES, assertManualContext, validateSessionConfig,
  sanitizeSessionPhase, runPreparation, waitForBan, runBanChecks,
  cleanupSessionJob } from './run-subscription-staging-session-ci.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE = 'a'.repeat(40);
const WORKFLOW = 'b'.repeat(40);
const START = Date.parse('2026-12-11T09:00:00.000Z');
const EMAILS = { a: 'solapath-qualification-offline-case-a@example.invalid',
  b: 'solapath-qualification-offline-case-b@example.invalid' };
const PASSWORDS = { a: 'private-a-password-canary-never-published',
  b: 'private-b-password-canary-never-published' };
const KEY = 'sb_publishable_offline_canary_no_network';
const RAW_CANARY = 'private-server-error-canary-never-published';
const SUBJECTS = { a: '11111111-1111-4111-8111-111111111111',
  b: '22222222-2222-4222-8222-222222222222' };
const SESSIONS = { a: '33333333-3333-4333-8333-333333333333',
  b: '44444444-4444-4444-8444-444444444444' };
const PREPARE_NAMES = ['real_password_session_aal1', 'before_dashboard_action_disabled_status'];
const BAN_NAMES = ['banned_bearer_api_denied', 'banned_active_session_rpc_denied', 'new_password_sign_in_denied'];
const hash = (value) => createHash('sha256').update(value).digest('hex');
function configuration(now = START) {
  return { projectRef: PROJECT_REF, origin: ORIGIN, functionSlug: FUNCTION_SLUG, publishableKey: KEY,
    preflight: { checkedAt: new Date(now).toISOString(), securityNotificationsOff: true,
      authHooksAbsent: true, totpEnabled: true, smsDisabled: true },
    accounts: Object.fromEntries(['a', 'b'].map((alias) => [alias,
      { email: EMAILS[alias], password: PASSWORDS[alias] }])) };
}
function context(folder) {
  return { GITHUB_EVENT_NAME: 'workflow_dispatch',
    GITHUB_REF: 'refs/heads/codex/ios-subscription-release-integration',
    GITHUB_REPOSITORY: 'rodriguezdiego326-max/the-way-app',
    GITHUB_JOB: 'manual-staging-session-boundaries', GITHUB_SHA: SOURCE,
    SOLAPATH_AUTH_WORKFLOW_SHA: WORKFLOW, GITHUB_RUN_ID: '12345', GITHUB_RUN_ATTEMPT: '1',
    SOLAPATH_RUN_STAGING_SESSION_BOUNDARIES: 'true', SOLAPATH_RUN_STAGING_AUTH: 'false',
    SOLAPATH_RESET_STAGING_AUTH_SESSIONS: 'false', GITHUB_WORKSPACE: ROOT, RUNNER_TEMP: folder,
    SOLAPATH_STAGING_SESSION_CONFIG_JSON: JSON.stringify(configuration()) };
}
function temporary(t) {
  const path = mkdtempSync(join(tmpdir(), 'solapath-session-ci-offline-'));
  t.after(() => rmSync(path, { recursive: true, force: true }));
  return path;
}
function token(alias, expires = START + 3600000) {
  return ['offline-header', Buffer.from(JSON.stringify({ iss: ORIGIN + '/auth/v1',
    role: 'authenticated', sub: SUBJECTS[alias], session_id: SESSIONS[alias], aal: 'aal1',
    exp: Math.floor(expires / 1000) })).toString('base64url'), 'offline-not-a-signature'].join('.');
}
function privateState(alias, stage = 'awaiting_ban', expires) {
  return { version: 1, projectRef: PROJECT_REF, functionSlug: FUNCTION_SLUG,
    alias: 'ordinary', emailHash: hash(EMAILS[alias]), stage, subject: SUBJECTS[alias],
    accessToken: token(alias, expires), refreshToken: 'private-refresh-' + alias + '-canary' };
}
function report(phase) {
  const names = PHASE_CASES[phase] ?? (phase === 'prepare-ban' ? PREPARE_NAMES : BAN_NAMES);
  const pairs = phase === 'prepare-ban'
    ? [[200, 'auth', null], [200, 'handler', 'disabled']]
    : phase === 'check-ban'
      ? [[401, 'handler', 'unauthorized'], [403, 'postgrest', '42501'], [403, 'auth', 'user_banned']]
      : names.map(() => [200, 'handler', null]);
  return { projectRef: PROJECT_REF, functionSlug: FUNCTION_SLUG, phase,
    accountKind: 'ordinary', scope: 'genuine_auth_and_disabled_candidate_only',
    fullStageAQualified: false, appleLifecycleQualified: false, fullAppDeletionQualified: false,
    passed: names.length, total: names.length, unexpectedRaw: RAW_CANARY,
    results: names.map((name, i) => ({ name, pass: true,
      httpStatus: pairs[i][0], layer: pairs[i][1], responseCode: pairs[i][2], token: RAW_CANARY })) };
}
function phaseModel(calls = [], change = () => {}, expiry = {}) {
  return async (config, phase, alias, path) => {
    assert.equal(alias, 'ordinary');
    const identity = config.accounts.ordinary.email === EMAILS.a ? 'a' : 'b';
    assert.equal(config.accounts.ordinary.email, EMAILS[identity]);
    assert.equal(statSync(dirname(path)).mode & 0o777, 0o700);
    calls.push(identity + ':' + phase);
    const stage = { baseline: 'baseline_complete', signout: 'signout_complete',
      'prepare-ban': 'awaiting_ban', 'check-ban': 'ban_checked' }[phase];
    writeFileSync(path, JSON.stringify(privateState(identity, stage, expiry[identity])), { mode: 0o600 });
    const value = report(phase);
    change(value, identity, phase, path);
    return value;
  };
}
function noSensitive(value) {
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  for (const canary of [KEY, RAW_CANARY, ...Object.values(EMAILS), ...Object.values(PASSWORDS),
    ...Object.values(SUBJECTS), ...Object.values(SESSIONS), token('a'), token('b'),
    'private-refresh-a-canary', 'private-refresh-b-canary', hash(EMAILS.a), hash(EMAILS.b)])
    assert.equal(text.includes(canary), false, 'Private data entered printable evidence');
}
function checkEvidence(folder) {
  const path = join(folder, EVIDENCE_DIRECTORY);
  if (!existsSync(path)) return;
  assert.equal(statSync(path).mode & 0o777, 0o700);
  for (const name of readdirSync(path)) {
    assert.ok(['preparation.json', 'readiness.json', 'ban.json', 'cleanup.json'].includes(name));
    const file = join(path, name);
    assert.equal(statSync(file).mode & 0o777, 0o600);
    noSensitive(readFileSync(file, 'utf8'));
  }
}
function options(env, clock = { value: START }) {
  return { env, now: () => clock.value, currentCommit: () => SOURCE };
}
async function prepared(t, changes = {}) {
  const folder = temporary(t), env = context(folder), clock = { value: START }, calls = [];
  const output = await runPreparation({ ...options(env, clock), phaseRunner: phaseModel(calls), ...changes });
  assert.equal(output.status, 'prepared');
  checkEvidence(folder);
  return { folder, env, clock, calls, output, private: join(folder, PRIVATE_DIRECTORY),
    evidence: join(folder, EVIDENCE_DIRECTORY) };
}
const disabled = () => Response.json({ status: 'disabled', checkoutEnabled: false }, { status: 200 });
const denied = () => Response.json({ status: 'unauthorized' }, { status: 401 });
function guardedMock(callback) {
  return async (input, init) => {
    assert.equal(String(input), ORIGIN + '/functions/v1/' + FUNCTION_SLUG);
    assert.equal(init.method, 'POST');
    assert.equal(init.redirect, 'manual');
    assert.equal(init.headers.apikey, KEY);
    assert.deepEqual(JSON.parse(init.body), { action: 'status' });
    return callback(init.headers.Authorization, init);
  };
}

test('manual session execution requires exact dispatch, repository, job, source and exclusive opt-in', () => {
  const env = context('/tmp/unused-session-tests');
  assertManualContext(env, SOURCE);
  for (const changes of [{ GITHUB_EVENT_NAME: 'push' }, { GITHUB_EVENT_NAME: 'pull_request' },
    { GITHUB_REF: 'refs/heads/main' }, { GITHUB_REPOSITORY: 'someone/fork' },
    { GITHUB_JOB: 'manual-staging-auth' }, { GITHUB_SHA: 'c'.repeat(40) },
    { SOLAPATH_AUTH_WORKFLOW_SHA: RAW_CANARY }, { GITHUB_RUN_ATTEMPT: '0' },
    { SOLAPATH_RUN_STAGING_SESSION_BOUNDARIES: 'false' }, { SOLAPATH_RUN_STAGING_SESSION_BOUNDARIES: undefined },
    { SOLAPATH_RUN_STAGING_AUTH: 'true' }, { SOLAPATH_RUN_STAGING_AUTH: undefined },
    { SOLAPATH_RESET_STAGING_AUTH_SESSIONS: 'true' }])
    assert.throws(() => assertManualContext({ ...env, ...changes }, SOURCE));
});

test('configuration requires two distinct ordinary synthetic accounts and a fresh staging preflight', () => {
  const valid = validateSessionConfig(JSON.stringify(configuration()), START);
  assert.deepEqual(Object.keys(valid), ['a', 'b']);
  for (const alias of ['a', 'b']) assert.deepEqual(Object.keys(valid[alias].accounts), ['ordinary']);
  for (const modify of [
    (c) => { c.projectRef = 'tmdozaxdvammarxsxjai'; },
    (c) => { c.origin = 'https://example.com'; },
    (c) => { c.publishableKey = RAW_CANARY; },
    (c) => { c.accounts.b = { ...c.accounts.a }; },
    (c) => { c.accounts.owner = c.accounts.b; delete c.accounts.b; },
    (c) => { c.accounts.a.email = 'personal@example.com'; },
    (c) => { c.accounts.b.password = 'short'; },
    (c) => { c.accounts.b.extra = RAW_CANARY; },
    (c) => { c.preflight.securityNotificationsOff = false; },
    (c) => { c.preflight.checkedAt = new Date(START - 86400000).toISOString(); },
  ]) {
    const c = configuration(); modify(c);
    assert.throws(() => validateSessionConfig(JSON.stringify(c), START));
  }
  for (const serialized of [undefined, '', '{' + RAW_CANARY, RAW_CANARY.repeat(4000)])
    assert.throws(() => validateSessionConfig(serialized, START));
});

test('new phase reports strip extra data and reject false claimed passes or unknown vocabulary', () => {
  for (const phase of ['prepare-ban', 'check-ban']) {
    noSensitive(sanitizeSessionPhase(report(phase), phase));
    for (const modify of [
      (r) => { r.accountKind = 'owner'; },
      (r) => { r.fullStageAQualified = true; },
      (r) => { r.results[0].name = RAW_CANARY; },
      (r) => { r.results[0].responseCode = RAW_CANARY; },
      (r) => { r.results[0].httpStatus = 500; },
      (r) => { r.results[0].layer = 'gateway'; },
      (r) => { r.passed -= 1; },
      (r) => { r.results.pop(); },
    ]) {
      const changed = report(phase); modify(changed);
      assert.throws(() => sanitizeSessionPhase(changed, phase));
    }
  }
  const wrongReason = report('check-ban');
  wrongReason.results[2].responseCode = 'invalid_credentials';
  assert.throws(() => sanitizeSessionPhase(wrongReason, 'check-ban'));
});

test('preparation keeps only owned private state in the running job and emits nonterminal readiness', async (t) => {
  const p = await prepared(t);
  assert.deepEqual(p.calls, ['a', 'b'].flatMap((alias) => PREPARATION_PHASES.map((phase) => alias + ':' + phase)));
  assert.equal(p.env.SOLAPATH_STAGING_SESSION_CONFIG_JSON, undefined);
  assert.equal(statSync(p.private).mode & 0o777, 0o700);
  for (const name of readdirSync(p.private)) assert.equal(statSync(join(p.private, name)).mode & 0o777, 0o600);
  const ready = JSON.parse(readFileSync(join(p.evidence, 'readiness.json'), 'utf8'));
  assert.equal(ready.status, 'awaiting_operator');
  assert.equal(ready.ordinarySessionCount, 2);
  assert.equal(ready.accountAliasToBan, 'a');
  assert.equal(ready.fullA03Qualified, false);
  assert.equal(ready.pairingVerifiedByWorkflow, false);
  assert.equal(ready.dashboardUserDeletionVerified, false);
  assert.equal(ready.deadlineUtc, new Date(START + MAX_WAIT_MS).toISOString());
  assert.equal(p.output.privateFilesRemoved, undefined);
  noSensitive(p.output);
});

test('the earlier real token expiry fixes the operator deadline during preparation', async (t) => {
  const p = await prepared(t, { phaseRunner: phaseModel([], () => {}, { b: START + 300000 }) });
  assert.equal(p.output.deadlineUtc, new Date(START + 240000).toISOString());
  const privateContext = JSON.parse(readFileSync(join(p.private, 'context.json'), 'utf8'));
  assert.equal(privateContext.preparedAt, START);
  assert.equal(privateContext.deadline, START + 240000);
});

test('a parseable timestamp comment is canonicalized before entering printable preflight evidence', async (t) => {
  const folder = temporary(t), env = context(folder), config = configuration();
  config.preflight.checkedAt = new Date(START).toUTCString() + ' (' + RAW_CANARY + ')';
  assert.equal(Date.parse(config.preflight.checkedAt), START);
  env.SOLAPATH_STAGING_SESSION_CONFIG_JSON = JSON.stringify(config);
  const output = await runPreparation({ ...options(env), phaseRunner: phaseModel() });
  assert.equal(output.status, 'prepared');
  assert.equal(output.preflightObservedAtUtc, new Date(START).toISOString());
  noSensitive(output); checkEvidence(folder);
});

test('failed preparation never publishes readiness and removes its private files without claiming remote cleanup', async (t) => {
  for (const failure of ['bad-config', 'phase-failure', 'raw-throw', 'too-little-time']) {
    const folder = temporary(t), env = context(folder), calls = [];
    if (failure === 'bad-config') env.SOLAPATH_STAGING_SESSION_CONFIG_JSON = RAW_CANARY;
    const model = phaseModel(calls, (r, alias, phase) => {
      if (failure === 'phase-failure' && alias === 'a' && phase === 'signout') {
        r.results[0].pass = false; r.passed -= 1;
      }
      if (failure === 'raw-throw') throw new Error(RAW_CANARY + PASSWORDS.a);
    }, failure === 'too-little-time' ? { b: START + 90000 } : {});
    const output = await runPreparation({ ...options(env), phaseRunner: model });
    assert.equal(output.status, 'blocked');
    assert.equal(output.requiresDashboardUserCleanup, true);
    assert.equal(output.dashboardUserDeletionVerified, false);
    assert.equal(existsSync(join(folder, PRIVATE_DIRECTORY)), false);
    assert.equal(existsSync(join(folder, EVIDENCE_DIRECTORY, 'readiness.json')), false);
    assert.equal(env.SOLAPATH_STAGING_SESSION_CONFIG_JSON, undefined);
    noSensitive(output); checkEvidence(folder);
    if (failure === 'bad-config') assert.equal(calls.length, 0);
  }
});

test('existing private state and dangling directory links cannot be reused by preparation', async (t) => {
  for (const kind of ['existing', 'dangling']) {
    const folder = temporary(t), env = context(folder), target = join(folder, PRIVATE_DIRECTORY);
    if (kind === 'existing') {
      mkdirSync(target, { mode: 0o700 });
      writeFileSync(join(target, 'preserved.txt'), RAW_CANARY);
    } else symlinkSync(join(folder, 'missing-target'), target);
    let called = false;
    const output = await runPreparation({ ...options(env), phaseRunner: () => { called = true; } });
    assert.equal(output.status, 'blocked');
    assert.equal(called, false);
    assert.ok(lstatSync(target));
    if (kind === 'existing') assert.equal(readFileSync(join(target, 'preserved.txt'), 'utf8'), RAW_CANARY);
    noSensitive(output);
  }
});

test('check-ban refuses cross-run state, changed private files, missing state and deadline tampering before network', async (t) => {
  for (const mutation of ['run', 'attempt', 'source', 'config', 'state', 'missing', 'deadline']) {
    const p = await prepared(t);
    if (mutation === 'run') p.env.GITHUB_RUN_ID = '88888';
    if (mutation === 'attempt') p.env.GITHUB_RUN_ATTEMPT = '2';
    if (mutation === 'source') p.env.SOLAPATH_AUTH_WORKFLOW_SHA = 'c'.repeat(40);
    if (mutation === 'config') {
      const path = join(p.private, 'a-config.json'), value = JSON.parse(readFileSync(path, 'utf8'));
      value.accounts.ordinary.password += '-changed'; writeFileSync(path, JSON.stringify(value));
    }
    if (mutation === 'state') writeFileSync(join(p.private, 'a-state.json'), RAW_CANARY);
    if (mutation === 'missing') rmSync(join(p.private, 'b-state.json'));
    if (mutation === 'deadline') {
      const path = join(p.private, 'context.json'), value = JSON.parse(readFileSync(path, 'utf8'));
      value.deadline += MAX_WAIT_MS; writeFileSync(path, JSON.stringify(value));
    }
    let requested = false, phaseCalled = false;
    const output = await runBanChecks({ ...options(p.env, p.clock),
      fetchImpl: () => { requested = true; throw new Error(RAW_CANARY); },
      phaseRunner: () => { phaseCalled = true; throw new Error(RAW_CANARY); } });
    assert.equal(output.status, 'blocked');
    assert.equal(output.banBoundaryVerified, false);
    assert.equal(requested, false); assert.equal(phaseCalled, false);
    noSensitive(output); checkEvidence(p.folder);
  }
});

function waitInputs(clock = { value: START }) {
  return { configs: validateSessionConfig(JSON.stringify(configuration()), START),
    states: { a: privateState('a'), b: privateState('b') }, deadline: START + MAX_WAIT_MS,
    now: () => clock.value, wait: async (ms) => { clock.value += ms; } };
}

test('polling advances only from exact disabled status to exact handler unauthorized', async () => {
  const clock = { value: START }, inputs = waitInputs(clock);
  let count = 0;
  const result = await waitForBan({ ...inputs, fetchImpl: guardedMock(() => ++count === 1 ? disabled() : denied()) });
  assert.deepEqual(result, { polls: 2 });
  assert.equal(clock.value, START + POLL_MS);
  assert.equal(inputs.deadline, START + MAX_WAIT_MS);
});

test('gateway denials, redirects, malformed or oversized responses and outages never trigger a ban pass', async () => {
  const factories = [
    () => Response.json({ code: 401, message: RAW_CANARY }, { status: 401 }),
    () => Response.json({ status: 'unauthorized', token: RAW_CANARY }, { status: 401 }),
    () => Response.json({ status: 'disabled', checkoutEnabled: true }),
    () => Response.json({ status: 'disabled', checkoutEnabled: false, extra: true }),
    () => Response.json({ status: 'unauthorized' }, { status: 500 }),
    () => new Response('{malformed-' + RAW_CANARY, { status: 401 }),
    () => new Response(null, { status: 302, headers: { location: 'https://example.com' } }),
    () => new Response(RAW_CANARY.repeat(5000), { status: 200 }),
    () => { throw new Error(RAW_CANARY); },
  ];
  for (const factory of factories) {
    let count = 0;
    await assert.rejects(waitForBan({ ...waitInputs(), fetchImpl: guardedMock(() => { count += 1; return factory(); }) }));
    assert.equal(count, 1);
  }
});

test('fixed elapsed-time and request-count limits stop polling without renewal', async () => {
  const clock = { value: START }, inputs = waitInputs(clock);
  let count = 0;
  await assert.rejects(waitForBan({ ...inputs, deadline: START + POLL_MS,
    fetchImpl: guardedMock(() => { count += 1; return disabled(); }) }), /operator_window_expired/);
  assert.equal(count, 1);
  count = 0;
  await assert.rejects(waitForBan({ ...waitInputs(), wait: async () => {},
    fetchImpl: guardedMock(() => { count += 1; return disabled(); }) }), /operator_window_expired/);
  assert.equal(count, Math.ceil(MAX_WAIT_MS / POLL_MS));
});

test('expiry before a poll or during a response cannot be interpreted as ban enforcement', async () => {
  for (const expire of ['before', 'during']) {
    const clock = { value: START }, inputs = waitInputs(clock);
    inputs.states.a = privateState('a', 'awaiting_ban', START + 61000);
    let requested = 0;
    if (expire === 'before') clock.value += 1001;
    await assert.rejects(waitForBan({ ...inputs, fetchImpl: guardedMock(() => {
      requested += 1; clock.value += 1001; return denied();
    }) }));
    assert.equal(requested, expire === 'before' ? 0 : 1);
  }
});

test('all three ban checks plus the unaffected retained peer are required; pairing stays independently unverified', async (t) => {
  const p = await prepared(t), calls = [];
  const output = await runBanChecks({ ...options(p.env, p.clock), phaseRunner: phaseModel(calls),
    fetchImpl: guardedMock((authorization) => authorization === 'Bearer ' + token('a') ? denied() : disabled()),
    wait: async () => { throw new Error('no polling delay expected'); } });
  assert.equal(output.status, 'passed');
  assert.equal(output.passed, 4); assert.equal(output.total, 4);
  assert.equal(output.banBoundaryVerified, true);
  assert.equal(output.pairingVerifiedByWorkflow, false); assert.equal(output.fullA03Qualified, false);
  assert.equal(output.deployedHostDigestVerifiedByWorkflow, false);
  assert.equal(output.requiresDashboardUserCleanup, true);
  assert.equal(output.dashboardUserDeletionVerified, false);
  assert.deepEqual(calls, ['a:check-ban']);
  assert.equal(existsSync(p.private), true);
  noSensitive(output); checkEvidence(p.folder);
  const cleanup = await cleanupSessionJob(options(p.env, p.clock));
  assert.equal(cleanup.status, 'cleaned'); assert.equal(cleanup.privateFilesRemoved, true);
  assert.equal(existsSync(p.private), false);
  assert.equal(cleanup.dashboardUserDeletionVerified, false); checkEvidence(p.folder);
});

test('a wrong denial reason or an affected peer leaves ban qualification failed', async (t) => {
  for (const failure of ['wrong-login', 'peer-denied']) {
    const p = await prepared(t);
    const output = await runBanChecks({ ...options(p.env, p.clock),
      phaseRunner: phaseModel([], (r) => {
        if (failure === 'wrong-login') {
          r.results[2].pass = false; r.results[2].responseCode = 'invalid_credentials';
          r.results[2].httpStatus = 400; r.passed -= 1;
        }
      }), fetchImpl: guardedMock((authorization) =>
        authorization === 'Bearer ' + token('a') || failure === 'peer-denied' ? denied() : disabled()) });
    assert.equal(output.status, 'failed'); assert.equal(output.banBoundaryVerified, false);
    assert.equal(output.passed, 3); assert.equal(output.fullA03Qualified, false);
    noSensitive(output); checkEvidence(p.folder);
  }
});

test('expiry during the final ban phase prevents success and a repeated command cannot renew readiness', async (t) => {
  const p = await prepared(t), original = p.output.deadlineUtc;
  const output = await runBanChecks({ ...options(p.env, p.clock),
    phaseRunner: phaseModel([], () => { p.clock.value = START + MAX_WAIT_MS; }),
    fetchImpl: guardedMock(() => denied()) });
  assert.equal(output.status, 'blocked'); assert.equal(output.banBoundaryVerified, false);
  assert.equal(output.deadlineUtc, original);
  let requests = 0;
  const repeat = await runBanChecks({ ...options(p.env, p.clock),
    fetchImpl: () => { requests += 1; throw new Error(RAW_CANARY); } });
  assert.equal(repeat.status, 'blocked'); assert.equal(requests, 0);
  const state = JSON.parse(readFileSync(join(p.private, 'context.json'), 'utf8'));
  assert.equal(new Date(state.deadline).toISOString(), original);
  checkEvidence(p.folder);
});

test('a retained token entering its expiry margin or actually expiring during check-ban cannot pass', async (t) => {
  for (const advance of [241000, 301000]) {
    const expiry = START + 300000;
    const p = await prepared(t, { phaseRunner: phaseModel([], () => {}, { a: expiry }) });
    const calls = []; let requests = 0;
    const output = await runBanChecks({ ...options(p.env, p.clock),
      phaseRunner: phaseModel(calls, () => { p.clock.value = START + advance; }, { a: expiry }),
      fetchImpl: guardedMock(() => { requests += 1; return denied(); }) });
    assert.deepEqual(calls, ['a:check-ban']);
    assert.equal(requests, 1); // The unaffected peer must not be counted after the time boundary.
    assert.ok(expiry - p.clock.value < 60000);
    if (advance > 300000) assert.ok(p.clock.value > expiry);
    assert.equal(output.status, 'blocked'); assert.equal(output.banBoundaryVerified, false);
    assert.equal(output.fullA03Qualified, false);
    noSensitive(output); checkEvidence(p.folder);
  }
});

test('raw final-phase errors remain sanitized and independent cleanup handles interrupted work', async (t) => {
  const p = await prepared(t);
  const output = await runBanChecks({ ...options(p.env, p.clock), fetchImpl: guardedMock(() => denied()),
    phaseRunner: () => { throw new Error(RAW_CANARY + PASSWORDS.a); } });
  assert.equal(output.status, 'blocked'); assert.equal(output.banBoundaryVerified, false);
  noSensitive(output); checkEvidence(p.folder);
  const cleanup = await cleanupSessionJob(options(p.env, p.clock));
  assert.equal(cleanup.privateFilesRemoved, true);
  assert.equal(cleanup.dashboardUserDeletionVerified, false);
  assert.equal(existsSync(p.private), false); checkEvidence(p.folder);
});

test('cleanup survives a failed source lookup and does not need the live-execution source check', async (t) => {
  const p = await prepared(t);
  const failed = await runBanChecks({ ...options(p.env, p.clock),
    currentCommit: () => { throw new Error(RAW_CANARY); } });
  assert.equal(failed.status, 'blocked');
  assert.equal(existsSync(p.private), true);
  let sourceLookups = 0;
  const cleanup = await cleanupSessionJob({ ...options(p.env, p.clock), currentCommit: () => {
    sourceLookups += 1; throw new Error(RAW_CANARY);
  } });
  assert.equal(sourceLookups, 0);
  assert.equal(cleanup.status, 'cleaned'); assert.equal(cleanup.privateFilesRemoved, true);
  assert.equal(cleanup.dashboardUserDeletionVerified, false);
  assert.equal(existsSync(p.private), false);
  noSensitive(failed); noSensitive(cleanup); checkEvidence(p.folder);
});

test('cleanup can run before preparation or after cancellation but never follows a private-root symlink', async (t) => {
  const empty = temporary(t);
  const clean = await cleanupSessionJob(options(context(empty)));
  assert.equal(clean.status, 'cleaned'); assert.equal(clean.privateFilesRemoved, true);
  checkEvidence(empty);
  const p = await prepared(t);
  const cancelled = await cleanupSessionJob(options(p.env, p.clock));
  assert.equal(cancelled.status, 'cleaned'); assert.equal(existsSync(p.private), false);
  for (const dangling of [false, true]) {
    const folder = temporary(t), target = join(folder, 'outside-target');
    if (!dangling) {
      mkdirSync(target, { mode: 0o700 }); writeFileSync(join(target, 'canary.txt'), RAW_CANARY);
    }
    const link = join(folder, PRIVATE_DIRECTORY); symlinkSync(target, link);
    const output = await cleanupSessionJob(options(context(folder)));
    assert.equal(output.status, 'blocked'); assert.equal(output.privateFilesRemoved, false);
    assert.equal(lstatSync(link).isSymbolicLink(), true);
    if (!dangling) assert.equal(readFileSync(join(target, 'canary.txt'), 'utf8'), RAW_CANARY);
    noSensitive(output);
  }
});

test('unsafe private or evidence modes are rejected without publishing a false cleanup receipt', async (t) => {
  const p = await prepared(t);
  chmodSync(p.private, 0o755);
  const blocked = await runBanChecks({ ...options(p.env, p.clock),
    fetchImpl: () => { throw new Error('network must not run'); } });
  assert.equal(blocked.status, 'blocked');
  const cleanup = await cleanupSessionJob(options(p.env, p.clock));
  assert.equal(cleanup.status, 'blocked'); assert.equal(cleanup.privateFilesRemoved, false);
  assert.equal(existsSync(join(p.evidence, 'cleanup.json')), false);
  chmodSync(p.private, 0o700);
  chmodSync(join(p.private, 'a-state.json'), 0o644);
  const unsafeFile = await runBanChecks({ ...options(p.env, p.clock),
    fetchImpl: () => { throw new Error('network must not run'); } });
  assert.equal(unsafeFile.status, 'blocked'); noSensitive(unsafeFile);
});

test('manual workflow limits secret exposure, uploads explicit safe files and always runs cleanup', () => {
  const workflow = parseYaml(readFileSync(join(ROOT, '.github/workflows/ios-build220-validation.yml'), 'utf8'));
  assert.equal(workflow.on.workflow_dispatch.inputs.run_staging_session_boundaries.default, false);
  const job = workflow.jobs['manual-staging-session-boundaries'];
  for (const clause of ["github.event_name == 'workflow_dispatch'",
    "github.ref == 'refs/heads/codex/ios-subscription-release-integration'",
    "github.repository == 'rodriguezdiego326-max/the-way-app'",
    'inputs.run_staging_session_boundaries == true', 'inputs.run_staging_auth == false',
    'inputs.reset_staging_auth_sessions == false']) assert.ok(job.if.includes(clause));
  assert.equal(job.concurrency.group, workflow.jobs['manual-staging-auth'].concurrency.group);
  assert.equal(job.concurrency['cancel-in-progress'], false);
  assert.ok(job['timeout-minutes'] <= 20);
  const steps = job.steps;
  const prepareIndex = steps.findIndex((step) => step.run?.includes('staging-session-ci.mjs prepare'));
  const checkIndex = steps.findIndex((step) => step.run?.includes('staging-session-ci.mjs check-ban'));
  const cleanup = steps.find((step) => step.run?.includes('staging-session-ci.mjs cleanup'));
  assert.equal(cleanup.if, 'always()');
  assert.equal(Object.keys(steps[prepareIndex].env).filter((name) => name.includes('CONFIG_JSON')).length, 1);
  const secretSteps = steps.filter((step) => JSON.stringify(step).includes('secrets.SOLAPATH_STAGING_SESSION_CONFIG'));
  assert.equal(secretSteps.length, 1); assert.equal(secretSteps[0], steps[prepareIndex]);
  const readyIndex = steps.findIndex((step) => step.uses?.startsWith('actions/upload-artifact@') &&
    step.with.path.endsWith('/readiness.json'));
  assert.ok(prepareIndex < readyIndex && readyIndex < checkIndex);
  const uploads = steps.filter((step) => step.uses?.startsWith('actions/upload-artifact@'));
  assert.equal(uploads.length, 2);
  for (const step of uploads) {
    assert.equal(step.with['retention-days'], 7);
    for (const path of step.with.path.trim().split('\n')) {
      assert.match(path, /\/solapath-staging-session-evidence\/(readiness|preparation|ban|cleanup)\.json$/);
      assert.equal(path.includes('*'), false); assert.equal(path.includes(PRIVATE_DIRECTORY), false);
    }
  }
  assert.ok(steps.findIndex((step) => step.run?.includes('npm ci --ignore-scripts')) < prepareIndex);
  assert.ok(steps.findIndex((step) => step.run?.includes('test-subscription-staging-session-ci.mjs')) < prepareIndex);
  for (const other of ['manual-staging-auth', 'manual-staging-auth-session-reset'])
    assert.ok(workflow.jobs[other].if.includes('inputs.run_staging_session_boundaries != true'));
});
