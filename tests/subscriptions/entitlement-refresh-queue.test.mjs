import { readFileSync } from 'node:fs';
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
const db=new PGlite();
await db.exec('create role anon;create role authenticated;create role service_role;');
for(const f of ['entitlement-storage.sql','entitlement-refresh-queue.sql'])await db.exec(readFileSync(new URL(f,import.meta.url),'utf8'));
after(()=>db.close());
const owner='bb60bd46-25f0-4baa-abe0-bbd09ffb2bf7',other='bb60bd46-25f0-4baa-abe0-bbd09ffb2bf8';
const product='com.rfgforge.solapath.plus.monthly';
const iso=t=>new Date(t).toISOString();
const now=Date.now();
async function call(sql,args=[],role='service_role'){
 await db.exec('set role '+role);
 try{return (await db.query(sql,args)).rows;}finally{await db.exec('reset role');}
}
async function seed(id,age=10){
 const t=iso(now-age*60000);
 assert.equal((await call('select billing_candidate.record_observation($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) r',[id,owner,id,t,t,product,1,iso(now+3600000),true,'Production']))[0].r,'stored');
}
const enqueue=async(n=50)=>(await call('select billing_candidate.enqueue_refresh_jobs($1) n',[n]))[0].n;
const claim=async()=>(await call('select * from billing_candidate.claim_refresh_job()'))[0];
const fail=async(j,review=false,seconds=0)=>(await call('select billing_candidate.fail_refresh_job($1,$2,$3,$4) ok',[j.original_transaction_id,j.lease_token,review,seconds]))[0].ok;
const commit=async(j,account=owner,t=iso(Date.now()),status=1,eligible=true)=>(await call('select billing_candidate.commit_refresh_job($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) r',[j.original_transaction_id,j.lease_token,account,j.original_transaction_id,t,t,product,status,iso(now+3600000),eligible]))[0].r;
const jobs=async()=> (await db.query('select * from billing_candidate.refresh_jobs order by original_transaction_id')).rows;
test('only due lineages enqueue; repeat enqueue deduplicates; new work is not starved',async()=>{
 await seed('1001');await seed('1002',1);
 assert.equal(await enqueue(1),1);assert.equal(await enqueue(),0);
 await seed('1003',6);
 assert.equal(await enqueue(1),1);assert.equal(await enqueue(),0);
 assert.deepEqual((await jobs()).map(x=>x.original_transaction_id),['1001','1003']);
});
test('claims are exclusive and retry delay preserves verified access',async()=>{
 const j=await claim(),k=await claim();
 assert.ok(j&&k);assert.notEqual(j.original_transaction_id,k.original_transaction_id);assert.equal(j.attempts,1);
 assert.equal(await claim(),undefined);
 assert.equal(await fail(j,false,300),true);
 assert.equal(await fail(j),false);assert.equal(await claim(),undefined);
 const row=(await jobs()).find(x=>x.original_transaction_id===j.original_transaction_id);
 assert.equal(row.state,'queued');assert.ok(new Date(row.available_at).getTime()>=Date.now()+290000);
 assert.equal((await call('select billing_candidate.resolve_purchaser($1) plan',[owner]))[0].plan,'personal_plus');
 // Complete the other job so subsequent tests start from a single queued job.
 assert.equal(await commit(k),'committed');
});
test('expired lease is fenced and new lease can atomically commit only matching owner',async()=>{
 await db.exec("update billing_candidate.refresh_jobs set available_at=clock_timestamp()-interval '1 second'");
 const old=await claim();assert.ok(old);
 await db.exec("update billing_candidate.refresh_jobs set lease_until=clock_timestamp()-interval '1 second'");
 const current=await claim();assert.ok(current);assert.notEqual(old.lease_token,current.lease_token);
 assert.equal(await fail(old),false);assert.equal(await commit(old),'retry');
 assert.equal(await commit(current,other),'retry');
 assert.equal(await commit(current,owner,iso(now-10*60000)),'retry');
 assert.equal(await commit(current),'committed');
 assert.equal((await jobs()).length,0);
});
test('review and exhaustion prevent endless retries without changing observations',async()=>{
 await seed('1004');await enqueue();const j=await claim();assert.ok(j);
 assert.equal(await fail(j,true),true);
 assert.equal(await claim(),undefined);assert.equal(await enqueue(),0);
 await seed('1005');await enqueue();let k=await claim();assert.ok(k);
 await db.query("update billing_candidate.refresh_jobs set attempts=8,lease_until=clock_timestamp()-interval '1 second' where original_transaction_id=$1",[k.original_transaction_id]);
 assert.equal(await claim(),undefined);
 assert.ok((await jobs()).every(x=>x.state==='review'));
});
test('new verified denial supersedes a grant and no stale replay can complete the job',async()=>{
 await seed('1006');await enqueue();const j=await claim();assert.equal(j.original_transaction_id,'1006');
 assert.equal(await commit(j,owner,iso(now-1000),5,false),'committed');
 assert.equal((await db.query("select eligible from billing_candidate.observations where original_transaction_id='1006' order by observed_at desc limit 1")).rows[0].eligible,false);
 assert.equal(await commit(j),'retry');
});
test('unprivileged callers cannot enqueue, claim, fail, commit or read the queue',async()=>{
 for(const role of ['anon','authenticated']){
  for(const sql of ['select billing_candidate.enqueue_refresh_jobs(1)','select * from billing_candidate.claim_refresh_job()','select billing_candidate.fail_refresh_job(null,null,false,0)','select billing_candidate.commit_refresh_job(null,null,null,null,null,null,null,null,null,null)','select * from billing_candidate.refresh_jobs'])await assert.rejects(call(sql,[],role),/permission denied/);
 }
 await assert.rejects(call('select * from billing_candidate.refresh_jobs'),/permission denied/);
 for(const n of [null,0,101])await assert.rejects(enqueue(n),/invalid_batch_size/);
});
