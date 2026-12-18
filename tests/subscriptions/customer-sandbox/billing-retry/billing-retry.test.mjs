// Offline. Use the branch's real policy modules with synthetic verifier outputs.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import {PGlite} from '@electric-sql/pglite';

const read=name=>readFileSync(new URL(name,import.meta.url),'utf8');
async function load(name){
  const compiled=await build({entryPoints:[fileURLToPath(new URL('../../'+name,import.meta.url))],
    bundle:true,write:false,format:'esm',platform:'node'});
  return import('data:text/javascript;base64,'+Buffer.from(compiled.outputFiles[0].text).toString('base64'));
}
test('Sandbox only, verified Family renewal evidence',async()=>{
  const {classifyNotification:classify}=await load('notification-policy.ts');
  assert.equal(await (async()=>{
const bundleId='com.rfgforge.solapath',now=1800000000000;
const cases=[
  ['DID_FAIL_TO_RENEW',undefined,'retry'],
  ['DID_FAIL_TO_RENEW',null,'retry'],
  ['DID_FAIL_TO_RENEW','GRACE_PERIOD','grace'],
  ['DID_RENEW','BILLING_RECOVERY','recovery'],
  ['DID_RENEW',undefined,undefined],
  ['DID_RENEW','GRACE_PERIOD',undefined],
  ['DID_FAIL_TO_RENEW','UNKNOWN',undefined],
  ['DID_FAIL_TO_RENEW','BILLING_RECOVERY',undefined],
  ['GRACE_PERIOD_EXPIRED',undefined,undefined],
  ['REFUND',undefined,undefined],
  ['DID_FAIL_TO_RENEW',undefined,undefined,{inAppOwnershipType:'FAMILY_SHARED'}],
  ['DID_FAIL_TO_RENEW','GRACE_PERIOD',undefined,{productId:bundleId+'.plus.monthly'}],
  ['DID_RENEW','BILLING_RECOVERY',undefined,{multiSeatInfo:{}}],
  ['DID_FAIL_TO_RENEW',undefined,undefined,{},'Production'],
  ['DID_RENEW','BILLING_RECOVERY',undefined,{},'Production'],
  ['DID_FAIL_TO_RENEW','GRACE_PERIOD','reject',{environment:'Production'}],
  ['DID_RENEW','BILLING_RECOVERY','reject',{bundleId:'other'}],
  ['DID_FAIL_TO_RENEW','garbage','reject'],
  ['DID_RENEW','BILLING_RECOVERY','reject',{},'Sandbox','outer'],
  ['DID_FAIL_TO_RENEW','GRACE_PERIOD','reject',{},'Sandbox','inner']
];
for(const [notificationType,subtype,expected,change={},environment='Sandbox',bad] of cases){
  const data={environment,bundleId,appAppleId:6803636196,signedTransactionInfo:'abc.def.ghi'};
  const verifier={
    async verifyAndDecodeNotification(){
      if(bad==='outer')throw Error('bad signature');
      return {version:'2.0',notificationUUID:'00000000-0000-4000-8000-000000000001',signedDate:now,notificationType,subtype,data};
    },
    async verifyAndDecodeTransaction(){
      if(bad==='inner')throw Error('bad signature');
      return {environment,bundleId,type:'Auto-Renewable Subscription',inAppOwnershipType:'PURCHASED',
        productId:bundleId+'.family.monthly',transactionId:'42',originalTransactionId:'41',signedDate:now,...change};
    }
  };
  let actual;
  try {
    const event=await classify({signedPayload:'abc.def.ghi'},verifier,{environment,appAppleId:6803636196,nowMs:now});
    actual=event.sandboxBillingPhase;
    if(actual && (event.kind!=='reconcile'||event.transactionId!=='42'||event.originalTransactionId!=='41'))actual='wrong binding';
  }catch(error){
    if(!['invalid_apple_notification','bad signature'].includes(error.message))throw error;
    actual='reject';
  }
  if(actual!==expected)throw Error(JSON.stringify({notificationType,subtype,expected,actual,change,environment}));
}
return cases.length;
  })(),20);
});
test('purchaser access during retry, verified grace and recovery',async()=>{
  const {evaluatePurchaserSnapshot:snapshot}=await load('entitlement-policy.ts');
  const {evaluateVerifiedGrace:grace}=await load('billing-grace-policy.ts');
  assert.equal(await (async()=>{
const day=86400000, now=1800000000000;
const accountId='aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',productId='com.rfgforge.solapath.family.monthly';
const originalTransactionId='41', environment='Production';
const tx={environment,bundleId:'com.rfgforge.solapath',type:'Auto-Renewable Subscription',inAppOwnershipType:'PURCHASED',
  transactionId:'42',originalTransactionId,appAccountToken:accountId,productId,purchaseDate:now-30*day,expiresDate:now,signedDate:now,price:9990};
const ctx={accountId,boundOriginalTransactionId:originalTransactionId,appleStatus:4,observedAtMs:now,nowMs:now,maximumSnapshotAgeMs:60000};
const renewal={environment,originalTransactionId,productId,isInBillingRetryPeriod:true,renewalDate:now,signedDate:now,gracePeriodExpiresDate:now+3*day};
const config={enabled:true,days:3,renewals:'paid_only'};
const cases=[
  ['verified_grace'],['disabled',{},{},{},{enabled:false}],['not_grace',{},{appleStatus:3}],
  ['not_grace',{},{appleStatus:5}],['not_grace',{revocationDate:now}],['not_grace',{isUpgraded:true}],
  ['not_grace',{environment:'Sandbox'}],['not_grace',{},{nowMs:now+60001}],['not_paid',{price:0}],
  ['not_paid',{offerDiscountType:'FREE_TRIAL'}],['invalid_renewal',{},{},{environment:'Sandbox'}],
  ['invalid_renewal',{},{},{originalTransactionId:'123'}],['invalid_renewal',{},{},{renewalDate:now-1}],
  ['invalid_renewal',{},{},{gracePeriodExpiresDate:now+3*day+1}],
  ['invalid_renewal',{},{},{isInBillingRetryPeriod:false}],['invalid_renewal',{},{},{productId:'wrong'}],
  ['expired_grace',{},{nowMs:now+3*day,observedAtMs:now+3*day}],
  ['verification_unavailable',{},{},{},{},true]
];
for(const [expected,change,contextPatch,renewalPatch,configPatch,bad] of cases){
 const d=await grace({...tx,...change},{...ctx,...contextPatch},'abc.def.ghi',{...config,...configPatch},async()=>{
   if(bad)throw Error('signature failure');
   return {...renewal,...renewalPatch};
 });
 if((d.eligible?d.basis:d.reason)!==expected || (d.eligible&&(d.plan!=='family'||d.expiresAtMs!==now+3*day)))throw Error(expected);
}
const recovered={...tx,transactionId:'43',purchaseDate:now+day,signedDate:now+day,expiresDate:now+31*day};
const checks=[
 [tx,3,'billing_retry'],[tx,1,'expired'],[recovered,1,'family'],[recovered,5,'revoked'],
 [{...recovered,appAccountToken:'foreign'},1,'account_mismatch'],[{...recovered,originalTransactionId:'88'},1,'account_mismatch']
];
for(const [proof,appleStatus,expected] of checks){
 const d=snapshot(proof,{...ctx,appleStatus,observedAtMs:now+day,nowMs:now+day});
 if((d.eligible?d.plan:d.reason)!==expected)throw Error(expected);
}
return checks.length+cases.length;
  })(),24);
});
test('readback requires matched evidence and excludes unrelated transactions',async t=>{
  const db=new PGlite();
  t.after(()=>db.close());
  const fixture=(gate,synthetic,scenario)=>'begin read only;\n'+synthetic.replace('__SCENARIO__',scenario)+gate.slice(gate.indexOf('periods as (')).replace('billing_candidate.notification_inbox i','(select *,signed_at as received_at from mock_inbox) i').replace('billing_candidate.sandbox_retry_evidence d','mock_phase d').replace(/access_now as \([\s\S]*?\), facts as/,'access_now as (select * from mock_access), facts as').replace('billing_candidate.customer_sandbox_window','(select 1 where false) empty_window').replace(/billing_candidate.release_enabled\(\) is false[\s\S]*? as isolated,/,'true as isolated,');
  const cases={
  "initial": "initial_family",
  "retry": "retry_free",
  "grace": "stop_grace_requires_verified_deadline",
  "missing": "inconclusive",
  "recovered": "recovered_family",
  "foreign": "waiting_or_inconclusive",
  "refunded": "waiting_or_inconclusive",
  "ordinary": "waiting_or_inconclusive",
  "wrong_event": "waiting_or_inconclusive",
  "late_failure": "waiting_or_inconclusive",
  "no_failure": "waiting_or_inconclusive",
  "notice_only": "waiting_or_inconclusive"
};
  for(const [scenario,expected] of Object.entries(cases)){
    const query=fixture(read('readback.sql'),read('scenarios.sql.txt'),scenario);
    const result=(await db.exec(query)).find(r=>r.rows.length);
    assert.equal(result.rows.length,1);
    assert.equal(result.rows[0].observation,expected,scenario);
  }
});

