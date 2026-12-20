// Staging-only normalized ordinary renewal audit proof. Never a membership grant.
import {createHash} from 'node:crypto';
import type {InboxEvent} from './notification-policy.ts';
type Row=Record<string,unknown>;
const row=(x:unknown):x is Row=>!!x&&typeof x==='object'&&!Array.isArray(x);
const time=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>0&&v<=8640000000000000;
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v);
const period=1800000, skew=90000;
export function verifiedOrdinary(event:InboxEvent,outer:Row|undefined,tx:Row|undefined,now:number){
 const d=outer?.data;
 if(!tx||!row(d)||!time(now)||event.environment!=='Sandbox'||event.kind!=='reconcile'||
  event.notificationType!=='DID_RENEW'||event.sandboxBillingPhase!==undefined||
  outer?.subtype!=null||outer?.notificationType!=='DID_RENEW'||outer?.signedDate!==event.signedAtMs||
  !uuid(outer?.notificationUUID)||outer.notificationUUID.toLowerCase()!==event.notificationId||
  d.environment!=='Sandbox'||d.bundleId!=='com.rfgforge.solapath'||d.status!==1||
  tx.environment!==d.environment||tx.bundleId!==d.bundleId||
  tx.transactionId!==event.transactionId||tx.originalTransactionId!==event.originalTransactionId||
  tx.productId!=='com.rfgforge.solapath.family.monthly'||tx.type!=='Auto-Renewable Subscription'||
  tx.inAppOwnershipType!=='PURCHASED'||tx.transactionReason!=='RENEWAL'||
  tx.multiSeatInfo!=null||tx.revocationDate!=null||tx.revocationReason!=null||
  (tx.isUpgraded!=null&&tx.isUpgraded!==false)||tx.offerDiscountType==='FREE_TRIAL'||
  !Number.isSafeInteger(tx.price)||Number(tx.price)<=0||
  !uuid(tx.appAccountToken)||!time(tx.purchaseDate)||!time(tx.expiresDate)||!time(tx.signedDate)||
  !time(event.signedAtMs)||event.signedAtMs>now+60000||tx.signedDate>now+60000||
  tx.purchaseDate>now+skew||tx.expiresDate-tx.purchaseDate!==period||tx.expiresDate<=now||
  Math.abs(tx.signedDate-tx.purchaseDate)>skew||Math.abs(event.signedAtMs-tx.purchaseDate)>skew||
  Math.abs(tx.signedDate-event.signedAtMs)>skew||
  typeof d.signedTransactionInfo!=='string'||d.signedTransactionInfo.length>65536||
  !/^[\w-]+\.[\w-]+\.[\w-]+$/.test(d.signedTransactionInfo))return null;
 // May precede paid start by up to the explicitly bounded pre-boundary interval.
 // This is signed evidence only. A future period must not unlock any feature.
 return {p_account:tx.appAccountToken.toLowerCase(),p_purchase:new Date(tx.purchaseDate).toISOString(),
  p_expires:new Date(tx.expiresDate).toISOString(),p_tx_signed:new Date(tx.signedDate).toISOString(),
  p_tx_hash:createHash('sha256').update(d.signedTransactionInfo).digest('hex')};
}
