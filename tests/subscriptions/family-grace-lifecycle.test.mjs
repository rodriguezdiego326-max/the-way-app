import {test,beforeEach,after} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import {PGlite} from '@electric-sql/pglite';

// Local release adapter, real coordinator, policies, queue RPCs and seat SQL.
// Synthetic Apple verifier and clock inputs. No credentials, network or app build.
const db=new PGlite();
const source=p=>readFileSync(new URL(p,import.meta.url),'utf8');
const exec=sql=>db.exec(sql);
const one=async(sql,args=[])=>(await db.query(sql,args)).rows[0];
const iso=t=>new Date(t).toISOString();
const id=n=>'51336626-0763-42ad-823b-'+String(n).padStart(12,'0');
const owner=id(1),adult=id(2),house=id(3),original='100',product='com.rfgforge.solapath.family.monthly';
const day=86400000;
let now,deadline,entry,tx,renewal,handler,serial,workerError;
await exec(`create role anon;create role authenticated;create role service_role;
create schema auth;
create table auth.users(id uuid primary key, deleted_at timestamptz,banned_until timestamptz);
create table public.profiles(id uuid primary key);
create table public.family_account_memberships(id uuid primary key,family_profile_id uuid,profile_id uuid,role text);`);
for(const name of ['entitlement-storage','notification-inbox','reconciliation-commit',
 'entitlement-refresh-planning','entitlement-refresh-queue','billing-grace-ledger',
 'purchase-ownership-binding','authenticated-subscription-api','release-host/family-memberships',
 'release-host/notification-worker-controls','release-host/production-worker-rpc','release-host/usage-family-api']){
 await exec(source(name+'.sql'));
}
after(()=>db.close());
const service=async(sql,args=[])=>{
 await exec('set role service_role');
 try{return (await db.query(sql,args)).rows}finally{await exec('reset role')}
};
async function rpc(name,params={}){
 assert.match(name,/^billing_[a-z_]+$/);
 const keys=Object.keys(params);
 keys.forEach(k=>assert.match(k,/^p_[a-z_]+$/));
 const call='public.'+name+'('+keys.map((key,i)=>key+' => $'+(i+1)).join(',')+')';
 const args=Object.values(params);
 if(name.startsWith('billing_claim_'))return service('select * from '+call,args);
 return (await service('select '+call+' as value',args))[0].value;
}
const apple={environment:'Production',appAppleId:6803636196,
 async getAllSubscriptionStatuses(key){
  assert.equal(key,original);
  return {appAppleId:this.appAppleId,bundleId:'com.rfgforge.solapath',environment:'Production',data:[{lastTransactions:[entry]}]};
 },
 async verifyAndDecodeTransaction(input){assert.equal(input,'signed.tx.fixture');return tx},
 async verifyAndDecodeRenewalInfo(input){assert.equal(input,'signed.renewal.fixture');return renewal}
};
const runtime={iso,apple:()=>apple,enabled:()=>rpc('billing_release_enabled'),
 rpc:async(...args)=>{try{return await rpc(...args)}catch(e){workerError=e;throw e}}};
const dir=fileURLToPath(new URL('.',import.meta.url));
const bundle=await build({entryPoints:[dir+'release-host/worker.ts'],bundle:true,write:false,
 format:'cjs',platform:'node',plugins:[{name:'offline',setup(b){
  b.onResolve({filter:/^\.\/runtime\.ts$/},()=>({path:'runtime',namespace:'fixture'}));
  b.onLoad({filter:/.*/,namespace:'fixture'},()=>({contents:'export const {rpc,enabled,apple,iso}=mockRuntime;'}));
  b.onResolve({filter:/^\.\/(production-reconciliation-coordinator|entitlement-refresh-worker)\.ts$/},
   ({path})=>({path:dir+path.slice(2)}));
 }}]});
const secret='offline-fixture-'.repeat(3);
const Deno={env:{get:key=>key==='SOLAPATH_BILLING_WORKER_SECRET'?secret:undefined},serve:fn=>{handler=fn}};
new Function('require','Deno','mockRuntime',bundle.outputFiles[0].text)(createRequire(import.meta.url),Deno,runtime);
async function run(){
 const res=await handler(new Request('https://offline.invalid',{method:'POST',headers:{'x-billing-worker-secret':secret}}));
 if(workerError)throw workerError;
 return {http:res.status,...await res.json()};
}
async function notice(type='DID_FAIL_TO_RENEW',signed=now-100){
 const n=++serial;
 const args={p_id:id(n),p_hash:n.toString(16).padStart(64,'0'),p_signed:iso(signed),
  p_type:type,p_kind:'reconcile',p_original:original,p_transaction:tx.transactionId};
 assert.equal(await rpc('billing_record_notification',args),'stored');
 return args;
}
const state=async()=>(await service(`select public.billing_resolve_purchaser($1) as plan,
 billing_candidate.resolve_shared_family($2) as shared,billing_candidate.purchaser_refresh_state($3) as diagnostic`,
 [owner,adult,original]))[0];
