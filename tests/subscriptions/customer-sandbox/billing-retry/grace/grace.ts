// Owner-only Family Monthly Sandbox. All three Apple signatures must verify.
// No client data or unverified times determine the grace deadline.
import type {AppleVerifier, InboxEvent} from './notification-policy.ts';
type Row = Record<string,unknown>;
export type GraceVerifier = AppleVerifier & {verifyAndDecodeRenewalInfo(jws:string):Promise<Row>};
const time=(t:unknown):t is number => typeof t==='number' && Number.isSafeInteger(t) && t>0 && t<=8640000000000000;
const row=(a:unknown):a is Row => !!a && typeof a==='object' && !Array.isArray(a);
const product='com.rfgforge.solapath.family.monthly';
const withinMinute=(a:number,b:number)=>Math.abs(a-b)<=60000;

export async function verifiedGrace(apple:GraceVerifier, event:InboxEvent, outer:Row|undefined,
  tx:Row|undefined, now:number) {
  const data=outer?.data;
  if (!tx || !row(data) || event.environment!=='Sandbox' || event.kind!=='reconcile' ||
      event.notificationType!=='DID_FAIL_TO_RENEW' || event.sandboxBillingPhase!=='grace' ||
      outer?.subtype!=='GRACE_PERIOD' || data.status!==4 || data.environment!=='Sandbox' ||
      data.bundleId!=='com.rfgforge.solapath' || tx.bundleId!==data.bundleId || tx.environment!==data.environment ||
      tx.transactionId!==event.transactionId || tx.originalTransactionId!==event.originalTransactionId ||
      tx.productId!==product || tx.type!=='Auto-Renewable Subscription' || tx.inAppOwnershipType!=='PURCHASED' ||
      tx.multiSeatInfo!=null || tx.revocationDate!=null || tx.revocationReason!=null ||
      (tx.isUpgraded!=null && tx.isUpgraded!==false) || tx.offerDiscountType==='FREE_TRIAL' ||
      typeof tx.price!=='number' || !Number.isSafeInteger(tx.price) || tx.price<=0 ||
      typeof tx.appAccountToken!=='string' || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(tx.appAccountToken) ||
      !time(tx.purchaseDate) || !time(tx.expiresDate) || tx.purchaseDate>=tx.expiresDate ||
      !time(tx.signedDate) || tx.signedDate<tx.purchaseDate || tx.signedDate>now+60000 ||
      event.signedAtMs<tx.expiresDate-60000 ||
      typeof data.signedRenewalInfo!=='string' || data.signedRenewalInfo.length>65536 ||
      !/^[\w-]+\.[\w-]+\.[\w-]+$/.test(data.signedRenewalInfo)) return null;
  // Let verification errors reach the existing retryable HTTP error path.
  const renewal=await apple.verifyAndDecodeRenewalInfo(data.signedRenewalInfo);
  const account=tx.appAccountToken.toLowerCase();
  if (!row(renewal) || renewal.environment!=='Sandbox' || renewal.originalTransactionId!==tx.originalTransactionId ||
      renewal.productId!==product || renewal.multiSeatInfo!=null || renewal.isInBillingRetryPeriod!==true ||
      (renewal.appAccountToken!=null && (typeof renewal.appAccountToken!=='string' ||
         renewal.appAccountToken.toLowerCase()!==account)) ||
      renewal.renewalDate!==tx.expiresDate || !time(renewal.signedDate) ||
      !withinMinute(renewal.signedDate,event.signedAtMs) || renewal.signedDate>now+60000 ||
      !time(renewal.gracePeriodExpiresDate) || renewal.gracePeriodExpiresDate<=Math.max(now,tx.expiresDate,renewal.signedDate,event.signedAtMs) ||
      renewal.gracePeriodExpiresDate-tx.expiresDate>7200000) return null;
  return {p_account:account,p_purchase:new Date(tx.purchaseDate).toISOString(),
    p_paid_end:new Date(tx.expiresDate).toISOString(),p_renewal_signed:new Date(renewal.signedDate).toISOString(),
    p_deadline:new Date(renewal.gracePeriodExpiresDate).toISOString()};
}
