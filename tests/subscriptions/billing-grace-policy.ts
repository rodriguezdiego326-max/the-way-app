/** Isolated grace policy. No production billing configuration, grants or database writes.
 * The transaction and status must originate from the authenticated Apple status response
 * and verified signed transaction. The renewal JWS must come from the SAME status entry.
 * Only a trusted server may supply configuration or call this candidate.
 */
import {evaluatePurchaserSnapshot,type PaidPlan} from './entitlement-policy';
type Row=Record<string,unknown>;
type Context=Parameters<typeof evaluatePurchaserSnapshot>[1];
export type GraceConfig={enabled:boolean;days:3|16|28;renewals:'paid_only'|'all'};
type Decision={eligible:true;plan:PaidPlan;expiresAtMs:number;basis:'verified_grace'}|
 {eligible:false;reason:'disabled'|'not_grace'|'invalid_renewal'|'verification_unavailable'|'expired_grace'|'not_paid'};
const denied=(reason:Extract<Decision,{eligible:false}>['reason']):Decision=>({eligible:false,reason});
const time=(x:unknown):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>0&&x<=8640000000000000;
const object=(x:unknown):x is Row=>!!x&&typeof x==='object'&&!Array.isArray(x);
export async function evaluateVerifiedGrace(tx:Row,context:Context,signedRenewal:unknown,config:GraceConfig,verifyRenewal:(jws:string)=>Promise<Row>):Promise<Decision>{
 if(config?.enabled!==true||![3,16,28].includes(config.days)||!['paid_only','all'].includes(config.renewals))return denied('disabled');
 // Reuse all ownership, product, environment, freshness and revocation gates.
 const base=evaluatePurchaserSnapshot(tx,context);
 if(base.eligible||base.reason!=='grace_requires_reconciliation'||context.appleStatus!==4||tx.multiSeatInfo!=null)return denied('not_grace');
 if(!time(tx.expiresDate)||tx.expiresDate>context.nowMs)return denied('not_grace');
 if(config.renewals==='paid_only'&&(typeof tx.price!=='number'||!Number.isSafeInteger(tx.price)||tx.price<=0||tx.offerDiscountType==='FREE_TRIAL'))return denied('not_paid');
 if(typeof signedRenewal!=='string'||signedRenewal.length>65536||! /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(signedRenewal))return denied('invalid_renewal');
 let renewal:Row;
 try{renewal=await verifyRenewal(signedRenewal);}catch{return denied('verification_unavailable');}
 if(!object(renewal)||renewal.environment!=='Production'||
 renewal.originalTransactionId!==context.boundOriginalTransactionId||renewal.productId!==tx.productId||
 renewal.multiSeatInfo!=null||renewal.isInBillingRetryPeriod!==true||
 (renewal.appAccountToken!=null&&(typeof renewal.appAccountToken!=='string'||renewal.appAccountToken.toLowerCase()!==context.accountId.toLowerCase()))||
 !time(renewal.signedDate)||renewal.signedDate>context.observedAtMs+60000||
 !time(renewal.gracePeriodExpiresDate)||renewal.gracePeriodExpiresDate<=tx.expiresDate||
 (renewal.renewalDate!=null&&renewal.renewalDate!==tx.expiresDate))return denied('invalid_renewal');
 // Never use local time to manufacture a new grace period. Reject a signed
 // grace deadline exceeding the explicitly configured maximum duration.
 if(renewal.gracePeriodExpiresDate-tx.expiresDate>config.days*86400000)return denied('invalid_renewal');
 if(renewal.gracePeriodExpiresDate<=context.nowMs)return denied('expired_grace');
 const plan=(tx.productId as string).startsWith('com.rfgforge.solapath.family.')?'family':'personal_plus';
 return {eligible:true,plan,expiresAtMs:renewal.gracePeriodExpiresDate,basis:'verified_grace'};
}
