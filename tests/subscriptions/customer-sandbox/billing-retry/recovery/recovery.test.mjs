// Run with Node 24 and the offline network guard. All identity and Apple
// verification inputs are synthetic. Use the real receiver, classifier and SQL.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import {build} from 'esbuild';
import {fileURLToPath} from 'node:url';
import { customerSandbox } from '../../handler.ts';

const source=name=>readFileSync(new URL(name,import.meta.url),'utf8');
const withGrace=new URL(import.meta.url).searchParams.has('grace');
const built=await build({entryPoints:[fileURLToPath(new URL(withGrace?'../grace/recovery.ts':'recovery.ts',import.meta.url))],
  bundle:true,write:false,format:'esm',platform:'node',
  plugins:[{name:'assemble-policy',setup(b){
    b.onResolve({filter:/production-notification-http/},()=>({path:fileURLToPath(new URL('production-notification-http.ts',import.meta.url))}));
    b.onResolve({filter:/notification-policy\.ts$/},()=>({path:fileURLToPath(new URL('../../../notification-policy.ts',import.meta.url))}));
  }}]});
const {recoveryReceiver}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].text).toString('base64'));
const db=new PGlite();
const query=async(sql,args=[])=>(await db.query(sql,args)).rows[0];
const install=source('../../install.sql');
const owner=install.match(/p_account is distinct from '([0-9a-f-]{36})'::uuid/)[1];
const session='00000000-0000-4000-8000-000000000001';
const now=Date.now(), iso=delta=>new Date(now+delta).toISOString();
const app={environment:'Sandbox',bundleId:'com.rfgforge.solapath'};
const tx={...app,originalTransactionId:'11',transactionId:'13',appAccountToken:owner,
  inAppOwnershipType:'PURCHASED',type:'Auto-Renewable Subscription',productId:app.bundleId+'.family.monthly',
  transactionReason:'RENEWAL',purchaseDate:now-10000,expiresDate:now+1790000,signedDate:now-9000};
