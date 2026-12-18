// Node 24, @electric-sql/pglite. In-memory only. No Apple or hosted calls.
// Exercise the real classifier and the upgraded receipt routine. Stub signature
// verification, the inbox writer, session lookup and disabled feature switches.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { processNotification } from '../notification-policy.ts';
import { customerSandbox } from './handler.ts';

const db = new PGlite();
const source = name => readFileSync(new URL(name, import.meta.url), 'utf8');
const install = source('install.sql');
const owner = install.match(/p_account is distinct from '([0-9a-f-]{36})'::uuid/)[1];
const session = '00000000-0000-4000-8000-000000000001';
const app = { environment:'Sandbox', bundleId:'com.rfgforge.solapath' };
const product = app.bundleId + '.family.monthly';
const now = Date.now();
const iso = offset => new Date(now + offset).toISOString();
const proof = { ...app, account:owner, original:'10', transaction:'11', product,
  purchased:iso(-60000), signed:iso(-50000), expires:iso(600000), invalidated:false };
const query = async (sql,args=[]) => (await db.query(sql,args)).rows[0];
const check = async (claim=null, account=owner) =>
  (await query('select public.billing_customer_sandbox($1,$2,$3) as result',
    [account,session,claim && JSON.stringify(claim)])).result;
async function expectPlan(plan, claim) {
  const state = await check(claim);
  assert.equal(state.plan, plan);
  assert.equal(state.checkoutEnabled, false);
  if (plan === 'free') assert.equal(state.expiresAt, null);
  else assert.equal(Date.parse(state.expiresAt), Date.parse(proof.expires));
  return state.status;
}

