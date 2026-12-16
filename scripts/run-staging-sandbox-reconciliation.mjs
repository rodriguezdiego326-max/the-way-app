// Obtain current Sandbox status from Apple and hand its signed transaction to Staging.
import {AppStoreServerAPIClient, Environment, SignedDataVerifier} from '@apple/app-store-server-library';
import {createHash} from 'node:crypto';
import {appleRootG3} from '../tests/subscriptions/hosted-sandbox/appleRoot.ts';
import {validateConfig} from './probe-apple-sandbox-api.mjs';

const bundle = 'com.rfgforge.solapath';
const worker = 'https://axlfbhiedcrefyffmfvs.supabase.co/functions/v1/apple-sandbox-reconcile';
const sha256 = value => createHash('sha256').update(value).digest('hex');
const requireTrue = (value, reason) => { if (!value) throw new Error(reason); };

async function bounded(task) {
  let timer;
  try {
    return await Promise.race([task, new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('apple_timeout')), 25000);
    })]);
  } finally {
    clearTimeout(timer);
  }
}

async function main(env) {
  const hash = env.SOLAPATH_EXPIRY_RECEIPT_HASH;
  requireTrue(/^[a-f0-9]{64}$/.test(hash ?? ''), 'invalid_receipt_selector');
  const invoke = async body => {
    const response = await fetch(worker, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(45000),
      headers: {'Content-Type': 'application/json', 'X-SOLAPATH-Expiry-Selector': hash},
      body: JSON.stringify(body),
    });
    requireTrue(response.ok, 'staging_worker_http_' + response.status);
    return response.json();
  };
  const target = await invoke({operation: 'target'});
  requireTrue(/^[0-9]{1,30}$/.test(target?.original ?? '') && /^[0-9]{1,30}$/.test(target?.transaction ?? '')
    && target.product === 'com.rfgforge.solapath.family.monthly', 'unexpected_staging_target');
  const credential = validateConfig(env);
  const environment = Environment.SANDBOX;
  const root = Buffer.from(appleRootG3, 'base64');
  requireTrue(sha256(root) === '63343abfb89a6a03ebb57e9b3f5fa7be7c4f5c756f3017b3a8c488c3653e9179', 'invalid_apple_root');
  const api = new AppStoreServerAPIClient(credential.privateKey, credential.keyId, credential.issuerId, bundle, environment);
  const verify = new SignedDataVerifier([root], true, environment, bundle, undefined);

  const current = await bounded(api.getAllSubscriptionStatuses(target.original));
  requireTrue(current.bundleId === bundle && current.environment === environment, 'unexpected_apple_status_response');
  const entries = (current.data ?? []).flatMap(group => group.lastTransactions ?? [])
    .filter(item => item.originalTransactionId === target.original);
  requireTrue(entries.length === 1 && entries[0].status === 2
    && typeof entries[0].signedTransactionInfo === 'string', 'apple_status_not_expired');
  const transaction = await bounded(verify.verifyAndDecodeTransaction(entries[0].signedTransactionInfo));
  requireTrue(transaction.environment === environment && transaction.bundleId === bundle
    && transaction.originalTransactionId === target.original && transaction.transactionId === target.transaction
    && transaction.productId === target.product && Number.isSafeInteger(transaction.expiresDate)
    && transaction.expiresDate <= Date.now(), 'unexpected_apple_transaction');
  console.log(JSON.stringify({status: 'APPLE_SANDBOX_EXPIRED_VERIFIED', appleStatus: 2}));

  const result = await invoke({operation: 'commit', latestTransaction: entries[0].signedTransactionInfo});
  requireTrue(['completed', 'already_completed'].includes(result?.status)
    && result.processed === 6 && result.entitlement === 'expired', 'unexpected_staging_receipt');
  console.log(JSON.stringify({
    status: 'SANDBOX_RECONCILIATION_VERIFIED', processed: result.processed, entitlement: result.entitlement,
  }));
}

main(process.env).catch(error => {
  const safe = /^(invalid_receipt_selector|invalid_credential_configuration|invalid_apple_root|apple_timeout|unexpected_staging_target|unexpected_apple_transaction|unexpected_apple_status_response|apple_status_not_expired|staging_worker_http_[1-5][0-9]{2}|unexpected_staging_receipt)$/.test(error?.message ?? '');
  const httpStatus = error?.httpStatusCode;
  console.error(JSON.stringify({
    status: 'SANDBOX_RECONCILIATION_STOPPED',
    reason: safe ? error.message : 'verification_unavailable',
    ...(Number.isInteger(httpStatus) && httpStatus >= 400 && httpStatus < 600 ? {appleHttpStatus: httpStatus} : {}),
  }));
  process.exitCode = 1;
});