const ask=async()=>rpc('billing_reserve_ask',{p_account:adult,p_owner:false,p_complimentary:false,p_advanced:true});
const evidence=async()=>(await one('select count(*)::int n from billing_candidate.grace_evidence')).n;
beforeEach(async()=>{
 await exec(`truncate billing_candidate.lineages,billing_candidate.notification_inbox,public.profiles,
 public.family_account_memberships,auth.users cascade;
 update billing_candidate.purchase_binding_config set enabled=true;
 update billing_candidate.grace_config set enabled=true,paid_only=true,days=3;
 insert into auth.users(id) values('${owner}'),('${adult}');
 insert into public.profiles values('${owner}'),('${adult}');
 insert into public.family_account_memberships values('${id(4)}','${house}','${owner}','OWNER'),('${id(5)}','${house}','${adult}','ADULT');
 insert into billing_candidate.family_adult_eligibility(membership_id,account_id,expires_at)
 select id,profile_id,now()+interval '1 day' from public.family_account_memberships;`);
 now=Date.now();deadline=now+day;serial=10;workerError=null;
 entry={originalTransactionId:original,status:4,signedTransactionInfo:'signed.tx.fixture',signedRenewalInfo:'signed.renewal.fixture'};
 tx={environment:'Production',bundleId:'com.rfgforge.solapath',appAccountToken:owner,productId:product,
  type:'Auto-Renewable Subscription',inAppOwnershipType:'PURCHASED',price:9990,transactionId:'101',
  originalTransactionId:original,purchaseDate:now-30*day,expiresDate:now-60000,signedDate:now-500};
 renewal={environment:'Production',productId:product,originalTransactionId:original,appAccountToken:owner,
  signedDate:now-500,isInBillingRetryPeriod:true,renewalDate:tx.expiresDate,gracePeriodExpiresDate:deadline};
 assert.equal(await rpc('billing_bind_purchase',{p_original:original,p_account:owner,p_transaction:'101',
  p_observed:iso(now-90000),p_signed:iso(now-91000),p_product:product,p_expires:iso(now+day)}),'stored');
 const seat=(await service('select billing_candidate.invite_family_seat($1,$2,$3) s',[owner,house,adult]))[0].s;
 assert.ok(seat);
 assert.equal((await service('select billing_candidate.accept_family_seat($1,$2) ok',[adult,seat]))[0].ok,true);
 assert.equal((await state()).shared,house);
 // Advance the paid period in the local fixture without a wall clock sleep.
 await db.query('update billing_candidate.observations set expires_at=$1',[iso(tx.expiresDate)]);
});
test('a verified grace notice preserves both seats and preserves the original paid date',async()=>{
 const event=await notice();
 assert.equal((await run()).notificationCommitted,1);
 assert.deepEqual(await state(),{plan:'family',shared:house,diagnostic:'fresh'});
 assert.equal(await ask(),'allowed');
 assert.equal(await rpc('billing_record_notification',event),'already_stored');
 assert.equal((await run()).notificationCommitted,0);
 assert.equal(await evidence(),1);
 const row=await one('select expires_at,grace_expires_at from billing_candidate.observations join billing_candidate.grace_evidence using(original_transaction_id,observed_at)');
 assert.equal(+row.expires_at,tx.expiresDate);assert.equal(+row.grace_expires_at,deadline);
});
for(const queue of ['notification','refresh'])test(queue+' requires explicit status 4 even with complete grace fields',async()=>{
 if(queue==='notification')await notice();
 else await exec("insert into billing_candidate.refresh_jobs(original_transaction_id,state) values('100','queued')");
 const [j]=await rpc('billing_claim_'+queue);
 const args={p_lease:j.lease_token,p_original:original,p_account:owner,p_transaction:'101',
  p_observed:iso(now),p_signed:iso(tx.signedDate),p_product:product,p_status:null,p_expires:iso(tx.expiresDate),
  p_eligible:false,p_renewal_signed:iso(renewal.signedDate),p_grace_expires:iso(deadline),p_paid:true};
 if(j.notification_id)args.p_id=j.notification_id;
 assert.equal(await rpc('billing_commit_'+queue,args),'retry');
 assert.equal(await evidence(),0);
 assert.equal(await rpc('billing_commit_'+queue,{...args,p_status:4}),'committed');
 assert.equal(await evidence(),1);
});

