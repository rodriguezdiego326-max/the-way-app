import { readFileSync } from 'node:fs';
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
const db=new PGlite();
await db.exec('create role anon; create role authenticated; create role service_role;');
for(const p of ['entitlement-storage.sql','entitlement-refresh-planning.sql'])await db.exec(readFileSync(new URL(p,import.meta.url),'utf8'));
after(()=>db.close());
const owner='bb60bd46-25f0-4baa-abe0-bbd09ffb2bf7';
const now=Date.now(), minute=60000;
const iso=t=>new Date(t).toISOString();
async function roleQuery(sql,args=[],role='service_role'){
 await db.exec('set role '+role);
 try{return (await db.query(sql,args)).rows;}
 finally{await db.exec('reset role');}
}
async function store(id,age,status=1,eligible=true,expiry=60,tx=id){
 const rows=await roleQuery('select billing_candidate.record_observation($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) result',[id,owner,tx,iso(now-age*minute),iso(now-age*minute),'com.rfgforge.solapath.plus.monthly',status,iso(now+expiry*minute),eligible,'Production']);
 assert.equal(rows[0].result,'stored');
}
const plan=(n=100)=>roleQuery('select * from billing_candidate.plan_purchaser_refresh($1)',[n]);
const state=async id=>(await roleQuery('select billing_candidate.purchaser_refresh_state($1) state',[id]))[0].state;
test('fresh observation is not due; active observation is due before access freshness expires',async()=>{
 await store('1001',1);await store('1002',6);
 assert.equal(await state('1001'),'fresh');
 assert.equal(await state('1002'),'refresh_due');
 assert.deepEqual((await plan()).map(x=>[x.original_transaction_id,x.refresh_reason]),[['1002','active_refresh']]);
});
test('stale and expired snapshots remain distinguishable without extending access',async()=>{
 await store('1003',20);await store('1004',3,1,true,-1);
 assert.equal(await state('1003'),'stale_snapshot');
 assert.equal(await state('1004'),'expired');
 const rows=await plan();
 assert.equal(rows.find(x=>x.original_transaction_id==='1004').refresh_reason,'expiration_check');
 const res=await db.query("select count(*)::int n from billing_candidate.observations");
 await plan();await state('1003');
 assert.equal((await db.query("select count(*)::int n from billing_candidate.observations")).rows[0].n,res.rows[0].n);
 const before=await roleQuery('select billing_candidate.resolve_purchaser($1) plan',[owner]);
 assert.equal(before[0].plan,'personal_plus');
});
test('new verified denial supersedes older grant and planner does not resurrect it',async()=>{
 await store('1002',2,5,false);
 assert.equal(await state('1002'),'verified_denial');
 assert.ok(!(await plan()).some(x=>x.original_transaction_id==='1002'));
});
test('billing retry is checked on separate cadence and inactive recheck is bounded',async()=>{
 await store('1005',16,3,false,-60);
 await store('1006',10,3,false,-60);
 await store('1007',1441,2,false,-60);
 const rows=await plan();
 assert.equal(rows.find(x=>x.original_transaction_id==='1005').refresh_reason,'billing_recovery_check');
 assert.ok(!rows.some(x=>x.original_transaction_id==='1006'));
 assert.equal(rows.find(x=>x.original_transaction_id==='1007').refresh_reason,'inactive_recheck');
 assert.equal(await state('99999'),'unbound_or_missing');
});
test('batch is ordered and bounded; malformed limits rejected',async()=>{
 const all=await plan();
 assert.deepEqual((await plan(2)).map(x=>x.original_transaction_id),all.slice(0,2).map(x=>x.original_transaction_id));
 for(const n of [0,101,null])await assert.rejects(plan(n),/invalid_refresh_batch_size/);
});
test('clients cannot inspect private refresh schedule or state',async()=>{
 for(const role of ['anon','authenticated']){
  await assert.rejects(roleQuery('select * from billing_candidate.plan_purchaser_refresh(10)',[],role),/permission denied/);
  await assert.rejects(roleQuery("select billing_candidate.purchaser_refresh_state('1001')",[],role),/permission denied/);
 }
});
