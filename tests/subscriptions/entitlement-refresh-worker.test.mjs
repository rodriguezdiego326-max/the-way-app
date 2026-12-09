import {readFileSync} from 'node:fs';
import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {fileURLToPath} from 'node:url';
import {PGlite} from '@electric-sql/pglite';
const compiled=await build({entryPoints:[fileURLToPath(new URL('./entitlement-refresh-worker.ts',import.meta.url))],bundle:true,write:false,format:'esm',platform:'node'});
const {runRefreshBatch:run}=await import('data:text/javascript;base64,'+Buffer.from(compiled.outputFiles[0].text).toString('base64'));
const owner='bb60bd46-25f0-4baa-abe0-bbd09ffb2bf7',other='bb60bd46-25f0-4baa-abe0-bbd09ffb2bf8';
const job={originalTransactionId:'1001',accountId:owner,leaseToken:other,attempts:1};
const bundleId='com.rfgforge.solapath',appAppleId=6803636196,productId=bundleId+'.plus.monthly';
const now=Date.now(),iso=t=>new Date(t).toISOString();
function fixture({jobs=[job],status=1,patch={},responsePatch={},commitResult='committed',failResult=true}={}){
 const calls=[],writes=[],failures=[],items=[...jobs];
 const apple={environment:'Production',appAppleId,
  getAllSubscriptionStatuses:async original=>{calls.push('apple');return {environment:'Production',appAppleId,bundleId,data:[{lastTransactions:[{originalTransactionId:original,status,signedTransactionInfo:'fixture.inner.signature'}]}],...responsePatch}},
  verifyAndDecodeTransaction:async()=>{calls.push('verify');return {environment:'Production',bundleId,originalTransactionId:job.originalTransactionId,transactionId:'2001',appAccountToken:owner,productId,type:'Auto-Renewable Subscription',inAppOwnershipType:'PURCHASED',purchaseDate:now-3600000,expiresDate:now+3600000,signedDate:now-1000,...patch}}
 };
 const queue={claim:async()=>{calls.push('claim');return items.shift()??null},
 commit:async(j,o)=>{calls.push('commit');writes.push([j,o]);return commitResult},
 fail:async(j,review,seconds)=>{calls.push('fail');failures.push([j,review,seconds]);return failResult}};
 return {apple,queue,calls,writes,failures};
}
const batch=f=>run(f.apple,f.queue,{now:()=>now});
test('production-only fixed app identity and bounded batch before any queue or Apple access',async()=>{
 for(const patch of [{environment:'Sandbox'},{appAppleId:1}]){
  const f=fixture();assert.equal((await run({...f.apple,...patch},f.queue)).status,'invalid_configuration');assert.deepEqual(f.calls,[]);
 }
 for(const limit of [0,11,NaN,1.5]){const f=fixture();assert.equal((await run(f.apple,f.queue,{limit})).status,'invalid_configuration');assert.deepEqual(f.calls,[])}
});
test('verified observation is committed then empty queue drains; batch limit is honored',async()=>{
 const f=fixture();assert.deepEqual(await batch(f),{status:'drained',claimed:1,committed:1});
 assert.deepEqual(f.calls,['claim','apple','verify','commit','claim']);assert.equal(f.writes[0][1].eligible,true);
 const g=fixture({jobs:Array(10).fill(job)});assert.deepEqual(await run(g.apple,g.queue,{limit:2,now:()=>now}),{status:'batch_limit',claimed:2,committed:2});
 assert.equal(g.writes.length,2);
});
test('verified refund denies access; invalid ownership, app or sandbox records enter review without a write',async()=>{
 const f=fixture({status:5});assert.equal((await batch(f)).committed,1);assert.equal(f.writes[0][1].eligible,false);
 for(const params of [{patch:{appAccountToken:other}},{patch:{environment:'Sandbox'}},{responsePatch:{appAppleId:1}},{status:4}]){
  const g=fixture({...params,jobs:[job,job]});assert.deepEqual(await batch(g),{status:'review',claimed:1,committed:0});assert.equal(g.writes.length,0);assert.deepEqual(g.failures,[[job,true,0]]);
 }
});
test('Apple outage or ambiguous commit stops batch with a five-minute retry request',async()=>{
 const f=fixture({jobs:[job,job]});f.apple.getAllSubscriptionStatuses=async()=>{throw Error('network')};
 assert.deepEqual(await batch(f),{status:'retry',claimed:1,committed:0});assert.deepEqual(f.failures,[[job,false,300]]);assert.equal(f.writes.length,0);
 const g=fixture({commitResult:'retry'});assert.equal((await batch(g)).status,'retry');assert.deepEqual(g.failures,[[job,false,300]]);
});
test('invalid lease, unavailable queue or failed lease fencing never report success',async()=>{
 const f=fixture({jobs:[{...job,leaseToken:'bad'}]});assert.equal((await batch(f)).status,'queue_unavailable');assert.deepEqual(f.calls,['claim']);
 const g=fixture({commitResult:'retry',failResult:false});assert.equal((await batch(g)).status,'queue_unavailable');
 const h=fixture();h.queue.claim=async()=>{throw Error('db')};assert.equal((await batch(h)).status,'queue_unavailable');
});
const db=new PGlite();await db.exec('create role anon;create role authenticated;create role service_role;');
for(const p of ['entitlement-storage.sql','entitlement-refresh-queue.sql'])await db.exec(readFileSync(new URL(p,import.meta.url),'utf8'));
after(()=>db.close());
async function rpc(sql,args=[]){
 await db.exec('set role service_role');try{return (await db.query(sql,args)).rows}finally{await db.exec('reset role')}
}
test('worker integrates with actual lease-fenced SQL candidate; renewal followed by revocation',async()=>{
 const old=iso(now-600000);
 assert.equal((await rpc('select billing_candidate.record_observation($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) r',[job.originalTransactionId,owner,'2001',old,old,productId,1,iso(now+3600000),true,'Production']))[0].r,'stored');
 assert.equal((await rpc('select billing_candidate.enqueue_refresh_jobs(50) n'))[0].n,1);
 const queue={
  claim:async()=>{const j=(await rpc('select * from billing_candidate.claim_refresh_job()'))[0];return j?{originalTransactionId:j.original_transaction_id,accountId:j.account_id,leaseToken:j.lease_token,attempts:j.attempts}:null},
  commit:async(j,o)=>(await rpc('select billing_candidate.commit_refresh_job($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) r',[j.originalTransactionId,j.leaseToken,o.accountId,o.transactionId,iso(o.observedAtMs),iso(o.signedAtMs),o.productId,o.appleStatus,iso(o.expiresAtMs),o.eligible]))[0].r,
  fail:async(j,review,seconds)=>(await rpc('select billing_candidate.fail_refresh_job($1,$2,$3,$4) ok',[j.originalTransactionId,j.leaseToken,review,seconds]))[0].ok
 };
 const f=fixture({status:5});
 assert.equal((await run(f.apple,queue,{now:()=>now})).committed,1);
 assert.equal((await rpc('select billing_candidate.resolve_purchaser($1) plan',[owner]))[0].plan,'free');
 assert.equal((await db.query('select count(*)::int n from billing_candidate.refresh_jobs')).rows[0].n,0);
 assert.equal((await db.query('select count(*)::int n from billing_candidate.observations')).rows[0].n,2);
});