async function grace(){
 await notice();
 assert.deepEqual(await run(),{http:200,status:'drained',notificationCommitted:1,refreshCommitted:0});
 assert.deepEqual(await state(),{plan:'family',shared:house,diagnostic:'fresh'});
}
function successor(){
 entry.status=1;
 tx={...tx,transactionId:'102',purchaseDate:now-100,expiresDate:now+30*day,signedDate:now};
}
const denied={plan:'free',shared:null,diagnostic:'verified_denial'};
test('payment replaces the grace deadline and a refund of that payment closes both seats',async()=>{
 await grace();successor();await notice('DID_RENEW');
 assert.equal((await run()).notificationCommitted,1);
 await exec('update billing_candidate.grace_config set enabled=false');
 assert.deepEqual(await state(),{plan:'family',shared:house,diagnostic:'fresh'});
 assert.equal(await ask(),'allowed');
 tx.revocationDate=now;entry.status=5;
 await notice('REFUND');assert.equal((await run()).notificationCommitted,1);
 assert.deepEqual(await state(),denied);
 assert.equal(await ask(),'upgrade_required');
});
test('grace expiration closes both seats and a later signed payment restores the existing seat',async()=>{
 await grace();entry.status=3;await notice('GRACE_PERIOD_EXPIRED');
 assert.equal((await run()).notificationCommitted,1);
 assert.deepEqual(await state(),denied);assert.equal(await ask(),'upgrade_required');
 successor();await notice('DID_RENEW');
 assert.equal((await run()).notificationCommitted,1);
 assert.equal((await state()).shared,house);
 assert.equal((await one('select count(*)::int n from billing_candidate.family_seats')).n,1);
});
test('the signed deadline stops both seats even when no expiration notice arrives',async()=>{
 await grace();
 await exec("update billing_candidate.grace_evidence set grace_expires_at=observed_at+interval '1 microsecond'");
 assert.deepEqual(await state(),{...denied,diagnostic:'expired'});
 assert.equal(await ask(),'upgrade_required');
});
test('removing an adult during grace prevents inheritance after recovery',async()=>{
 await grace();
 await db.query('delete from public.family_account_memberships where profile_id=$1',[adult]);
 assert.equal((await state()).shared,null);
 successor();await notice('DID_RENEW');await run();
 assert.deepEqual(await state(),{plan:'family',shared:null,diagnostic:'fresh'});
 assert.equal(await ask(),'upgrade_required');
});
test('a later Personal Plus period cannot inherit an earlier Family seat',async()=>{
 await grace();successor();tx.productId='com.rfgforge.solapath.plus.annual';
 await notice('DID_RENEW');assert.equal((await run()).notificationCommitted,1);
 assert.deepEqual(await state(),{plan:'personal_plus',shared:null,diagnostic:'fresh'});
 assert.equal(await ask(),'upgrade_required');
});
test('disabling grace closes both seats immediately and disabling billing stops new work',async()=>{
 await grace();await exec('update billing_candidate.grace_config set enabled=false');
 assert.deepEqual(await state(),denied);
 await exec('update billing_candidate.purchase_binding_config set enabled=false');
 assert.equal((await run()).http,503);
 assert.equal((await state()).plan,null);
 assert.equal(await ask(),'disabled');
});
for(const [reason,change] of Object.entries({
 'ordinary retry':()=>{entry.status=3},
 'unpaid trial':()=>{tx.price=0;tx.offerDiscountType='FREE_TRIAL'},
 'missing renewal':()=>{delete entry.signedRenewalInfo},
 'foreign subscription':()=>{renewal.originalTransactionId='999'},
 'wrong account':()=>{renewal.appAccountToken=adult},
 'sandbox evidence':()=>{renewal.environment='Sandbox'},
 'unapproved grace duration':()=>{renewal.gracePeriodExpiresDate=now+4*day},
 'disabled grace':()=>exec('update billing_candidate.grace_config set enabled=false')
}))test(reason+' cannot preserve paid Family access',async()=>{
 await change();await notice();const result=await run();
 if(['ordinary retry','unpaid trial','disabled grace'].includes(reason)){
  assert.deepEqual(result,{http:200,status:'drained',notificationCommitted:1,refreshCommitted:0});
  assert.deepEqual(await state(),denied);
 }else{
  // The notification is held for review. The already expired period is
  // also due for refresh, which must independently reject the same evidence.
  assert.deepEqual(result,{http:503,status:'review',notificationCommitted:0,refreshCommitted:0});
  assert.equal((await one("select reason from billing_candidate.notification_review")).reason,'review');
  assert.equal((await one("select state from billing_candidate.refresh_jobs")).state,'review');
  assert.equal((await one("select count(*)::int n from billing_candidate.observations")).n,1);
 }
 assert.equal((await state()).plan,'free');assert.equal((await state()).shared,null);
 assert.equal(await evidence(),0);assert.equal(await ask(),'upgrade_required');
});
for(const minutes of [6,16])test('grace at '+minutes+' minutes follows snapshot freshness and refreshes both seats',async()=>{
 // Insert historical observations in this local fixture only.
 const observed=iso(now-minutes*60000);
 tx.expiresDate=now-30*60000;renewal.renewalDate=tx.expiresDate;
 await db.query('update billing_candidate.observations set observed_at=$1,signed_at=$1,expires_at=$2',[iso(now-31*60000),iso(tx.expiresDate)]);
 const saved=await one('select billing_candidate.record_grace_observation($1,$2,$3,$4,$4,$5,$6,$4,$7,true) r',
  [original,owner,'101',observed,product,iso(tx.expiresDate),iso(deadline)]);
 assert.equal(saved.r,'stored');
 assert.deepEqual(await state(),minutes===6?{plan:'family',shared:house,diagnostic:'refresh_due'}:{...denied,diagnostic:'stale_snapshot'});
 assert.deepEqual(await run(),{http:200,status:'drained',notificationCommitted:0,refreshCommitted:1});
 assert.deepEqual(await state(),{plan:'family',shared:house,diagnostic:'fresh'});
 assert.equal(await evidence(),2);
});
test('the private snapshot evaluation cannot be called by an app or worker role',async()=>{
 for(const role of ['anon','authenticated','service_role']){
  const row=await one("select has_function_privilege($1::name,'billing_candidate.snapshot_state(billing_candidate.observations)','execute') ok",[role]);
  assert.equal(row.ok,false);
 }
});

