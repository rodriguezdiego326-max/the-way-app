import { readFileSync } from 'node:fs';
import { test,after } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { PGlite } from '@electric-sql/pglite';
import { fileURLToPath } from 'node:url';
const compiled=await build({entryPoints:[fileURLToPath(new URL('./reconciliation-worker.ts',import.meta.url))],bundle:true,write:false,format:'esm',platform:'node'});
const {reconcileProductionLease:run}=await import('data:text/javascript;base64,'+Buffer.from(compiled.outputFiles[0].text).toString('base64'));
const db=new PGlite();
await db.exec('create role anon;create role authenticated;create role service_role;');
for(const name of ['entitlement-storage.sql','notification-inbox.sql','reconciliation-commit.sql'])
 await db.exec(readFileSync(new URL('./'+name,import.meta.url),'utf8'));
after(async()=>db.close());
const uid='bb60bd46-25f0-4baa-abe0-bbd09ffb2bf7',other='bb60bd46-25f0-4baa-abe0-bbd09ffb2bf8';
const id=n=>'bb60bd46-25f0-4baa-abe0-'+String(n).padStart(12,'0');
const original='700001',bundle='com.rfgforge.solapath',appAppleId=1234567890;
const now=Date.now(),iso=t=>new Date(t).toISOString();
const tx={environment:'Production',bundleId:bundle,type:'Auto-Renewable Subscription',inAppOwnershipType:'PURCHASED',originalTransactionId:original,transactionId:'800002',appAccountToken:uid,productId:bundle+'.plus.monthly',purchaseDate:now-86400000,expiresDate:now+86400000,signedDate:now-1000};
const entry={originalTransactionId:original,status:1,signedTransactionInfo:'fixture.inner.signature'};
const response={environment:'Production',bundleId:bundle,appAppleId,data:[{lastTransactions:[entry]}]};
const lease={environment:'Production',notificationId:id(1),originalTransactionId:original,leaseToken:id(2)};
function fixture({patch={},status=1,body,owner=uid,commit='committed',clock=()=>now}={}){
 const calls=[],writes=[];
 const deps={appAppleId,now:clock,lookupOwner:async()=>{calls.push('owner');return owner},
 getAllSubscriptionStatuses:async()=>{calls.push('apple');return body??{...response,data:[{lastTransactions:[{...entry,status}]}]}},
 verifyTransaction:async()=>{calls.push('verify');return {...tx,...patch}},
 commitAndComplete:async(l,o)=>{calls.push('commit');writes.push([l,o]);return commit}};
 return {deps,calls,writes};
}
test('active verified renewal commits to established owner and correct plan product',async()=>{
 const f=fixture();
 assert.equal(await run(lease,f.deps),'committed');
 assert.deepEqual(f.calls,['owner','apple','verify','commit']);
 assert.equal(f.writes[0][1].eligible,true);assert.equal(f.writes[0][1].accountId,uid);
 assert.equal(f.writes[0][1].observedAtMs,now);
});
test('verified lifecycle denials reconcile without granting access',async()=>{
 for(const [status,patch] of [[2,{}],[3,{}],[5,{}],[1,{isUpgraded:true}],[1,{revocationDate:now-1}],[1,{expiresDate:now-1}]]){
  const f=fixture({status,patch});assert.equal(await run(lease,f.deps),'committed');assert.equal(f.writes[0][1].eligible,false);
 }
});
test('unbound ownership and sandbox job never reach production commit',async()=>{
 const f=fixture({owner:null});assert.equal(await run(lease,f.deps),'unbound');assert.deepEqual(f.calls,['owner']);
 const g=fixture();assert.equal(await run({...lease,environment:'Sandbox'},g.deps),'review');assert.deepEqual(g.calls,[]);
});
test('wrong account, app, environment, lineage, product or multiseat cannot write',async()=>{
 for(const patch of [{appAccountToken:other},{environment:'Sandbox'},{bundleId:'other'},{originalTransactionId:'999'},{productId:'unknown'},{multiSeatInfo:{}},{inAppOwnershipType:'FAMILY_SHARED'}]){
  const f=fixture({patch});assert.equal(await run(lease,f.deps),'review');assert.equal(f.writes.length,0);
 }
 for(const body of [{...response,appAppleId:1},{...response,environment:'Sandbox'},{...response,bundleId:'other'}]){
  const f=fixture({body});assert.equal(await run(lease,f.deps),'review');assert.equal(f.writes.length,0);
 }
});
test('ambiguous, absent and unsupported subscription statuses do not revoke or grant',async()=>{
 for(const entries of [[],[entry,entry],[{...entry,status:9}],[{...entry,status:4}],[{...entry,signedTransactionInfo:'bad'}]]){
  const f=fixture({body:{...response,data:[{lastTransactions:entries}]}});
  assert.equal(await run(lease,f.deps),'review');assert.equal(f.writes.length,0);
 }
});
test('stale, unavailable or unverifiable responses remain retryable',async()=>{
 let ticks=0;const f=fixture({clock:()=>now+(ticks++?120001:0)});assert.equal(await run(lease,f.deps),'retry');assert.equal(f.writes.length,0);
 for(const key of ['getAllSubscriptionStatuses','verifyTransaction','commitAndComplete']){
  const g=fixture();g.deps[key]=async()=>{throw Error('unavailable')};assert.equal(await run(lease,g.deps),'retry');
 }
 const g=fixture({commit:'retry'});assert.equal(await run(lease,g.deps),'retry');
});
async function service(sql,args=[]){await db.exec('set role service_role');try{return await db.query(sql,args)}finally{await db.exec('reset role')}}
async function seed(owner=uid){
 await db.query('insert into billing_candidate.lineages(original_transaction_id,account_id) values($1,$2)',[original,owner]);
}
async function queue(n,environment='Production'){
 const result=await service('select billing_candidate.record_notification($1,$2,$3,$4,$5,$6,$7,$8) r',[environment,id(n),'a'.repeat(64),iso(now-1000),'DID_RENEW','reconcile',original,'800002']);
 assert.equal(result.rows[0].r,'stored');
 const row=(await service('select * from billing_candidate.claim_notification($1)',[environment])).rows[0];
 return {environment,notificationId:row.notification_id,originalTransactionId:row.original_transaction_id,leaseToken:row.lease_token};
}
async function atomic(l,o){
 const r=await service('select billing_candidate.commit_reconciliation($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) r',[l.notificationId,l.leaseToken,o.originalTransactionId,o.accountId,o.transactionId,iso(o.observedAtMs),iso(o.signedAtMs),o.productId,o.appleStatus,iso(o.expiresAtMs),o.eligible]);
 return r.rows[0].r;
}
async function count(table){return (await db.query('select count(*)::int n from billing_candidate.'+table)).rows[0].n}
async function state(l){return (await db.query('select state from billing_candidate.notification_inbox where environment=$1 and notification_id=$2',[l.environment,l.notificationId])).rows[0].state}
test('database atomic commit refuses missing ownership and lost leases; successful commit completes job',async()=>{
 const l=await queue(10),f=fixture();f.deps.commitAndComplete=atomic;
 assert.equal(await run(l,f.deps),'retry');assert.equal(await count('lineages'),0);assert.equal(await count('observations'),0);
 await seed();
 assert.equal(await run({...l,leaseToken:id(99)},f.deps),'retry');
 assert.equal(await count('observations'),0);assert.equal(await state(l),'leased');
 assert.equal(await run(l,f.deps),'committed');assert.equal(await count('observations'),1);assert.equal(await state(l),'completed');
 assert.equal(await run(l,f.deps),'retry');assert.equal(await count('observations'),1);
});
test('expired and sandbox leases cannot write; valid later revocation can supersede access',async()=>{
 const l=await queue(11),f=fixture({status:5,clock:()=>Date.now()});
 f.deps.commitAndComplete=atomic;
 await db.query("update billing_candidate.notification_inbox set lease_until=clock_timestamp()-interval '1 second' where notification_id=$1",[l.notificationId]);
 assert.equal(await run(l,f.deps),'retry');assert.equal(await count('observations'),1);
 const fresh=(await service("select * from billing_candidate.claim_notification('Production')")).rows[0];
 assert.equal(await run({...l,leaseToken:fresh.lease_token},f.deps),'committed');
 const plan=await service('select billing_candidate.resolve_purchaser($1) r',[uid]);assert.equal(plan.rows[0].r,'free');
 const sb=await queue(12,'Sandbox');
 assert.equal(await run(sb,f.deps),'review');
 assert.equal(await count('observations'),2);
});
test('public roles cannot invoke atomic commit',async()=>{
 for(const role of ['anon','authenticated']){
  await db.exec('set role '+role);
  try{await assert.rejects(db.query('select billing_candidate.commit_reconciliation(null,null,null,null,null,null,null,null,null,null,null)'),/permission denied/)}finally{await db.exec('reset role')}
 }
});
