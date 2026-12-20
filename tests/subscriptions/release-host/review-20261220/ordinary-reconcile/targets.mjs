// Read-only target selection for isolated Sandbox evidence. No entitlement/archival
// permission implied by this narrower verifier; current receipt may be absent.
import {createHash} from 'node:crypto';
const interval=1800000, skew=90000;
export const project='axlfbhiedcrefyffmfvs',product='com.rfgforge.solapath.family.monthly',bundle='com.rfgforge.solapath';
const id=x=>typeof x==='string'&&/^[1-9]\d{0,29}$/.test(x);
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(x);
const time=x=>Number.isSafeInteger(x)&&x>0&&x<8640000000000000;
const req=(x,msg)=>{if(!x)throw Error(msg)};
const uniq=x=>new Set(x).size===x.length;
const hash=x=>createHash('sha256').update(x).digest('hex');
export function selectTargets(s,now){
 req(s&&s.project===project&&s.fixtureCount===1&&s.fixtureMarked===true&&uuid(s.account)&&s.release===false&&s.binding===false&&s.enforcement===false&&s.grace===false&&s.windows===0&&s.crossAccountSeries===0&&time(s.checkedAt)&&time(now)&&now>=s.checkedAt&&now-s.checkedAt<=60000,'scope');
 req(Array.isArray(s.receipts)&&s.receipts.length>=2&&s.receipts.length<=1000&&Array.isArray(s.notices)&&s.notices.length>0&&s.notices.length<=1000,'shape');
 const r=[...s.receipts].sort((a,b)=>a.purchase-b.purchase);
 req(r.every(x=>x&&id(x.transaction)&&id(x.original)&&x.account===s.account&&x.product===product&&time(x.purchase)&&time(x.expiry)&&time(x.signed)&&x.purchase<=s.checkedAt&&x.expiry>x.purchase&&x.signed<=s.checkedAt+60000&&typeof x.invalidated==='boolean')&&uniq(r.map(x=>x.transaction))&&new Set(r.map(x=>x.original)).size===1,'receipt');
 const original=r[0].original, latest=r.at(-1);
 req(!latest.invalidated&&latest.expiry-latest.purchase===interval,'latest');
 req(r.filter(x=>!x.invalidated&&x.purchase<=s.checkedAt&&x.expiry>s.checkedAt).length<=1,'current_overlap');
 req(s.notices.every(n=>n&&uuid(n.notification)&&id(n.transaction)&&n.original===original&&n.environment==='Sandbox'&&time(n.signed)&&n.signed<=s.checkedAt+60000&&typeof n.kind==='string'&&typeof n.type==='string'&&(n.phase===null||typeof n.phase==='string'))&&uniq(s.notices.map(x=>x.notification)),'notice');
 const known=new Set(r.map(x=>x.transaction));
 const missing=s.notices.filter(n=>!known.has(n.transaction)&&['DID_RENEW','SUBSCRIBED'].includes(n.type));
 req(missing.length>=1&&missing.length<=12&&uniq(missing.map(n=>n.transaction)),'missing');
 // Both old bounded gaps and recent ordinary successors only. No inferred
 // purchase or receipt is ever written. Conflicting lifecycle signals fail.
 req(!s.notices.some(n=>(n.transaction===latest.transaction&&['REFUND','REFUND_REVERSED','REVOKE','EXPIRED','DID_FAIL_TO_RENEW','GRACE_PERIOD_EXPIRED'].includes(n.type))||(n.transaction!==latest.transaction&&n.signed>=latest.purchase&&['SUBSCRIBED','EXPIRED','REVOKE','REFUND','REFUND_REVERSED','DID_FAIL_TO_RENEW','GRACE_PERIOD_EXPIRED'].includes(n.type))),'lifecycle');
 const slots=[];
 for(let i=1;i<r.length;i++){
  const b=r[i-1],a=r[i],gap=a.purchase-b.expiry;
  req(gap>=0,'overlap');
  if(b.invalidated||a.invalidated||gap>12*60*60_000||gap===0)continue;
  if(gap<interval){req(!missing.some(n=>n.signed>=b.expiry-skew&&n.signed<a.purchase),'short_gap');continue;}
  req(b.expiry-b.purchase===interval&&a.expiry-a.purchase===interval&&gap%interval===0,'irregular_gap');
  for(let start=b.expiry;start<a.purchase;start+=interval)slots.push({purchase:start,expiry:start+interval,kind:'historical'});
 }
 const recent=missing.filter(n=>n.signed>=latest.purchase);
 for(let i=0;i<recent.length;i++)slots.push({purchase:latest.expiry+i*interval,expiry:latest.expiry+(i+1)*interval,kind:'successor'});
 req(slots.length===missing.length,'gap_count');
 const targets=missing.map(n=>{
  req(n.type==='DID_RENEW'&&n.kind==='reconcile'&&n.phase===null&&s.notices.filter(o=>o.transaction===n.transaction).length===1,'nonordinary');
  const matched=slots.filter(x=>n.signed>=x.purchase-skew&&n.signed<=x.purchase);
  req(matched.length===1&&matched[0].purchase<=s.checkedAt+skew,'ambiguous');
  return {transaction:n.transaction,notification:n.notification,noticeSigned:n.signed,...matched[0]};
 }).sort((a,b)=>a.purchase-b.purchase);
 req(uniq(targets.map(x=>x.purchase)),'duplicate_slot');
 return {version:1,project,bundle,product,account:s.account,original,checkedAt:s.checkedAt,targets};
}
export function validateTargetSet(s,now){
 req(s&&s.version===1&&s.project===project&&s.bundle===bundle&&s.product===product&&uuid(s.account)&&id(s.original)&&time(s.checkedAt)&&time(now)&&now>=s.checkedAt&&now-s.checkedAt<=45*60000,'encrypted_scope');
 req(Array.isArray(s.targets)&&s.targets.length>0&&s.targets.length<=12&&uniq(s.targets.map(t=>t.transaction))&&uniq(s.targets.map(t=>t.notification))&&uniq(s.targets.map(t=>t.purchase)),'encrypted_shape');
 for(const t of s.targets)req(id(t.transaction)&&uuid(t.notification)&&time(t.purchase)&&time(t.expiry)&&t.expiry-t.purchase===interval&&time(t.noticeSigned)&&t.noticeSigned>=t.purchase-skew&&t.noticeSigned<=t.purchase&&['historical','successor'].includes(t.kind)&&t.purchase<=s.checkedAt+skew,'encrypted_target');
 return s;
}
export function proofCheck(tx,target,s,now){
 req(tx&&tx.environment==='Sandbox'&&tx.bundleId===bundle&&tx.type==='Auto-Renewable Subscription'&&tx.inAppOwnershipType==='PURCHASED'&&tx.transactionReason==='RENEWAL'&&tx.revocationDate==null&&tx.revocationReason==null&&tx.isUpgraded!==true&&tx.multiSeatInfo==null&&tx.transactionId===target.transaction&&tx.originalTransactionId===s.original&&tx.appAccountToken===s.account&&tx.productId===product&&tx.purchaseDate===target.purchase&&tx.expiresDate===target.expiry&&time(tx.signedDate)&&tx.signedDate>=target.purchase&&tx.signedDate<=now+60000,'proof_mismatch');
}
export function validateStatus(tx,renewal,entry,s,now){
 // Check exact lineage and product before emitting only normalized evidence.
 req(tx&&tx.environment==='Sandbox'&&tx.bundleId===bundle&&tx.type==='Auto-Renewable Subscription'&&tx.inAppOwnershipType==='PURCHASED'&&tx.originalTransactionId===s.original&&tx.appAccountToken===s.account&&tx.productId===product&&id(tx.transactionId)&&time(tx.purchaseDate)&&time(tx.expiresDate)&&tx.expiresDate>tx.purchaseDate&&time(tx.signedDate)&&tx.signedDate<=now+60000,'current_tx_scope');
 req(renewal&&renewal.environment==='Sandbox'&&renewal.originalTransactionId===s.original&&renewal.productId===product&&time(renewal.signedDate)&&renewal.signedDate<=now+60000&&[1,2,3,4,5].includes(entry.status),'renewal_scope');
 req(renewal.gracePeriodExpiresDate==null||time(renewal.gracePeriodExpiresDate),'grace_field');
 req(renewal.isInBillingRetryPeriod==null||typeof renewal.isInBillingRetryPeriod==='boolean','retry_field');
 return {appleStatus:entry.status,paidStart:tx.purchaseDate,paidEnd:tx.expiresDate,transactionSigned:tx.signedDate,revoked:tx.revocationDate!=null,renewalSigned:renewal.signedDate,graceDeadline:renewal.gracePeriodExpiresDate??null,billingRetry:renewal.isInBillingRetryPeriod??null};
}
export const digest=hash;
