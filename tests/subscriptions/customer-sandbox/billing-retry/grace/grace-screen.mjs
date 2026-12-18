// Whole-screen rehearsal with the real customer and notification handlers.
// The test runner restores Date.now and the parent rolls back the local ledger.
import assert from 'node:assert/strict';
export const lifecycleFlows=['graceRecovery','graceClockEnd','graceExpiryNotice',
  'graceLateRecovery','graceRevoked','graceLateEvent','graceNoPayment'];
export async function rehearseGrace({t,flow,db,query,source,receipts,now,clock,advance,grace,send,
  tick,render,notify,expectPlan,calls,answers,finished,timers,forbidden}){
  const start=now-30000,term=1800000,deadline=start+term;
  const iso=ms=>new Date(ms).toISOString();
  const expiry=()=>Date.parse(answers.at(-1)[1].expiresAt);
  const lifecycle=async(type,id,when)=>send({transactionId:'12',purchaseDate:start-term,
    expiresDate:start,signedDate:when},{notificationType:type,subtype:undefined,signedDate:when},'',id);
  const pay=async(when,purchase)=>send({purchaseDate:purchase,expiresDate:purchase+term,signedDate:when},
    {signedDate:when},'',15);
  const check=async count=>{
    await db.exec('reset role');
    assert.equal(await receipts(),count);
    const row=await query("select expires_at from billing_candidate.customer_sandbox_receipts where transaction_id='12'");
    assert.equal(row.expires_at.getTime(),start);
    await db.exec('set role service_role');
  };
  const report=async expected=>{
    await db.exec('reset role');
    const sql=source('../grace/follow-grace.sql').split('begin read only;')[1].split('rollback;')[0]
      .replaceAll('statement_timestamp()', "current_setting('fixture.clock')::timestamptz");
    const rows=(await db.exec(sql)).flatMap(r=>r.rows);
    assert.equal(rows.length,1);
    assert.equal(rows[0].observation,expected);
    await db.exec('set role service_role');
  };
  t.mock.method(Date,'now',clock);
  await db.exec('reset role');
  // Synchronize local notice validation to the same moving clock as the UI.
  await db.exec(`do $test$
    declare f record;
    begin
      for f in select pg_get_functiondef(oid) as body from pg_proc
        where pronamespace='billing_candidate'::regnamespace
        and proname in ('record_family_grace','record_sandbox_recovery','record_notification')
      loop execute replace(replace(f.body,'statement_timestamp()', 'current_setting(''fixture.clock'')::timestamptz'),
        'pg_catalog.clock_timestamp()','current_setting(''fixture.clock'')::timestamptz'); end loop;
    end $test$;`);
  await query("update billing_candidate.customer_sandbox_receipts set purchased_at=$1,signed_at=$2 where transaction_id='12'",
    [iso(start-term),iso(start-term+1000)]);
  await db.exec('set role service_role');
  assert.equal(expiry(),start);
  // The server has not yet received the failure at the initial status lookup.
  await tick(30100);expectPlan(false);
  if(flow==='graceLateEvent'){
    await tick(3000);expectPlan(false);
    await tick(12000);expectPlan(false);
  }
  const signed=clock();
  const enter=()=>grace({transaction:{purchaseDate:start-term,expiresDate:start,signedDate:signed},
    renew:{renewalDate:start,gracePeriodExpiresDate:deadline,signedDate:signed},outer:{signedDate:signed}});
  assert.equal(await enter(),200);assert.equal(await enter(),200);
  await tick(flow==='graceLateEvent'?45000:3000);
  expectPlan(true);assert.equal(expiry(),deadline);
  await check(1);await report('awaiting_recovery');
  if(flow==='graceRecovery'){
    // During-grace payment can have the exact same paid end as the grace
    // deadline. The proof and receipt must distinguish the two.
    await advance(15000);
    assert.equal(await pay(clock(),start),200);
    await check(1);await report('proof_awaiting_authenticated_status');
    await render(notify);expectPlan(true);
    assert.equal(expiry(),deadline);await check(2);await report('verified_successor_during_grace');
    await render(notify);await check(2);
  }else if(flow==='graceRevoked'){
    assert.equal(await lifecycle('REVOKE',16,clock()),200);
    await render(notify);expectPlan(false);await check(1);await report('stop_adverse_event');
  }else{
    const delay=deadline-clock()+100;
    if(flow==='graceExpiryNotice'||flow==='graceLateRecovery'){
      // Deliver the expiry notice after the first on-screen deadline check.
      await tick(delay);expectPlan(false);
      assert.equal(await lifecycle('GRACE_PERIOD_EXPIRED',17,deadline),200);
      await tick(3000);expectPlan(false);
    }else{
      await tick(delay);expectPlan(false);
    }
    if(flow==='graceLateRecovery'){
      const payment=clock();
      assert.equal(await pay(payment,payment),200);
      await report('proof_awaiting_authenticated_status');await check(1);
      await tick(12000);expectPlan(true);
      assert.equal(expiry(),payment+term);await check(2);await report('verified_successor_after_grace');
    }else{
      if(flow==='graceNoPayment'){
        await tick(3000);await tick(12000);await tick(45000);assert.equal(timers.size,0);
      }
      expectPlan(false);await check(1);
    }
  }
  assert.ok(calls.every(c=>c==='status'));
  assert.equal(forbidden(),0);assert.deepEqual(finished,[]);
  for(const [code,body] of answers){
    assert.equal(code,200);assert.equal(body.checkoutEnabled,false);assert.equal(body.grantsAccess,false);
  }
}
