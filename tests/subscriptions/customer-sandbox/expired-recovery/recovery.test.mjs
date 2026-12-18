// In-memory Sandbox regression with synthetic decoded proofs. No hosted writes.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { customerSandbox } from '../handler.ts';
const db = new PGlite();
const file = name => readFileSync(new URL(name,import.meta.url),'utf8');
const install=file('../install.sql');
const owner=install.match(/p_account is distinct from '([0-9a-f-]{36})'::uuid/)[1];
const session='00000000-0000-4000-8000-000000000001';
const monthly='com.rfgforge.solapath.family.monthly';
const start=Date.parse('2026-12-18T01:59:51Z'), duration=1800000;
const now=Date.parse('2026-12-18T08:30:00Z');
const read=async(sql,args=[])=>(await db.query(sql,args)).rows[0];
const count=async()=>Number((await read('select count(*) n from billing_candidate.customer_sandbox_receipts')).n);
const body=async()=> (await read("select prosrc from pg_proc where oid='billing_candidate.customer_sandbox(uuid,uuid,jsonb)'::regprocedure")).prosrc;
let patched;
async function clock(time){
  const source=patched.replace('moment timestamptz:=statement_timestamp();',"moment timestamptz:='"+new Date(time).toISOString()+"';");
  await db.exec("create or replace function billing_candidate.customer_sandbox(p_account uuid,p_session uuid,p_proof jsonb) returns jsonb language plpgsql security definer set search_path='' as $$"+source+"$$");
}
before(async()=>{
 await db.exec(`
  create role anon;create role authenticated;create role service_role;
  create schema auth;create schema billing_candidate;
  create table auth.users(id uuid primary key,raw_app_meta_data jsonb);
  create table billing_candidate.staging_sandbox_membership_fixture(singleton boolean,account_id uuid);
  create function billing_candidate.release_enabled() returns boolean language sql as 'select false';
  create function billing_candidate.check_active_session(uuid,uuid) returns boolean language sql as $$select $2='${session}'::uuid$$;
  create table billing_candidate.notification_inbox(environment text,original_transaction_id text,transaction_id text,notification_type text,signed_at timestamptz);
  insert into auth.users values ('${owner}','{"solapath_fixture":"staging-family-expiry-v1"}');
  insert into billing_candidate.staging_sandbox_membership_fixture values(true,'${owner}');
  ${['feature_enforcement','purchase_binding','grace'].map(k=>'create table billing_candidate.'+k+'_config as select true as singleton,false as enabled;').join('\n')}
 `);
 await db.exec(install);
 const original=await body();
 await db.exec(file('apply.sql'));
 patched=await body();
 assert.notEqual(patched,original);
 await db.exec(file('revert.sql'));
 assert.equal(await body(),original);
 await db.exec(file('apply.sql'));
});
beforeEach(async()=>{
 await clock(now);
 await db.exec('truncate billing_candidate.customer_sandbox_receipts,billing_candidate.notification_inbox,billing_candidate.customer_sandbox_window');
 for(const i of [-1,1,7,9]){
   const t=start+i*duration;
   await db.query('insert into billing_candidate.customer_sandbox_receipts values ($1,$2,$3,$4,$5,$6,$7,false,now())',
     [String(100+i),'90',owner,monthly,new Date(t),new Date(t+duration),new Date(t+500)]);
 }
 for(const i of [0,8,9])await db.query("insert into billing_candidate.notification_inbox values ('Sandbox','90',$1,$2,$3)",
   [String(100+i),i===9?'EXPIRED':'DID_RENEW',new Date(start+i*duration+(i===9?duration:-48000))]);
});
after(async()=>db.close());
async function call(i,patch={}){
 const t=start+i*duration;
 const handler=customerSandbox({authenticate:async()=>({account:owner,session}),now:()=>now,
   verify:async()=>({environment:'Sandbox',bundleId:'com.rfgforge.solapath',type:'Auto-Renewable Subscription',
     appAccountToken:owner,inAppOwnershipType:'PURCHASED',productId:monthly,originalTransactionId:'90',
     transactionId:String(100+i),purchaseDate:t,signedDate:t+10,expiresDate:t+duration,...patch}),
   ledger:async(actor,proof)=>(await read('select public.billing_customer_sandbox($1,$2,$3) r',
      [actor.account,actor.session,proof?JSON.stringify(proof):null])).r});
 const response=await handler(new Request('https://fixture.invalid',{method:'POST',headers:{Authorization:'Bearer test','Content-Type':'application/json'},
   body:JSON.stringify({action:'claim',signedTransaction:'mock.signed.proof'})}));
 return {status:response.status,json:await response.json()};
}
test('two gap proofs can finish once, neither grants Family, duplicates are stable',async()=>{
 for(const n of [0,8,0,8]){
   const {status,json}=await call(n);
   assert.equal(status,200);assert.equal(json.sandboxPlan,'free');assert.equal(json.grantsAccess,false);
   assert.equal(json.checkoutEnabled,false);assert.equal(json.transactionId,String(100+n));
 }
 assert.equal(await count(),6);
});
for(const [name,patch] of Object.entries({foreign:{appAccountToken:session},production:{environment:'Production'},other:{productId:monthly+'.other'},wrongLineage:{originalTransactionId:'91'},wrongTransaction:{transactionId:'800'},wrongEnd:{expiresDate:start+duration+5},wrongStart:{purchaseDate:start+1}})){
 test(name+' is rejected',async()=>{assert.equal((await call(0,patch)).status,409);assert.equal(await count(),4)});
}
for(const [name,sql] of Object.entries({
  missingEvent:"delete from billing_candidate.notification_inbox where transaction_id='100'",
  noExpiry:"delete from billing_candidate.notification_inbox where notification_type='EXPIRED'",
  wrongEnvironment:"update billing_candidate.notification_inbox set environment='Production'",
  missingPrevious:"delete from billing_candidate.customer_sandbox_receipts where transaction_id='99'",
  missingNext:"delete from billing_candidate.customer_sandbox_receipts where transaction_id='101'",
  refunded:"insert into billing_candidate.notification_inbox values ('Sandbox','90','100','REFUND',now())",
  openCheckout:"insert into billing_candidate.customer_sandbox_window values(true,now(),now()+interval '10 minutes')",
  active:"update billing_candidate.customer_sandbox_receipts set expires_at='2026-12-18 09:00:00+00' where transaction_id='109'"
})){
 test(name+' fails closed',async()=>{await db.exec(sql);const n=await count();assert.equal((await call(0)).status,409);assert.equal(await count(),n)});
}
test('temporary exception expires even without rollback',async()=>{
 await clock(Date.parse('2026-12-19T06:00:00Z'));assert.equal((await call(0)).status,409);
});