const status=async(account=owner,id=session)=>(await query('select public.billing_recover_sandbox_status($1,$2) as m',[account,id])).m;
const inspect=async(proof=null)=>(await query('select public.billing_customer_sandbox($1,$2,$3) as m',[owner,session,proof])).m;
const receipts=async()=>Number((await query('select count(*) as n from billing_candidate.customer_sandbox_receipts')).n);
const uuid=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const fail=async(phase='retry')=>query("select public.billing_record_sandbox_retry($1,$2,$3,'DID_FAIL_TO_RENEW','reconcile','11','12',$4)",[uuid(1),'a'.repeat(64),iso(-180000),phase]);
const event=async(type,id='13')=>query("select public.billing_record_sandbox_lifecycle($1,$2,$3,$4,'reconcile','11',$5)",[uuid(3),'d'.repeat(64),iso(-1000),type,id]);
const send=async(change={},outer={},bad='',n=2)=>{
  const verifier={
    async verifyAndDecodeNotification(){
      if(bad==='outer')throw Error('outer');
      return {version:'2.0',notificationUUID:uuid(n),notificationType:'DID_RENEW',subtype:'BILLING_RECOVERY',
        signedDate:now-8000,data:{...app,signedTransactionInfo:'inner.test.signature'},...outer};
    },
    async verifyAndDecodeTransaction(){if(bad==='inner')throw Error('inner');return {...tx,...change}}
  };
  let error;
  const handler=recoveryReceiver(verifier,async(name,args)=>{
    try{
      assert.ok(['billing_record_sandbox_recovery','billing_record_sandbox_retry','billing_record_sandbox_lifecycle'].includes(name));
      assert.ok(!JSON.stringify(args).includes('signature'));
      const cols=Object.keys(args).map((k,i)=>k+' => $'+(i+1)).join(',');
      return (await query('select public.'+name+'('+cols+') as outcome',Object.values(args))).outcome;
    }catch(e){error=e;throw e}
  });
  const res=await handler(new Request('https://example.invalid',{method:'POST',headers:{'content-type':'application/json'},
    body:JSON.stringify({signedPayload:'outer.test.signature'+n})}));
  if(error)throw error;
  return res.status;
};
before(async()=>{
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth; create schema billing_candidate;
    grant usage on schema billing_candidate to service_role;
    create table auth.users(id uuid primary key,raw_app_meta_data jsonb);
    create table billing_candidate.staging_sandbox_membership_fixture(singleton boolean,account_id uuid);
    create function billing_candidate.release_enabled() returns boolean language sql as 'select false';
    create function billing_candidate.check_active_session(uuid,uuid) returns boolean language sql
      as $$select $2='${session}'::uuid$$;
    insert into auth.users values ('${owner}','{"solapath_fixture":"staging-family-expiry-v1"}');
    insert into billing_candidate.staging_sandbox_membership_fixture values (true,'${owner}');
    ${['feature_enforcement','purchase_binding','grace'].map(k =>
      'create table billing_candidate.'+k+'_config as select true as singleton,false as enabled;').join('\n')}
    ${source('../../../notification-inbox.sql')}
    ${install}
CREATE OR REPLACE FUNCTION public.billing_record_sandbox_lifecycle(p_id uuid, p_hash text, p_signed timestamp with time zone, p_type text, p_kind text, p_original text, p_transaction text)
 RETURNS text
 LANGUAGE sql
 SET search_path TO ''
AS $function$
  SELECT CASE WHEN billing_candidate.release_enabled() IS FALSE
    THEN billing_candidate.record_notification(
      'Sandbox', p_id, p_hash, p_signed, p_type, p_kind, p_original, p_transaction
    )
    ELSE 'unknown'
  END;
$function$;
  `);
  await db.exec(source('../install.sql'));
  await db.exec(source('install.sql'));
  if(withGrace)await db.exec(source('../grace/install.sql'));
  const guard=(await db.exec(source('verify.sql'))).find(r=>r.rows.length).rows[0];
  assert.deepEqual(guard,{scoped_routines:true,private_table:true,pending_or_historical:0,receipts:0,windows:0,isolated:true});
});
after(()=>db.close());
beforeEach(async()=>{
  await db.exec(`reset role;
    truncate billing_candidate.customer_sandbox_receipts,billing_candidate.notification_inbox,billing_candidate.customer_sandbox_window cascade;
    update billing_candidate.grace_config set enabled=false;
    insert into billing_candidate.customer_sandbox_receipts values
      ('12','11','${owner}','${tx.productId}','${iso(-1980000)}','${iso(-180000)}','${iso(-1979000)}',false,'${iso(-1978000)}');`);
});

test('recovery is session-bound, idempotent and ends at the verified expiry',async()=>{
  await db.exec('set role service_role');
  await fail();
  assert.equal(await send(),200);
  assert.equal(await send(),200);
  assert.equal(await receiptsAsOwner(),1);
  assert.equal((await inspect()).plan,'free');
  assert.equal((await status(session)).status,'denied');
  assert.equal((await status(owner,owner)).status,'denied');
  assert.equal(await receiptsAsOwner(),1);
  const handler=customerSandbox({authenticate:async()=>({account:owner,session}),ledger:async()=>status(),verify:async()=>{throw Error('unexpected verification')}});
  const response=await handler(new Request('https://example.invalid',{method:'POST',headers:{authorization:'Bearer test','content-type':'application/json'},body:'{"action":"status"}'}));
  assert.equal(response.status,200);
  const plan=await response.json();
  assert.equal(plan.grantsAccess,false);
  assert.equal(plan.checkoutEnabled,false);
  assert.equal(plan.sandboxPlan,'family');
  assert.equal(Date.parse(plan.expiresAt),tx.expiresDate);
  assert.equal((await status()).plan,'family');
  assert.equal(await send(),200);
  assert.equal(await receiptsAsOwner(),2);
  assert.equal((await inspect({...app,account:owner,transaction:'13',original:'11',product:tx.productId,
    purchased:iso(-10000),signed:iso(-9000),expires:iso(1790000),invalidated:false})).status,'already_recorded');
  await event('REFUND');
  assert.equal((await status()).plan,'free');
  assert.equal(await receiptsAsOwner(),2);
});
async function receiptsAsOwner(){
  await db.exec('reset role');
  const count=await receipts();
  await db.exec('set role service_role');
  return count;
}
test('out of order requests wait for matched retry',async()=>{
  await send();assert.equal((await status()).plan,'free');
  await fail();assert.equal((await status()).plan,'family');
});
for(const [label,change] of Object.entries({
  foreign:{appAccountToken:session},missing:{appAccountToken:null},wrongSeries:{originalTransactionId:'99'},
  refunded:{revocationDate:now-4000},upgrade:{isUpgraded:true},unowned:{inAppOwnershipType:'FAMILY_SHARED'},
  overlap:{purchaseDate:now-200000},expired:{expiresDate:now-1},future:{purchaseDate:now+1000},
  signedEarly:{signedDate:now-11000},repurchase:{transactionReason:'PURCHASE'},old:{transactionId:'12'},
  wrongProduct:{productId:app.bundleId+'.plus.monthly'}
})) test('no receipt for '+label,async()=>{
  await fail();assert.equal(await send(change),200);assert.equal((await status()).plan,'free');assert.equal(await receipts(),1);
});
for(const bad of ['inner','outer']) test('reject invalid '+bad+' signature',async()=>{
  await fail();assert.equal(await send({}, {},bad),503);
  assert.equal((await status()).plan,'free');assert.equal(await receipts(),1);
});
for(const reason of ['grace','graceEnabled','REFUND','REVOKE','EXPIRED','priorRefund','retryAgain','ambiguous','checkout','ordinary','unbound','invalidated','newer']){
  test('stop for '+reason,async()=>{
    await fail(reason==='grace'?'grace':'retry');
    if(reason==='unbound')await db.exec('delete from billing_candidate.customer_sandbox_receipts');
    await send({},reason==='ordinary'?{subtype:undefined}:{});
    if(reason==='checkout')await db.exec("insert into billing_candidate.customer_sandbox_window values(true,now(),now()+interval '1 minute')");
    if(reason==='graceEnabled')await db.exec('update billing_candidate.grace_config set enabled=true');
    if(reason==='invalidated')await db.exec('update billing_candidate.customer_sandbox_receipts set invalidated=true');
    if(reason==='ambiguous')await send({transactionId:'14'},{},'',4);
    if(reason==='newer')await db.exec("insert into billing_candidate.customer_sandbox_receipts select '14',original_id,account_id,product_id,purchased_at+interval '1 second',expires_at,signed_at,true,recorded_at from billing_candidate.customer_sandbox_receipts");
    if(reason==='priorRefund')await event('REFUND','12');
    if(reason==='retryAgain')await event('DID_FAIL_TO_RENEW');
    if(['REFUND','REVOKE','EXPIRED'].includes(reason))await event(reason);
    const count=await receipts();
    assert.notEqual((await status()).plan,'family'); assert.equal(await receipts(),count);
  });
}
for(const role of ['anon','authenticated'])test('no RPC access for '+role,async()=>{
  await db.exec('set role '+role);
  await assert.rejects(status(),/permission denied/);
  await assert.rejects(send(),/permission denied/);
});

test('late proof must not recreate an expired period',async()=>{
  await fail();await send();
  await db.exec("update billing_candidate.sandbox_recovery_proofs set expires_at=now()-interval '1 second'");
  assert.equal((await status()).plan,'free');
  assert.equal(await receipts(),1);
});
test('conflicting replay cannot change signed times',async()=>{
  await fail();await send();
  await assert.rejects(send({expiresDate:tx.expiresDate+86400000}),/Conflicting recovery proof/);
  assert.equal(Date.parse((await status()).expiresAt),tx.expiresDate);
});
test('no raw JWS, user token or direct service table access',async()=>{
  await fail();await send();
  const row=await query('select * from billing_candidate.sandbox_recovery_proofs');
  assert.deepEqual(Object.keys(row).sort(),['environment','expires_at','notification_id','prior_transaction','purchased_at','signed_at']);
  await db.exec('set role service_role');
  await assert.rejects(receipts(),/permission denied/);
  await assert.rejects(query('select * from billing_candidate.sandbox_recovery_proofs'),/permission denied/);
});
test('multiple accounts may not anchor the same renewal series',async()=>{
  await fail();await send();
  await db.exec(`insert into auth.users values ('${session}','{}');
    insert into billing_candidate.customer_sandbox_receipts select '17',original_id,'${session}',product_id,purchased_at,expires_at,signed_at,false,recorded_at from billing_candidate.customer_sandbox_receipts;`);
  assert.equal((await status()).plan,'free');
  assert.equal(await receipts(),2);
});
test('observer reports evidence without consuming proof or granting access',async()=>{
  const observe=async()=>(await db.exec(source('observe.sql'))).find(x=>x.rows.length).rows[0].observation;
  await fail();
  assert.equal(await observe(),'awaiting_recovery');
  await send();
  assert.equal(await observe(),'proof_awaiting_authenticated_status');
  assert.equal(await receipts(),1);
  await status();
  assert.equal(await observe(),'receipt_matches_verified_times');
});
test('an earlier recovered period is a valid anchor but cannot satisfy a second retry by itself',async()=>{
  // The first recovery and its device claim predate deployment of the proof table.
  // No second purchase, new series, or open checkout is involved.
  await query(`select public.billing_record_sandbox_retry($1,$2,$3,'DID_FAIL_TO_RENEW','reconcile','11','10','retry')`,
    [uuid(6),'f'.repeat(64),iso(-2100000)]);
  await query(`select public.billing_record_sandbox_retry($1,$2,$3,'DID_RENEW','reconcile','11','12','recovery')`,
    [uuid(7),'e'.repeat(64),iso(-1979500)]);
  assert.equal((await status()).plan,'free');
  await fail();
  assert.equal((await status()).plan,'free');
  assert.equal(await receipts(),1);
  assert.equal(await send(),200);
  assert.equal(await receipts(),1);
  const recovered=await status();
  assert.equal(recovered.plan,'family');
  assert.equal(recovered.checkoutEnabled,false);
  assert.equal(Date.parse(recovered.expiresAt),tx.expiresDate);
  assert.equal(await receipts(),2);
  assert.equal((await query('select prior_transaction from billing_candidate.sandbox_recovery_proofs')).prior_transaction,'12');
});
if(withGrace){
  const {register}=await import('../grace/scenarios.mjs');
  register({db,owner,session,status,inspect,query,receipts,iso,now,tx,app,uuid,event,send,source,recoveryReceiver});
}
test('restoring original endpoints leaves previous evidence and receipts intact',async()=>{
  await fail();await send();
  await db.exec(source('disable.sql'));
  assert.equal((await inspect()).plan,'free');
  await assert.rejects(status(),/does not exist/);
  assert.equal(await receipts(),1);
  assert.equal((await query('select count(*)::int as n from billing_candidate.sandbox_retry_evidence')).n,2);
  assert.equal((await query('select count(*)::int as n from billing_candidate.sandbox_recovery_proofs')).n,1);
});