before(async () => {
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth; create schema billing_candidate;
    create table auth.users(id uuid primary key,raw_app_meta_data jsonb);
    create table billing_candidate.staging_sandbox_membership_fixture(singleton boolean,account_id uuid);
    create function billing_candidate.release_enabled() returns boolean language sql as 'select false';
    create function billing_candidate.check_active_session(uuid,uuid) returns boolean language sql
      as $$select $2='${session}'::uuid$$;
    create table billing_candidate.notification_inbox(environment text,original_transaction_id text,
      transaction_id text,notification_type text,signed_at timestamptz);
    insert into auth.users values ('${owner}','{"solapath_fixture":"staging-family-expiry-v1"}');
    insert into billing_candidate.staging_sandbox_membership_fixture values (true,'${owner}');
    ${['feature_enforcement','purchase_binding','grace'].map(k =>
      'create table billing_candidate.'+k+'_config as select true as singleton,false as enabled;').join('\n')}
  `);
  await db.exec(install);
  // The clean install already includes the Family Monthly period fix.
  assert.equal((await query(`select md5(prosrc) as hash from pg_proc where
    oid='billing_candidate.customer_sandbox(uuid,uuid,jsonb)'::regprocedure`)).hash,
    '62244828ac954beff4aa8db5c5a47efa');
});
after(async () => db.close());
beforeEach(async () => {
  await db.exec('truncate billing_candidate.customer_sandbox_receipts,billing_candidate.notification_inbox');
});

async function send(type, tx={}, expected=200, kind='reconcile') {
  const code = await processNotification({signedPayload:'outer.test.signature'}, {
    async verifyAndDecodeNotification() {
      return {version:'2.0',notificationUUID:'00000000-0000-4000-8000-000000000010',
        notificationType:type,signedDate:now,data:{...app,signedTransactionInfo:'inner.test.signature'}};
    },
    async verifyAndDecodeTransaction() {
      return {...app,productId:product,transactionId:proof.transaction,originalTransactionId:proof.original,
        signedDate:now,type:'Auto-Renewable Subscription',inAppOwnershipType:'PURCHASED',...tx};
    }
  }, {environment:'Sandbox',nowMs:now}, async event => {
    assert.equal(event.kind,kind);
    if(kind==='manual_review'){
      assert.equal(event.transactionId,undefined);
      assert.equal(event.originalTransactionId,undefined);
    }
    await db.query('insert into billing_candidate.notification_inbox values ($1,$2,$3,$4,$5)',
      [event.environment,event.originalTransactionId,event.transactionId,event.notificationType,
       new Date(event.signedAtMs).toISOString()]);
    return 'stored';
  });
  assert.equal(code, expected);
}

for (const type of ['REFUND','REVOKE','EXPIRED']) {
  test(type+' removes the active period and stale replay cannot restore it',async()=>{
    assert.equal(await expectPlan('family',proof),'recorded');
    await send(type);
    await expectPlan('free');
    assert.equal(await expectPlan('free',proof),'already_recorded');
    assert.equal((await query('select count(*)::int as n from billing_candidate.customer_sandbox_receipts')).n,1);
  });
  test(type+' before the device receipt blocks activation',async()=>{
    await send(type);
    assert.equal(await expectPlan('free',proof),'recorded');
    await expectPlan('free');
  });
  test(type+' for an unrelated series leaves Family intact',async()=>{
    await expectPlan('family',proof);
    await send(type,{originalTransactionId:'20',transactionId:'21'});
    await expectPlan('family');
  });
}
test('a delayed refund for the prior period does not cancel its successor',async()=>{
  await expectPlan('family',proof);
  await send('REFUND',{transactionId:'10'});
  await expectPlan('family');
});
test('refund of latest transaction cannot expose an older overlapping receipt',async()=>{
  await check({...proof,transaction:'10',purchased:iso(-120000),signed:iso(-110000)});
  await expectPlan('family',proof);
  await send('REFUND');
  await expectPlan('free');
});
test('a revoked receipt stays invalid after stale replay even without a notice',async()=>{
  await expectPlan('family',proof);
  await expectPlan('free',{...proof,invalidated:true,signed:iso(-1000)});
  await expectPlan('free',proof);
});
test('a production transaction in a Sandbox notice cannot change access',async()=>{
  await expectPlan('family',proof);
  await send('REFUND',{environment:'Production'},400);
  await expectPlan('family');
});
test('unrelated caller and mismatched account proof cannot claim Family',async()=>{
  assert.equal((await check(proof,session)).status,'denied');
  assert.equal((await check({...proof,account:session})).status,'rejected');
  await expectPlan('free');
});

// Pass only synthetic verifier output through the HTTP adapter. This covers
// response shape and status codes without inferring causes from live POST sizes.
async function request(tx, code=200) {
  const handle = customerSandbox({
    authenticate:async()=>({account:owner,session}),
    ledger:(actor,claim)=>check(claim,actor.account),
    now:()=>now,
    verify:async()=>({...app,appAccountToken:owner,type:'Auto-Renewable Subscription',
      inAppOwnershipType:'PURCHASED',productId:product,originalTransactionId:proof.original,
      transactionId:proof.transaction,purchaseDate:Date.parse(proof.purchased),
      expiresDate:Date.parse(proof.expires),signedDate:now,...tx})
  });
  const response = await handle(new Request('https://example.invalid',{
    method:'POST',headers:{authorization:'Bearer fixture','content-type':'application/json'},
    body:JSON.stringify(tx ? {action:'claim',signedTransaction:'test.payload.signature'} : {action:'status'})
  }));
  assert.equal(response.status,code);
  assert.equal(response.headers.get('cache-control'),'no-store');
  const result = await response.json();
  if (code === 200) {
    assert.equal(result.grantsAccess,false);
    assert.equal(result.checkoutEnabled,false);
  } else assert.deepEqual(result,{status:'unavailable'});
  return result;
}

test('status returns Free after an unseen expired claim gets HTTP 409',async()=>{
  await request({expiresDate:now-1000},409);
  assert.equal((await request()).sandboxPlan,'free');
  assert.equal((await query('select count(*)::int as n from billing_candidate.customer_sandbox_receipts')).n,0);
});
test('a valid claim followed by a refund yields Free on status and retry',async()=>{
  assert.equal((await request({})).sandboxPlan,'family');
  await send('REFUND');
  assert.equal((await request()).sandboxPlan,'free');
  const replay = await request({});
  assert.equal(replay.status,'already_recorded');
  assert.equal(replay.sandboxPlan,'free');
});
test('revoked signed transaction without notification removes Family via claim',async()=>{
  assert.equal((await request({})).sandboxPlan,'family');
  assert.equal((await request({revocationDate:now-500})).sandboxPlan,'free');
  assert.equal((await request({})).sandboxPlan,'free');
  assert.equal((await request()).sandboxPlan,'free');
});
test('conflicting period dates return HTTP 409 without replacing verified dates',async()=>{
  await request({});
  await request({expiresDate:now+900000},409);
  assert.equal(Date.parse((await request()).expiresAt),Date.parse(proof.expires));
});
for(const decision of ['REFUND','REFUND_DECLINED']){
  test('Family remains during review and follows '+decision,async()=>{
    assert.equal((await request({})).sandboxPlan,'family');
    await send('DID_CHANGE_RENEWAL_STATUS');
    await send('CONSUMPTION_REQUEST',{},200,'manual_review');
    assert.equal((await request()).sandboxPlan,'family');
    await send(decision,{},200,decision==='REFUND'?'reconcile':'manual_review');
    const expected=decision==='REFUND'?'free':'family';
    assert.equal((await request()).sandboxPlan,expected);
    assert.equal((await request({})).sandboxPlan,expected);
    assert.equal((await query('select count(*)::int as n from billing_candidate.customer_sandbox_receipts')).n,1);
  });
}
