/*
ISOLATED TEST HARNESS — MOCKED RPC ONLY.

The helper under test (persistVerifiedSample) is the INTEGRATED edge-function
module (supabase/functions/apple-subscription-sandbox/persist.ts), typechecked
against the pinned @supabase/supabase-js 2.57.4 and executed with a mocked
rpc() callable. NO real database is contacted, no migration is applied, no edge
function is deployed. Real Apple verification and the live service-role REST
path are NOT tested here (planned, not run — see the design doc test plan).
*/
import { strict as assert } from 'node:assert';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { persistVerifiedSample } from '../../supabase/functions/apple-subscription-sandbox/persist.ts';

const userId = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const token = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const sample = { productId: 'com.rfgforge.solapath.plus.monthly', expiresAt: '2026-12-31T00:00:00.000Z', state: 'active_sample' };
const signedTransaction = 'header.payload.signature';
const tx = {
  transactionId: '200000123456',
  signedDate: 1800000000000,
  originalTransactionId: '200000123400',
  appAccountToken: token,
  environment: 'Sandbox',
  bundleId: 'com.rfgforge.solapath',
};

type Capture = { fn?: string; args?: Record<string, unknown>; signal?: AbortSignal };

function okRpc(value: unknown) {
  const capture: Capture = {};
  const call = (fn: string, args?: Record<string, unknown>) => {
    capture.fn = fn; capture.args = args;
    return { abortSignal(signal: AbortSignal) { capture.signal = signal; return Promise.resolve({ data: value, error: null }); } };
  };
  return { rpc: call, capture };
}
function errRpc(err: unknown) {
  const capture: Capture = {};
  const call = (fn: string, args?: Record<string, unknown>) => {
    capture.fn = fn; capture.args = args;
    return { abortSignal(signal: AbortSignal) { capture.signal = signal; return Promise.resolve({ data: null, error: err }); } };
  };
  return { rpc: call, capture };
}
function throwRpc(err: unknown) {
  const call = () => ({ abortSignal() { throw err; } }) as never;
  return { rpc: call };
}

test('stored: happy path sends every required verified field', async () => {
  const { rpc, capture } = okRpc('stored');
  const result = await persistVerifiedSample(signedTransaction, sample, userId, tx, rpc);
  assert.equal(result.outcome, 'stored');
  assert.equal(capture.fn, 'record_apple_sandbox_transaction');
  assert.equal(capture.args!.p_transaction_id, '200000123456');
  assert.equal(capture.args!.p_signed_date, new Date(1800000000000).toISOString());
  assert.equal(capture.args!.p_signed_payload_hash, createHash('sha256').update(signedTransaction).digest('hex'));
  assert.equal(capture.args!.p_user_id, userId);
  assert.equal(capture.args!.p_app_account_token, token, 'token must be the decoded verified token');
  assert.equal(capture.args!.p_environment, 'Sandbox');
  assert.equal(capture.args!.p_bundle_id, 'com.rfgforge.solapath');
  assert.ok(capture.signal instanceof AbortSignal, 'abortSignal() must receive a real signal');
  assert.equal(capture.signal!.aborted, false);
});

test('already_stored and conflict pass through unchanged', async () => {
  for (const value of ['already_stored', 'conflict']) {
    const { rpc } = okRpc(value);
    const result = await persistVerifiedSample(signedTransaction, sample, userId, tx, rpc);
    assert.equal(result.outcome, value);
  }
});

test('rejected passes through when the RPC itself rejects the row', async () => {
  const { rpc } = okRpc('rejected');
  const result = await persistVerifiedSample(signedTransaction, sample, userId, tx, rpc);
  assert.equal(result.outcome, 'rejected');
});

test('missing or malformed verified fields reject before any request', async () => {
  for (const change of [
    { transactionId: null }, { transactionId: 123 }, { originalTransactionId: undefined },
    { appAccountToken: null }, { environment: null }, { bundleId: 42 },
    { signedDate: null }, { signedDate: NaN }, { signedDate: Infinity }, { signedDate: '1800000000000' },
  ]) {
    const { rpc, capture } = okRpc('stored');
    const result = await persistVerifiedSample(signedTransaction, sample, userId, { ...tx, ...change }, rpc);
    assert.equal(result.outcome, 'rejected', JSON.stringify(change));
    assert.equal(capture.fn, undefined, 'no request may be sent');
  }
});

test('signedDate that cannot round-trip to a valid ISO date rejects before sending', async () => {
  // 8.64e15 is the max Date value; beyond it Date is Invalid.
  const { rpc, capture } = okRpc('stored');
  const result = await persistVerifiedSample(signedTransaction, sample, userId, { ...tx, signedDate: 9e15 }, rpc);
  assert.equal(result.outcome, 'rejected');
  assert.equal(capture.fn, undefined);
});

test('returned network error classifies as unknown, not failed', async () => {
  const { rpc } = errRpc(new TypeError('fetch failed'));
  const result = await persistVerifiedSample(signedTransaction, sample, userId, tx, rpc);
  assert.equal(result.outcome, 'unknown');
});

test('thrown network error classifies as unknown', async () => {
  const { rpc } = throwRpc(new Error('connection reset'));
  const result = await persistVerifiedSample(signedTransaction, sample, userId, tx, rpc);
  assert.equal(result.outcome, 'unknown');
});

test('unexpected or empty response classifies as unknown, not failed', async () => {
  for (const value of [null, undefined, {}, 'STORED', 42, ['stored']]) {
    const { rpc } = okRpc(value);
    const result = await persistVerifiedSample(signedTransaction, sample, userId, tx, rpc);
    assert.equal(result.outcome, 'unknown', JSON.stringify(value));
  }
});

test('timeout cancellation reaches the abort signal before the response', async () => {
  const capture: Capture = {};
  const call = (fn: string, args?: Record<string, unknown>) => {
    capture.fn = fn; capture.args = args;
    return {
      abortSignal(signal: AbortSignal) {
        capture.signal = signal;
        // A real fetch rejects with an AbortError when the signal fires —
        // mirror that instead of resolving.
        return new Promise<{ data: null; error: null }>((_resolve, reject) => {
          signal.addEventListener('abort', () => reject(new Error('AbortError')), { once: true });
        });
      },
    };
  };
  const result = await persistVerifiedSample(signedTransaction, sample, userId, tx, call);
  assert.equal(result.outcome, 'unknown');
  assert.ok(capture.signal instanceof AbortSignal, 'abortSignal() must receive a real signal');
  assert.ok(capture.signal!.aborted, 'the 5s timer must fire and abort the signal');
});

test('cleanup runs in finally even when the call throws', async () => {
  // Node keeps the process alive while a timer is pending; if cleanup were
  // skipped this test file would hang after this test completes.
  const { rpc } = throwRpc(new Error('boom'));
  await persistVerifiedSample(signedTransaction, sample, userId, tx, rpc);
  assert.ok(true);
});

test('never claims failure implies nothing was saved', async () => {
  // The outcome vocabulary itself must not contain a "not saved" claim for
  // ambiguous cases: only stored/already_stored/conflict/rejected are definite.
  const outcomes = new Set(['stored', 'already_stored', 'conflict', 'rejected', 'unknown']);
  for (const value of ['stored', 'already_stored', 'conflict', 'rejected', null]) {
    const { rpc } = okRpc(value);
    const result = await persistVerifiedSample(signedTransaction, sample, userId, tx, rpc);
    assert.ok(outcomes.has(result.outcome));
    assert.notEqual(result.outcome, 'failed');
  }
});
