import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { createClient } from '@supabase/supabase-js';
import { webcrypto } from 'node:crypto';

// Real pinned Supabase client and production adapters/transport. Only fetch
// is mocked. No real credentials, accounts, database or APNs traffic.
const bundled = await build({
  stdin: { contents: `export * from './supabase/functions/push-onboarding-reminder/adapters.ts';
    export * from './supabase/functions/push-onboarding-reminder/core.ts';
    export * from './supabase/functions/_shared/apns.ts';`, resolveDir: process.cwd() },
  bundle: true, platform: 'neutral', format: 'esm', write: false,
});
const { createAdapters, withDeadline, runReminderPass, sendApnsAlert } = await import(
  'data:text/javascript;base64,' + Buffer.from(bundled.outputFiles[0].text).toString('base64'));
const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const C = '33333333-3333-4333-8333-333333333333';
const TOKEN = 'a'.repeat(64);
const CLAIM = { delivery_id: A, user_id: B, reminder_stage: 1, attempt_token: C };
const AUTH = { device_token: TOKEN, environment: 'sandbox', device_timezone: 'America/Chicago', app_language: 'en', registration_version: 1 };
const ARGS = { p_delivery_id: A, p_attempt_token: C, p_status: 'unknown', p_apns_id: null, p_error_code: 'network_unknown', p_invalidate_device: false, p_retryable: null };
const OPTIONS = { remainingMs: 1000 };
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
function adapters(fetch) {
  const client = createClient('https://example.supabase.co', 'synthetic-service-key', {
    global: { fetch }, auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const deps = createAdapters(client);
  deps.log = () => {};
  return deps;
}
const invocations = {
  claim: d => d.claim(120, 50, { remainingMs: 20 }),
  authorize: d => d.authorize(A, C, { remainingMs: 20 }),
  record: d => d.record(ARGS, { remainingMs: 20 }),
};

test('real client binding, URL, method, named arguments and signal for all RPCs', async () => {
  const calls = [];
  const deps = adapters(async (url, init) => {
    calls.push({ url, init });
    if (url.endsWith('claim_onboarding_reminder_batch')) return json([CLAIM]);
    if (url.endsWith('authorize_onboarding_reminder_dispatch')) return json([AUTH]);
    return json(null);
  });
  assert.deepEqual(await deps.claim(120, 50, OPTIONS), [CLAIM]);
  assert.deepEqual(await deps.authorize(A, C, OPTIONS), AUTH);
  await deps.record(ARGS, OPTIONS);
  const expected = [
    ['claim_onboarding_reminder_batch', { p_lease_seconds: 120, p_max: 50 }],
    ['authorize_onboarding_reminder_dispatch', { p_delivery_id: A, p_attempt_token: C }],
    ['record_onboarding_reminder_result', ARGS],
  ];
  for (const [i, { url, init }] of calls.entries()) {
    assert.equal(url, 'https://example.supabase.co/rest/v1/rpc/' + expected[i][0]);
    assert.equal(init.method, 'POST');
    assert.deepEqual(JSON.parse(init.body), expected[i][1]);
    assert.ok(init.signal instanceof AbortSignal);
    assert.equal(init.signal.aborted, false);
    assert.equal(new Headers(init.headers).get('authorization'), 'Bearer synthetic-service-key');
  }
});

for (const [phase, invoke] of Object.entries(invocations)) {
  test(`${phase}: deadline aborts actual fetch and settles without retry`, async () => {
    let calls = 0, signal;
    const deps = adapters((_url, init) => {
      calls++; signal = init.signal;
      return new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true }));
    });
    await assert.rejects(invoke(deps));
    assert.equal(calls, 1);
    assert.equal(signal.aborted, true);
  });
  test(`${phase}: stalled response body is cancelled and bounded`, async () => {
    let cancelled = false, signal;
    const deps = adapters(async (_url, init) => {
      signal = init.signal;
      return new Response(new ReadableStream({
        start(controller) {
          signal.addEventListener('abort', () => { cancelled = true; controller.error(signal.reason); }, { once: true });
        },
      }), { status: 200 });
    });
    await assert.rejects(invoke(deps));
    assert.equal(signal.aborted, true);
    assert.equal(cancelled, true);
  });
}

test('successful calls clear deadline timer rather than aborting later', async () => {
  let signal;
  const deps = adapters(async (_url, init) => { signal = init.signal; return json([]); });
  await deps.claim(120, 50, { remainingMs: 20 });
  await pause(35);
  assert.equal(signal.aborted, false);
});

test('exhausted or invalid budgets start no underlying operation', async () => {
  for (const remainingMs of [0, -1, NaN, Infinity]) {
    let calls = 0;
    await assert.rejects(withDeadline('apns', { remainingMs }, () => { calls++; return Promise.resolve(); }));
    assert.equal(calls, 0);
  }
});