test('Staging retry writer is atomic, idempotent and service-only',async t=>{
  const db=new PGlite();
  t.after(()=>db.close());
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema billing_candidate;
    grant usage on schema billing_candidate to service_role;
    create function billing_candidate.release_enabled() returns boolean language sql as 'select false';
    create table billing_candidate.customer_sandbox_window(singleton boolean);
    create table billing_candidate.staging_sandbox_membership_fixture as select true as singleton;
    create table billing_candidate.feature_enforcement_config as select true as singleton, false as enabled;
    create table billing_candidate.purchase_binding_config as table billing_candidate.feature_enforcement_config;
    create table billing_candidate.grace_config as table billing_candidate.feature_enforcement_config;
    ${read('../../notification-inbox.sql')}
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
$function$

  `);
  await db.exec(read('install.sql'));
  const call=async(n,type,phase,hash='a')=>(await db.query(
    "select public.billing_record_sandbox_retry($1,$2,'2026-01-01Z',$3,'reconcile','41','42',$4) as result",
    ['00000000-0000-4000-8000-'+String(n).padStart(12,'0'),hash.repeat(64),type,phase])).rows[0].result;
  for(const role of ['anon','authenticated']){
    await db.exec('set role '+role);
    await assert.rejects(call(1,'DID_FAIL_TO_RENEW','retry'),/permission denied/);
    await db.exec('reset role');
  }
  await db.exec('set role service_role');
  assert.equal(await call(1,'DID_FAIL_TO_RENEW','retry'),'stored');
  assert.equal(await call(1,'DID_FAIL_TO_RENEW','retry'),'already_stored');
  assert.equal(await call(1,'DID_FAIL_TO_RENEW','retry','b'),'conflict');
  await assert.rejects(call(1,'DID_FAIL_TO_RENEW','grace'),/Inconsistent Sandbox/);
  assert.equal(await call(2,'DID_RENEW','retry'),'conflict');
  assert.equal(await call(2,'DID_RENEW','recovery'),'stored');
  assert.equal(await call(3,'DID_FAIL_TO_RENEW','grace'),'stored');
  await db.exec('reset role');
  await db.exec("create or replace function billing_candidate.release_enabled() returns boolean language sql as 'select true'");
  assert.equal(await call(4,'DID_RENEW','recovery'),'unknown');
  assert.equal((await db.query('select count(*)::int as n from billing_candidate.notification_inbox')).rows[0].n,3);
  assert.deepEqual((await db.query('select phase from billing_candidate.sandbox_retry_evidence order by notification_id')).rows.map(r=>r.phase),['retry','recovery','grace']);
});
