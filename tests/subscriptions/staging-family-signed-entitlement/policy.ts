// Only call this policy after verifying Apple signatures for a current Sandbox snapshot.
export const stagingFamilyProduct = 'com.rfgforge.solapath.staging.family.monthly';
export const stagingFamilyAccount = '38bd8279-0a13-462b-9563-45d5c830ea5d';
const bundleId = 'com.rfgforge.solapath.staging';
const snapshotLifetimeMs = 120000;
const signedClockToleranceMs = 60000;
const appleId = (value: unknown): value is string =>
  typeof value === 'string' && /^[0-9]{1,30}$/.test(value);
const milliseconds = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0 && value <= 8640000000000000;

type Context = {
  accountId: string;
  boundOriginalTransactionId?: string;
  appleStatus: number;
  observedAtMs: number;
  nowMs: number;
};
type Result =
  | { plan: 'family' | 'free'; expiresAtMs: number; reason: 'active' | 'expired' | 'revoked' | 'billing_inactive' }
  | { plan: 'free'; reason: 'invalid_context' | 'stale_snapshot' | 'unmatched_receipt' | 'invalid_transaction' };

export function evaluateVerifiedStagingFamilyReceipt(input: unknown, context: Context): Result {
  const { accountId, boundOriginalTransactionId, appleStatus, observedAtMs, nowMs } = context;
  if (accountId !== stagingFamilyAccount || !milliseconds(nowMs) || !milliseconds(observedAtMs) ||
      observedAtMs > nowMs || (boundOriginalTransactionId !== undefined && !appleId(boundOriginalTransactionId)) ||
      ![1, 2, 3, 4, 5].includes(appleStatus)) {
    return { plan: 'free', reason: 'invalid_context' };
  }
  if (nowMs - observedAtMs > snapshotLifetimeMs) return { plan: 'free', reason: 'stale_snapshot' };
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { plan: 'free', reason: 'invalid_transaction' };
  }
  const tx = input as Record<string, unknown>;
  if (tx.environment !== 'Sandbox' || tx.bundleId !== bundleId || tx.productId !== stagingFamilyProduct ||
      typeof tx.appAccountToken !== 'string' || tx.appAccountToken.toLowerCase() !== accountId ||
      (boundOriginalTransactionId !== undefined && tx.originalTransactionId !== boundOriginalTransactionId)) {
    return { plan: 'free', reason: 'unmatched_receipt' };
  }
  if (tx.type !== 'Auto-Renewable Subscription' || tx.inAppOwnershipType !== 'PURCHASED' ||
      !appleId(tx.originalTransactionId) || !appleId(tx.transactionId) ||
      !milliseconds(tx.purchaseDate) || !milliseconds(tx.expiresDate) || !milliseconds(tx.signedDate) ||
      tx.expiresDate <= tx.purchaseDate || tx.purchaseDate > observedAtMs ||
      tx.signedDate < tx.purchaseDate || tx.signedDate > observedAtMs + signedClockToleranceMs ||
      tx.multiSeatInfo != null || (tx.isUpgraded != null && tx.isUpgraded !== false)) {
    return { plan: 'free', reason: 'invalid_transaction' };
  }
  if (tx.revocationDate != null || appleStatus === 5) {
    return { plan: 'free', reason: 'revoked', expiresAtMs: tx.expiresDate };
  }
  if (appleStatus === 2 || tx.expiresDate <= nowMs) {
    return { plan: 'free', reason: 'expired', expiresAtMs: tx.expiresDate };
  }
  if (appleStatus !== 1) {
    return { plan: 'free', reason: 'billing_inactive', expiresAtMs: tx.expiresDate };
  }
  return { plan: 'family', reason: 'active', expiresAtMs: tx.expiresDate };
}
