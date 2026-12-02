import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';

// Bundles the dispatch core and imports it under Node. All database and APNs
// behavior is mocked via dependency injection — no network, no deployment.

const bundle = await build({
  entryPoints: ['supabase/functions/push-onboarding-reminder/core.ts'],
  bundle: true,
  platform: 'neutral',
  format: 'esm',
  write: false,
});
const { runReminderPass, handlePushRequest, checkAccess, buildReminderPayload,
  refusalReasonFromMessage, REQUIRED_SECRET_NAMES, LEASE_SECONDS, MAX_BATCH } =
  await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].text).toString('base64'));

const UUID_A = '11111111-1111-4111-8111-111111111111';
const UUID_B = '22222222-2222-4222-8222-222222222222';
const UUID_C = '33333333-3333-4333-8333-333333333333';

const FULL_ENV = {
  ONBOARDING_REMINDER_PUSH_SECRET: 'secret-1',
  SUPABASE_URL: 'https://example.supabase.co',
  SUPABASE_SERVICE_ROLE_KEY: 'service-key',
  APNS_KEY_ID: 'KEY',
  APNS_TEAM_ID: 'TEAM',
  APNS_PRIVATE_KEY: '-----BEGIN PRIVATE KEY-----',
  APNS_TOPIC: 'com.rfgforge.solapath',
};

function makeDeps(overrides = {}) {
  const calls = { claim: 0, authorize: 0, record: [], send: [] };
  const deps = {
    calls,
    claim: async (leaseSeconds, max) => {
      calls.claim++;
      assert.equal(leaseSeconds, LEASE_SECONDS);
      assert.ok(max > 0 && max <= MAX_BATCH);
      return (overrides.claimRows ?? []).map(r => ({ ...r }));
    },
    authorize: async (deliveryId, attemptToken) => {
      calls.authorize++;
      if (overrides.authorize) return overrides.authorize(deliveryId, attemptToken);
      return {
        device_token: 'a'.repeat(64),
        environment: 'sandbox',
        device_timezone: 'America/Chicago',
        app_language: 'en',
        registration_version: 3,
      };
    },
    record: async (args) => { calls.record.push({ ...args }); },
    sendApns: async (environment, deviceToken, apnsId, payload) => {
      calls.send.push({ environment, deviceToken, apnsId, payload });
      if (overrides.sendApns) return overrides.sendApns({ environment, deviceToken, apnsId, payload });
      return { kind: 'sent', apnsId };
    },
    now: overrides.now ?? (() => Date.now()),
    log: overrides.log ?? (() => {}),
  };
  return deps;
}

function claimRow(overrides = {}) {
  return {
    delivery_id: UUID_A,
    user_id: UUID_B,
    reminder_stage: 1,
    attempt_token: UUID_C,
    device_token: 'snapshot-token',
    environment: 'production',
    device_timezone: 'Europe/Madrid',
    app_language: 'es',
    ...overrides,
  };
}

// ---- Access control -------------------------------------------------------

test('non-POST methods are rejected before any dependency work', () => {
  for (const method of ['GET', 'PUT', 'DELETE', 'OPTIONS']) {
    const result = checkAccess({ method, secretHeader: 'secret-1' }, FULL_ENV);
    assert.equal(result.ok, false);
    assert.equal(result.status, 405);
  }
});

test('missing caller secret or missing configuration is rejected', () => {
  // missing header value
  assert.equal(checkAccess({ method: 'POST', secretHeader: null }, FULL_ENV).status, 401);
  // wrong secret
  assert.equal(checkAccess({ method: 'POST', secretHeader: 'nope' }, FULL_ENV).status, 401);
  // correct secret but reminder secret unset on server
  const noSecret = { ...FULL_ENV, ONBOARDING_REMINDER_PUSH_SECRET: undefined };
  assert.equal(checkAccess({ method: 'POST', secretHeader: 'secret-1' }, noSecret).status, 401);
  // empty server secret
  const emptySecret = { ...FULL_ENV, ONBOARDING_REMINDER_PUSH_SECRET: '' };
  assert.equal(checkAccess({ method: 'POST', secretHeader: 'secret-1' }, emptySecret).status, 401);
});

