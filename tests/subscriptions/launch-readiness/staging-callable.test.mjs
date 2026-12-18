// Run the actual Staging-only SQL inside a fresh in-memory PostgreSQL instance.
// Never issue the expiry RPC against a hosted fixture.
import assert from 'node:assert/strict';
import {test,after} from 'node:test';
import {openBillingFixture} from '../staging-export/billing/sql-fixture.mjs';
import {read} from '../isolated-ledger-fixture.mjs';

const db=await openBillingFixture({currentLedger:true});
after(()=>db.close());
await db.exec('alter table auth.users add column raw_app_meta_data jsonb;');
for(const name of ['staging-family-expiry/migration','staging-family-expiry/device-migration',
 'staging-family-signed-entitlement/notification-migration','staging-family-signed-entitlement/checkout-migration',
 'staging-family-signed-entitlement/renewal-check-migration','staging-family-signed-entitlement/staging-reconcile-resubscription']){
 await db.exec(read(name+'.sql'));
}
const report=async()=> (await db.exec(read('launch-readiness/staging-callable-readback.sql')))[1].rows;
test('the 11 original functions plus the two Staging-only helpers have exact definitions and private search paths',async()=>{
 const result=await report();
 assert.equal(result.length,13);
 assert.deepEqual(result.filter(r=>r.result!=='matched'),[]);
});
const owner=crypto.randomUUID(),other=crypto.randomUUID();
const row=async sql=>(await db.query(sql)).rows[0];
const start='public.start_my_staging_family_expiry_test()';
const view='public.get_my_staging_sandbox_membership()';
async function call(id,fn,role='authenticated'){
 await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id]);
 await db.exec('set role '+role);
 try{return (await row('select '+fn+' as value')).value}
 finally{await db.exec('reset role')}
}
test('Sandbox expiry is confined to the designated account, available window and one use',async()=>{
 await db.exec(`insert into auth.users(id) values ('${owner}'),('${other}');
  update billing_candidate.staging_sandbox_membership_fixture set account_id='${owner}',device_test_until=now()-interval '1 hour',
   device_credentials_at=now();`);
 for(const fn of [start,view])await assert.rejects(call(owner,fn,'anon'),{code:'42501'});
 assert.equal(await call(owner,start),false);
 await db.exec("update billing_candidate.staging_sandbox_membership_fixture set device_test_until=now()+interval '1 hour'");
 assert.equal(await call(other,start),false);
 assert.equal(await call(other,view),null);
 await db.exec('update billing_candidate.feature_enforcement_config set enabled=true');
 assert.equal(await call(owner,start),false);
 await db.exec('update billing_candidate.feature_enforcement_config set enabled=false');
 assert.equal(await call(owner,start),true);
 assert.equal(await call(owner,start),false);
 const value=await call(owner,view);
 assert.equal(value.verifiedApplePurchase,false);
 assert.equal(value.deviceTestAvailable,false);
 assert.equal(await call(other,view),null);
 assert.equal((await row('select public.billing_release_enabled() as enabled')).enabled,false);
 assert.equal((await row("select extract(epoch from expires_at-started_at)::int seconds from billing_candidate.staging_sandbox_membership_fixture")).seconds,90);
});
test('readback detects anonymous execution and unexpected callable overloads',async()=>{
 await db.exec('grant execute on function '+start+' to anon');
 assert.equal((await report()).find(r=>r.routine==='start_my_staging_family_expiry_test').result,'review_access');
 await db.exec("create function public.start_my_staging_family_expiry_test(integer) returns boolean language sql security definer set search_path='' as $$select false$$");
 assert.equal((await report()).filter(r=>r.routine==='start_my_staging_family_expiry_test').length,2);
});
