// One Sandbox read of notification history and one current-status read.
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
  const expirySignedAt = Date.parse(env.SOLAPATH_EXPIRY_SIGNED_AT ?? '');
  requireTrue(/^[a-f0-9]{64}$/.test(hash ?? '') && Number.isSafeInteger(expirySignedAt)
    && expirySignedAt > Date.now() - 29 * 86400000 && expirySignedAt < Date.now() - 90000,
  'invalid_receipt_selector');
  const credential = validateConfig(env);
  const environment = Environment.SANDBOX;
  const root = Buffer.from(appleRootG3, 'base64');
  requireTrue(sha256(root) === '63343abfb89a6a03ebb57e9b3f5fa7be7c4f5c756f3017b3a8c488c3653e9179', 'invalid_apple_root');
  const api = new AppStoreServerAPIClient(credential.privateKey, credential.keyId, credential.issuerId, bundle, environment);
  const verify = new SignedDataVerifier([root], true, environment, bundle, undefined);

  const history = await bounded(api.getNotificationHistory(null, {
    startDate: expirySignedAt - 90000,
    endDate: expirySignedAt + 90000,
    notificationType: 'EXPIRED',
  }));
  const matches = (history.notificationHistory ?? []).filter(event =>
    typeof event.signedPayload === 'string' && sha256(event.signedPayload) === hash);
  requireTrue(matches.length === 1, 'approved_expiry_not_in_apple_history');
  const expiryNotification = matches[0].signedPayload;
  const event = await bounded(verify.verifyAndDecodeNotification(expiryNotification));
  requireTrue(event.notificationType === 'EXPIRED' && event.data?.bundleId === bundle
    && event.data?.environment === environment && typeof event.data.signedTransactionInfo === 'string',
  'unexpected_apple_expiry');
  const expired = await bounded(verify.verifyAndDecodeTransaction(event.data.signedTransactionInfo));
  requireTrue(expired.environment === environment && expired.bundleId === bundle
    && /^[0-9]{1,30}$/.test(expired.originalTransactionId ?? ''), 'unexpected_expired_transaction');

  const current = await bounded(api.getAllSubscriptionStatuses(expired.originalTransactionId));
  requireTrue(current.bundleId === bundle && current.environment === environment, 'unexpected_apple_status_response');
  const entries = (current.data ?? []).flatMap(group => group.lastTransactions ?? [])
    .filter(item => item.originalTransactionId === expired.originalTransactionId);
  requireTrue(entries.length === 1 && entries[0].status === 2
    && typeof entries[0].signedTransactionInfo === 'string', 'apple_status_not_expired');
  console.log(JSON.stringify({status: 'APPLE_SANDBOX_EXPIRED_VERIFIED', appleStatus: 2}));

  const response = await fetch(worker, {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(45000),
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({expiryNotification, latestTransaction: entries[0].signedTransactionInfo}),
  });
  requireTrue(response.ok, 'staging_worker_http_' + response.status);
  const result = await response.json();
  requireTrue(['completed', 'already_completed'].includes(result?.status)
    && result.processed === 6 && result.entitlement === 'expired', 'unexpected_staging_receipt');
  console.log(JSON.stringify({
    status: 'SANDBOX_RECONCILIATION_VERIFIED', processed: result.processed, entitlement: result.entitlement,
  }));
}

main(process.env).catch(error => {
  const safe = /^(invalid_receipt_selector|invalid_credential_configuration|invalid_apple_root|apple_timeout|approved_expiry_not_in_apple_history|unexpected_apple_expiry|unexpected_expired_transaction|unexpected_apple_status_response|apple_status_not_expired|staging_worker_http_[1-5][0-9]{2}|unexpected_staging_receipt)$/.test(error?.message ?? '');
  const httpStatus = error?.httpStatusCode;
  console.error(JSON.stringify({
    status: 'SANDBOX_RECONCILIATION_STOPPED',
    reason: safe ? error.message : 'verification_unavailable',
    ...(Number.isInteger(httpStatus) && httpStatus >= 400 && httpStatus < 600 ? {appleHttpStatus: httpStatus} : {}),
  }));
  process.exitCode = 1;
});
