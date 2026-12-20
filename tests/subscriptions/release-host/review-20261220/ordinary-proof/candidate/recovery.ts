// Assemble beside the Staging v8 classifier and HTTP handler. Never send a JWS
// to Postgres, or associate a transaction from one request with another request.
import type {InboxEvent} from './notification-policy.ts';
import {makeSandboxNotificationHandler} from './production-notification-http.ts';

type Row = Record<string, unknown>;
type Writer = (name:string, args:Row) => Promise<'stored'|'already_stored'|'conflict'|'unknown'>;
const time = (v:unknown):v is number =>
  typeof v === 'number' && Number.isSafeInteger(v) && v > 0 && v <= 8640000000000000;

function candidate(event:InboxEvent, tx:Row | undefined, now:number) {
  if (!tx || event.sandboxBillingPhase !== 'recovery' || event.environment !== 'Sandbox' ||
      event.kind !== 'reconcile' || event.notificationType !== 'DID_RENEW' ||
      tx.transactionId !== event.transactionId || tx.originalTransactionId !== event.originalTransactionId ||
      tx.environment !== 'Sandbox' || tx.bundleId !== 'com.rfgforge.solapath' ||
      tx.productId !== 'com.rfgforge.solapath.family.monthly' ||
      tx.type !== 'Auto-Renewable Subscription' || tx.inAppOwnershipType !== 'PURCHASED' ||
      tx.multiSeatInfo != null || tx.revocationDate != null || tx.revocationReason != null ||
      (tx.isUpgraded != null && tx.isUpgraded !== false) || tx.transactionReason !== 'RENEWAL' ||
      typeof tx.appAccountToken !== 'string' ||
      !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(tx.appAccountToken) ||
      !time(tx.purchaseDate) || !time(tx.signedDate) || !time(tx.expiresDate) ||
      tx.purchaseDate > now || tx.purchaseDate > tx.signedDate || tx.signedDate > now + 60000 ||
      tx.signedDate > event.signedAtMs + 60000 || tx.purchaseDate > event.signedAtMs ||
      tx.expiresDate <= Math.max(now,tx.signedDate)) return null;
  return {
    p_account:tx.appAccountToken.toLowerCase(),
    p_purchase:new Date(tx.purchaseDate).toISOString(),
    p_expires:new Date(tx.expiresDate).toISOString(),
    p_tx_signed:new Date(tx.signedDate).toISOString()
  };
}

import {verifiedGrace, type GraceVerifier} from './grace.ts';
import {verifiedOrdinary} from './ordinary.ts';

export function recoveryReceiver(apple:GraceVerifier, write:Writer) {
  return (req:Request) => {
    let verified:Row | undefined, envelope:Row | undefined;
    return makeSandboxNotificationHandler({
      verifier:() => ({
        async verifyAndDecodeNotification(jws) {
          envelope = await apple.verifyAndDecodeNotification(jws);
          return envelope;
        },
        async verifyAndDecodeTransaction(jws) {
          verified = await apple.verifyAndDecodeTransaction(jws);
          return verified;
        }
      }),
      record:async event => {
        const proof = candidate(event, verified, Date.now());
        const phase = event.sandboxBillingPhase;
        const grace = phase === 'grace'
          ? await verifiedGrace(apple, event, envelope, verified, Date.now()) : null;
        const ordinary = phase === undefined ? verifiedOrdinary(event, envelope, verified, Date.now()) : null;
        const name = grace ? 'billing_record_family_grace' : proof ? 'billing_record_sandbox_recovery' :
          ordinary ? 'billing_record_sandbox_ordinary_proof' :
          phase ? 'billing_record_sandbox_retry' : 'billing_record_sandbox_lifecycle';
        return write(name, {
          ...(grace ?? proof ?? ordinary ?? {}), ...(phase && !proof && !grace ? {p_phase:phase} : {}),
          p_id:event.notificationId, p_hash:event.payloadHash, p_signed:new Date(event.signedAtMs).toISOString(),
          p_type:event.notificationType, p_kind:event.kind, p_original:event.originalTransactionId ?? null,
          p_transaction:event.transactionId ?? null
        });
      }
    })(req);
  };
}