test('an Apple verification outage keeps the last decision and backs off the pending notification',async()=>{
 const prior=apple.verifyAndDecodeRenewalInfo;
 apple.verifyAndDecodeRenewalInfo=async()=>{throw Error('temporarily unavailable')};
 try{
  await notice();
  assert.deepEqual(await run(),{http:503,status:'retry',notificationCommitted:0,refreshCommitted:0});
  assert.equal(await evidence(),0);
  assert.deepEqual(await state(),{...denied,diagnostic:'expired'});
  assert.equal((await one("select state='queued' and available_at>statement_timestamp() as delayed from billing_candidate.notification_inbox")).delayed,true);
 }finally{apple.verifyAndDecodeRenewalInfo=prior}
 await exec('update billing_candidate.notification_inbox set available_at=now()');
 assert.equal((await run()).notificationCommitted,1);assert.equal(await evidence(),1);
 assert.deepEqual(await state(),{plan:'family',shared:house,diagnostic:'fresh'});
});
for(const plan of ['plus','family'])for(const cadence of ['monthly','annual']){
 test(plan+' '+cadence+' grace preserves only the current product',async()=>{
  const sku='com.rfgforge.solapath.'+plan+'.'+cadence;
  tx.productId=renewal.productId=sku;
  renewal.autoRenewProductId=plan==='family'?'com.rfgforge.solapath.plus.monthly':product;
  await db.query('update billing_candidate.observations set product_id=$1',[sku]);
  await notice();assert.equal((await run()).notificationCommitted,1);
  assert.deepEqual(await state(),{plan:plan==='family'?'family':'personal_plus',shared:plan==='family'?house:null,diagnostic:'fresh'});
  assert.equal(await ask(),plan==='family'?'allowed':'upgrade_required');
 });
}
test('valid evidence never becomes a new purchase when identity changes',async()=>{
 await grace();successor();tx.appAccountToken=adult;
 await notice('DID_RENEW');assert.equal((await run()).notificationCommitted,0);
 assert.equal((await one('select count(*)::int n from billing_candidate.lineages')).n,1);
 assert.equal(await rpc('billing_resolve_purchaser',{p_account:adult}),'free');
 assert.equal((await one("select count(*)::int n from billing_candidate.observations where transaction_id='102'")).n,0);
 assert.deepEqual(await state(),{plan:'family',shared:house,diagnostic:'fresh'});
});

// A signed grace deadline can fall between two five-minute refreshes.
// Simulate time passing inside the fixture, with no notification at the boundary.
const planned=()=>service('select * from billing_candidate.plan_purchaser_refresh(10)');
const jobs=()=>one('select count(*)::int n from billing_candidate.refresh_jobs');
async function nearBoundary(){
 const observed=iso(now-40000);
 const saved=await one('select billing_candidate.record_grace_observation($1,$2,$3,$4,$4,$5,$6,$4,$7,true) r',
  [original,owner,'101',observed,product,iso(tx.expiresDate),iso(now+60000)]);
 assert.equal(saved.r,'stored');
 assert.equal((await state()).shared,house);
 assert.deepEqual(await planned(),[]);
 assert.equal(await rpc('billing_enqueue_refresh'),0);
 // Same recent snapshot, with the verified cutoff now ten seconds behind us.
 await db.query('update billing_candidate.grace_evidence set grace_expires_at=$1',[iso(now-10000)]);
 assert.deepEqual(await state(),{...denied,diagnostic:'expired'});
 assert.equal(await ask(),'upgrade_required');
}
test('grace cutoff is the first due instant for both the planner and the worker queue',async()=>{
 await nearBoundary();
 const rows=await planned();assert.equal(rows.length,1);
 assert.equal(rows[0].refresh_reason,'billing_recovery_check');
 assert.equal(+rows[0].due_at,now-10000);
 assert.equal(await rpc('billing_enqueue_refresh'),1);
 assert.equal(await rpc('billing_enqueue_refresh'),0);
 assert.equal((await jobs()).n,1);
 assert.deepEqual(await state(),{...denied,diagnostic:'expired'});
});
test('missed recovery notification restores the existing Family seat on the first run after grace',async()=>{
 await nearBoundary();successor();
 assert.deepEqual(await run(),{http:200,status:'drained',notificationCommitted:0,refreshCommitted:1});
 assert.deepEqual(await state(),{plan:'family',shared:house,diagnostic:'fresh'});
 assert.equal(await ask(),'allowed');
 assert.equal((await one('select count(*)::int n from billing_candidate.family_seats')).n,1);
 assert.deepEqual(await planned(),[]);assert.equal((await jobs()).n,0);
 assert.equal((await run()).refreshCommitted,0);
});
test('an expired signed grace with no payment returns to retry cadence without repeated jobs',async()=>{
 await nearBoundary();entry.status=3;
 assert.equal((await run()).refreshCommitted,1);
 assert.deepEqual(await state(),denied);
 assert.equal(await ask(),'upgrade_required');
 assert.equal((await run()).refreshCommitted,0);assert.equal((await jobs()).n,0);
});
test('refund discovered by a grace cutoff check cannot retain either seat',async()=>{
 await nearBoundary();entry.status=5;tx.revocationDate=now;
 assert.equal((await run()).refreshCommitted,1);
 assert.deepEqual(await state(),denied);assert.equal(await ask(),'upgrade_required');
 assert.deepEqual(await planned(),[]);assert.equal((await jobs()).n,0);
});
test('Apple outage at grace cutoff backs off once and never extends access',async()=>{
 await nearBoundary();
 const prior=apple.getAllSubscriptionStatuses;
 apple.getAllSubscriptionStatuses=async()=>{throw Error('fixture outage')};
 try{
  assert.deepEqual(await run(),{http:503,status:'retry',notificationCommitted:0,refreshCommitted:0});
 }finally{apple.getAllSubscriptionStatuses=prior}
 const row=await one("select state,attempts,available_at>statement_timestamp() as delayed from billing_candidate.refresh_jobs");
 assert.deepEqual(row,{state:'queued',attempts:1,delayed:true});
 assert.equal(await rpc('billing_enqueue_refresh'),0);
 assert.equal((await run()).refreshCommitted,0);
 assert.deepEqual(await state(),{...denied,diagnostic:'expired'});
 await exec('update billing_candidate.refresh_jobs set available_at=now()');
 successor();assert.equal((await run()).refreshCommitted,1);assert.equal((await state()).shared,house);
});

