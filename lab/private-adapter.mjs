// Private, disposable qualification only. No live transport, credentials, network or endpoint.
// The injected verifier is the trust boundary; its authentic implementation must be qualified separately.
const PRODUCT='com.rfgforge.solapath.family.monthly', BUNDLE='com.rfgforge.solapath', HALF=1800000;
const obj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const integer=Number.isSafeInteger;
const ms=x=>typeof x==='string'?Date.parse(x):NaN;
const id=x=>typeof x==='string'&&/^[1-9][0-9]{0,29}$/.test(x);
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x);
const token=x=>typeof x==='string'&&x.length<=20000&&/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(x);
const canonical=x=>Array.isArray(x)?'['+x.map(canonical).join(',')+']':obj(x)?'{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+canonical(x[k])).join(',')+'}':JSON.stringify(x);
const same=(a,b)=>canonical(a)===canonical(b);
const omit=(x,keys)=>Object.fromEntries(Object.entries(x).filter(([k])=>!keys.includes(k)));
const sorted=(a,k)=>[...a].sort((x,y)=>k(x)<k(y)?-1:k(x)>k(y)?1:0);
const scope=(x,old,nw)=>x===old||x===nw;
const paid=n=>['DID_RENEW','SUBSCRIBED'].includes(n.notification_type);
const paired=(r,n)=>r.transaction_id===n.transaction_id&&r.original_id===n.original_transaction_id;
class Refusal extends Error {}
const need=(ok,code)=>{if(!ok)throw new Refusal(code)};
const blocked=code=>({status:'HOLD',code,distribution_allowed:false});
const uncertain=()=>({status:'DISPOSABLE_SUBMISSION_UNVERIFIED',distribution_allowed:false});
function validate(s,policy,t) {
 need(obj(s)&&same(s.policy,policy)&&s.fixtureCount===1&&s.account===policy.account_id&&uuid(s.account)&&
 s.user?.id===s.account&&s.user?.marker==='staging-family-expiry-v1'&&s.user?.deleted_at===null&&
 s.sessionValid===true&&uuid(s.session?.id)&&s.session.user_id===s.account&&
 (s.session.not_after===null||ms(s.session.not_after)>t)&&s.release===false&&
 [s.binding,s.enforcement,s.grace].every(x=>x?.enabled===false)&&
 Array.isArray(s.windows)&&!s.windows.length&&Array.isArray(s.graceEvidence)&&!s.graceEvidence.length&&
 integer(s.checkedAt)&&s.checkedAt<=t&&t-s.checkedAt<=60000,'SCOPE_OR_CONTROLS');
 const old=policy.old_original,nw=policy.new_original;
 need(id(old)&&id(nw)&&old!==nw&&id(policy.old_terminal_tx)&&Array.isArray(s.receipts)&&
 s.receipts.length>=28&&s.receipts.length<=1000&&Array.isArray(s.notices)&&s.notices.length>=8&&s.notices.length<=1000&&
 Array.isArray(s.retryEvidence)&&s.retryEvidence.length<=1000,'SCOPE_OR_CONTROLS');
 const r=s.receipts,n=s.notices;
 need(r.every(x=>x.account_id===s.account&&x.product_id===PRODUCT&&scope(x.original_id,old,nw)&&id(x.transaction_id)&&
 typeof x.invalidated==='boolean'&&ms(x.purchased_at)<ms(x.expires_at)&&ms(x.purchased_at)<=t&&
 ms(x.signed_at)>=ms(x.purchased_at)&&ms(x.signed_at)<=t&&Number.isFinite(ms(x.recorded_at)))&&
 n.every(x=>x.environment==='Sandbox'&&uuid(x.notification_id)&&scope(x.original_transaction_id,old,nw)&&
 id(x.transaction_id)&&ms(x.signed_at)<=ms(x.received_at)&&ms(x.received_at)<=t)&&
 new Set(r.map(x=>x.transaction_id)).size===r.length&&new Set(n.map(x=>x.notification_id)).size===n.length,'FOREIGN_OR_ALIEN');
 const oldR=r.filter(x=>x.original_id===old),oldN=n.filter(x=>x.original_transaction_id===old);
 const frozen={receipts:sorted(oldR,x=>x.transaction_id),notices:sorted(oldN,x=>x.environment+x.notification_id).map(x=>omit(x,['state','available_at','attempts','lease_token','lease_until'])),
 retryEvidence:sorted(s.retryEvidence.filter(e=>oldN.some(x=>x.environment===e.environment&&x.notification_id===e.notification_id)),x=>x.environment+x.notification_id)};
 need(same(frozen,policy.frozen)&&oldR.length===27&&oldN.filter(x=>paid(x)&&!r.some(y=>paired(y,x))).length===6&&
 oldN.filter(x=>x.notification_type==='EXPIRED').length===1&&oldN.some(x=>x.notification_type==='EXPIRED'&&x.transaction_id===policy.old_terminal_tx),'FROZEN_HISTORY_CHANGED');
 const ordered=[...r].sort((a,b)=>ms(a.purchased_at)-ms(b.purchased_at));
 need(ordered.every((x,i)=>(x.invalidated||ms(x.expires_at)<=t)&&(!i||ms(ordered[i-1].expires_at)<=ms(x.purchased_at))),'ACTIVE_OR_OVERLAP');
 const nr=ordered.filter(x=>x.original_id===nw),nn=n.filter(x=>x.original_transaction_id===nw),anchor=nr.at(-1);
 need(anchor&&!anchor.invalidated&&ms(anchor.expires_at)-ms(anchor.purchased_at)===HALF&&
 oldR.every(x=>ms(x.expires_at)<=ms(nr[0].purchased_at))&&oldN.every(x=>ms(x.signed_at)<ms(nr[0].purchased_at))&&
 nn.filter(x=>paid(x)&&paired(anchor,x)).length===1,'ANCHOR_OR_OLD_BOUNDARY');
 const adverse=['REFUND','REFUND_REVERSED','REVOKE','EXPIRED','DID_FAIL_TO_RENEW','GRACE_PERIOD_EXPIRED','SUBSCRIBED'];
 need(!nn.some(x=>adverse.includes(x.notification_type)&&(paired(anchor,x)||ms(x.signed_at)>=ms(anchor.purchased_at))),'ADVERSE_EVENT');
 const chain=nn.filter(x=>paid(x)&&!r.some(y=>paired(y,x))).sort((a,b)=>ms(a.signed_at)-ms(b.signed_at));
 need(chain.length>=1&&chain.length<=12&&chain.every((x,i)=>{
 const slot=ms(anchor.expires_at)+i*HALF;
 return x.notification_type==='DID_RENEW'&&x.kind==='reconcile'&&ms(x.signed_at)>=slot-90000&&ms(x.signed_at)<=slot&&
 n.filter(y=>y.transaction_id===x.transaction_id).length===1&&!s.retryEvidence.some(e=>e.environment===x.environment&&e.notification_id===x.notification_id);
 })&&ms(anchor.expires_at)+(chain.length-1)*HALF<=t&&ms(anchor.expires_at)+chain.length*HALF>t,'CHAIN_CONFLICT');
 return {old,nw,oldR,nr,anchor,chain};
}
export async function runPrivateReview({mode,readSnapshot,apple,verifier,submitDisposableProposal,clock=Date.now,pinnedPolicy}) {
 let submitted=false;
 try {
 need(mode==='DISPOSABLE_TEST'&&obj(pinnedPolicy)&&typeof readSnapshot==='function'&&typeof submitDisposableProposal==='function','LOCAL_ONLY');
 const policy=structuredClone(pinnedPolicy),started=clock();let last=started;
 need(integer(started),'CLOCK');
 const tick=()=>{const t=clock();need(integer(t)&&t>=last&&t-started<=60000,'FRESHNESS');last=t;return t};
 const initial=structuredClone(await readSnapshot());const model=validate(initial,policy,tick());
 need(initial.checkedAt>=started,'FRESHNESS');
 const acct=initial.account,reads={};
 const sig=async(raw,method)=>{need(token(raw),'SIGNED_PROOF');const v=await verifier[method](raw);tick();need(obj(v),'SIGNED_PROOF');return v};
 const verifyTx=async(raw,original,tx)=>{
  const v=await sig(raw,'verifyAndDecodeTransaction'),t=tick();
  need(id(v.transactionId)&&(!tx||v.transactionId===tx)&&v.originalTransactionId===original&&v.appAccountToken===acct&&
  v.environment==='Sandbox'&&v.bundleId===BUNDLE&&v.productId===PRODUCT&&v.type==='Auto-Renewable Subscription'&&
  v.inAppOwnershipType==='PURCHASED'&&v.transactionReason==='RENEWAL'&&v.revocationDate==null&&v.revocationReason==null&&v.multiSeatInfo==null&&
  (v.isUpgraded===false||v.isUpgraded==null)&&integer(v.purchaseDate)&&integer(v.expiresDate)&&integer(v.signedDate)&&
  v.expiresDate-v.purchaseDate===HALF&&v.purchaseDate<=t&&v.signedDate>=Math.max(v.purchaseDate,t-60000)&&v.signedDate<=t,'TRANSACTION_PROOF');
  return {transaction:v.transactionId,original,account:acct,environment:'Sandbox',bundle:BUNDLE,product:PRODUCT,
  reason:'RENEWAL',ownership:'PURCHASED',verified:true,revoked:false,upgraded:false,purchase:v.purchaseDate,expiry:v.expiresDate,signed:v.signedDate};
 };
 const status=async(original,code,tx)=>{
  const response=await apple.getAllSubscriptionStatuses(original);tick();
  need(response?.environment==='Sandbox'&&response.bundleId===BUNDLE&&Array.isArray(response.data)&&response.data.length<=12,'STATUS_SCOPE');
  need(response.data.every(g=>Array.isArray(g.lastTransactions)&&g.lastTransactions.length<=12),'STATUS_SCOPE');
  const entries=response.data.flatMap(g=>g.lastTransactions);
  need(entries.length>0&&entries.every(e=>scope(e.originalTransactionId,model.old,model.nw))&&new Set(entries.map(e=>e.originalTransactionId)).size===entries.length,'STATUS_SCOPE');
  const e=entries.find(e=>e.originalTransactionId===original);need(e?.status===code,'STATUS_CODE');
  const transaction=await verifyTx(e.signedTransactionInfo,original,tx);
  const v=await sig(e.signedRenewalInfo,'verifyAndDecodeRenewalInfo'),t=tick();
  need(v.originalTransactionId===original&&v.environment==='Sandbox'&&v.productId===PRODUCT&&
  v.isInBillingRetryPeriod===false&&v.gracePeriodExpiresDate==null&&integer(v.signedDate)&&v.signedDate>=t-60000&&v.signedDate<=t,'RENEWAL_PROOF');
  return {code,transaction,renewal:{original,environment:'Sandbox',product:PRODUCT,verified:true,retry:false,graceDeadline:null,signed:v.signedDate}};
 };
 const transaction=async(tx,original)=>{const resp=await apple.getTransactionInfo(tx);tick();return verifyTx(resp?.signedTransactionInfo,original,tx)};
 const oldStatus=await status(model.old,2,policy.old_terminal_tx);reads.oldStatus=tick();
 need(oldStatus.transaction.expiry<=ms(model.nr[0].purchased_at)&&oldStatus.transaction.expiry>=Math.max(...model.oldR.map(r=>ms(r.expires_at))),'TERMINAL_BOUNDARY');
 const anchor=await transaction(model.anchor.transaction_id,model.nw);reads.anchor=tick();
 need(anchor.purchase===ms(model.anchor.purchased_at)&&anchor.expiry===ms(model.anchor.expires_at),'ANCHOR_PROOF');
 const chain=[];
 for(const [i,n] of model.chain.entries()){
  const proof=await transaction(n.transaction_id,model.nw);
  need(proof.purchase===anchor.expiry+i*HALF&&proof.expiry===anchor.expiry+(i+1)*HALF,'CHAIN_PROOF');
  chain.push({...proof,notification:n.notification_id});
 }
 reads.chainComplete=tick();
 const current=chain.at(-1),newStatus=await status(model.nw,1,current.transaction);reads.newStatus=tick();
 need(newStatus.transaction.purchase===current.purchase&&newStatus.transaction.expiry===current.expiry,'CURRENT_PROOF');
 const snapshot=structuredClone(await readSnapshot()),t=tick();validate(snapshot,policy,t);
 need(snapshot.checkedAt>=reads.newStatus&&same(omit(initial,['checkedAt']),omit(snapshot,['checkedAt'])),'SNAPSHOT_CHANGED');
 need(current.expiry>t&&[oldStatus.transaction,anchor,...chain,newStatus.transaction,oldStatus.renewal,newStatus.renewal].every(p=>p.signed>=t-60000),'FRESHNESS');
 submitted=true;
 const r=await submitDisposableProposal({snapshot,started,reads,anchor,chain,oldStatus,newStatus});
 if(!same(r,{status:'review_current_only',inserted:1,historical_inserted:0,distribution_allowed:false}))return uncertain();
 return {status:'DISPOSABLE_APPLIED',inserted:1,historical_inserted:0,distribution_allowed:false};
 }catch(e){return submitted?uncertain():blocked(e instanceof Refusal?e.message:'PRIVATE_DEPENDENCY_FAILURE')}
}
