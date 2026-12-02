/*
INTEGRATION TEST — REAL @supabase/supabase-js 2.57.4 client, MOCKED fetch only.

Verifies the actual client wiring the edge function uses, without any network
access: the bound arrow (fn, args) => adminDb.rpc(fn, args) produces a working
call, the request URL/method/body are exactly the service-role REST RPC shape,
and the helper's AbortSignal is propagated into fetch. No migration applied,
no edge function deployed, no real HTTP request made.
*/
import { strict as assert } from 'node:assert';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { createClient } from '@supabase/supabase-js';
import { persistVerifiedSample } from '../../supabase/functions/apple-subscription-sandbox/persist.ts';

const userId = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const sample = { productId: 'com.rfgforge.solapath.plus.monthly', expiresAt: '2026-12-31T00:00:00.000Z', state: 'active_sample' };
const signedTransaction = 'header.payload.signature';
const tx = {
  transactionId: '200000123456',
  signedDate: 1800000000000,
  originalTransactionId: '200000123400',
  appAccountToken: userId,
  environment: 'Sandbox',
  bundleId: 'com.rfgforge.solapath',
};

type Captured = { url: string; init: RequestInit };

function makeAdminDb(fetchMock: typeof fetch) {
  return createClient('https://tmdozaxdvammarxsxjai.supabase.co', 'service-role-key-never-real', {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: fetchMock },
  });
}

test('real client via bound arrow: URL, method, headers, arguments, signal', async () => {
  const captured: Captured[] = [];
  const fetchMock = (async (url: unknown, init?: RequestInit) => {
    captured.push({ url: String(url), init: init ?? {} });
    return new Response(JSON.stringify('stored'), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }) as typeof fetch;

  const adminDb = makeAdminDb(fetchMock);
  const result = await persistVerifiedSample(signedTransaction, sample, userId, tx, (fn, args) => adminDb.rpc(fn, args));

  assert.equal(result.outcome, 'stored', 'the bound arrow must produce a working rpc call');
  assert.equal(captured.length, 1);

  const { url, init } = captured[0];
  const parsed = new URL(url);
  assert.equal(parsed.pathname, '/rest/v1/rpc/record_apple_sandbox_transaction', 'service-role REST RPC path');

  assert.equal(init.method, 'POST');

  const headers = new Headers(init.headers);
  assert.equal(headers.get('apikey'), 'service-role-key-never-real');

  const body = JSON.parse(String(init.body));
  assert.equal(body.p_transaction_id, '200000123456');
  assert.equal(body.p_signed_date, new Date(1800000000000).toISOString());
  assert.equal(body.p_signed_payload_hash, createHash('sha256').update(signedTransaction).digest('hex'));
  assert.equal(body.p_user_id, userId);
  assert.equal(body.p_original_transaction_id, '200000123400');
  assert.equal(body.p_app_account_token, userId);
  assert.equal(body.p_environment, 'Sandbox');
  assert.equal(body.p_bundle_id, 'com.rfgforge.solapath');
  assert.equal(body.p_product_id, sample.productId);
  assert.equal(body.p_state, sample.state);
  assert.equal(body.p_expires_at, sample.expiresAt);
  assert.equal(Object.keys(body).length, 11, 'exactly the 11 RPC parameters');

  assert.ok(init.signal instanceof AbortSignal, 'the helper signal must reach fetch');
  assert.equal(init.signal!.aborted, false, 'signal must not be pre-aborted on the happy path');
});

test('abort-signal propagation: the helper timer aborts the signal fetch received', async () => {
  const captured: Captured[] = [];
  // Mirrors real fetch: rejects with an AbortError when the signal fires.
  const fetchMock = (async (url: unknown, init?: RequestInit) => {
    captured.push({ url: String(url), init: init ?? {} });
    const signal = init!.signal as AbortSignal;
    return new Promise<Response>((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(new Error('AbortError')), { once: true });
    });
  }) as typeof fetch;

  const adminDb = makeAdminDb(fetchMock);
  const result = await persistVerifiedSample(signedTransaction, sample, userId, tx, (fn, args) => adminDb.rpc(fn, args));

  assert.equal(result.outcome, 'unknown', 'a timed-out request is undetermined, not failed');
  const signal = captured[0]!.init.signal as AbortSignal;
  assert.ok(signal.aborted, 'the 5s timer must abort the exact signal handed to fetch');
});
