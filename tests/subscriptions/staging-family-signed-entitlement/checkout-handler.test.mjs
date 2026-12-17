import assert from 'node:assert/strict';
import test from 'node:test';
import { makeStagingFamilyCheckout } from './checkout-handler.ts';

const fixture = '38bd8279-0a13-462b-9563-45d5c830ea5d';
const now = Date.UTC(2026, 11, 16, 23, 0);
const decoded = {
  bundleId: 'com.rfgforge.solapath.staging',
  productId: 'com.rfgforge.solapath.staging.family.monthly',
  environment: 'Sandbox', appAccountToken: fixture.toUpperCase(),
  type: 'Auto-Renewable Subscription', inAppOwnershipType: 'PURCHASED',
  originalTransactionId: '123', transactionId: '124',
  purchaseDate: now - 1000, signedDate: now - 500, expiresDate: now + 300000,
};

function request(overrides = {}) {
  return new Request('https://staging.example.invalid/functions/v1/apple-staging-family-checkout', {
    method: 'POST',
    headers: { authorization: 'Bearer mock.jwt.signature', 'content-type': 'application/json' },
    body: JSON.stringify({ signedTransaction: 'mock.receipt.signature' }),
    ...overrides,
  });
}

test('records exactly the verified Sandbox purchase for the fixture', async () => {
  const rows = [];
  const handle = makeStagingFamilyCheckout({
    now: () => now,
    authenticate: async token => {
      assert.equal(token, 'mock.jwt.signature');
      return fixture;
    },
    verify: async receipt => {
      assert.equal(receipt, 'mock.receipt.signature');
      return decoded;
    },
    record: async row => {
      rows.push(row);
      return 'recorded';
    },
  });
  const response = await handle(request());
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    status: 'verified', environment: 'Sandbox', productId: decoded.productId, transactionId: '124',
  });
  assert.deepEqual(rows, [{ p_account: fixture, p_original: '123', p_transaction: '124',
    p_purchased: new Date(decoded.purchaseDate).toISOString(),
    p_expires: new Date(decoded.expiresDate).toISOString(),
    p_signed: new Date(decoded.signedDate).toISOString() }]);
});

test('denies wrong identity and signed scope before recording', async () => {
  const denyRecord = async () => assert.fail('No write expected');
  for (const patch of [
    { environment: 'Production' }, { bundleId: 'com.rfgforge.solapath' },
    { productId: 'com.rfgforge.solapath.family.monthly' }, { appAccountToken: null },
    { revocationDate: now - 5 }, { inAppOwnershipType: 'FAMILY_SHARED' },
  ]) {
    const handle = makeStagingFamilyCheckout({
      now: () => now, authenticate: async () => fixture,
      verify: async () => ({ ...decoded, ...patch }), record: denyRecord,
    });
    assert.equal((await handle(request())).status, 409);
  }
  const unauthorized = makeStagingFamilyCheckout({
    authenticate: async () => 'another-account',
    verify: async () => assert.fail('No Apple verification expected'), record: denyRecord,
  });
  assert.equal((await unauthorized(request())).status, 403);
});

test('only a durable record or matching retry is acknowledged', async () => {
  for (const [outcome, status] of [['already_recorded', 200], ['stale', 409], ['throw', 503]]) {
    const handle = makeStagingFamilyCheckout({
      now: () => now, authenticate: async () => fixture, verify: async () => decoded,
      record: async () => {
        if (outcome === 'throw') throw new Error('database unavailable');
        return outcome;
      },
    });
    assert.equal((await handle(request())).status, status);
  }
});

test('audits a fixed rejection category without logging receipt or account data', async () => {
  for (const [patch, outcome, expected] of [
    [{ signedDate: decoded.purchaseDate - 1 }, 'recorded', 'signed_before_period'],
    [{ purchaseDate: now + 1, signedDate: now + 2 }, 'recorded', 'period_not_started'],
    [{ purchaseDate: now - 8000, expiresDate: now - 100 }, 'not_current', 'expired_unrecorded_receipt'],
    [{ purchaseDate: now - 1200000 }, 'not_current', 'unclaimed_receipt_outside_checkout_window'],
    [{ appAccountToken: null }, 'recorded', 'account_token_scope'],
  ]) {
    const audit = [];
    const handle = makeStagingFamilyCheckout({
      now: () => now, authenticate: async () => fixture,
      verify: async () => ({ ...decoded, ...patch }), record: async () => outcome,
      audit: category => audit.push(category),
    });
    assert.equal((await handle(request())).status, 409);
    assert.deepEqual(audit, [expected]);
  }
});
