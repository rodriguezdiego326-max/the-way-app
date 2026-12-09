import {createHash,timingSafeEqual} from 'node:crypto';
import {runProductionReconciliation} from './production-reconciliation-coordinator.ts';
import type {Observation} from './reconciliation-worker.ts';
import type {GraceConfig} from './billing-grace-policy.ts';
import {apple,enabled,rpc,iso} from './runtime.ts';
const json=(v:unknown,status=200)=>new Response(JSON.stringify(v),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
const digest=(v:string)=>createHash('sha256').update(v).digest();
const row=(v:unknown)=>{
 if(!Array.isArray(v)||v.length>1)throw Error('unexpected_claim_result');
 return v.length===0?null:v[0];
};
const args=(o:Observation)=>({p_original:o.originalTransactionId,p_account:o.accountId,p_transaction:o.transactionId,p_observed:iso(o.observedAtMs),p_signed:iso(o.signedAtMs),p_product:o.productId,p_status:o.appleStatus,p_expires:iso(o.expiresAtMs),p_eligible:o.eligible,p_renewal_signed:o.grace?iso(o.grace.renewalSignedAtMs):null,p_grace_expires:o.grace?iso(o.grace.graceExpiresAtMs):null,p_paid:o.grace?.paidRenewal??null});
const commit=async(name:string,params:Record<string,unknown>)=>await rpc(name,params)==='committed'?'committed' as const:'retry' as const;
Deno.serve(async(req)=>{
 if(req.method!=='POST')return json({status:'method_not_allowed'},405);
 const secret=Deno.env.get('SOLAPATH_BILLING_WORKER_SECRET'),provided=req.headers.get('x-billing-worker-secret')??'';
 if(!secret||secret.length<32||provided.length>512||!timingSafeEqual(digest(secret),digest(provided)))return json({status:'unauthorized'},401);
 try{
  if(!await enabled())return json({status:'disabled'},503);
  const a=apple(),config=await rpc('billing_grace_config') as GraceConfig;
  if(!config||typeof config.enabled!=='boolean'||![3,16,28].includes(config.days)||!['paid_only','all'].includes(config.renewals))throw Error('invalid_grace_config');
  const result=await runProductionReconciliation({
   enabled,apple:()=>a,grace:{config,verifyRenewal:j=>a.verifyAndDecodeRenewalInfo(j)},
   notifications:{
    claim:async()=>{const j=row(await rpc('billing_claim_notification'));return j?{environment:'Production',notificationId:j.notification_id,originalTransactionId:j.original_transaction_id,leaseToken:j.lease_token}:null},
    owner:async o=>await rpc('billing_lookup_bound_owner',{p_original:o}),
    commit:(l,o)=>commit('billing_commit_notification',{p_id:l.notificationId,p_lease:l.leaseToken,...args(o)}),
    fail:async(l,reason)=>await rpc('billing_fail_notification',{p_id:l.notificationId,p_lease:l.leaseToken,p_reason:reason})===true
   },
   refresh:{
    claim:async()=>{const j=row(await rpc('billing_claim_refresh'));return j?{originalTransactionId:j.original_transaction_id,accountId:j.account_id,leaseToken:j.lease_token,attempts:j.attempts}:null},
    commit:(j,o)=>commit('billing_commit_refresh',{p_lease:j.leaseToken,...args(o)}),
    fail:async(j,review,seconds)=>await rpc('billing_fail_refresh',{p_original:j.originalTransactionId,p_lease:j.leaseToken,p_review:review,p_retry_seconds:seconds})===true
   },
   enqueue:async()=>await rpc('billing_enqueue_refresh')
  });
  return json(result,['drained','batch_limit'].includes(result.status)?200:503);
 }catch{return json({status:'unavailable'},503)}
});