test('each required secret individually blocks access with 503 when missing', () => {
  for (const name of REQUIRED_SECRET_NAMES) {
    if (name === 'ONBOARDING_REMINDER_PUSH_SECRET') continue; // empty server secret is 401, covered above
    const env = { ...FULL_ENV, [name]: '' };
    const result = checkAccess({ method: 'POST', secretHeader: 'secret-1' }, env);
    assert.equal(result.ok, false);
    assert.equal(result.status, 503);
    assert.equal(result.error, 'not_configured');
  }
});

test('valid credentials pass and non-credential names are not required', () => {
  const result = checkAccess({ method: 'POST', secretHeader: 'secret-1' }, FULL_ENV);
  assert.equal(result.ok, true);
  const env = { ...FULL_ENV, UNRELATED: 'x' };
  delete env.UNRELATED;
  assert.equal(checkAccess({ method: 'POST', secretHeader: 'secret-1' }, env).ok, true);
});

test('unauthorized or misconfigured requests make zero database and APNs calls', async () => {
  let depsCreated = 0;
  const cases = [
    { method: 'GET', secretHeader: 'secret-1', env: FULL_ENV },
    { method: 'POST', secretHeader: null, env: FULL_ENV },
    { method: 'POST', secretHeader: 'wrong', env: FULL_ENV },
    { method: 'POST', secretHeader: 'secret-1', env: { ...FULL_ENV, APNS_TOPIC: '' } },
    { method: 'POST', secretHeader: 'secret-1', env: { ...FULL_ENV, SUPABASE_SERVICE_ROLE_KEY: ' ' } },
  ];
  for (const input of cases) {
    const response = await handlePushRequest(input, input.env, () => { depsCreated++; return makeDeps(); });
    assert.ok(response.status === 401 || response.status === 405 || response.status === 503,
      `unexpected status ${response.status}`);
    assert.equal(response.body.ok, false);
  }
  assert.equal(depsCreated, 0);
});

// ---- Claim handling -------------------------------------------------------

test('empty claims produce a dispatched pass with zero work', async () => {
  const deps = makeDeps({ claimRows: [] });
  const result = await runReminderPass(deps);
  assert.equal(result.status, 'dispatched');
  assert.equal(result.claimed, 0);
  assert.equal(deps.calls.authorize, 0);
  assert.equal(deps.calls.send.length, 0);
  assert.equal(deps.calls.record.length, 0);
});

test('claim RPC failure aborts the pass before any authorization or send', async () => {
  const deps = makeDeps();
  deps.claim = async () => { throw new Error('boom'); };
  const result = await runReminderPass(deps);
  assert.equal(result.status, 'claim_failed');
  assert.equal(deps.calls.authorize, 0);
  assert.equal(deps.calls.send.length, 0);
  assert.equal(deps.calls.record.length, 0);
});

test('malformed claim batch fails closed before any downstream work', async () => {
  const deps = makeDeps({ claimRows: [
    claimRow({ delivery_id: 'not-a-uuid' }),
    claimRow({ attempt_token: 42 }),
    claimRow(),
  ]});
  const result = await runReminderPass(deps);
  assert.equal(result.status, 'claim_failed');
  assert.equal(result.claimed, 0);
  assert.equal(deps.calls.authorize, 0);
  assert.equal(deps.calls.send.length, 0);
});

test('claim rows do not drive dispatch data; authorization output does', async () => {
  const deps = makeDeps({ claimRows: [claimRow()] });
  const result = await runReminderPass(deps);
  assert.equal(result.accepted, 1);
  // The claim row carries production/es snapshot values that MUST be ignored.
  const send = deps.calls.send[0];
  assert.equal(send.environment, 'sandbox');
  assert.equal(send.deviceToken, 'a'.repeat(64));
  assert.equal(send.payload.solapath_type, 'onboarding_reminder');
  assert.equal(send.payload.aps.alert.body, "Continue your setup whenever you're ready.");
});

// Authorization gate ---------------------------------------------------

class RefusalShim extends Error {
  constructor(reason) { super(`dispatch_refused_${reason}`); this.reason = reason; }
}

