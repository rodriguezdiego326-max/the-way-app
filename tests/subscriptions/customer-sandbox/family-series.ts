// Offline only. Evaluate an isolated Family Monthly chain without issuing
// entitlements, persisting device receipts or finishing StoreKit transactions.
import {compareFamilyRenewal, type Snapshot} from './renewal-shadow.ts';

type Candidate = Parameters<typeof compareFamilyRenewal>[0];
type Period = Snapshot['receipts'][number];
type Observation = {
  candidate: Candidate;
  inbox: Snapshot['storedEvent'];
  acceptedAt: number;
};
type State = Omit<Snapshot,'storedEvent'|'receipts'> & {
  anchor: Period; // One independently validated device receipt before the chain.
  observations: readonly Observation[];
  deviceUpdates: readonly Period[];
};

function identical(a:Period, b:Period) {
  return a.account === b.account && a.original === b.original && a.transaction === b.transaction &&
    a.product === b.product && a.start === b.start && a.end === b.end &&
    a.invalidated === false && b.invalidated === false;
}
const closed = {source:'none', expiresAt:null} as const;

export function projectFamilySeries(s:State, at:number) {
  if (!Number.isSafeInteger(at) || at<=0 || s.seriesBlocked!==false || s.controlsOff!==true ||
      s.checkoutPaused!==true || s.fixtureActive!==true || !s.anchor || s.anchor.invalidated!==false) return closed;
  const byTransaction = new Map<string,Period>();
  const byNotice = new Map<string,string>();
  const linked = new Map<string,Observation>();
  byTransaction.set(s.anchor.transaction,s.anchor);
  for (const o of s.observations) {
    if (!Number.isSafeInteger(o.acceptedAt) || o.acceptedAt<=0) return closed;
    if (o.acceptedAt>at) continue;
    const p=o.candidate.period, event=o.candidate.event;
    if (!p || !o.inbox || !Number.isSafeInteger(p.start) || !Number.isSafeInteger(p.end) ||
        p.end<=p.start || p.end-p.start>1800000 || p.start>o.acceptedAt+60000 ||
        o.acceptedAt>=p.end || p.transaction===s.anchor.transaction ||
        event.transactionId!==p.transaction || event.originalTransactionId!==p.original ||
        event.kind!=='reconcile' || event.environment!=='Sandbox' || event.notificationType!=='DID_RENEW' ||
        !Number.isSafeInteger(event.signedAtMs) || event.signedAtMs<p.start-60000 ||
        event.signedAtMs>=p.end || event.signedAtMs>o.acceptedAt+60000 ||
        o.inbox.kind!==event.kind || o.inbox.environment!==event.environment ||
        o.inbox.notificationType!==event.notificationType || o.inbox.transactionId!==p.transaction ||
        o.inbox.originalTransactionId!==p.original || o.inbox.payloadHash!==event.payloadHash ||
        o.inbox.notificationId!==event.notificationId || o.inbox.signedAtMs!==event.signedAtMs) return closed;
    const key=event.payloadHash+'|'+p.transaction;
    if (byNotice.has(event.notificationId) && byNotice.get(event.notificationId)!==key) return closed;
    byNotice.set(event.notificationId,key);
    const seen=byTransaction.get(p.transaction);
    if (seen && !identical(seen,p)) return closed;
    byTransaction.set(p.transaction,p);
    linked.set(p.transaction,o);
  }

  // Never merge separate transaction IDs or treat a later phone receipt as
  // authority for an unsigned gap. The ordinary device flow runs separately.
  const caughtUp=new Set<string>();
  for (const device of s.deviceUpdates) {
    const expected=byTransaction.get(device.transaction);
    if (!expected || !identical(expected,device) || device.start>at) return closed;
    caughtUp.add(device.transaction);
  }
  const ordered=[...linked.values()].sort((a,b)=>a.candidate.period!.start-b.candidate.period!.start);
  let prev=s.anchor, current:Period|undefined;
  for (const o of ordered) {
    const p=o.candidate.period!;
    // Validate each predecessor separately. Only the actual clock below
    // selects a current period. Elapsed proofs cannot extend access.
    const result=compareFamilyRenewal(o.candidate,
      {...s,storedEvent:o.inbox,receipts:[prev]},Math.max(p.start,o.acceptedAt));
    if (result!=='aligned') return closed;
    if (p.start<=at && at<p.end) current=p;
    prev=p;
  }
  if (!current) return closed;
  return {source:caughtUp.has(current.transaction)?'device':'server',expiresAt:current.end} as const;
}
