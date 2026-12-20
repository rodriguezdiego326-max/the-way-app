/**
 * OFFLINE candidate only. Not an HTTP endpoint, not a production writer.
 * A future adapter must supply Apple's SignedDataVerifier, configured with
 * pinned Apple roots, expected bundle ID, environment and production app ID.
 * No notification, test or otherwise, directly changes any entitlement.
 */
import { createHash } from 'node:crypto';

type Environment = 'Production' | 'Sandbox';
type Verified = Record<string, unknown>;
export interface AppleVerifier {
  verifyAndDecodeNotification(jws: string): Promise<Verified>;
  verifyAndDecodeTransaction(jws: string): Promise<Verified>;
}
export type InboxEvent = {
  environment: Environment;
  notificationId: string;
  payloadHash: string;
  signedAtMs: number;
  kind: 'reconcile' | 'test' | 'manual_review';
  notificationType: string;
  sandboxBillingPhase?: 'retry' | 'grace' | 'recovery';
  originalTransactionId?: string;
  transactionId?: string;
};
type Options = { environment: Environment; appAppleId?: number; nowMs: number };
const bundleId = 'com.rfgforge.solapath';
const products = new Set([
  'com.rfgforge.solapath.plus.monthly', 'com.rfgforge.solapath.plus.annual',
  'com.rfgforge.solapath.family.monthly', 'com.rfgforge.solapath.family.annual',
]);
const reconcileTypes = new Set([
  'SUBSCRIBED', 'DID_RENEW', 'DID_CHANGE_RENEWAL_STATUS',
  'DID_CHANGE_RENEWAL_PREF', 'DID_FAIL_TO_RENEW', 'GRACE_PERIOD_EXPIRED',
  'EXPIRED', 'REFUND', 'REFUND_REVERSED', 'OFFER_REDEEMED',
  'RENEWAL_EXTENDED', 'PRICE_INCREASE', 'REVOKE',
]);
const isObject = (x: unknown): x is Verified => !!x && typeof x === 'object' && !Array.isArray(x);
const isJws = (x: unknown): x is string => typeof x === 'string' && x.length <= 65536 &&
  /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(x);
const isId = (x: unknown): x is string => typeof x === 'string' && /^[0-9]{1,30}$/.test(x);
const isUuid = (x: unknown): x is string => typeof x === 'string' &&
  /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(x);
const isTime = (x: unknown): x is number => typeof x === 'number' && Number.isSafeInteger(x) &&
  x > 0 && x <= 8640000000000000;
const isType = (x: unknown): x is string => typeof x === 'string' && /^[A-Z_]{1,64}$/.test(x);
function invalid(): never { throw new Error('invalid_apple_notification'); }

export async function classifyNotification(
  body: unknown, verifier: AppleVerifier, options: Options,
): Promise<InboxEvent> {
  const { environment, appAppleId, nowMs } = options;
  if ((environment !== 'Sandbox' && environment !== 'Production') ||
      !isTime(nowMs) ||
      (environment === 'Production' && (!Number.isSafeInteger(appAppleId) || Number(appAppleId) <= 0)) ||
      !isObject(body) || !isJws(body.signedPayload)) invalid();
  const jws = body.signedPayload;
  // Verification errors are deliberately not swallowed or converted to success.
  const n = await verifier.verifyAndDecodeNotification(jws);
  if (!isObject(n) || n.version !== '2.0' || !isUuid(n.notificationUUID) ||
      !isType(n.notificationType) || !isTime(n.signedDate) ||
      n.signedDate > nowMs + 60000 ||
      (n.subtype != null && !isType(n.subtype))) invalid();
  const base: Omit<InboxEvent, 'kind'> = {
    environment, notificationId: n.notificationUUID.toLowerCase(),
    payloadHash: createHash('sha256').update(jws).digest('hex'),
    signedAtMs: n.signedDate, notificationType: n.notificationType,
  };
  // Apple uses mutually exclusive data, summary, externalPurchaseToken,
  // and appData fields. Unsupported envelopes are retained only for review.
  const data = n.data;
  if (!isObject(data)) {
    if (data != null || reconcileTypes.has(n.notificationType)) invalid();
    // No transaction or access change from a signed test/summary event.
    return { ...base, kind: 'manual_review' };
  }
  if (data.bundleId !== bundleId || data.environment !== environment ||
      (environment === 'Production' && data.appAppleId !== appAppleId) ||
      (environment === 'Sandbox' && data.appAppleId != null && appAppleId != null && data.appAppleId !== appAppleId)) invalid();
  if (n.notificationType === 'TEST') return { ...base, kind: 'test' };
  if (!reconcileTypes.has(n.notificationType)) return { ...base, kind: 'manual_review' };
  if (!isJws(data.signedTransactionInfo)) invalid();
  const tx = await verifier.verifyAndDecodeTransaction(data.signedTransactionInfo);
  if (!isObject(tx) || tx.environment !== environment || tx.bundleId !== bundleId ||
      !isId(tx.originalTransactionId) || !isId(tx.transactionId) ||
      !isTime(tx.signedDate) || tx.signedDate > nowMs + 60000) invalid();
  // Apple's multiseat and shared access paths are not supported in this candidate.
  // They must be handled separately, never mistaken for a purchaser grant.
  const unsupported = tx.type !== 'Auto-Renewable Subscription' ||
    tx.inAppOwnershipType !== 'PURCHASED' ||
    typeof tx.productId !== 'string' || !products.has(tx.productId) ||
    tx.multiSeatInfo != null || n.subtype === 'SEATS' ||
    n.subtype === 'INCREASE_QUANTITY' || n.subtype === 'DECREASE_QUANTITY';
  if (unsupported) return { ...base, kind: 'manual_review' };
  // Only queue by independently verified lineage. Do not bind or transfer
  // account ownership from a notification, or trust client-supplied identity.
  const event: InboxEvent = { ...base, kind: 'reconcile', originalTransactionId: tx.originalTransactionId, transactionId: tx.transactionId };
  // Never infer grace from a receipt or a missing join. Only the verified
  // outer subtype plus a supported verified inner purchase can label a retry.
  if (environment === 'Sandbox' && tx.productId === 'com.rfgforge.solapath.family.monthly') {
    if (n.notificationType === 'DID_FAIL_TO_RENEW') {
      if (n.subtype == null) event.sandboxBillingPhase = 'retry';
      else if (n.subtype === 'GRACE_PERIOD') event.sandboxBillingPhase = 'grace';
    } else if (n.notificationType === 'DID_RENEW' && n.subtype === 'BILLING_RECOVERY') {
      event.sandboxBillingPhase = 'recovery';
    }
  }
  return event;
}

export type InboxWriter = (event: InboxEvent) => Promise<'stored' | 'already_stored' | 'conflict' | 'unknown'>;
export async function processNotification(
  body: unknown, verifier: AppleVerifier, options: Options, write: InboxWriter,
): Promise<200 | 400 | 503> {
  let event: InboxEvent;
  try { event = await classifyNotification(body, verifier, options); }
  catch { return 400; }
  // Future inbox must atomically enforce unique environment + notification ID,
  // verify matching hash for replay, and durably enqueue reconciliation.
  // A success response must not precede confirmed persistence.
  try {
    const outcome = await write(event);
    return outcome === 'stored' || outcome === 'already_stored' ? 200 : 503;
  } catch { return 503; }
}