const ALL_REFUSALS = [
  'rollout_disabled', 'stale_claim', 'consent_lost', 'not_allowlisted',
  'onboarding_completed', 'not_due_yet', 'device_unavailable',
  'token_rotated', 'quiet_hours',
];

test('every authorization refusal causes zero sends and records unknown', async () => {
  for (const reason of ALL_REFUSALS) {
    const deps = makeDeps({ claimRows: [claimRow()] });
    deps.authorize = async () => { throw new RefusalShim(reason); };
    const result = await runReminderPass(deps);
    assert.equal(deps.calls.send.length, 0, `sent after refusal ${reason}`);
    assert.equal(result.refusals[reason], 1);
    assert.equal(result.accepted, 0);
    assert.equal(deps.calls.record.length, 1);
    assert.equal(deps.calls.record[0].p_status, 'unknown');
    assert.equal(deps.calls.record[0].p_invalidate_device, false);
  }
});

test('authorization errors parsed from message text behave like refusals', async () => {
  assert.equal(refusalReasonFromMessage('dispatch_refused_quiet_hours'), 'quiet_hours');
  assert.equal(refusalReasonFromMessage('ERROR: dispatch_refused_stale_claim (22023)'), 'stale_claim');
  assert.equal(refusalReasonFromMessage('permission denied'), null);
  const deps = makeDeps({ claimRows: [claimRow()] });
  deps.authorize = async () => { throw new Error('ERROR: dispatch_refused_consent_lost (22023)'); };
  const result = await runReminderPass(deps);
  assert.equal(result.refusals.consent_lost, 1);
  assert.equal(deps.calls.send.length, 0);
});

test('authorization RPC transport failure never sends and records unknown', async () => {
  const deps = makeDeps({ claimRows: [claimRow()] });
  deps.authorize = async () => { throw new Error('connection refused'); };
  const result = await runReminderPass(deps);
  assert.equal(deps.calls.send.length, 0);
  assert.equal(result.unknown, 1);
  assert.equal(deps.calls.record[0].p_error_code, 'authorize_failed');
});

test('malformed authorization response (missing fields, bad env) is not sent to', async () => {
  for (const bad of [
    { device_token: '', environment: 'sandbox', device_timezone: 'x', app_language: 'en', registration_version: 1 },
    { device_token: 'a'.repeat(64), environment: 'staging', device_timezone: 'x', app_language: 'en', registration_version: 1 },
    { device_token: 'a'.repeat(64), environment: 'sandbox', device_timezone: '', app_language: 'en', registration_version: 1 },
    { device_token: 'a'.repeat(64), environment: 'sandbox', device_timezone: 'x', app_language: '', registration_version: 1 },
    { device_token: 'a'.repeat(64), environment: 'sandbox', device_timezone: 'x', app_language: 'en', registration_version: 'x' },
    null,
  ]) {
    const deps = makeDeps({ claimRows: [claimRow()] });
    deps.authorize = async () => bad;
    const result = await runReminderPass(deps);
    assert.equal(deps.calls.send.length, 0);
    assert.equal(result.unknown, 1);
    assert.equal(deps.calls.record[0].p_error_code, 'authorize_invalid_response');
  }
});

test('rollout_disabled midway stops the batch: no further authorization or sends', async () => {
  const deps = makeDeps({ claimRows: [claimRow(), claimRow({ delivery_id: UUID_B })] });
  deps.authorize = async () => { deps.calls.authorize++; throw new RefusalShim('rollout_disabled'); };
  const result = await runReminderPass(deps);
  assert.equal(deps.calls.authorize, 1);
  assert.equal(deps.calls.send.length, 0);
  assert.equal(result.status, 'stopped');
  assert.equal(result.stopped_reason, 'rollout_disabled');
});

test('other refusals do not stop the batch', async () => {
  const deps = makeDeps({ claimRows: [claimRow(), claimRow({ delivery_id: UUID_B })] });
  deps.authorize = async (id) => {
    deps.calls.authorize++;
    if (id === UUID_A) throw new RefusalShim('quiet_hours');
    return { device_token: 'a'.repeat(64), environment: 'sandbox', device_timezone: 'x', app_language: 'en', registration_version: 1 };
  };
  const result = await runReminderPass(deps);
  assert.equal(deps.calls.authorize, 2);
  assert.equal(deps.calls.send.length, 1);
  assert.equal(result.status, 'dispatched');
});

