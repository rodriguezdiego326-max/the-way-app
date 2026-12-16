import { AppStoreServerAPIClient, Environment, SignedDataVerifier } from '@apple/app-store-server-library';
import { createHash } from 'node:crypto';
import { appleRootG3 } from '../tests/subscriptions/hosted-sandbox/appleRoot.ts';
import { validateConfig } from './probe-apple-sandbox-api.mjs';

const bundleId = 'com.rfgforge.solapath';
const appleAppId = 6803636196;
const familyMonthly = 'com.rfgforge.solapath.family.monthly';
const stagingAccount = '38bd8279-0a13-462b-9563-45d5c830ea5d';
const environment = Environment.SANDBOX;
const sha256 = value => createHash('sha256').update(value).digest('hex');
const checks = [
  { type: 'SUBSCRIBED', hash: 'ba4a7475f42640eea33af6e4aad3ae488e71075b4fa7436d92f6193e390bcda7' },
  { type: 'EXPIRED', hash: '56c904d4b764cf8529cc339a9cfa8a03e2d34b9413ec85097247deac86f4e1d9' },
];
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const appleId = /^\d{1,30}$/;
const request = {
  startDate: Date.parse('2026-12-16T18:29:00Z'),
  endDate: Date.parse('2026-12-16T18:55:00Z'),
};
const required = (condition, reason) => { if (!condition) throw new Error(reason); };
const safeReasons = new Set([
  'invalid_credential_configuration', 'invalid_apple_root', 'apple_timeout', 'unexpected_history_response',
  'history_page_limit', 'history_receipts_unavailable', 'invalid_signed_envelope',
  'invalid_signed_transaction', 'unexpected_lineage', 'unexpected_expiry_order',
]);

async function bounded(task) {
  let timer;
  try {
    return await Promise.race([task, new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('apple_timeout')), 20000);
    })]);
  } finally {
    clearTimeout(timer);
  }
}

function ownership(token) {
  if (token == null) return 'missing';
  if (typeof token !== 'string' || !uuid.test(token)) return 'invalid_format';
  return token.toLowerCase() === stagingAccount ? 'matches_staging_account' : 'different_account';
}

async function readHistory(client) {
  const hashes = new Set(checks.map(check => check.hash));
  const found = new Map();
  let cursor = null;
  const seen = new Set();
  for (let page = 0; page < 4; page++) {
    const response = await bounded(client.getNotificationHistory(cursor, request));
    required(Array.isArray(response?.notificationHistory) && response.notificationHistory.length <= 20 &&
      typeof response.hasMore === 'boolean', 'unexpected_history_response');
    for (const row of response.notificationHistory) {
      if (typeof row?.signedPayload !== 'string' || row.signedPayload.length > 65536) continue;
      const hash = sha256(row.signedPayload);
      if (hashes.has(hash)) found.set(hash, row.signedPayload);
    }
    if (found.size === hashes.size || !response.hasMore) return found;
    const next = response.paginationToken;
    required(typeof next === 'string' && next.length > 0 && !seen.has(next), 'unexpected_history_response');
    seen.add(next);
    cursor = next;
  }
  throw new Error('history_page_limit');
}

async function main() {
  const credential = validateConfig(process.env);
  const root = Buffer.from(appleRootG3, 'base64');
  required(sha256(root) === '63343abfb89a6a03ebb57e9b3f5fa7be7c4f5c756f3017b3a8c488c3653e9179',
    'invalid_apple_root');
  const client = new AppStoreServerAPIClient(credential.privateKey, credential.keyId, credential.issuerId, bundleId, environment);
  const verifier = new SignedDataVerifier([root], true, environment, bundleId, undefined);
  const matched = await readHistory(client);
  required(matched.size === checks.length, 'history_receipts_unavailable');
  const verified = [];
  for (const { type, hash } of checks) {
    const envelope = await bounded(verifier.verifyAndDecodeNotification(matched.get(hash)));
    const data = envelope?.data;
    required(envelope?.version === '2.0' && envelope.notificationType === type &&
      uuid.test(envelope.notificationUUID ?? '') &&
      Number.isSafeInteger(envelope.signedDate) && envelope.signedDate >= request.startDate &&
      envelope.signedDate <= request.endDate &&
      data?.bundleId === bundleId && data.environment === environment &&
      (data.appAppleId == null || data.appAppleId === appleAppId) &&
      typeof data.signedTransactionInfo === 'string', 'invalid_signed_envelope');
    const tx = await bounded(verifier.verifyAndDecodeTransaction(data.signedTransactionInfo));
    required(tx?.bundleId === bundleId && tx.environment === environment && tx.productId === familyMonthly &&
      tx.type === 'Auto-Renewable Subscription' && tx.inAppOwnershipType === 'PURCHASED' &&
      typeof tx.originalTransactionId === 'string' && appleId.test(tx.originalTransactionId) &&
      typeof tx.transactionId === 'string' && appleId.test(tx.transactionId) &&
      Number.isSafeInteger(tx.purchaseDate) && Number.isSafeInteger(tx.expiresDate) &&
      tx.purchaseDate < tx.expiresDate && tx.revocationDate == null &&
      tx.multiSeatInfo == null && tx.isUpgraded !== true,
      'invalid_signed_transaction');
    verified.push({ type, tx, notificationSignedAt: envelope.signedDate });
  }
  const [purchase, expiry] = verified;
  required(purchase.tx.originalTransactionId === expiry.tx.originalTransactionId, 'unexpected_lineage');
  required(purchase.tx.expiresDate <= expiry.tx.expiresDate &&
      expiry.tx.expiresDate <= expiry.notificationSignedAt && expiry.tx.expiresDate <= Date.now(),
    'unexpected_expiry_order');

  console.log(JSON.stringify({
    status: 'APPLE_SANDBOX_OWNERSHIP_CHECKED', environment,
    productId: familyMonthly, sameSubscription: true,
    expiredAt: new Date(expiry.tx.expiresDate).toISOString(),
    receipts: verified.map(({ type, tx }) => ({ type, accountToken: ownership(tx.appAccountToken) })),
  }));
}

main().catch(error => {
  const http = error?.httpStatusCode;
  console.error(JSON.stringify({
    status: 'APPLE_SANDBOX_OWNERSHIP_UNVERIFIED',
    reason: safeReasons.has(error?.message) ? error.message : 'apple_verification_unavailable',
    ...(Number.isInteger(http) && http >= 400 && http < 600 ? { appleHttpStatus: http } : {}),
  }));
  process.exitCode = 1;
});