test('disabled grace policy ignores a recent cutoff and does not accelerate checks',async()=>{
 await nearBoundary();
 await exec('update billing_candidate.grace_config set enabled=false');
 assert.deepEqual(await state(),denied);
 assert.deepEqual(await planned(),[]);
 assert.equal(await rpc('billing_enqueue_refresh'),0);
});
test('a newer status 4 denial cannot reuse old grace evidence and cause a retry loop',async()=>{
 await nearBoundary();renewal.gracePeriodExpiresDate=now-10000;
 assert.equal((await run()).refreshCommitted,1);
 assert.equal(await evidence(),1);
 assert.deepEqual(await state(),denied);
 assert.deepEqual(await planned(),[]);assert.equal((await run()).refreshCommitted,0);
 assert.equal((await jobs()).n,0);
});
test('a scheduled cutoff never bypasses a held lease or a review decision',async()=>{
 await nearBoundary();
 assert.equal(await rpc('billing_enqueue_refresh'),1);
 const [job]=await rpc('billing_claim_refresh');
 assert.ok(job.lease_token);
 assert.equal((await run()).refreshCommitted,0);
 assert.equal((await one('select lease_token from billing_candidate.refresh_jobs')).lease_token,job.lease_token);
 await exec("update billing_candidate.refresh_jobs set state='review',lease_token=null,lease_until=null");
 assert.equal((await run()).refreshCommitted,0);
 assert.deepEqual(await one('select state,attempts from billing_candidate.refresh_jobs'),{state:'review',attempts:1});
 assert.deepEqual(await state(),{...denied,diagnostic:'expired'});
});
test('deadline helpers are private even for the service role',async()=>{
 for(const name of ['coverage_deadline','refresh_due_at']){
  for(const role of ['anon','authenticated','service_role']){
   assert.equal((await one('select has_function_privilege($1::name,$2,\'EXECUTE\') ok',
    [role,'billing_candidate.'+name+'(billing_candidate.observations)'])).ok,false);
  }
 }
});

test('a full notification batch leaves the next renewal unleased and reports the limit',async()=>{
 await nearBoundary();successor();
 for(let n=0;n<6;n++)await notice('DID_RENEW');
 const first=await run();
 assert.equal((await one("select count(*)::int n from billing_candidate.notification_inbox where state='queued' and attempts=0")).n,1);
 assert.deepEqual(first,{http:200,status:'batch_limit',notificationCommitted:5,refreshCommitted:0});
 assert.deepEqual(await state(),{plan:'family',shared:house,diagnostic:'fresh'});
 assert.deepEqual(await run(),{http:200,status:'drained',notificationCommitted:1,refreshCommitted:0});
 assert.equal((await one("select count(*)::int n from billing_candidate.notification_inbox where state='completed'")).n,6);
 assert.equal((await one('select count(*)::int n from billing_candidate.family_seats')).n,1);
});

