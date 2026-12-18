// Staging V2 shadow evaluation only. The normal verified inbox event is always
// preserved. Never write a customer receipt, finish StoreKit or change a plan here.
import { classifyNotification, type AppleVerifier, type InboxEvent, type InboxWriter } from '../notification-policy.ts';

const product = 'com.rfgforge.solapath.family.monthly';
const fixture = '38bd8279-0a13-462b-9563-45d5c830ea5d';
const time = (x: unknown): x is number =>
  typeof x === 'number' && Number.isSafeInteger(x) && x > 0 && x <= 8640000000000000;
type Period = Readonly<{
  account: string; product: string; original: string; transaction: string;
  start: number; end: number; invalidated: boolean;
}>;
type Candidate = Readonly<{
  event: InboxEvent;
  period: Period | null;
}>;

// One instance per request. Wrap Apple's existing verifier so neither signature
// check is repeated. The inbox write succeeds independently of observation.
export function observeSandboxRequest(
  apple: AppleVerifier,
  write: InboxWriter,
  schedule: (c: Candidate) => void,
  clock: () => number = Date.now,
) {
  let nested: Record<string, unknown> | undefined;
  const verifier: AppleVerifier = {
    verifyAndDecodeNotification: jws => apple.verifyAndDecodeNotification(jws),
    verifyAndDecodeTransaction: async jws => {
      nested = await apple.verifyAndDecodeTransaction(jws);
      return nested;
    },
  };
  const record: InboxWriter = async event => {
    const outcome = await write(event);
    const tx = nested;
    nested = undefined;
    if (outcome === 'stored' || outcome === 'already_stored') {
      try {
        const candidate = inspect(event, tx, clock());
        if (candidate.period) schedule(candidate);
      } catch { /* A diagnostic failure must never break the inbox receipt. */ }
    }
    return outcome;
  };
  return {verifier: () => verifier, record};
}

// Rehearse using the same classifier as the hosted notification handler.
export async function inspectFamilyRenewal(body: unknown, apple: AppleVerifier, now: number): Promise<Candidate> {
  let observed: Candidate | undefined;
  const request = observeSandboxRequest(apple, async () => 'stored', c => { observed = c; }, () => now);
  const event = await classifyNotification(body, request.verifier(), {
    environment:'Sandbox', appAppleId:6803636196, nowMs:now,
  });
  await request.record(event);
  return observed ?? {event, period:null};
}

function inspect(event: InboxEvent, tx: Record<string, unknown> | undefined, now: number): Candidate {
  const skip = {event, period:null};
  if (!tx || !time(now) || event.environment !== 'Sandbox' || tx.environment !== 'Sandbox' ||
      tx.bundleId !== 'com.rfgforge.solapath' || tx.transactionId !== event.transactionId ||
      tx.originalTransactionId !== event.originalTransactionId || event.kind !== 'reconcile' || event.notificationType !== 'DID_RENEW' ||
      !event.transactionId || !event.originalTransactionId ||
      event.transactionId === event.originalTransactionId ||
      tx.productId !== product || tx.transactionReason !== 'RENEWAL' ||
      typeof tx.appAccountToken !== 'string' || tx.appAccountToken.toLowerCase() !== fixture ||
      tx.revocationDate != null || tx.revocationReason != null ||
      (tx.isUpgraded != null && tx.isUpgraded !== false) || tx.quantity !== 1 ||
      !time(tx.purchaseDate) || !time(tx.expiresDate) || !time(tx.signedDate) ||
      tx.expiresDate <= tx.purchaseDate || tx.expiresDate <= now ||
      tx.expiresDate - tx.purchaseDate > 1800000 ||
      tx.purchaseDate > Math.min(now, tx.signedDate, event.signedAtMs) + 60000 ||
      tx.signedDate >= tx.expiresDate || event.signedAtMs >= tx.expiresDate) return skip;
  return {event, period:{
    account:fixture, product, original:event.originalTransactionId,
    transaction:event.transactionId, start:tx.purchaseDate, end:tx.expiresDate, invalidated:false,
  }};
}

// Trusted Staging snapshot only. Read at evaluation time, including after an
// early notification. "aligned" is diagnostic and never authorizes access.
export type Snapshot = {
  controlsOff: boolean; checkoutPaused: boolean; fixtureActive: boolean;
  storedEvent: InboxEvent; receipts: readonly Period[]; seriesBlocked: boolean;
};
export function compareFamilyRenewal(candidate: Candidate, snapshot: Snapshot, now: number) {
  const {period:p, event:e} = candidate;
  const stored = snapshot.storedEvent;
  if (!p || !time(now) || snapshot.controlsOff !== true || snapshot.checkoutPaused !== true ||
      snapshot.fixtureActive !== true || snapshot.seriesBlocked !== false ||
      !stored || stored.environment !== 'Sandbox' || stored.kind !== 'reconcile' ||
      stored.notificationType !== 'DID_RENEW' || stored.payloadHash !== e.payloadHash ||
      stored.notificationId !== e.notificationId || stored.signedAtMs !== e.signedAtMs ||
      stored.originalTransactionId !== p.original || stored.transactionId !== p.transaction ||
      p.account !== fixture || p.product !== product || p.invalidated !== false) return 'blocked';
  if (now >= p.end) return 'expired';
  let anchors = 0;
  let matched = false;
  for (const r of snapshot.receipts) {
    if (r.account !== p.account || r.original !== p.original || r.product !== p.product ||
        r.invalidated !== false || !time(r.start) || !time(r.end) || r.start >= r.end) return 'blocked';
    if (r.transaction === p.transaction) {
      if (matched || r.start !== p.start || r.end !== p.end) return 'conflict';
      matched = true;
    } else if (r.end === p.start) anchors++;
    else if (r.end > p.start) return 'conflict';
  }
  if (anchors !== 1) return 'unlinked';
  if (now < p.start) return 'future';
  return matched ? 'matched' : 'aligned';
}
