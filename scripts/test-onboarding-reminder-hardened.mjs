import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { webcrypto } from 'node:crypto';

// Hardened-sender tests: deadlines, cancellation, allowlist sanitization, and
// the REAL APNs transport adapter (sendApnsAlert) exercised with a mocked
// global fetch. No network, no database, no deployment.

const coreBundle = await build({
  entryPoints: ['supabase/functions/push-onboarding-reminder/core.ts'],
  bundle: true,
  platform: 'neutral',
  format: 'esm',
  write: false,
});
const { runReminderPass, sanitizeCode, SANITIZE_FALLBACK, LEASE_SECONDS, RpcTransportError } =
  await import('data:text/javascript;base64,' +
    Buffer.from(coreBundle.outputFiles[0].text).toString('base64'));

// The apns transport reads Deno.env at send time. Provide a minimal stub so
// the real module (unmodified apart from the optional signal parameter) runs
// under Node with env values we control.
globalThis.Deno = { env: { get: (name) => process.env[name] } };

// providerToken() signs a real ES256 JWT with WebCrypto; generate a real
// P-256 key once so the signing path succeeds under the mocked fetch.
const keyPair = await webcrypto.subtle.generateKey(
  { name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign'],
);
const pkcs8 = await webcrypto.subtle.exportKey('pkcs8', keyPair.privateKey);
const derB64 = Buffer.from(pkcs8).toString('base64');
const pem = `-----BEGIN PRIVATE KEY-----\n${derB64}\n-----END PRIVATE KEY-----`;
process.env.APNS_KEY_ID = 'TESTKEY';
process.env.APNS_TEAM_ID = 'TESTTEAM';
process.env.APNS_PRIVATE_KEY = pem;
process.env.APNS_TOPIC = 'com.rfgforge.solapath';

const apnsBundle = await build({
  entryPoints: ['supabase/functions/_shared/apns.ts'],
  bundle: true,
  platform: 'neutral',
  format: 'esm',
  write: false,
});
const { sendApnsAlert } = await import('data:text/javascript;base64,' +
  Buffer.from(apnsBundle.outputFiles[0].text).toString('base64'));

const UUID_A = '11111111-1111-4111-8111-111111111111';
const UUID_B = '22222222-2222-4222-8222-222222222222';
const UUID_C = '33333333-3333-4333-8333-333333333333';
const DEADLINE_MS = LEASE_SECONDS * 1000 - 15_000;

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

function makeDeps(overrides = {}) {
  const calls = { claim: 0, authorize: 0, record: [], send: [] };
  const deps = {
    calls,
    claim: async (leaseSeconds, max, options) => {
      calls.claim++;
      calls.claimOptions = options;
      return (overrides.claimRows ?? []).map((r) => ({ ...r }));
    },
    authorize: async (deliveryId, attemptToken, options) => {
      calls.authorize++;
      calls.authorizeOptions = options;
      if (overrides.authorize) return overrides.authorize(deliveryId, attemptToken);
      return {
        device_token: 'a'.repeat(64),
        environment: 'sandbox',
        device_timezone: 'America/Chicago',
        app_language: 'en',
        registration_version: 3,
      };
    },
    record: async (args, options) => {
      calls.record.push({ ...args, options });
    },
    sendApns: async (environment, deviceToken, apnsId, payload, options) => {
      calls.send.push({ environment, deviceToken, apnsId, payload, options });
      if (overrides.sendApns) return overrides.sendApns({ environment, deviceToken, apnsId, payload });
      return { kind: 'sent', apnsId };
    },
    now: overrides.now ?? (() => 0),
    log: overrides.log ?? (() => {}),
  };
  return deps;
}

// ---- Adapter receives remaining lease budget -------------------------------

test('claim receives the remaining lease budget, measured from before the claim', async () => {
  const deps = makeDeps({ claimRows: [], now: () => 5_000 });
  await runReminderPass(deps);
  // deadline = 5000 + 120000 - 15000 = 110000; budget at claim = 105000
  assert.equal(deps.calls.claimOptions.remainingMs, DEADLINE_MS);
});

test('authorize receives the remaining budget snapshot taken before the call', async () => {
  const deps = makeDeps({ claimRows: [claimRow()], now: () => 0 });
  await runReminderPass(deps);
  assert.equal(deps.calls.authorizeOptions.remainingMs, DEADLINE_MS);
});

test('sendApns receives the remaining budget snapshot taken after authorization', async () => {
  const deps = makeDeps({ claimRows: [claimRow()], now: () => 0 });
  await runReminderPass(deps);
  assert.equal(deps.calls.send[0].options.remainingMs, DEADLINE_MS);
});

// ---- Lease exhaustion ------------------------------------------------------

test('never starts authorization when less than the per-delivery minimum remains', async () => {
  const deps = makeDeps({
    claimRows: [claimRow()],
    now: () => 0,
  });
  const originalClaim = deps.claim;
  deps.claim = async (...args) => { const rows = await originalClaim(...args); deps.now = () => DEADLINE_MS + 1; return rows; };
  const result = await runReminderPass(deps);
  assert.equal(result.status, 'stopped');
  assert.equal(result.stopped_reason, 'lease_deadline');
  assert.equal(deps.calls.authorize, 0);
  assert.equal(deps.calls.send.length, 0);
});

test('stops with lease_deadline when authorization consumed the budget (no APNs start)', async () => {
  const deps = makeDeps({ claimRows: [claimRow()], now: () => 0 });
  deps.authorize = async () => {
    deps.calls.authorize++;
    // Once authorize RETURNS, the clock is past the deadline minus the
    // per-delivery minimum, so the pass must stop before any send.
    deps.now = () => DEADLINE_MS - 2_000;
    return {
      device_token: 'a'.repeat(64), environment: 'sandbox',
      device_timezone: 'x', app_language: 'en', registration_version: 1,
    };
  };
  const result = await runReminderPass(deps);
  assert.equal(result.status, 'stopped');
  assert.equal(result.stopped_reason, 'lease_deadline');
  assert.equal(deps.calls.authorize, 1);
  assert.equal(deps.calls.send.length, 0);
  // authorized was counted (the row validated) but the send never started.
  assert.equal(result.authorized, 1);
});

// ---- Allowlist sanitization ------------------------------------------------

test('sanitizeCode allows exactly the known internal, refusal, and APNs codes', () => {
  for (const code of [
    'authorize_failed', 'authorize_invalid_response', 'claim_failed',
    'network_unknown', 'unclassified',
    'rollout_disabled', 'stale_claim', 'consent_lost', 'not_allowlisted',
    'onboarding_completed', 'not_due_yet', 'device_unavailable',
    'token_rotated', 'quiet_hours',
    'BadDeviceToken', 'Unregistered', 'BadTopic', 'TooManyRequests',
    'ExpiredProviderToken', 'InvalidProviderToken', 'ServiceUnavailable',
    'Shutdown', 'PayloadTooLarge', 'MissingDeviceToken',
  ]) {
    assert.equal(sanitizeCode(code), code, code);
  }
  for (const code of ['http_400', 'http_429', 'http_500', 'http_503']) {
    assert.equal(sanitizeCode(code), code, code);
  }
});

test('sanitizeCode maps unknown, sensitive-looking, and arbitrary strings to the fixed fallback', () => {
  for (const code of [
    'password hunter2', 'passwordhunter2', 'Bearer abc123def',
    'x'.repeat(100), 'connection refused to 10.0.0.1:5432',
    'eyJhbGciOiJIUzI1NiJ9.payload.sig', 'secret-key-42', 'user@example.com',
    'InternalServerError ', '', '   ', 'null', 'undefined',
  ]) {
    assert.equal(sanitizeCode(code), SANITIZE_FALLBACK, JSON.stringify(code));
  }
  assert.equal(sanitizeCode(undefined), SANITIZE_FALLBACK);
  assert.equal(sanitizeCode(null), SANITIZE_FALLBACK);
  assert.equal(sanitizeCode(42), SANITIZE_FALLBACK);
  assert.equal(sanitizeCode({ code: 'BadDeviceToken' }), SANITIZE_FALLBACK);
});

test('sanitizeCode no longer preserves arbitrary punctuation-stripped input', () => {
  // Previously 'weird chars!!' -> 'weirdchars' (stripped). Now: fallback.
  assert.equal(sanitizeCode('weird chars!!'), SANITIZE_FALLBACK);
  assert.equal(sanitizeCode('x'.repeat(100) + '!!weird chars*'), SANITIZE_FALLBACK);
});

// ---- Real APNs transport adapter with mocked fetch -------------------------

function withFetchMock(impl, fn) {
  const original = globalThis.fetch;
  globalThis.fetch = impl;
  return Promise.resolve()
    .then(fn)
    .finally(() => { globalThis.fetch = original; });
}

test('sendApnsAlert passes the provided signal to the underlying fetch and aborting cancels the request', async () => {
  const controller = new AbortController();
  let capturedSignal = null;
  await withFetchMock(async (url, init) => {
    capturedSignal = init.signal;
    queueMicrotask(() => controller.abort());
    return new Promise((_, reject) => {
      init.signal.addEventListener('abort', () => reject(new Error('aborted')));
    });
  }, async () => {
    const promise = sendApnsAlert('sandbox', 'tok', 'apns-id-1', { aps: {} }, { signal: controller.signal });
    const outcome = await promise;
    assert.ok(capturedSignal, 'signal was not forwarded to fetch');
    assert.equal(capturedSignal, controller.signal);
    assert.equal(outcome.kind, 'failed');
    assert.equal(outcome.code, 'network_error');
    assert.equal(outcome.retryable, true);
  });
});

test('sendApnsAlert works with no signal provided (backward compatible)', async () => {
  await withFetchMock(async () => new Response(null, { status: 200 }), async () => {
    const outcome = await sendApnsAlert('sandbox', 'tok', 'apns-id-2', { aps: {} });
    assert.equal(outcome.kind, 'sent');
  });
});

test('sendApnsAlert maps a non-JSON error body to the synthetic http status code', async () => {
  await withFetchMock(async () => new Response('not-json', { status: 500 }), async () => {
    const outcome = await sendApnsAlert('sandbox', 'tok', 'id', { aps: {} }, { signal: new AbortController().signal });
    assert.equal(outcome.kind, 'failed');
    assert.equal(outcome.code, 'http_500');
    assert.equal(outcome.retryable, true);
  });
});

test('sendApnsAlert classifies stalled-then-completed responses by final status', async () => {
  await withFetchMock(async () => {
    await new Promise((r) => setTimeout(r, 10));
    return new Response(JSON.stringify({ reason: 'TooManyRequests' }), { status: 429 });
  }, async () => {
    const outcome = await sendApnsAlert('sandbox', 'tok', 'id', { aps: {} });
    assert.equal(outcome.kind, 'failed');
    assert.equal(outcome.code, 'TooManyRequests');
    assert.equal(outcome.retryable, true);
  });
});

test('sendApnsAlert treats fetch rejection without a response as network_error (retryable)', async () => {
  await withFetchMock(async () => { throw new Error('ECONNRESET'); }, async () => {
    const outcome = await sendApnsAlert('sandbox', 'tok', 'id', { aps: {} });
    assert.equal(outcome.kind, 'failed');
    assert.equal(outcome.code, 'network_error');
    assert.equal(outcome.retryable, true);
  });
});

// ---- Late completion after cancellation is unknown --------------------------

test('a send that completes AFTER the lease passed records from its real outcome, never reclassified as not-sent', async () => {
  const deps = makeDeps({ claimRows: [claimRow()], now: () => 0 });
  let requestedId;
  deps.sendApns = async (_environment, _token, id) => {
    requestedId = id;
    // The lease expires mid-request, then the request still completes.
    deps.now = () => LEASE_SECONDS * 1000;
    return { kind: 'sent', apnsId: 'late-id' };
  };
  const result = await runReminderPass(deps);
  assert.equal(result.accepted, 1);
  assert.equal(deps.calls.record[0].p_status, 'accepted');
  assert.equal(deps.calls.record[0].p_apns_id, requestedId);
  assert.match(deps.calls.record[0].p_apns_id, /^[0-9a-f-]{36}$/);
});

test('cancellation after a request may have reached Apple records unknown, not failed', async () => {
  const deps = makeDeps({ claimRows: [claimRow()] });
  deps.sendApns = async () => {
    const e = new Error('apns timeout');
    e.name = 'TimeoutError';
    throw e;
  };
  const result = await runReminderPass(deps);
  assert.equal(result.unknown, 1);
  assert.equal(result.failed, 0);
  assert.equal(deps.calls.record[0].p_status, 'unknown');
  assert.equal(deps.calls.record[0].p_error_code, 'network_unknown');
  assert.equal(deps.calls.record[0].p_apns_id, null);
});

// ---- Recording cancellation does not resend ---------------------------------

test('a cancelled record call after acceptance counts as a recording failure, no resend', async () => {
  const recordCalls = [];
  const deps = makeDeps({ claimRows: [claimRow()] });
  deps.record = async (args) => {
    recordCalls.push(args);
    if (args.p_status === 'accepted') {
      const e = new Error('record timeout');
      e.name = 'TimeoutError';
      throw e;
    }
  };
  const result = await runReminderPass(deps);
  assert.equal(result.accepted, 1);
  assert.equal(result.recording_failures, 1);
  assert.equal(deps.calls.send.length, 1);
  assert.equal(recordCalls.length, 1);
});

// ---- Core handles malformed authorize returns (exactly-one-row rule) --------

test('authorization surfacing an invalid response (zero/multi-row) is rejected without sending', async () => {
  const deps = makeDeps({ claimRows: [claimRow()] });
  deps.authorize = async () => {
    throw new RpcTransportError('authorize_invalid_response');
  };
  const result = await runReminderPass(deps);
  assert.equal(deps.calls.send.length, 0);
  assert.equal(result.unknown, 1);
  assert.equal(deps.calls.record[0].p_error_code, 'authorize_invalid_response');
  assert.equal(deps.calls.record[0].p_status, 'unknown');
});

test('claim timeout (cancellation) yields claim_failed with zero downstream work', async () => {
  const deps = makeDeps();
  deps.claim = async () => {
    const e = new Error('claim timeout');
    e.name = 'TimeoutError';
    throw e;
  };
  const result = await runReminderPass(deps);
  assert.equal(result.status, 'claim_failed');
  assert.equal(deps.calls.authorize, 0);
  assert.equal(deps.calls.send.length, 0);
  assert.equal(deps.calls.record.length, 0);
});