// A later fetch does not make a tied transaction signature newer. The
// notification is a wake-up signal, never the authority for a reversal.
async function refundedPeriod({paid=true,status=5}={}){
 if(paid){successor();tx.purchaseDate=now-1000;}
 entry.status=status;
 tx.signedDate=now-300;
 tx.revocationDate=now-350;
 const refund=await notice('REFUND',now-250);
 assert.equal((await run()).notificationCommitted,1);
 assert.deepEqual(await state(),denied);
 assert.equal(await ask(),'upgrade_required');
 assert.equal(await rpc('billing_record_notification',refund),'already_stored');
 delete tx.revocationDate;
 return refund;
}
for(const path of ['notification','refresh','restore'])test(path+' cannot reinstate a refund on a tied signature',async()=>{
 await refundedPeriod();
 entry.status=1;
 const before=await one('select count(*)::int n from billing_candidate.observations');
 if(path==='restore'){
  assert.equal(await rpc('billing_bind_purchase',{p_original:original,p_account:owner,p_transaction:tx.transactionId,
   p_observed:iso(Date.now()),p_signed:iso(tx.signedDate),p_product:product,p_expires:iso(tx.expiresDate)}),'stale');
 }else{
  if(path==='notification')await notice('REFUND_REVERSED');
  else await exec("insert into billing_candidate.refresh_jobs(original_transaction_id,state) values('100','queued')");
  assert.deepEqual(await run(),{http:503,status:'retry',notificationCommitted:0,refreshCommitted:0});
 }
 assert.deepEqual(await one('select count(*)::int n from billing_candidate.observations'),before);
 assert.deepEqual(await state(),denied);
 assert.equal(await ask(),'upgrade_required');
});
test('signed revocation takes precedence over an active status even on a later lookup',async()=>{
 await refundedPeriod({status:1});
 await notice('DID_RENEW');
 assert.equal((await run()).status,'retry');
 assert.deepEqual(await state(),denied);
});
test('verified reversal restores the same paid period once and a late refund notice only checks current status',async()=>{
 const refund=await refundedPeriod();
 const end=tx.expiresDate;
 entry.status=1;tx.signedDate=now;
 const reversal=await notice('REFUND_REVERSED',now);
 assert.equal((await run()).notificationCommitted,1);
 assert.equal(await rpc('billing_record_notification',reversal),'already_stored');
 assert.equal(await rpc('billing_record_notification',refund),'already_stored');
 assert.equal((await run()).notificationCommitted,0);
 await notice('REFUND',now-200);
 assert.equal((await run()).notificationCommitted,1);
 assert.deepEqual(await state(),{plan:'family',shared:house,diagnostic:'fresh'});
 assert.equal(await ask(),'allowed');
 assert.equal((await one('select count(*)::int n from billing_candidate.family_seats')).n,1);
 assert.equal(+(await one('select expires_at from billing_candidate.observations order by observed_at desc limit 1')).expires_at,end);
});
for(const tied of ['transaction','renewal','neither'])test('grace after refund needs two newer signatures, tied: '+tied,async()=>{
 await refundedPeriod({paid:false});
 entry.status=4;
 if(tied!=='transaction')tx.signedDate=now;
 renewal.signedDate=tied==='renewal'?now-300:now;
 await notice('REFUND_REVERSED');
 const result=await run();
 if(tied!=='neither'){
  assert.equal(result.status,'retry');assert.equal(await evidence(),0);
  assert.deepEqual(await state(),denied);assert.equal(await ask(),'upgrade_required');
  return;
 }
 assert.equal(result.notificationCommitted,1);
 assert.equal(await evidence(),1);
 assert.deepEqual(await state(),{plan:'family',shared:house,diagnostic:'fresh'});
 assert.equal(await ask(),'allowed');
 const saved=await one('select expires_at,grace_expires_at from billing_candidate.observations join billing_candidate.grace_evidence using(original_transaction_id,observed_at)');
 assert.equal(+saved.expires_at,tx.expiresDate);assert.equal(+saved.grace_expires_at,deadline);
});

test('late reversal of an expired subscription cannot restart an unpaid period',async()=>{
 await refundedPeriod({paid:false});
 tx.signedDate=now;entry.status=1;
 await notice('REFUND_REVERSED',now);
 assert.equal((await run()).notificationCommitted,1);
 assert.deepEqual(await state(),denied);
 assert.equal(await ask(),'upgrade_required');
 assert.deepEqual(await planned(),[]);
});
test('a retry after conflicting evidence restores only on a fresh verified lookup',async()=>{
 await refundedPeriod();entry.status=1;
 const pending=await notice('REFUND_REVERSED');
 assert.equal((await run()).status,'retry');
 assert.deepEqual(await state(),denied);
 assert.equal(await rpc('billing_record_notification',pending),'already_stored');
 assert.deepEqual(await one("select state,attempts,available_at>now() delayed from billing_candidate.notification_inbox where notification_id=$1",[pending.p_id]),
  {state:'queued',attempts:1,delayed:true});
 assert.equal((await run()).notificationCommitted,0);
 await db.query('update billing_candidate.notification_inbox set available_at=now() where notification_id=$1',[pending.p_id]);
 tx.signedDate=now;
 assert.equal((await run()).notificationCommitted,1);
 assert.deepEqual(await state(),{plan:'family',shared:house,diagnostic:'fresh'});
 assert.equal((await run()).notificationCommitted,0);
});
test('a later refund closes access again after a verified reversal',async()=>{
 await refundedPeriod();
 entry.status=1;tx.signedDate=now-150;
 await notice('REFUND_REVERSED');assert.equal((await run()).notificationCommitted,1);
 assert.equal((await state()).shared,house);
 entry.status=5;tx.signedDate=now;tx.revocationDate=now;
 await notice('REFUND',now);assert.equal((await run()).notificationCommitted,1);
 assert.deepEqual(await state(),denied);
 entry.status=1;delete tx.revocationDate;
 await notice('DID_RENEW',now-100);
 assert.equal((await run()).status,'retry');
 assert.deepEqual(await state(),denied);
 assert.equal(await ask(),'upgrade_required');
});

