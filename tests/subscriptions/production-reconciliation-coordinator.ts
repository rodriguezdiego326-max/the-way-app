/** Production job coordinator. Only a trusted server invokes this module. */
import {reconcileProductionLease,type Lease,type Observation,type GraceDependencies} from './reconciliation-worker';
import type {createAppleServerAdapter} from './apple-server-adapter';
import {runRefreshBatch,type RefreshQueue} from './entitlement-refresh-worker';
type Apple=ReturnType<typeof createAppleServerAdapter>;
type NotificationQueue={
 claim:()=>Promise<Lease|null>;
 owner:(original:string)=>Promise<string|null>;
 commit:(lease:Lease,observation:Observation)=>Promise<'committed'|'retry'>;
 fail:(lease:Lease,reason:'retry'|'review'|'unbound')=>Promise<boolean>;
};
export async function runProductionReconciliation(deps:{enabled:()=>Promise<boolean>;apple:()=>Apple;notifications:NotificationQueue;refresh:RefreshQueue;enqueue:()=>Promise<number>;grace?:GraceDependencies;now?:()=>number}){
 const counts={notificationCommitted:0,refreshCommitted:0};
 try{
  if(!await deps.enabled())return {status:'disabled',...counts};
  const apple=deps.apple();
  if(apple.environment!=='Production'||apple.appAppleId!==6803636196)return {status:'invalid_configuration',...counts};
  // Bounded processing, stop on uncertain writes or Apple outage. Review and
  // unbound events are quarantined; they cannot claim a user's subscription.
  let notificationsDrained=false;
  for(let i=0;i<5;i++){
   const job=await deps.notifications.claim();
   if(job===null){notificationsDrained=true;break;}
   const result=await reconcileProductionLease(job,{
    appAppleId:apple.appAppleId,now:deps.now??Date.now,lookupOwner:o=>deps.notifications.owner(o),
    getAllSubscriptionStatuses:o=>apple.getAllSubscriptionStatuses(o),verifyTransaction:j=>apple.verifyAndDecodeTransaction(j),
    grace:deps.grace,commitAndComplete:(l,o)=>deps.notifications.commit(l,o)
   });
   if(result==='committed'){counts.notificationCommitted++;continue;}
   if(!await deps.notifications.fail(job,result))return {status:'queue_unavailable',...counts};
   if(result==='retry')return {status:'retry',...counts};
  }
  const enqueued=await deps.enqueue();
  if(!Number.isSafeInteger(enqueued)||enqueued<0||enqueued>100)return {status:'queue_unavailable',...counts};
  const result=await runRefreshBatch(apple,deps.refresh,{limit:5,now:deps.now,grace:deps.grace});
  counts.refreshCommitted=result.committed;
  // A sixth claim would lease work we cannot process. Only report drained
  // after seeing both queues empty. Preserve all refresh failures.
  const status=result.status==='drained'&&!notificationsDrained?'batch_limit':result.status;
  return {status,...counts};
 }catch{return {status:'unavailable',...counts}}
}
