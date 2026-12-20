// Review-only, isolated Staging V2. Produces an in-memory proposal, never writes,
// and never accepts caller-provided status/claims as authenticated evidence.
import {selectTargets,proofCheck,validateStatus,bundle,product,digest} from './targets.mjs';
const maxAge=60_000, period=1_800_000;
const check=(x,msg)=>{if(!x)throw Error(msg)};
const jws=x=>typeof x==='string'&&x.length<=65536&&/^[\w-]+\.[\w-]+\.[\w-]+$/.test(x);
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
function ordered(s){return {...s,checkedAt:undefined,receipts:[...s.receipts].sort((a,b)=>a.transaction.localeCompare(b.transaction)),notices:[...s.notices].sort((a,b)=>a.notification.localeCompare(b.notification))};}
// These are dependencies of an internal trusted worker only, not a public route.
// A real connection and independently verifying SDK must be supplied, and an
// atomic service-side recheck is still required before any actual write.
export async function prepareCurrentOrdinaryReconciliation({readSnapshot,apple,verifier,clock=Date.now}){
 const before=await readSnapshot(), started=clock(), scope=selectTargets(before,started);
 const successors=scope.targets.filter(t=>t.kind==='successor');
 check(successors.length>0,'no_successor');
 const anchor=[...before.receipts].sort((a,b)=>b.purchase-a.purchase)[0];
 check(anchor.expiry<=started&&!anchor.invalidated,'not_missing_current');
 const current=successors.at(-1);
 check(current.purchase<=started&&current.expiry>started,'no_current_slot');
 check(successors.every((t,i)=>t.purchase===anchor.expiry+i*period),'noncontiguous');
 const verified=[];
 for(const t of successors){
   const r=await apple.getTransactionInfo(t.transaction), proof=r?.signedTransactionInfo;
   check(jws(proof),'transaction_jws');
   const tx=await verifier.verifyAndDecodeTransaction(proof);
   proofCheck(tx,t,scope,clock());
   check(tx.signedDate>=started-maxAge,'stale_api_proof');
   verified.push({transaction:t.transaction,notification:t.notification,purchase:t.purchase,expiry:t.expiry,signed:tx.signedDate,digest:digest(proof)});
 }
 const r=await apple.getAllSubscriptionStatuses(scope.original);
 const found=(r?.data??[]).flatMap(g=>g.lastTransactions??[]).filter(x=>x.originalTransactionId===scope.original);
 check(found.length===1,'ambiguous_status');
 const entry=found[0];check(jws(entry.signedTransactionInfo)&&jws(entry.signedRenewalInfo),'status_jws');
 const tx=await verifier.verifyAndDecodeTransaction(entry.signedTransactionInfo),renew=await verifier.verifyAndDecodeRenewalInfo(entry.signedRenewalInfo);
 const now=clock(), status=validateStatus(tx,renew,entry,scope,now);
 proofCheck(tx,current,scope,now);
 check(status.appleStatus===1&&!status.revoked&&status.graceDeadline===null&&status.billingRetry!==true,'not_ordinary_active');
 check(tx.signedDate>=started-maxAge&&renew.signedDate>=started-maxAge&&current.purchase<=now&&current.expiry>now&&now-started<=maxAge,'stale_or_elapsed');
 const after=await readSnapshot(), end=clock();
 const afterScope=selectTargets(after,end);
 check(same(ordered(before),ordered(after))&&same(scope.targets,afterScope.targets),'changed_snapshot');
 check(end>=now&&end-started<=maxAge&&current.expiry>end,'elapsed_after_read');
 // Expired periods are never inserted by this path. The chain evidence must
 // be retained separately if approved; the write candidate is current ONLY.
 return {scope:'isolated_staging_sandbox',expected:after,checkedAt:after.checkedAt,anchor:{transaction:anchor.transaction,purchase:anchor.purchase,expiry:anchor.expiry},
   chain:verified, current:{environment:'Sandbox',bundleId:bundle,account:scope.account,product,original:scope.original,transaction:current.transaction,
      purchased:new Date(current.purchase).toISOString(),expires:new Date(current.expiry).toISOString(),signed:new Date(tx.signedDate).toISOString(),invalidated:false},
   statusTransactionDigest:digest(entry.signedTransactionInfo),statusRenewalDigest:digest(entry.signedRenewalInfo),
   statusSigned:renew.signedDate};
}
