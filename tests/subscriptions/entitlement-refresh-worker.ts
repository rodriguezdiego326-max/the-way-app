/** OFFLINE CANDIDATE. No scheduler, deployment, or production API calls in tests. */
import { reconcileBoundPurchaser, type Observation, type GraceDependencies } from './reconciliation-worker';
import type { createAppleServerAdapter } from './apple-server-adapter';
type AppleAdapter=Pick<ReturnType<typeof createAppleServerAdapter>,'environment'|'appAppleId'|'getAllSubscriptionStatuses'|'verifyAndDecodeTransaction'>;
export type RefreshJob={originalTransactionId:string;accountId:string;leaseToken:string;attempts:number};
export type RefreshQueue={
 claim:()=>Promise<RefreshJob|null>;
 commit:(job:RefreshJob,observation:Observation)=>Promise<'committed'|'retry'>;
 fail:(job:RefreshJob,review:boolean,retrySeconds:number)=>Promise<boolean>;
};
const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(x);
const valid=(j:RefreshJob)=>!!j&&typeof j.originalTransactionId==='string'&&/^[0-9]{1,30}$/.test(j.originalTransactionId)&&uuid(j.accountId)&&uuid(j.leaseToken)&&Number.isSafeInteger(j.attempts)&&j.attempts>=1&&j.attempts<=8;
type Result={status:'drained'|'batch_limit'|'retry'|'review'|'queue_unavailable'|'invalid_configuration';claimed:number;committed:number};
export async function runRefreshBatch(apple:AppleAdapter,queue:RefreshQueue,{limit=10,now=Date.now,grace}:{limit?:number;now?:()=>number;grace?:GraceDependencies}={}):Promise<Result>{
 let claimed=0,committed=0;
 const result=(status:Result['status']):Result=>({status,claimed,committed});
 if(apple.environment!=='Production'||apple.appAppleId!==6803636196||!Number.isSafeInteger(limit)||limit<1||limit>10)return result('invalid_configuration');
 // A single bounded sequential batch; stop on failures to limit pressure during outages.
 for(let i=0;i<limit;i++){
  let job:RefreshJob|null;
  try{job=await queue.claim();}catch{return result('queue_unavailable');}
  if(job===null)return result('drained');
  if(!valid(job))return result('queue_unavailable');
  claimed++;
  const verdict=await reconcileBoundPurchaser(job.originalTransactionId,job.accountId,{
   appAppleId:apple.appAppleId,now,grace,
   getAllSubscriptionStatuses:original=>apple.getAllSubscriptionStatuses(original),
   verifyTransaction:jws=>apple.verifyAndDecodeTransaction(jws),
   commit:observation=>queue.commit(job!,observation)
  });
  if(verdict==='committed'){committed++;continue;}
  // Any uncertain commit is retried through the lease fence; no success is guessed.
  try{
   if(!await queue.fail(job,verdict==='review',verdict==='retry'?300:0))return result('queue_unavailable');
  }catch{return result('queue_unavailable');}
  return result(verdict);
 }
 return result('batch_limit');
}
