// One-period qualification, isolated Staging V2 only. Preserve inbox delivery even
// when the test projection fails. No alternate trust source or checkout path.
import {observeSandboxRequest} from './renewal-shadow.ts';
import type {AppleVerifier, InboxWriter} from '../notification-policy.ts';

const target = Date.parse('2026-12-18T05:29:51Z');
type Save = (proof: Record<string,string>) => Promise<void>;

export function projectOnePeriod(apple: AppleVerifier, write: InboxWriter,
  save: Save, clock: () => number = Date.now) {
  const withinWindow = () => clock() >= target-60000 && clock() < target+120000;
  if (!withinWindow()) return {verifier: () => apple, record:write};
  let pending: Promise<void> | undefined;
  const observer = observeSandboxRequest(apple, write, ({event, period}) => {
    if (!period || !withinWindow() || period.start !== target) return;
    pending = save({
      account:period.account, product:period.product, transaction:period.transaction,
      original:period.original, starts:new Date(period.start).toISOString(),
      ends:new Date(period.end).toISOString(), signed:new Date(event.signedAtMs).toISOString(),
      environment:event.environment, notice:event.notificationId, hash:event.payloadHash,
    }).catch(()=>{ /* Keep the inbox acknowledgement, fail closed on status. */ });
  },clock);
  const record: InboxWriter = async event => {
    const result = await observer.record(event);
    if (pending) await pending;
    return result;
  };
  return {verifier:observer.verifier,record};
}