// ---- APNs outcomes --------------------------------------------------------

test('accepted (200) outcome records accepted with the apns id', async () => {
  const deps = makeDeps({ claimRows: [claimRow()] });
  const result = await runReminderPass(deps);
  assert.equal(result.accepted, 1);
  assert.equal(deps.calls.record[0].p_status, 'accepted');
  assert.ok(deps.calls.record[0].p_apns_id);
  assert.equal(deps.calls.record[0].p_invalidate_device, false);
  assert.equal(deps.calls.record[0].p_attempt_token, UUID_C);
});

test('retryable provider errors record failed retryable without invalidation', async () => {
  const deps = makeDeps({ claimRows: [claimRow()], sendApns: () => ({ kind: 'failed', code: 'InternalServerError', retryable: true }) });
  const result = await runReminderPass(deps);
  assert.equal(result.failed, 1);
  assert.equal(deps.calls.record[0].p_status, 'failed');
  assert.equal(deps.calls.record[0].p_retryable, true);
  assert.equal(deps.calls.record[0].p_invalidate_device, false);
  assert.equal(deps.calls.record[0].p_apns_id, null);
});

test('token-specific permanent errors record failed permanent WITH invalidation', async () => {
  for (const code of ['Unregistered', 'BadDeviceToken']) {
    const deps = makeDeps({ claimRows: [claimRow()], sendApns: () => ({ kind: 'invalid_token', code }) });
    const result = await runReminderPass(deps);
    assert.equal(result.failed, 1);
    assert.equal(deps.calls.record[0].p_retryable, false);
    assert.equal(deps.calls.record[0].p_invalidate_device, true);
    assert.equal(deps.calls.record[0].p_error_code, code);
  }
});

test('provider-configuration and other permanent errors do NOT invalidate devices', async () => {
  for (const outcome of [
    { kind: 'failed', code: 'BadTopic', retryable: false },
    { kind: 'failed', code: 'InvalidProviderToken', retryable: false },
    { kind: 'failed', code: 'http_403', retryable: false },
    { kind: 'failed', code: 'TooManyRequests', retryable: true },
  ]) {
    const deps = makeDeps({ claimRows: [claimRow()], sendApns: () => outcome });
    const result = await runReminderPass(deps);
    assert.equal(result.failed, 1);
    assert.equal(deps.calls.record[0].p_invalidate_device, false);
    assert.equal(deps.calls.record[0].p_retryable, outcome.retryable);
  }
});

test('ambiguous timeouts and network errors record unknown, never not-sent', async () => {
  const deps = makeDeps({ claimRows: [claimRow()], sendApns: () => ({ kind: 'failed', code: 'network_error', retryable: true }) });
  const result = await runReminderPass(deps);
  assert.equal(result.unknown, 1);
  assert.equal(result.failed, 0);
  assert.equal(deps.calls.record[0].p_status, 'unknown');
  assert.equal(deps.calls.record[0].p_error_code, 'network_unknown');
  assert.equal(deps.calls.record[0].p_apns_id, null);
});

test('a sendApns exception is treated as an ambiguous unknown', async () => {
  const deps = makeDeps({ claimRows: [claimRow()], sendApns: () => { throw new Error('socket hang up'); } });
  const result = await runReminderPass(deps);
  assert.equal(result.unknown, 1);
  assert.equal(deps.calls.record[0].p_status, 'unknown');
});

test('the transport never retries automatically inside the pass', async () => {
  const deps = makeDeps({ claimRows: [claimRow()], sendApns: () => ({ kind: 'failed', code: 'InternalServerError', retryable: true }) });
  await runReminderPass(deps);
  assert.equal(deps.calls.send.length, 1);
});

test('result-recording failure after acceptance causes no resend', async () => {
  const recordCalls = [];
  const deps = makeDeps({ claimRows: [claimRow()] });
  deps.record = async (args) => {
    recordCalls.push(args);
    if (args.p_status === 'accepted') throw new Error('db down');
  };
  const result = await runReminderPass(deps);
  assert.equal(result.accepted, 1);
  assert.equal(result.recording_failures, 1);
  assert.equal(deps.calls.send.length, 1);
  // exactly one record attempt, no retry of the send
  assert.equal(recordCalls.length, 1);
});

