/**
 * Offline policy candidate. NOT an Apple signature verifier, payment endpoint,
 * or live entitlement source. Never accept this input directly from a client.
 * The future server adapter must authenticate the Apple API response, verify
 * the signed transaction, enforce unique lineage ownership, and supply the
 * current reconciled snapshot. No sandbox/local data may grant paid access.
 */
export type PaidPlan = 'personal_plus' | 'family';
type Decision = { eligible: true; plan: PaidPlan; expiresAtMs: number } |
  { eligible: false; reason: 'invalid_context' | 'stale_snapshot' | 'invalid_transaction' |
    'account_mismatch' | 'unsupported_product' | 'revoked' | 'superseded' |
    'expired' | 'billing_retry' | 'grace_requires_reconciliation' | 'unknown_status' };

const products: Record<string, PaidPlan> = {
  'com.rfgforge.solapath.plus.monthly': 'personal_plus',
  'com.rfgforge.solapath.plus.annual': 'personal_plus',
  'com.rfgforge.solapath.family.monthly': 'family',
  'com.rfgforge.solapath.family.annual': 'family',
};
const uuid = (x: unknown): x is string => typeof x === 'string' &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
const appleId = (x: unknown): x is string => typeof x === 'string' && /^[0-9]{1,30}$/.test(x);
const time = (x: unknown): x is number => typeof x === 'number' &&
  Number.isSafeInteger(x) && x > 0 && x <= 8640000000000000;
const deny = (reason: Extract<Decision, { eligible: false }>['reason']): Decision => ({ eligible: false, reason });

export function evaluatePurchaserSnapshot(
  tx: Record<string, unknown>,
  context: {
    accountId: string;
    boundOriginalTransactionId: string;
    appleStatus: number;
    observedAtMs: number;
    nowMs: number;
    maximumSnapshotAgeMs: number;
  },
): Decision {
  const { accountId, boundOriginalTransactionId, appleStatus, observedAtMs, nowMs, maximumSnapshotAgeMs } = context;
  if (!uuid(accountId) || !appleId(boundOriginalTransactionId) ||
      !time(nowMs) || !time(observedAtMs) || !Number.isSafeInteger(maximumSnapshotAgeMs) ||
      maximumSnapshotAgeMs <= 0 || observedAtMs > nowMs) return deny('invalid_context');
  if (nowMs - observedAtMs > maximumSnapshotAgeMs) return deny('stale_snapshot');
  if (!tx || tx.environment !== 'Production' || tx.bundleId !== 'com.rfgforge.solapath' ||
      tx.type !== 'Auto-Renewable Subscription' || tx.inAppOwnershipType !== 'PURCHASED' ||
      !appleId(tx.transactionId) || !appleId(tx.originalTransactionId) ||
      !time(tx.signedDate) || tx.signedDate > observedAtMs + 60000 ||
      !time(tx.expiresDate) || !time(tx.purchaseDate) || tx.purchaseDate > observedAtMs ||
      tx.expiresDate <= tx.purchaseDate ||
      (tx.isUpgraded !== undefined && typeof tx.isUpgraded !== 'boolean')) return deny('invalid_transaction');
  if (!uuid(tx.appAccountToken) || tx.appAccountToken.toLowerCase() !== accountId.toLowerCase() ||
      tx.originalTransactionId !== boundOriginalTransactionId) return deny('account_mismatch');
  if (typeof tx.productId !== 'string' || !Object.hasOwn(products, tx.productId)) return deny('unsupported_product');
  if (tx.revocationDate != null || appleStatus === 5) return deny('revoked');
  if (tx.isUpgraded === true) return deny('superseded');
  if (appleStatus === 2) return deny('expired');
  if (appleStatus === 3) return deny('billing_retry');
  // Grace requires matching verified renewal information and an explicit
  // App Store Connect grace-period policy. Do not infer grace from a receipt.
  if (appleStatus === 4) return deny('grace_requires_reconciliation');
  if (appleStatus !== 1) return deny('unknown_status');
  if (tx.expiresDate <= nowMs) return deny('expired');
  // Turning off renewal does not end access for the already purchased period.
  // Family here identifies the paying purchaser only, never another seat.
  return { eligible: true, plan: products[tx.productId], expiresAtMs: tx.expiresDate };
}
