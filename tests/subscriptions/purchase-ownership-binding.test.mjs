import {readFileSync} from 'node:fs';
import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {fileURLToPath} from 'node:url';
import {PGlite} from '@electric-sql/pglite';
const compiled=await build({entryPoints:[fileURLToPath(new URL('./purchase-ownership-binding.ts',import.meta.url))],bundle:true,write:false,format:'esm',platform:'node'});
const {bindVerifiedPurchase:bind}=await import('data:text/javascript;base64,'+Buffer.from(compiled.outputFiles[0].text).toString('base64'));
const db=new PGlite();
await db.exec('create role anon;create role authenticated;create role service_role;');
for(const p of ['entitlement-storage.sql','purchase-ownership-binding.sql'])await db.exec(readFileSync(new URL(p,import.meta.url),'utf8'));
after(()=>db.close());
const owner='bb60bd46-25f0-4baa-abe0-bbd09ffb2bf7',other='bb60bd46-25f0-4baa-abe0-bbd09ffb2bf8';
const bundle='com.rfgforge.solapath',product=bundle+'.plus.monthly',appAppleId=6803636196,original='7001',now=Date.now(),day=86400000,iso=t=>new Date(t).toISOString();
const proofJws='fixture.purchase.signature',currentJws='fixture.current.signature';
const base={environment:'Production',bundleId:bundle,type:'Auto-Renewable Subscription',inAppOwnershipType:'PURCHASED',originalTransactionId:original,transactionId:'8001',appAccountToken:owner,productId:product,purchaseDate:now-2*day,expiresDate:now+28*day,signedDate:now-1000};
async function rpc(sql,args=[],role='service_role'){
 await db.exec('set role '+role);
 try{return (await db.query(sql,args)).rows}finally{await db.exec('reset role')}
}
const resolve=async uid=>(await rpc('select billing_candidate.resolve_purchaser($1) p',[uid]))[0].p;
const write=async o=>(await rpc('select billing_candidate.bind_active_purchase($1,$2,$3,$4,$5,$6,$7) r',[o.originalTransactionId,o.accountId,o.transactionId,iso(o.observedAtMs),iso(o.signedAtMs),o.productId,iso(o.expiresAtMs)]))[0].r;
const count=async table=>(await db.query('select count(*)::int n from billing_candidate.'+table)).rows[0].n;
function fixture({proof={},current={},status=1,response={},writer=write}={}){
 const calls=[];
 const apple={environment:'Production',appAppleId,
 verifyAndDecodeTransaction:async jws=>{calls.push(jws===proofJws?'proof':'current');if(jws!==proofJws&&jws!==currentJws)throw Error('invalid JWS');return {...base,...(jws===proofJws?proof:current)}},
 getAllSubscriptionStatuses:async id=>{calls.push('status');assert.equal(id,original);return {environment:'Production',bundleId:bundle,appAppleId,data:[{lastTransactions:[{originalTransactionId:original,status,signedTransactionInfo:currentJws}]}],...response}}
 };
 return {apple,calls,writer:async o=>{calls.push('write');return writer(o)}};
}
const run=(f,account=owner,enabled=true,jws=proofJws)=>bind(account,jws,f.apple,f.writer,{enabled,now:()=>now});
test('disabled by default and wrong environment or app identity cannot contact Apple or write',async()=>{
 const f=fixture();assert.equal(await bind(owner,proofJws,f.apple,f.writer),'disabled');assert.deepEqual(f.calls,[]);
 assert.equal(await run(f,owner,false),'disabled');
 for(const patch of [{environment:'Sandbox'},{appAppleId:1}]){
  const g=fixture();Object.assign(g.apple,patch);assert.equal(await run(g),'rejected');assert.deepEqual(g.calls,[]);
 }
 assert.equal(await run(f,'bad'),'rejected');assert.equal(await run(f,owner,true,'bad'),'rejected');
});
test('database activation separately defaults off and leaves no lineage',async()=>{
 const f=fixture();assert.equal(await run(f),'rejected');assert.equal(await count('lineages'),0);
 assert.equal(await resolve(owner),'free');
});
test('invalid proof, mismatched account or unsupported ownership never fetches current status',async()=>{
 for(const proof of [{environment:'Sandbox'},{appAccountToken:other},{appAccountToken:undefined},{multiSeatInfo:{}},{inAppOwnershipType:'FAMILY_SHARED'},{revocationDate:now-1},{bundleId:'wrong'},{originalTransactionId:'bad'}]){
  const f=fixture({proof});assert.equal(await run(f),'rejected');assert.deepEqual(f.calls,['proof']);
 }
 const f=fixture();assert.equal(await run(f,other),'rejected');assert.deepEqual(f.calls,['proof']);
});
test('verified active purchase binds atomically; exact replay idempotent and other owner remains free',async()=>{
 await db.exec('update billing_candidate.purchase_binding_config set enabled=true');
 const f=fixture();assert.equal(await run(f),'bound');assert.deepEqual(f.calls,['proof','status','current','write']);
 assert.equal(await resolve(owner),'personal_plus');assert.equal(await resolve(other),'free');
 assert.equal(await run(fixture()),'already_bound');assert.equal(await count('lineages'),1);assert.equal(await count('observations'),1);
 const g=fixture({proof:{appAccountToken:other},current:{appAccountToken:other}});
 assert.equal(await run(g,other),'ownership_conflict');assert.equal(await resolve(other),'free');
});
test('old restoration proof cannot independently grant; current signed matching active transaction required',async()=>{
 const old={purchaseDate:now-60*day,expiresDate:now-30*day,transactionId:'7999'};
 const f=fixture({proof:old,writer:async o=>{assert.equal(o.transactionId,'8001');return 'stored'}});
 assert.equal(await run(f),'bound');
 for(const status of [2,3,4,5]){
  const g=fixture({proof:old,status});assert.equal(await run(g),'rejected');assert.ok(!g.calls.includes('write'));
 }
 for(const current of [{appAccountToken:other},{environment:'Sandbox'},{originalTransactionId:'9999'},{revocationDate:now-1},{expiresDate:now-1}]){
  const g=fixture({proof:old,current});assert.equal(await run(g),'rejected');assert.ok(!g.calls.includes('write'));
 }
});
test('API outage, signature failure and ambiguous ledger result never confirm ownership',async()=>{
 const f=fixture();f.apple.getAllSubscriptionStatuses=async()=>{throw Error('offline')};assert.equal(await run(f),'retry');assert.ok(!f.calls.includes('write'));
 const g=fixture();g.apple.verifyAndDecodeTransaction=async()=>{throw Error('bad signature')};assert.equal(await run(g),'retry');assert.ok(!g.calls.includes('write'));
 for(const result of ['stale','snapshot_conflict']){
  const h=fixture({writer:async()=>result});assert.equal(await run(h),'retry');
 }
});
test('database rejects stale or expired request and transaction collision; private config cannot be altered by clients',async()=>{
 const args=[original,owner,'8001',iso(now),iso(now-1000),product,iso(now+day)];
 const sql='select billing_candidate.bind_active_purchase($1,$2,$3,$4,$5,$6,$7) r';
 assert.equal((await rpc(sql,[...args.slice(0,3),iso(now-180000),...args.slice(4)]))[0].r,'rejected');
 assert.equal((await rpc(sql,[...args.slice(0,6),iso(now-1000)]))[0].r,'rejected');
 await assert.rejects(rpc(sql,['9001',...args.slice(1)]),/transaction_lineage_conflict/);
 assert.equal(await count('lineages'),1);
 for(const role of ['anon','authenticated']){
  await assert.rejects(rpc(sql,args,role),/permission denied/);
 }
 for(const role of ['anon','authenticated','service_role']){
  await assert.rejects(rpc('update billing_candidate.purchase_binding_config set enabled=true',[],role),/permission denied/);
 }
});

test('Restore with an old receipt retries tied status and accepts a newer verified reversal',async()=>{
 await db.exec('begin');
 try{
  await db.exec('truncate billing_candidate.lineages cascade;update billing_candidate.purchase_binding_config set enabled=true');
  const t=Date.now()-2000;
  const args=[original,owner,base.transactionId,iso(t),iso(t),product,5,iso(base.expiresDate),false,'Production'];
  assert.equal((await rpc('select billing_candidate.record_observation($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) r',args))[0].r,'stored');
  const proof={purchaseDate:now-60*day,expiresDate:now-30*day,transactionId:'7999'};
  for(const signedDate of [t-1,t,t+1]){
   const f=fixture({proof,current:{signedDate}});
   assert.equal(await bind(owner,proofJws,f.apple,f.writer,{enabled:true,now:()=>t+1000}),signedDate>t?'bound':'retry');
   assert.deepEqual(f.calls,['proof','status','current','write']);
   assert.equal(await resolve(owner),signedDate>t?'personal_plus':'free');
   assert.equal(await resolve(other),'free');
  }
  assert.equal(await count('observations'),2);
 }finally{await db.exec('rollback')}
});