test('malformed or duplicate claim batches fail closed', async () => {
  for (const value of [null, {}, [CLAIM, CLAIM], [{ ...CLAIM, reminder_stage: 3 }], [{ ...CLAIM, user_id: 'bad' }], Array(51).fill(CLAIM)]) {
    await assert.rejects(adapters(async () => json(value)).claim(120, 50, OPTIONS));
  }
});

test('authorization requires exactly one valid row, including token/language/version', async () => {
  for (const value of [null, AUTH, [], [AUTH, AUTH], [{ ...AUTH, device_token: 'not-a-token' }], [{ ...AUTH, app_language: 'xx' }], [{ ...AUTH, registration_version: 0 }]]) {
    await assert.rejects(adapters(async () => json(value)).authorize(A, C, OPTIONS), /authorize_invalid_response/);
  }
});

test('real PostgREST refusal response is classified; arbitrary message never escapes', async () => {
  for (const message of ['dispatch_refused_rollout_disabled', 'dispatch_refused_secret_token', 'dispatch_refused_quiet_hoursSecret']) {
    const deps = adapters(async url => url.endsWith('claim_onboarding_reminder_batch') ? json([CLAIM]) :
      url.endsWith('authorize_onboarding_reminder_dispatch') ? json({ code: 'P0001', message }, 400) : json(null));
    const logs = []; deps.log = (...args) => logs.push(args);
    let sends = 0; deps.sendApns = async () => { sends++; throw Error('must not send'); };
    const result = await runReminderPass(deps);
    assert.equal(sends, 0);
    if (message === 'dispatch_refused_rollout_disabled') assert.equal(result.stopped_reason, 'rollout_disabled');
    else {
      assert.deepEqual(result.refusals, {});
      assert.ok(!JSON.stringify([result, logs]).includes(message));
    }
  }
});

test('late claim after cancellation never triggers authorization or a second claim', async () => {
  let calls = 0, resolveFetch;
  const deps = adapters(() => { calls++; return new Promise(resolve => { resolveFetch = resolve; }); });
  const claim = deps.claim;
  deps.claim = (lease, max) => claim(lease, max, { remainingMs: 20 });
  let sends = 0; deps.sendApns = async () => { sends++; };
  const result = await runReminderPass(deps);
  assert.equal(result.status, 'claim_failed');
  resolveFetch(json([CLAIM])); await pause(5);
  assert.equal(calls, 1); assert.equal(sends, 0);
});

test('late authorization after cancellation never triggers a send', async () => {
  let resolveAuth;
  const deps = adapters(async url => {
    if (url.endsWith('claim_onboarding_reminder_batch')) return json([CLAIM]);
    if (url.endsWith('authorize_onboarding_reminder_dispatch')) return new Promise(resolve => { resolveAuth = resolve; });
    return json(null);
  });
  const authorize = deps.authorize;
  deps.authorize = (id, token) => authorize(id, token, { remainingMs: 20 });
  let sends = 0; deps.sendApns = async () => { sends++; };
  const result = await runReminderPass(deps);
  assert.equal(result.unknown, 1);
  resolveAuth(json([AUTH])); await pause(5);
  assert.equal(sends, 0);
});

// Synthetic ES256 key exercises the real shared signing path, with fetch
// replaced for ALL APNs tests. Never reads credentials from the environment.
const keys = await webcrypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign']);
const der = Buffer.from(await webcrypto.subtle.exportKey('pkcs8', keys.privateKey)).toString('base64');
const env = { APNS_KEY_ID: 'TESTKEY', APNS_TEAM_ID: 'TESTTEAM', APNS_TOPIC: 'com.rfgforge.solapath', APNS_PRIVATE_KEY: `-----BEGIN PRIVATE KEY-----\n${der}\n-----END PRIVATE KEY-----` };
globalThis.Deno = { env: { get: name => env[name] } };
async function mockApns(fetch, run) {
  const original = globalThis.fetch; globalThis.fetch = fetch;
  try { return await run(); } finally { globalThis.fetch = original; }
}

test('APNs adapter aborts stalled fetch and stalled body with the real signal', async () => {
  for (const stallBody of [false, true]) {
    let signal, aborted = false;
    await mockApns(async (_url, init) => {
      signal = init.signal;
      if (!stallBody) return new Promise((_, reject) => signal.addEventListener('abort', () => { aborted = true; reject(signal.reason); }));
      return new Response(new ReadableStream({ start(controller) {
        signal.addEventListener('abort', () => { aborted = true; controller.error(signal.reason); });
      } }), { status: 500 });
    }, async () => {
      const deps = adapters(async () => json(null));
      await assert.rejects(deps.sendApns('sandbox', TOKEN, A, { aps: {} }, { remainingMs: 20 }));
      assert.equal(signal.aborted, true); assert.equal(aborted, true);
    });
  }
});

