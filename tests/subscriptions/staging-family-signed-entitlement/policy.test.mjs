import assert from 'node:assert/strict';
import { test } from 'node:test';
import { evaluateVerifiedStagingFamilyReceipt as evaluate, stagingFamilyAccount, stagingFamilyProduct } from './policy.ts';

const expires = Date.parse('2026-12-17T00:05:00Z');
const context = { accountId: stagingFamilyAccount, appleStatus: 1, observedAtMs: expires - 20_000, nowMs: expires - 10_000 };
const receipt = {
  environment: 'Sandbox', bundleId: 'com.rfgforge.solapath.staging',
  productId: stagingFamilyProduct, appAccountToken: stagingFamilyAccount,
  type: 'Auto-Renewable Subscription', inAppOwnershipType: 'PURCHASED',
  originalTransactionId: '200000000001', transactionId: '200000000002',
  purchaseDate: expires - 300_000, signedDate: expires - 22_000, expiresDate: expires,
};

test('a current signed Staging snapshot resolves Family for the dedicated purchaser', () => {
  assert.deepEqual(evaluate(receipt, context), { plan: 'family', reason: 'active', expiresAtMs: expires });
});

test('expiration at the exact boundary and an Apple expired snapshot both resolve Free', () => {
  assert.equal(evaluate(receipt, { ...context, nowMs: expires }).reason, 'expired');
  assert.equal(evaluate(receipt, { ...context, appleStatus: 2 }).plan, 'free');
});

test('Sandbox receipts from the regular app, production receipts, and any other product fail closed', () => {
  for (const change of [{ bundleId: 'com.rfgforge.solapath' }, { environment: 'Production' },
    { productId: 'com.rfgforge.solapath.family.monthly' }]) {
    assert.deepEqual(evaluate({ ...receipt, ...change }, context), { plan: 'free', reason: 'unmatched_receipt' });
  }
});

test('a missing or different signed account token or lineage cannot enable Family', () => {
  const other = '70000000-0000-4000-8000-000000000011';
  for (const appAccountToken of [undefined, other]) {
    assert.equal(evaluate({ ...receipt, appAccountToken }, context).reason, 'unmatched_receipt');
  }
  assert.equal(evaluate(receipt, { ...context, accountId: other }).reason, 'invalid_context');
  assert.equal(evaluate(receipt, { ...context, boundOriginalTransactionId: '200000000099' }).reason, 'unmatched_receipt');
});

test('billing retry, grace and revocation cannot enable Family in the Staging fixture', () => {
  for (const appleStatus of [3, 4, 5]) assert.equal(evaluate(receipt, { ...context, appleStatus }).plan, 'free');
  assert.equal(evaluate({ ...receipt, revocationDate: context.nowMs - 1 }, context).reason, 'revoked');
});

test('stale snapshots, shared seats and superseded transactions fail closed', () => {
  assert.equal(evaluate(receipt, { ...context, nowMs: context.observedAtMs + 120_001 }).reason, 'stale_snapshot');
  for (const change of [{ inAppOwnershipType: 'FAMILY_SHARED' }, { multiSeatInfo: {} }, { isUpgraded: true }]) {
    assert.equal(evaluate({ ...receipt, ...change }, context).reason, 'invalid_transaction');
  }
});
