/**
 * Isolated reconciliation worker, not a live Apple API adapter or endpoint.
 * Dependencies must use a trusted server, authenticated Apple API requests,
 * Apple's real signature verifier, and an atomic lease-fenced ledger commit.
 * Never trust client-provided status, account identity or timestamps.
 */
import { evaluatePurchaserSnapshot } from './entitlement-policy';
import { evaluateVerifiedGrace, type GraceConfig } from './billing-grace-policy';

type Row=Record<string,unknown>;
export type GraceDependencies={config:GraceConfig;verifyRenewal:(jws:string)=>Promise<Row>};
export type GraceEvidence={renewalSignedAtMs:number;graceExpiresAtMs:number;paidRenewal:boolean};
export type Lease={environment:'Production'; notificationId:string; originalTransactionId:string; leaseToken:string};
export type Observation={
 accountId:string; originalTransactionId:string; transactionId:string;
 observedAtMs:number; signedAtMs:number; productId:string; appleStatus:number;
 expiresAtMs:number; eligible:boolean; environment:'Production'; grace?:GraceEvidence;
};
type Dependencies={
 appAppleId:number;
 now:()=>number;
 lookupOwner:(original:string)=>Promise<string|null>;
 grace?:GraceDependencies;
 getAllSubscriptionStatuses:(original:string)=>Promise<unknown>;
 verifyTransaction:(jws:string)=>Promise<Row>;
 commitAndComplete:(lease:Lease,observation:Observation)=>Promise<'committed'|'retry'>;
};
const bundle='com.rfgforge.solapath';
const object=(x:unknown):x is Row=>!!x&&typeof x==='object'&&!Array.isArray(x);
const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(x);
const id=(x:unknown):x is string=>typeof x==='string'&&/^[0-9]{1,30}$/.test(x);
const jws=(x:unknown):x is string=>typeof x==='string'&&x.length<=65536&&/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(x);
export type BoundDependencies=Pick<Dependencies,'appAppleId'|'now'|'getAllSubscriptionStatuses'|'verifyTransaction'|'grace'> & {
 commit:(observation:Observation)=>Promise<'committed'|'retry'>;
};
// Shared verified observation path for notification and periodic refresh jobs.
export async function reconcileBoundPurchaser(original:string,accountId:string,deps:BoundDependencies):Promise<'committed'|'retry'|'review'>{
 if(!id(original)||!uuid(accountId)||!Number.isSafeInteger(deps.appAppleId)||deps.appAppleId<=0)return 'review';
 try{
  // Start time, rather than completion time, prevents a slow old fetch
  // from appearing newer than a concurrently fetched status.
  const observedAtMs=deps.now();
  const response=await deps.getAllSubscriptionStatuses(original);
  if(!object(response)||response.environment!=='Production'||response.bundleId!==bundle||
     response.appAppleId!==deps.appAppleId||!Array.isArray(response.data))return 'review';
  const matches:Row[]=[];
  for(const group of response.data){
   if(!object(group)||!Array.isArray(group.lastTransactions))return 'review';
   for(const entry of group.lastTransactions){
    if(!object(entry))return 'review';
    if(entry.originalTransactionId===original)matches.push(entry);
   }
  }
  // Missing lineage is not evidence of expiration. Duplicate matching
  // rows cannot be safely ordered by unsigned metadata.
  if(matches.length!==1)return 'review';
  const entry=matches[0];
  if(typeof entry.status!=='number'||![1,2,3,4,5].includes(entry.status)||!jws(entry.signedTransactionInfo))return 'review';
  const tx=await deps.verifyTransaction(entry.signedTransactionInfo);
  if(!object(tx)||tx.multiSeatInfo!=null||tx.originalTransactionId!==original)return 'review';
  const context={accountId,boundOriginalTransactionId:original,appleStatus:entry.status,observedAtMs,nowMs:deps.now(),maximumSnapshotAgeMs:120000};
  const verdict=evaluatePurchaserSnapshot(tx,context);
  let grace:GraceEvidence|undefined;
  if(!verdict.eligible&&verdict.reason==='grace_requires_reconciliation'){
   if(!deps.grace)return 'review';
   const captured:{renewal?:Row}={};
   const decision=await evaluateVerifiedGrace(tx,context,entry.signedRenewalInfo,deps.grace.config,async signed=>{
    const verified=await deps.grace!.verifyRenewal(signed);
    captured.renewal=verified;
    return verified;
   });
   if(decision.eligible){
    const signed=captured.renewal?.signedDate;
    if(typeof signed!=='number')return 'review';
    const finishedAt=deps.now();
    if(finishedAt<observedAtMs||finishedAt-observedAtMs>120000||decision.expiresAtMs<=finishedAt)return 'retry';
    grace={renewalSignedAtMs:signed,graceExpiresAtMs:decision.expiresAtMs,
     paidRenewal:typeof tx.price==='number'&&Number.isSafeInteger(tx.price)&&tx.price>0&&tx.offerDiscountType!=='FREE_TRIAL'};
   }else if(decision.reason==='verification_unavailable')return 'retry';
   else if(!['expired_grace','not_paid','disabled'].includes(decision.reason))return 'review';
   // A known expired or excluded grace becomes a denial; uncertainty never writes.
  }else if(!verdict.eligible&&!['revoked','superseded','expired','billing_retry'].includes(verdict.reason)){
   return verdict.reason==='stale_snapshot'?'retry':'review';
  }
  if(!id(tx.transactionId)||typeof tx.productId!=='string'||typeof tx.signedDate!=='number'||typeof tx.expiresDate!=='number')return 'review';
  // Keep the effective revocation in the ledger even if the enclosing
  // status still says active. The signed transaction overrides that status.
  const effectiveStatus=!verdict.eligible&&verdict.reason==='revoked'?5:entry.status;
  const result=await deps.commit({accountId,originalTransactionId:original,
   transactionId:tx.transactionId,observedAtMs,signedAtMs:tx.signedDate,productId:tx.productId,
   appleStatus:effectiveStatus,expiresAtMs:tx.expiresDate,eligible:verdict.eligible,environment:'Production',...(grace?{grace}:{})});
  return result==='committed'?'committed':'retry';
 }catch{return 'retry';}
}

export async function reconcileProductionLease(lease:Lease,deps:Dependencies):Promise<'committed'|'retry'|'unbound'|'review'>{
 if(lease.environment!=='Production'||!uuid(lease.notificationId)||!uuid(lease.leaseToken)||!id(lease.originalTransactionId)||
 !Number.isSafeInteger(deps.appAppleId)||deps.appAppleId<=0)return 'review';
 try{
  const accountId=await deps.lookupOwner(lease.originalTransactionId);
  if(!accountId)return 'unbound';
  return await reconcileBoundPurchaser(lease.originalTransactionId,accountId,{
   appAppleId:deps.appAppleId,now:deps.now,getAllSubscriptionStatuses:deps.getAllSubscriptionStatuses,
   verifyTransaction:deps.verifyTransaction,grace:deps.grace,commit:o=>deps.commitAndComplete(lease,o)
  });
 }catch{return 'retry';}
}
