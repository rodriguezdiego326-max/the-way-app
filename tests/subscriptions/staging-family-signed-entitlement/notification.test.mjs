import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { makeStagingFamilySandboxReceiver } from './notification-handler.ts';

const now = Date.parse('2026-12-16T22:40:00Z');
const account = '38bd8279-0a13-462b-9563-45d5c830ea5d';
const bundle = 'com.rfgforge.solapath.staging';
const envelope = {
  version: '2.0', notificationUUID: 'a18da68f-45c0-42fb-8946-203b4e6253d7',
  notificationType: 'SUBSCRIBED', signedDate: now,
  data: { environment: 'Sandbox', bundleId: bundle, appAppleId: 6845691284, signedTransactionInfo: 'tra.ns.action' },
};
const transaction = {
  environment: 'Sandbox', bundleId: bundle, productId: 'com.rfgforge.solapath.staging.family.monthly',
  appAccountToken: account, originalTransactionId: '1000000001', transactionId: '1000000002',
  purchaseDate: now - 1000, expiresDate: now + 300_000, signedDate: now,
  type: 'Auto-Renewable Subscription', inAppOwnershipType: 'PURCHASED',
};
const inbound = () => new Request('https://example.invalid/notifications', {
  method: 'POST', headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ signedPayload: 'apple.signed.fixture' }),
});
function testReceiver({ notification = envelope, receipt = transaction, result = 'stored' } = {}) {
  const writes = [];
  const api = makeStagingFamilySandboxReceiver({
    now: () => now,
    verifyNotification: async jws => {
      assert.equal(jws, 'apple.signed.fixture');
      return notification;
    },
    verifyTransaction: async jws => {
      assert.equal(jws, 'tra.ns.action');
      return receipt;
    },
    hash: jws => createHash('sha256').update(jws).digest('hex'),
    record: async event => { writes.push(event); return result; },
  });
  return { api, writes };
}

test('persist the signed test probe with no purchase or account fields', async () => {
  const { api, writes } = testReceiver({ notification: { ...envelope, notificationType: 'TEST' } });
  assert.equal((await api(inbound())).status, 200);
  assert.equal(writes.length, 1);
  assert.equal(writes[0].p_account, null);
  assert.equal(writes[0].p_transaction, null);
});

test('persist a signed Family Monthly event with the dedicated tester and lineage', async () => {
  const { api, writes } = testReceiver();
  assert.equal((await api(inbound())).status, 200);
  assert.equal(writes.length, 1);
  assert.equal(writes[0].p_account, account);
  assert.equal(writes[0].p_original, transaction.originalTransactionId);
  assert.equal(writes[0].p_expires, new Date(transaction.expiresDate).toISOString());
  assert.match(writes[0].p_hash, /^[a-f0-9]{64}$/);
});

test('reject a notification for the regular bundle, production, or another Apple app ID', async () => {
  for (const fields of [{ bundleId: 'com.rfgforge.solapath' }, { environment: 'Production' }, { appAppleId: 6803636196 }]) {
    const { api, writes } = testReceiver({ notification: { ...envelope, data: { ...envelope.data, ...fields } } });
    assert.equal((await api(inbound())).status, 400);
    assert.deepEqual(writes, []);
  }
});

test('leave the journal untouched when the signed receipt names a different tester or product', async () => {
  for (const fields of [{ appAccountToken: undefined }, { appAccountToken: 'a18da68f-45c0-42fb-8946-203b4e6253d7' },
    { productId: 'com.rfgforge.solapath.family.monthly' }, { inAppOwnershipType: 'FAMILY_SHARED' }]) {
    const { api, writes } = testReceiver({ receipt: { ...transaction, ...fields } });
    assert.equal((await api(inbound())).status, 200);
    assert.deepEqual(writes, []);
  }
});

test('acknowledge a duplicate but keep conflicts retryable', async () => {
  assert.equal((await testReceiver({ result: 'already_stored' }).api(inbound())).status, 200);
  assert.equal((await testReceiver({ result: 'conflict' }).api(inbound())).status, 503);
});
