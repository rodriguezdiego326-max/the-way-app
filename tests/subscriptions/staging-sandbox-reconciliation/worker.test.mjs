import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createHash} from 'node:crypto';
import {makeSandboxReconciliationHandler} from './worker.ts';

const now = Date.parse('2026-01-01T01:01:00Z');
const signed = {operation: 'commit', latestTransaction: 'latest.signed.data'};
const hash = createHash('sha256').update('known.expiry.notification').digest('hex');
const tx = {
  environment: 'Sandbox', bundleId: 'com.rfgforge.solapath', type: 'Auto-Renewable Subscription',
  inAppOwnershipType: 'PURCHASED', originalTransactionId: '123', transactionId: '789',
  productId: 'com.rfgforge.solapath.family.monthly', expiresDate: now - 20000, signedDate: now - 19000,
};
const target = {expiryId:'11111111-2222-4333-8444-555555555555', original:'123', transaction:'789', product:tx.productId};
const run = (deps, body = signed, selector = hash) => {
  const calls = [];
  const handler = makeSandboxReconciliationHandler({
    now: () => now,
    lookupTarget: async value => { calls.push('authorization'); return value === hash ? target : null; },
    verifyTransaction: async () => { calls.push('verify_transaction'); return tx; },
    commit: async proof => {
      calls.push('commit');
      assert.deepEqual(proof, {
        p_hash: hash, p_expiry_id: target.expiryId, p_original: '123', p_transaction: '789',
        p_product: tx.productId, p_expires: new Date(tx.expiresDate).toISOString(),
        p_signed: new Date(tx.signedDate).toISOString(),
      });
      return {status: 'completed', processed: 6, entitlement: 'expired'};
    },
    ...deps,
  });
  const request = new Request('http://local.invalid', {
    method: 'POST', headers: {'content-type': 'application/json', 'x-solapath-expiry-selector': selector}, body: JSON.stringify(body),
  });
  return {response: handler(request), calls};
};

test('exact Sandbox expiry commits the six receipts', async () => {
  const {response, calls} = run();
  const result = await response;
  assert.equal(result.status, 200);
  assert.deepEqual(await result.json(), {status: 'completed', processed: 6, entitlement: 'expired'});
  assert.deepEqual(calls, ['authorization', 'verify_transaction', 'commit']);
});

test('unapproved payloads are refused before Apple verification or database writes', async () => {
  const {response, calls} = run({}, signed, 'a'.repeat(64));
  assert.equal((await response).status, 401);
  assert.deepEqual(calls, ['authorization']);
});

test('production, active periods, and mismatched transactions cannot commit', async () => {
  for (const latest of [
    {...tx, environment: 'Production'}, {...tx, expiresDate: now + 1}, {...tx, transactionId: '456'},
  ]) {
    const {response, calls} = run({verifyTransaction: async value => value === signed.latestTransaction ? latest : tx});
    assert.equal((await response).status, 409);
    assert.ok(!calls.includes('commit'));
  }
});

test('a failed worker write is reported as unconfirmed', async () => {
  const {response} = run({commit: async () => { throw new Error('internal DB detail'); }});
  assert.deepEqual(await (await response).json(), {status: 'commit_unconfirmed'});
});

test('an identical proof may return the already-completed receipt', async () => {
  const {response} = run({commit: async () => ({status: 'already_completed', processed: 6, entitlement: 'expired'})});
  assert.deepEqual(await (await response).json(), {status: 'already_completed', processed: 6, entitlement: 'expired'});
});

test('the target lookup is authorized and read-only', async () => {
  const {response, calls} = run({}, {operation:'target'});
  assert.deepEqual(await (await response).json(), target);
  assert.deepEqual(calls, ['authorization']);
});