test('result-recording failure after APNs error is reported, no resend', async () => {
  const deps = makeDeps({ claimRows: [claimRow()], sendApns: () => ({ kind: 'failed', code: 'BadTopic', retryable: false }) });
  deps.record = async () => { throw new Error('db down'); };
  const result = await runReminderPass(deps);
  assert.equal(result.recording_failures, 1);
  assert.equal(deps.calls.send.length, 1);
});

// ---- Lease bounds ---------------------------------------------------------

test('work stops at the lease deadline before another authorization', async () => {
  const deps = makeDeps({ claimRows: [claimRow(), claimRow({ delivery_id: UUID_B })] });
  // After the first delivery completes, time jumps past the lease deadline.
  deps.now = () => (deps.calls.authorize >= 1 ? LEASE_SECONDS * 1000 : 0);
  const result = await runReminderPass(deps);
  assert.equal(deps.calls.authorize, 1);
  assert.equal(result.status, 'stopped');
  assert.equal(result.stopped_reason, 'lease_deadline');
});

// ---- Copy and privacy -----------------------------------------------------

test('English and Spanish payloads use the reviewed copy', () => {
  const en = buildReminderPayload('en');
  assert.equal(en.aps.alert.title, 'Finish setting up SOLAPATH');
  assert.equal(en.aps.alert.body, "Continue your setup whenever you're ready.");
  const es = buildReminderPayload('es');
  assert.equal(es.aps.alert.title, 'Termina de configurar SOLAPATH');
  assert.equal(es.aps.alert.body, 'Continúa la configuración cuando quieras.');
  // unknown/missing language falls back to English
  const fallback = buildReminderPayload(undefined);
  assert.equal(fallback.aps.alert.title, 'Finish setting up SOLAPATH');
  for (const p of [en, es, fallback]) {
    assert.equal(p.solapath_type, 'onboarding_reminder');
    assert.equal(p.schema_version, 1);
    assert.equal(p.aps.sound, 'default');
  }
});

test('error codes are sanitized; no tokens, user ids, payloads, or raw errors leak', async () => {
  const logged = [];
  const deps = makeDeps({
    claimRows: [claimRow({ device_token: 'SECRET-TOKEN' }), claimRow({ delivery_id: UUID_B, user_id: UUID_C })],
    log: (level, message) => logged.push(`${level}:${message}`),
    sendApns: ({ deviceToken }) => ({ kind: 'failed', code: 'x'.repeat(100) + '!!weird chars*', retryable: true }),
  });
  const result = await runReminderPass(deps);
  const joined = JSON.stringify(result) + logged.join('|') + JSON.stringify(deps.calls.record);
  assert.ok(!joined.includes('SECRET-TOKEN'));
  assert.ok(!joined.includes('user-secret'));
  assert.ok(!joined.includes('weird chars'));
  for (const r of deps.calls.record) assert.match(r.p_error_code, /^[A-Za-z0-9_]{1,64}$/);
  for (const key of Object.keys(result)) {
    assert.ok(['status','claimed','authorized','accepted','failed','unknown','refusals','recording_failures','stopped_reason'].includes(key));
  }
});

test('sanitized public result carries aggregate counts only', async () => {
  const deps = makeDeps({ claimRows: [claimRow(), claimRow({ delivery_id: UUID_B })] });
  deps.authorize = async (id) => {
    if (id === UUID_A) throw new RefusalShim('quiet_hours');
    return { device_token: 'a'.repeat(64), environment: 'sandbox', device_timezone: 'x', app_language: 'es', registration_version: 1 };
  };
  const response = await handlePushRequest(
    { method: 'POST', secretHeader: 'secret-1' }, FULL_ENV, () => deps);
  assert.equal(response.status, 200);
  assert.deepEqual(response.body, {
    ok: true, status: 'dispatched', claimed: 2, authorized: 1, accepted: 1,
    failed: 0, unknown: 1, refusals: { quiet_hours: 1 }, recording_failures: 0, stopped_reason: null,
  });
});
