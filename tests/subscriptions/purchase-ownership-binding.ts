/** OFFLINE candidate. No HTTP endpoint or live billing activation.
 * accountId MUST be derived from a server-validated authenticated session,
 * never from the request body. Both signatures are verified by a trusted
 * production Apple adapter; current status is retrieved directly from Apple.
 */
import {evaluatePurchaserSnapshot} from './entitlement-policy';
import {reconcileBoundPurchaser,type Observation} from './reconciliation-worker';
import type {createAppleServerAdapter} from './apple-server-adapter';
type Adapter=Pick<ReturnType<typeof createAppleServerAdapter>,'environment'|'appAppleId'|'getAllSubscriptionStatuses'|'verifyAndDecodeTransaction'>;
type Outcome='bound'|'already_bound'|'ownership_conflict'|'rejected'|'retry'|'disabled';
type Writer=(o:Observation)=>Promise<'stored'|'already_stored'|'ownership_conflict'|'rejected'|'stale'|'snapshot_conflict'>;
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const id=(v:unknown):v is string=>typeof v==='string'&&/^[0-9]{1,30}$/.test(v);
export async function bindVerifiedPurchase(accountId:string,signedPurchase:unknown,apple:Adapter,write:Writer,{enabled=false,now=Date.now}:{enabled?:boolean;now?:()=>number}={}):Promise<Outcome>{
 if(enabled!==true)return 'disabled';
 if(!uuid(accountId)||apple.environment!=='Production'||apple.appAppleId!==6803636196||
 typeof signedPurchase!=='string'||signedPurchase.length>65536||!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(signedPurchase))return 'rejected';
 try{
  const proof=await apple.verifyAndDecodeTransaction(signedPurchase);
  const original=proof?.originalTransactionId;
  if(!id(original)||proof.multiSeatInfo!=null)return 'rejected';
  const observed=now();
  const verdict=evaluatePurchaserSnapshot(proof,{accountId,boundOriginalTransactionId:original,appleStatus:1,observedAtMs:observed,nowMs:observed,maximumSnapshotAgeMs:120000});
  // An older valid, expired or superseded signed receipt may identify a
  // lineage during restoration, but never independently grants access.
  if(!verdict.eligible&&!['expired','superseded'].includes(verdict.reason))return 'rejected';
  let outcome:Outcome='retry';
  const result=await reconcileBoundPurchaser(original,accountId,{
   appAppleId:apple.appAppleId,now,getAllSubscriptionStatuses:o=>apple.getAllSubscriptionStatuses(o),
   verifyTransaction:jws=>apple.verifyAndDecodeTransaction(jws),
   commit:async o=>{
    if(!o.eligible||o.appleStatus!==1||o.grace||o.expiresAtMs<=now()){outcome='rejected';return 'retry';}
    const r=await write(o);
    outcome=r==='stored'?'bound':r==='already_stored'?'already_bound':r==='ownership_conflict'?'ownership_conflict':r==='rejected'?'rejected':'retry';
    return r==='stored'||r==='already_stored'?'committed':'retry';
   }
  });
  return result==='review'?'rejected':outcome;
 }catch{return 'retry';}
}
