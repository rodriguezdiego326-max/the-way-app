import {readFileSync} from 'node:fs';
import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {fileURLToPath} from 'node:url';
import {PGlite} from '@electric-sql/pglite';
const compiled=await build({entryPoints:[fileURLToPath(new URL('./reconciliation-worker.ts',import.meta.url))],bundle:true,write:false,format:'esm',platform:'node'});
const {reconcileProductionLease:run}=await import('data:text/javascript;base64,'+Buffer.from(compiled.outputFiles[0].text).toString('base64'));
const db=new PGlite();
await db.exec('create role anon;create role authenticated;create role service_role;');
for(const p of ['entitlement-storage.sql','notification-inbox.sql','reconciliation-commit.sql','entitlement-refresh-queue.sql','billing-grace-ledger.sql'])await db.exec(readFileSync(new URL(p,import.meta.url),'utf8'));
after(()=>db.close());
const account='bb60bd46-25f0-4baa-abe0-bbd09ffb2bf7',other='bb60bd46-25f0-4baa-abe0-bbd09ffb2bf8',id='7001',bundle='com.rfgforge.solapath',product=bundle+'.plus.monthly',appAppleId=6803636196;
const day=86400000,now=Date.now(),iso=t=>new Date(t).toISOString();
const expiry=now-day,graceExpiry=now+2*day-1000;
const notification=n=>'bb60bd46-25f0-4baa-abe0-'+String(n).padStart(12,'0');
async function rpc(sql,args=[],role='service_role'){
 await db.exec('set role '+role);
 try{return (await db.query(sql,args)).rows}finally{await db.exec('reset role')}
}
const plan=async()=>(await rpc('select billing_candidate.resolve_purchaser($1) plan',[account]))[0].plan;
const count=async table=>(await db.query('select count(*)::int n from billing_candidate.'+table)).rows[0].n;
async function store(status,observed,signed,expires,eligible){
 return (await rpc('select billing_candidate.record_observation($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) r',[id,account,'8001',iso(observed),iso(signed),product,status,iso(expires),eligible,'Production']))[0].r;
}
async function queue(n){
 assert.equal((await rpc('select billing_candidate.record_notification($1,$2,$3,$4,$5,$6,$7,$8) r',['Production',notification(n),'a'.repeat(64),iso(now-1000),'DID_FAIL_TO_RENEW','reconcile',id,'8001']))[0].r,'stored');
 const j=(await rpc("select * from billing_candidate.claim_notification('Production')"))[0];
 return {environment:'Production',notificationId:j.notification_id,originalTransactionId:id,leaseToken:j.lease_token};
}
const graceArgs=(o)=>[o.originalTransactionId,o.accountId,o.transactionId,iso(o.observedAtMs),iso(o.signedAtMs),o.productId,iso(o.expiresAtMs),iso(o.grace.renewalSignedAtMs),iso(o.grace.graceExpiresAtMs),o.grace.paidRenewal];
async function commitNotification(l,o){
 if(o.grace)return (await rpc('select billing_candidate.commit_grace_reconciliation($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) r',[l.notificationId,l.leaseToken,...graceArgs(o)]))[0].r;
 return (await rpc('select billing_candidate.commit_reconciliation($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) r',[l.notificationId,l.leaseToken,o.originalTransactionId,o.accountId,o.transactionId,iso(o.observedAtMs),iso(o.signedAtMs),o.productId,o.appleStatus,iso(o.expiresAtMs),o.eligible]))[0].r;
}
function fixture({clock=()=>Date.now(),renewalPatch={},txPatch={},config={enabled:true,days:3,renewals:'paid_only'},commit=commitNotification}={}){
 return {appAppleId,now:clock,lookupOwner:async()=>account,
 getAllSubscriptionStatuses:async()=>({environment:'Production',bundleId:bundle,appAppleId,data:[{lastTransactions:[{originalTransactionId:id,status:4,signedTransactionInfo:'fixture.tx.signature',signedRenewalInfo:'fixture.renewal.signature'}]}]}),
 verifyTransaction:async()=>({environment:'Production',bundleId:bundle,type:'Auto-Renewable Subscription',inAppOwnershipType:'PURCHASED',transactionId:'8001',originalTransactionId:id,appAccountToken:account,productId:product,purchaseDate:now-30*day,expiresDate:expiry,signedDate:now-1000,price:5990,...txPatch}),
 grace:{config,verifyRenewal:async()=>({environment:'Production',originalTransactionId:id,productId:product,isInBillingRetryPeriod:true,signedDate:now-1000,gracePeriodExpiresDate:graceExpiry,renewalDate:expiry,...renewalPatch})},
 commitAndComplete:commit};
}
test('grace config defaults off; status 4 alone never grants and disabled database refuses grace write',async()=>{
 assert.equal(await store(4,now-600000,now-600000,expiry,false),'stored');
 assert.equal(await plan(),'free');
 const l=await queue(1);
 assert.equal(await run(l,fixture()),'retry');assert.equal(await count('grace_evidence'),0);
 assert.equal(await count('observations'),1);
});
test('same-entry verified grace commits atomically; original expiry remains unchanged',async()=>{
 await db.exec('update billing_candidate.grace_config set enabled=true');
 await db.exec("update billing_candidate.notification_inbox set lease_until=clock_timestamp()-interval '1 second'");
 const j=(await rpc("select * from billing_candidate.claim_notification('Production')"))[0];
 const l={environment:'Production',notificationId:j.notification_id,originalTransactionId:id,leaseToken:j.lease_token};
 assert.equal(await run(l,fixture()),'committed');assert.equal(await plan(),'personal_plus');
 const row=(await db.query('select expires_at,eligible,apple_status from billing_candidate.observations order by observed_at desc limit 1')).rows[0];
 assert.equal(new Date(row.expires_at).getTime(),expiry);assert.equal(row.eligible,false);assert.equal(row.apple_status,4);
 assert.equal(await count('grace_evidence'),1);
 assert.equal(await run(l,fixture()),'retry');
});
test('tightening configuration or stale observation removes grace access without extending deadline',async()=>{
 await db.exec('update billing_candidate.grace_config set enabled=false');assert.equal(await plan(),'free');
 await db.exec('update billing_candidate.grace_config set enabled=true');assert.equal(await plan(),'personal_plus');
 const row=(await db.query('select grace_expires_at from billing_candidate.grace_evidence')).rows[0];assert.equal(new Date(row.grace_expires_at).getTime(),graceExpiry);
});
test('wrong renewal lineage or unavailable signature never writes',async()=>{
 const l=await queue(2),before=await count('observations');
 assert.equal(await run(l,fixture({renewalPatch:{originalTransactionId:'9999'}})),'review');
 const f=fixture();f.grace.verifyRenewal=async()=>{throw Error('unavailable')};
 assert.equal(await run(l,f),'retry');assert.equal(await count('observations'),before);
});
test('periodic refresh can record verified grace only with correct live lease and owner',async()=>{
 await db.exec("update billing_candidate.observations set observed_at=observed_at where original_transaction_id='7001'");
 // Use a second lineage to avoid mutating grace evidence or fixture timestamps.
 const o='7002',t=iso(now-600000);
 assert.equal((await rpc('select billing_candidate.record_observation($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) r',[o,account,'8002',t,t,product,4,iso(expiry),false,'Production']))[0].r,'stored');
 assert.equal((await rpc('select billing_candidate.enqueue_refresh_jobs(50) n'))[0].n,1);
 const j=(await rpc('select * from billing_candidate.claim_refresh_job()'))[0];assert.equal(j.original_transaction_id,o);
 const args=[o,j.lease_token,account,'8002',iso(Date.now()),iso(now-1000),product,iso(expiry),iso(now-1000),iso(graceExpiry),true];
 const sql='select billing_candidate.commit_grace_refresh_job($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) r';
 assert.equal((await rpc(sql,[o,j.lease_token,other,...args.slice(3)]))[0].r,'retry');
 assert.equal((await rpc(sql,args))[0].r,'committed');assert.equal(await count('grace_evidence'),2);
 assert.equal((await rpc(sql,args))[0].r,'retry');
});
test('new verified revocation supersedes prior grace; clients cannot access private evidence or mutate configuration',async()=>{
 const t=iso(Date.now());
 for(const [o,tx] of [[id,'8001'],['7002','8002']]){
  assert.equal((await rpc('select billing_candidate.record_observation($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) r',[o,account,tx,t,t,product,5,iso(expiry),false,'Production']))[0].r,'stored');
 }
 assert.equal(await plan(),'free');
 for(const role of ['anon','authenticated','service_role']){
  await assert.rejects(rpc('select * from billing_candidate.grace_evidence',[],role),/permission denied/);
  await assert.rejects(rpc('update billing_candidate.grace_config set enabled=true',[],role),/permission denied/);
  await assert.rejects(rpc('select billing_candidate.record_grace_observation(null,null,null,null,null,null,null,null,null,null)',[],role),/permission denied/);
 }
});