// Exercise the public bridges against the release schema, including a
// rejoin that reuses an ID. Old consent is scoped to one continuous membership.
const listSeats=a=>service('select * from public.billing_list_family_seats($1)',[a]);
const inviteSeat=(recipient=adult)=>rpc('billing_invite_family_seat',{p_actor:owner,p_family:house,p_recipient:recipient});
const acceptSeat=(invitation,recipient=adult)=>rpc('billing_accept_family_seat',{p_actor:recipient,p_invitation:invitation});
async function initialSeat(pending){
 await grace();
 const [{invitation_id:originalSeat}]=await listSeats(owner);
 if(!pending)return originalSeat;
 assert.equal(await rpc('billing_revoke_family_seat',{p_actor:adult,p_invitation:originalSeat}),true);
 const invitation=await inviteSeat();assert.ok(invitation);return invitation;
}
for(const actor of [owner,adult])for(const pending of [false,true]){
 test((actor===owner?'owner':'adult')+' departure during grace retires '+(pending?'pending':'accepted')+' consent',async()=>{
  const seat=await initialSeat(pending);
  const membership=actor===owner?id(4):id(5),role=actor===owner?'OWNER':'ADULT';
  await db.query('delete from public.family_account_memberships where id=$1',[membership]);
  assert.deepEqual(await listSeats(owner),[]);assert.deepEqual(await listSeats(adult),[]);
  assert.deepEqual(await one('select state,revoked_at is not null closed from billing_candidate.family_seats where invitation_id=$1',[seat]),{state:'revoked',closed:true});
  assert.equal((await state()).shared,null);assert.equal(await ask(),'upgrade_required');
  await db.query('insert into public.family_account_memberships values($1,$2,$3,$4)',[membership,house,actor,role]);
  await db.query("insert into billing_candidate.family_adult_eligibility(membership_id,account_id,expires_at) values($1,$2,now()+interval '1 day')",[membership,actor]);
  successor();await notice('DID_RENEW');assert.equal((await run()).notificationCommitted,1);
  assert.equal(await acceptSeat(seat),false);assert.equal((await state()).shared,null);
  const replacement=await inviteSeat();assert.ok(replacement);assert.notEqual(replacement,seat);
  assert.equal(await acceptSeat(replacement,owner),false);
  assert.equal(await acceptSeat(replacement),true);
  assert.equal((await state()).shared,house);assert.equal(await ask(),'allowed');
 });
}
for(const field of ['role','family_profile_id','profile_id'])test('changing '+field+' and changing back cannot silently restore a seat',async()=>{
 const invitation=await initialSeat(false);
 const prior={role:'ADULT',family_profile_id:house,profile_id:adult}[field];
 const next=field==='role'?'OWNER':id(89);
 if(field==='profile_id')await db.query('insert into public.profiles values($1)',[next]);
 for(const value of [next,prior])await db.query('update public.family_account_memberships set '+field+'=$1 where id=$2',[value,id(5)]);
 assert.deepEqual(await listSeats(adult),[]);
 assert.equal((await state()).shared,null);
 assert.equal(await acceptSeat(invitation),false);
 const fresh=await inviteSeat();assert.ok(fresh);assert.notEqual(fresh,invitation);
});
test('a different eligible adult can receive the freed seat during recovery',async()=>{
 const seat=await initialSeat(false),replacement=id(66);
 await db.query('delete from public.family_account_memberships where id=$1',[id(5)]);
 await db.query('insert into auth.users(id) values($1)',[replacement]);
 await db.query('insert into public.profiles values($1)',[replacement]);
 await db.query("insert into public.family_account_memberships values($1,$2,$3,'ADULT')",[id(67),house,replacement]);
 await db.query("insert into billing_candidate.family_adult_eligibility(membership_id,account_id,expires_at) values($1,$2,now()+interval '1 day')",[id(67),replacement]);
 const fresh=await inviteSeat(replacement);assert.ok(fresh);
 assert.equal(await acceptSeat(fresh),false);assert.equal(await acceptSeat(fresh,replacement),true);
 assert.equal(await rpc('billing_revoke_family_seat',{p_actor:adult,p_invitation:seat}),false);
 successor();await notice('DID_RENEW');assert.equal((await run()).notificationCommitted,1);
 assert.equal((await state()).shared,null);assert.equal(await ask(),'upgrade_required');
 assert.equal((await service('select billing_candidate.resolve_shared_family($1) house',[replacement]))[0].house,house);
 assert.deepEqual(await listSeats(adult),[]);
});
test('unchanged membership and a temporary billing denial preserve seat consent and usage',async()=>{
 const seat=await initialSeat(false);assert.equal(await ask(),'allowed');
 await exec('update public.family_account_memberships set role=role,family_profile_id=family_profile_id,profile_id=profile_id');
 entry.status=3;await notice('GRACE_PERIOD_EXPIRED');await run();
 assert.equal((await state()).shared,null);assert.equal(await ask(),'upgrade_required');
 successor();await notice('DID_RENEW');await run();
 assert.equal((await listSeats(adult))[0].invitation_id,seat);
 assert.equal((await state()).shared,house);assert.equal(await ask(),'allowed');
 assert.equal((await one('select used from billing_candidate.daily_usage where account_id=$1',[adult])).used,2);
});