test('expired signal prevents even the first APNs fetch', async () => {
  const controller = new AbortController(); controller.abort();
  let calls = 0;
  await mockApns(async () => { calls++; return json(null); }, async () => {
    assert.equal((await sendApnsAlert('sandbox', TOKEN, A, {}, { signal: controller.signal })).code, 'network_error');
  });
  assert.equal(calls, 0);
});

test('deadline during JWT preparation cannot start a late fetch', async () => {
  // Fresh bundle has no cached JWT. Hold importKey, abort, then release it.
  const fresh = await import('data:text/javascript;base64,' + Buffer.from(bundled.outputFiles[0].text + '\n// fresh signing cache').toString('base64'));
  const original = crypto.subtle.importKey.bind(crypto.subtle);
  let release, entered;
  const started = new Promise(resolve => { entered = resolve; });
  crypto.subtle.importKey = (...args) => { entered(); return new Promise(resolve => { release = () => resolve(original(...args)); }); };
  let fetches = 0;
  try {
    await mockApns(async () => { fetches++; return json(null); }, async () => {
      const controller = new AbortController();
      const operation = fresh.sendApnsAlert('sandbox', TOKEN, A, {}, { signal: controller.signal });
      await started; controller.abort();
      assert.equal((await operation).code, 'network_error');
      release(); await pause(15);
      assert.equal(fetches, 0);
    });
  } finally { crypto.subtle.importKey = original; }
});

test('existing four-argument activity transport still signs and classifies responses', async () => {
  for (const [status, reason, kind] of [[200, null, 'sent'], [410, 'Unregistered', 'invalid_token'], [403, 'BadTopic', 'failed'], [429, 'TooManyRequests', 'failed']]) {
    await mockApns(async (_url, init) => {
      assert.equal(init.signal, undefined);
      assert.match(init.headers.authorization, /^bearer [^.]+\.[^.]+\.[^.]+$/);
      return json(reason ? { reason } : null, status);
    }, async () => assert.equal((await sendApnsAlert('sandbox', TOKEN, A, { aps: {} })).kind, kind));
  }
});

test('real adapters: ambiguous APNs timeout records unknown and never resends', async () => {
  const records = []; let sends = 0;
  const deps = adapters(async (url, init) => {
    if (url.endsWith('claim_onboarding_reminder_batch')) return json([CLAIM]);
    if (url.endsWith('authorize_onboarding_reminder_dispatch')) return json([AUTH]);
    records.push(JSON.parse(init.body)); return json(null);
  });
  const send = deps.sendApns;
  deps.sendApns = (env, token, id, payload) => send(env, token, id, payload, { remainingMs: 20 });
  await mockApns((_url, init) => {
    sends++;
    return new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(init.signal.reason)));
  }, async () => {
    const result = await runReminderPass(deps);
    assert.equal(result.unknown, 1); assert.equal(result.failed, 0);
  });
  assert.equal(sends, 1); assert.equal(records.length, 1);
  assert.equal(records[0].p_status, 'unknown');
  assert.equal(records[0].p_invalidate_device, false);
});

test('real adapters: accepted send followed by recording timeout is never resent', async () => {
  let sends = 0, records = 0, recordSignal;
  const deps = adapters(async (url, init) => {
    if (url.endsWith('claim_onboarding_reminder_batch')) return json([CLAIM]);
    if (url.endsWith('authorize_onboarding_reminder_dispatch')) return json([AUTH]);
    records++; recordSignal = init.signal;
    assert.equal(JSON.parse(init.body).p_status, 'accepted');
    return new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(init.signal.reason)));
  });
  const record = deps.record;
  deps.record = args => record(args, { remainingMs: 20 });
  await mockApns(async () => { sends++; return json(null); }, async () => {
    const result = await runReminderPass(deps);
    assert.equal(result.accepted, 1); assert.equal(result.recording_failures, 1);
  });
  assert.equal(sends, 1); assert.equal(records, 1); assert.equal(recordSignal.aborted, true);
});

test('real adapters: authorization arriving with insufficient lease never starts APNs', async () => {
  let clock = 0, calls = 0, sends = 0;
  const deps = adapters(async url => {
    calls++;
    if (url.endsWith('claim_onboarding_reminder_batch')) return json([CLAIM]);
    clock = 104_000; return json([AUTH]);
  });
  deps.now = () => clock;
  await mockApns(async () => { sends++; return json(null); }, async () => {
    const result = await runReminderPass(deps);
    assert.equal(result.stopped_reason, 'lease_deadline');
  });
  assert.equal(calls, 2); assert.equal(sends, 0);
});
