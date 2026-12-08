import { readFileSync } from 'node:fs';
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
const db=new PGlite();
await db.exec('create role anon; create role authenticated; create role service_role;');
for(const file of ['entitlement-storage.sql','notification-inbox.sql'])
 await db.exec(readFileSync(new URL('./'+file,import.meta.url),'utf8'));
after(async()=>db.close());
const id=n=>'bb60bd46-25f0-4baa-abe0-'+String(n).padStart(12,'0');
const signed=new Date(Date.now()-1000).toISOString();
const base={environment:'Production',id:id(1),hash:'a'.repeat(64),signed,type:'DID_RENEW',kind:'reconcile',original:'10001',transaction:'10002'};
async function query(role,sql,args=[]){
 await db.exec('set role '+role);
 try{return await db.query(sql,args);}finally{await db.exec('reset role');}
}
async function record(patch={},role='service_role'){
 const e={...base,...patch};
 return (await query(role,'select billing_candidate.record_notification($1,$2,$3,$4,$5,$6,$7,$8) result',[e.environment,e.id,e.hash,e.signed,e.type,e.kind,e.original,e.transaction])).rows[0].result;
}
async function claim(environment='Production',role='service_role'){
 return (await query(role,'select * from billing_candidate.claim_notification($1)',[environment])).rows[0];
}
async function finish(event,success,environment='Production',role='service_role'){
 return (await query(role,'select billing_candidate.finish_notification($1,$2,$3,$4) result',[environment,event.notification_id,event.lease_token,success])).rows[0].result;
}
test('private inbox rejects anonymous and authenticated access, even service table reads',async()=>{
 for(const role of ['anon','authenticated']){
  await assert.rejects(record({},role),/permission denied/);
  await assert.rejects(claim('Production',role),/permission denied/);
  await assert.rejects(finish({notification_id:id(1),lease_token:id(9)},true,'Production',role),/permission denied/);
 }
 await assert.rejects(query('service_role','select * from billing_candidate.notification_inbox'),/permission denied/);
});
test('atomic enqueue and exact replay do not create duplicate work',async()=>{
 assert.equal(await record(),'stored');
 assert.equal(await record(),'already_stored');
 assert.equal(await record({hash:'b'.repeat(64)}),'conflict');
 assert.equal(await record({transaction:'10003'}),'conflict');
 const job=await claim();
 assert.equal(job.notification_id,id(1));assert.equal(job.original_transaction_id,'10001');assert.equal(job.attempts,1);
 assert.equal(await claim(),undefined);
 assert.equal(await finish(job,true),true);
 assert.equal(await record(),'already_stored');
 assert.equal(await claim(),undefined);
 assert.equal(await finish(job,true),false);
});
test('test and unsupported events are recorded but not processed',async()=>{
 assert.equal(await record({id:id(2),type:'TEST',kind:'test',original:null,transaction:null}),'stored');
 assert.equal(await record({id:id(3),type:'FUTURE_EVENT',kind:'manual_review',original:null,transaction:null}),'stored');
 assert.equal(await claim(),undefined);
});
test('production and sandbox work are isolated including identical UUIDs',async()=>{
 assert.equal(await record({id:id(4)}),'stored');
 assert.equal(await record({id:id(4),environment:'Sandbox'}),'stored');
 const prod=await claim();const sandbox=await claim('Sandbox');
 assert.equal(prod.notification_id,sandbox.notification_id);
 assert.notEqual(prod.lease_token,sandbox.lease_token);
 assert.equal(await finish(prod,true,'Sandbox'),false);
 assert.equal(await finish(prod,true),true);
 assert.equal(await finish(sandbox,true,'Sandbox'),true);
});
test('expired lease may be recovered, old workers cannot acknowledge it',async()=>{
 assert.equal(await record({id:id(5)}),'stored');
 const first=await claim();
 await db.query("update billing_candidate.notification_inbox set lease_until=clock_timestamp()-interval '1 second' where notification_id=$1",[id(5)]);
 assert.equal(await finish(first,true),false);
 const second=await claim();
 assert.equal(second.notification_id,id(5));assert.equal(second.attempts,2);
 assert.notEqual(second.lease_token,first.lease_token);
 assert.equal(await finish(first,true),false);
 assert.equal(await finish(second,true),true);
});
test('failure schedules retry without acknowledging success',async()=>{
 assert.equal(await record({id:id(6)}),'stored');
 const first=await claim();assert.equal(await finish(first,false),true);
 assert.equal(await claim(),undefined);
 await db.query("update billing_candidate.notification_inbox set available_at=clock_timestamp()-interval '1 second' where notification_id=$1",[id(6)]);
 const retry=await claim();assert.equal(retry.attempts,2);assert.equal(await finish(retry,true),true);
});
test('invalid metadata is rejected and no work is queued',async()=>{
 for(const patch of [{environment:'Xcode'},{hash:'bad'},{signed:'infinity'},{signed:new Date(Date.now()+3600000).toISOString()},{type:'bad event'},{kind:'unknown'},{original:null},{kind:'test'},{transaction:null}]){
  assert.equal(await record({id:id(7),...patch}),'conflict');
 }
 assert.equal(await claim(),undefined);
});
test('inbox processing itself does not create ownership or entitlements',async()=>{
 assert.equal((await db.query('select count(*)::int n from billing_candidate.lineages')).rows[0].n,0);
 assert.equal((await db.query('select count(*)::int n from billing_candidate.observations')).rows[0].n,0);
});