// A renewal preference can change before the paid product does. Exercise
// the current signed product, both cadences and both delivery paths.
const skuFor=(tier,cadence)=>'com.rfgforge.solapath.'+tier+'.'+cadence;
const purchaserPlan=account=>rpc('billing_resolve_purchaser',{p_account:account});
const usedBy=async account=>(await one("select coalesce(sum(used),0)::int n from billing_candidate.daily_usage where account_id=$1 and feature='ask'",[account])).n;
for(const from of ['family','plus'])for(const period of ['monthly','annual'])for(const toPeriod of ['monthly','annual']){
 const to=from==='family'?'plus':'family';
 test(from+' '+period+' to '+to+' '+toPeriod+' follows the current product through grace and renewal',async()=>{
  const initial=skuFor(from,period),next=skuFor(to,toPeriod);
  const [{invitation_id:seat}]=await listSeats(owner);
  tx.productId=renewal.productId=initial;renewal.autoRenewProductId=next;
  await db.query('update billing_candidate.observations set product_id=$1',[initial]);
  await notice('DID_CHANGE_RENEWAL_PREF');
  assert.equal((await run()).notificationCommitted,1);
  const verifyTier=async tier=>{
   const family=tier==='family';
   assert.deepEqual(await state(),{plan:family?'family':'personal_plus',shared:family?house:null,diagnostic:'fresh'});
   assert.equal(await purchaserPlan(adult),'free');
   assert.equal(await ask(),family?'allowed':'upgrade_required');
   assert.equal((await listSeats(owner))[0].invitation_id,seat);
  };
  await verifyTier(from);
  successor();tx.productId=next;
  tx.expiresDate=now+(toPeriod==='annual'?365:30)*day;
  if(toPeriod==='monthly'){
   await notice('DID_RENEW');
   assert.equal((await run()).notificationCommitted,1);
  }else{
   await exec("insert into billing_candidate.refresh_jobs(original_transaction_id,state) values('100','queued')");
   assert.equal((await run()).refreshCommitted,1);
  }
  await verifyTier(to);
  assert.equal(await usedBy(adult),1);
  assert.equal((await one('select count(*)::int n from billing_candidate.family_seats')).n,1);
  const current=await one('select product_id,expires_at from billing_candidate.observations order by observed_at desc limit 1');
  assert.equal(current.product_id,next);assert.equal(+current.expires_at,tx.expiresDate);
 });
}
for(const reason of ['refund','downgrade','leave'])test('independent Plus and its quota survive Family '+reason,async()=>{
 await grace();
 assert.equal(await rpc('billing_bind_purchase',{p_original:'900',p_account:adult,p_transaction:'901',p_observed:iso(now),
  p_signed:iso(now-100),p_product:skuFor('plus','annual'),p_expires:iso(now+365*day)}),'stored');
 assert.equal(await purchaserPlan(adult),'personal_plus');
 assert.equal(await ask(),'allowed');
 if(reason==='leave')await db.query('delete from public.family_account_memberships where profile_id=$1',[adult]);
 else{
  if(reason==='refund'){entry.status=5;tx.revocationDate=now;tx.signedDate=now;await notice('REFUND')}
  else{successor();tx.productId=skuFor('plus','monthly');await notice('DID_RENEW')}
  assert.equal((await run()).notificationCommitted,1);
 }
 assert.equal((await state()).shared,null);
 assert.equal(await purchaserPlan(adult),'personal_plus');
 assert.equal(await ask(),'allowed');assert.equal(await usedBy(adult),2);assert.equal(await usedBy(owner),0);
 assert.equal((await one("select count(*)::int n from billing_candidate.observations where original_transaction_id='900'")).n,1);
});
test('moving between Plus and Family cannot reset the free or paid daily allowance',async()=>{
 await grace();
 const seat=(await listSeats(owner))[0].invitation_id;
 await db.query("insert into billing_candidate.daily_usage values($1,(now() at time zone 'UTC')::date,'ask',49)",[adult]);
 assert.equal(await ask(),'allowed');
 successor();tx.productId=skuFor('plus','monthly');await notice('DID_RENEW');assert.equal((await run()).notificationCommitted,1);
 assert.equal(await ask(),'upgrade_required');
 assert.equal(await rpc('billing_reserve_ask',{p_account:adult,p_owner:false,p_complimentary:false,p_advanced:false}),'limit_reached');
 tx.transactionId='103';tx.productId=skuFor('family','annual');tx.expiresDate=now+365*day;
 await notice('DID_RENEW');assert.equal((await run()).notificationCommitted,1);
 assert.equal((await state()).shared,house);assert.equal((await listSeats(owner))[0].invitation_id,seat);
 assert.equal(await ask(),'limit_reached');assert.equal(await usedBy(adult),50);
});
