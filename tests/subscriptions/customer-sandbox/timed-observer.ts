// One Staging V2 observation, December 17 at 10:29 p.m. Central.
// No database writes beyond the existing inbox. No signed payloads,
// account or transaction identifiers, or notification hashes in logs.
import {observeSandboxRequest} from './renewal-shadow.ts';
import type {AppleVerifier, InboxWriter} from '../notification-policy.ts';

const boundary = Date.parse('2026-12-18T04:29:51Z');
const active = (t: number) => t >= boundary-120000 && t < boundary+120000;

export function timedObserver(
  apple: AppleVerifier, write: InboxWriter, emit: (line: string) => void,
  clock: () => number = Date.now,
) {
  if (!active(clock())) return {verifier: () => apple, record: write};
  return observeSandboxRequest(apple, write, ({event,period}) => {
    if (!period || !active(clock()) || !active(event.signedAtMs) || period.start !== boundary) return;
    emit(['solapath361_verified_period',event.signedAtMs,period.start,period.end].join(' '));
  }, clock);
}
