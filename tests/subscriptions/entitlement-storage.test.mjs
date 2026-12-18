import { readFileSync } from 'node:fs';
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
const db=new PGlite();
await db.exec('create role anon; create role authenticated; create role service_role;');
await db.exec(readFileSync(new URL('./entitlement-storage.sql',import.meta.url),'utf8'));
after(async()=>db.close());
const owner='bb60bd46-25f0-4baa-abe0-bbd09ffb2bf7';
const other='bb60bd46-25f0-4baa-abe0-bbd09ffb2bf8';
const now=Date.now();
const iso=ms=>new Date(ms).toISOString();
const sample={original:'100001',account:owner,transaction:'200001',observed:iso(now-60000),signed:iso(now-60000),product:'com.rfgforge.solapath.plus.monthly',status:1,expires:iso(now+3600000),eligible:true,environment:'Production'};
async function asRole(role,sql,args=[]){
 await db.exec('set role '+role);
 try{return await db.query(sql,args);}finally{await db.exec('reset role');}
}
async function store(patch={},role='service_role'){
 const x={...sample,...patch};
 return (await asRole(role,'select billing_candidate.record_observation($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) as result',[x.original,x.account,x.transaction,x.observed,x.signed,x.product,x.status,x.expires,x.eligible,x.environment])).rows[0].result;
}
async function resolve(account=owner){
 return (await asRole('service_role','select billing_candidate.resolve_purchaser($1) as plan',[account])).rows[0].plan;
}
test('unprivileged users cannot inspect or mutate billing data or invoke resolver',async()=>{
 for(const role of ['anon','authenticated']){
  await assert.rejects(asRole(role,'select * from billing_candidate.observations'),/permission denied/);
  await assert.rejects(store({},role),/permission denied/);
  await assert.rejects(asRole(role,'select billing_candidate.resolve_purchaser($1)',[owner]),/permission denied/);
 }
 await assert.rejects(asRole('service_role','select * from billing_candidate.observations'),/permission denied/);
});
test('trusted recording resolves purchaser only and exact replay is idempotent',async()=>{
 assert.equal(await resolve(),'free');
 assert.equal(await store(),'stored');
 assert.equal(await resolve(),'personal_plus');
 assert.equal(await resolve(other),'free');
 assert.equal(await store(),'already_stored');
 assert.equal(await store({eligible:false}),'snapshot_conflict');
});
test('lineage ownership is immutable and transaction IDs cannot be reused across lineages',async()=>{
 assert.equal(await store({account:other,observed:iso(now-50000)}),'ownership_conflict');
 await assert.rejects(store({original:'100002',account:other}),/transaction_lineage_conflict/);
 assert.equal((await db.query("select count(*)::int as n from billing_candidate.lineages where original_transaction_id='100002'")).rows[0].n,0);
 assert.equal(await resolve(other),'free');
});
test('new denial supersedes active observation and stale grants cannot resurrect access',async()=>{
 const revoked={observed:iso(now-30000),signed:iso(now-30000),status:5,eligible:false};
 assert.equal(await store(revoked),'stored');
 assert.equal(await resolve(),'free');
 assert.equal(await store(),'stale');
 assert.equal(await store({observed:iso(now-20000)}),'stale');
 assert.equal(await resolve(),'free');
});
test('sandbox, unsupported products, malformed time and inconsistent eligibility are rejected',async()=>{
 for(const patch of [
  {environment:'Sandbox'},{environment:'Xcode'},{product:'unknown'},
  {eligible:true,status:5},{eligible:true,expires:iso(now-120000)},
  {observed:iso(now+3600000)},{signed:iso(now+3600000)},
  {expires:'infinity'},{status:null},{eligible:null}
 ]) assert.equal(await store({original:'100003',transaction:'200003',...patch}),'rejected');
 assert.equal(await resolve(),'free');
});
test('family purchaser resolves without automatically granting any other account',async()=>{
 assert.equal(await store({original:'100004',transaction:'200004',product:'com.rfgforge.solapath.family.annual'}),'stored');
 assert.equal(await resolve(),'family');
 assert.equal(await resolve(other),'free');
 assert.equal(await store({original:'100004',transaction:'200004',observed:iso(now-10000),signed:iso(now-10000),status:2,eligible:false,product:'com.rfgforge.solapath.family.annual'}),'stored');
 assert.equal(await resolve(),'free');
});
test('expired and stale observations cannot grant access even if originally eligible',async()=>{
 assert.equal(await store({original:'100005',transaction:'200005',observed:iso(now-120000),signed:iso(now-120000),expires:iso(now-1000)}),'stored');
 assert.equal(await store({original:'100006',transaction:'200006',observed:iso(now-3600000),signed:iso(now-3600000)}),'stored');
 assert.equal(await resolve(),'free');
});

test('a same-transaction refund survives intervening denials but does not block a distinct renewal',async()=>{
 const period={original:'700001',transaction:'700002',account:'bb60bd46-25f0-4baa-abe0-000000000009',signed:iso(now-60000)};
 const write=(offset,patch={})=>store({...period,observed:iso(now-offset),...patch});
 assert.equal(await write(59000,{status:5,eligible:false}),'stored');
 assert.equal(await write(58000,{status:3,eligible:false}),'stored');
 assert.equal(await write(57000),'stale');
 assert.equal(await resolve(period.account),'free');
 assert.equal(await write(56000,{transaction:'700003'}),'stored');
 assert.equal(await resolve(period.account),'personal_plus');
 assert.equal(await write(55000),'stale');
 assert.equal(await resolve(period.account),'personal_plus');
});

test('revocation lookup remains private to the ledger',async()=>{
 for(const role of ['anon','authenticated','service_role']){
  const result=await db.query("select has_function_privilege($1::name,'billing_candidate.is_newer_than_revocation(text,text,timestamptz)','execute') ok",[role]);
  assert.equal(result.rows[0].ok,false);
 }
});
