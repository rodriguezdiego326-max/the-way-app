import {comparePhone} from './compare-phone-363.mjs';
import {trackPeriod} from './track-period-363.mjs';
import {earliest,preflight} from './preflight-363.mjs';
import {registerScreen} from './screen-cases.mjs';
import {registerHistory} from './history-cases.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';

export function register({db,owner,session,status,inspect,query,receipts,iso,now,tx,app,uuid,event,send,source,recoveryReceiver}){
  const paid={...tx,transactionId:'12',purchaseDate:now-1980000,expiresDate:now-180000,price:9990,signedDate:now-179900};
  const renewal={environment:'Sandbox',originalTransactionId:'11',productId:paid.productId,
    appAccountToken:owner,renewalDate:paid.expiresDate,gracePeriodExpiresDate:now+1620000,
    signedDate:now-179900,isInBillingRetryPeriod:true};
  const signed='renewal.test.data';
  async function grace({transaction={},renew={},data={},outer={},bad='',id=9}={}){
    const verifier={
      async verifyAndDecodeNotification(){
        if(bad==='outer')throw Error('outer');
        return {version:'2.0',notificationUUID:uuid(id),signedDate:now-179800,
          notificationType:'DID_FAIL_TO_RENEW',subtype:'GRACE_PERIOD',
          data:{...app,signedTransactionInfo:'inner.test.data',signedRenewalInfo:signed,status:4,...data},...outer};
      },
      async verifyAndDecodeTransaction(input){
        if(bad==='inner'||input!=='inner.test.data')throw Error('inner');
        return {...paid,...transaction};
      },
      async verifyAndDecodeRenewalInfo(input){
        if(bad==='renewal'||input!==signed)throw Error('renewal');
        return {...renewal,...renew};
      }
    };
    let failure;
    const handler=recoveryReceiver(verifier,async(name,args)=>{
      try{
        assert.ok(['billing_record_family_grace','billing_record_sandbox_retry','billing_record_sandbox_lifecycle'].includes(name));
        assert.equal(JSON.stringify(args).includes('.test.data'),false);
        const cols=Object.keys(args).map((k,i)=>k+' => $'+(i+1)).join(',');
        return (await query('select public.'+name+'('+cols+') as outcome',Object.values(args))).outcome;
      }catch(e){failure=e;throw e}
    });
    const res=await handler(new Request('https://example.invalid',{method:'POST',headers:{'content-type':'application/json'},
      body:JSON.stringify({signedPayload:'outer.test.data'+id})}));
    if(failure)throw failure;
    return res.status;
  }
  const proofs=async()=>Number((await query('select count(*) as n from billing_candidate.sandbox_family_grace')).n);
  test('private evidence and restricted functions',async()=>{
    const guard=(await db.exec(source('../grace/verify.sql'))).find(r=>r.rows.length).rows[0];
    assert.equal(guard.status_hash,'c0b74c52d95818c8553f32fb0ffa54a1');
    assert.ok(guard.scoped_routines && guard.private_table && guard.private_reader && guard.isolated);
    assert.equal(guard.grace_rows,0);
  });
  const observe=async()=>(await db.exec(source('../grace/observe.sql'))).find(r=>r.rows.length).rows[0].observation;
  for(const type of ['REFUND','REVOKE','REFUND_REVERSED','EXPIRED','DID_FAIL_TO_RENEW']){
    test('grace precheck stops on '+type+' before the paid end',async()=>{
      await db.exec("update billing_candidate.customer_sandbox_receipts set expires_at=statement_timestamp()+interval '10 minutes'");
      assert.equal(await observe(),'before_paid_end');
      if(type==='DID_FAIL_TO_RENEW'){
        await query("select public.billing_record_sandbox_retry($1,$2,$3,$4,'reconcile','11','12','retry')",
          [uuid(5),'b'.repeat(64),iso(-500),type]);
      }else await event(type,'12');
      assert.equal(await observe(),['EXPIRED','DID_FAIL_TO_RENEW'].includes(type)?'review_early_event':'stop_refund_or_revocation');
      assert.equal(await receipts(),1);
    });
  }
  test('read-only checks distinguish a missing signature from a verified deadline',async()=>{
    await grace({data:{signedRenewalInfo:null}});assert.equal(await observe(),'grace_unverified');
  });
  test('observer follows grace then its signed expiration event',async()=>{
    await grace();assert.equal(await observe(),'signed_grace_active');
    await event('GRACE_PERIOD_EXPIRED','12');assert.equal(await observe(),'grace_expiry_event');
  });
  test('only the signed deadline bridges the paid expiry, replay remains idempotent',async()=>{
    await db.exec('set role service_role');
    assert.equal(await grace(),200);assert.equal(await grace(),200);
    assert.equal((await inspect()).plan,'free');
    const a=await status();
    assert.equal(a.status,'available');assert.equal(a.checkoutEnabled,false);assert.equal(a.plan,'family');
    assert.equal(a.basis,'verified_sandbox_grace');assert.equal(Date.parse(a.expiresAt),renewal.gracePeriodExpiresDate);
    assert.equal((await status(owner,owner)).status,'denied');
    assert.equal((await status(session)).status,'denied');
    await db.exec('reset role');
    assert.equal(await proofs(),1);assert.equal(await receipts(),1);
    assert.equal((await query("select expires_at from billing_candidate.customer_sandbox_receipts")).expires_at.getTime(),paid.expiresDate);
  });
  for(const bad of ['outer','inner','renewal'])test('grace rejects bad '+bad+' signature',async()=>{
    assert.equal(await grace({bad}),503);assert.equal(await proofs(),0);
    assert.equal((await status()).plan,'free');
  });
  for(const [name,input] of Object.entries({
    status:{data:{status:3}},missing:{data:{signedRenewalInfo:null}},missingToken:{transaction:{appAccountToken:null}},
    wrongAccount:{transaction:{appAccountToken:session},renew:{appAccountToken:session}},
    wrongToken:{renew:{appAccountToken:session}},missingDate:{renew:{renewalDate:null}},
    otherProduct:{renew:{productId:'another'}},foreignSeries:{renew:{originalTransactionId:'55'}},
    otherReceipt:{transaction:{transactionId:'54'}},production:{renew:{environment:'Production'}},
    oldProof:{renew:{signedDate:now-3600000}},expired:{renew:{gracePeriodExpiresDate:now-1}},
    later:{renew:{gracePeriodExpiresDate:now+9000000}},unpaid:{transaction:{price:0}},
    wrongDate:{renew:{renewalDate:now-170000}},movedPurchase:{transaction:{purchaseDate:now-1990000}},
    noRetry:{renew:{isInBillingRetryPeriod:false}},trial:{transaction:{offerDiscountType:'FREE_TRIAL'}},
    shared:{transaction:{inAppOwnershipType:'FAMILY_SHARED'}},superseded:{transaction:{isUpgraded:true}},
    revoked:{transaction:{revocationDate:now-190000}},plainRetry:{outer:{subtype:undefined}}
  }))test('no grace for '+name,async()=>{
    assert.equal(await grace(input),200);assert.equal(await proofs(),0);assert.equal((await status()).plan,'free');
  });
  for(const kind of ['REFUND','REVOKE','EXPIRED','GRACE_PERIOD_EXPIRED','DID_FAIL_TO_RENEW'])test(kind+' overrides grace',async()=>{
    await grace();assert.equal((await status()).plan,'family');
    await event(kind,'12');assert.equal((await status()).plan,'free');
  });
  const follow=async()=>(await db.exec(source('../grace/follow-grace.sql'))).flatMap(r=>r.rows);
  for(const type of ['SUBSCRIBED','EXPIRED','REVOKE']){
    test('conflicting series '+type+' prevents a paid grace baseline',async()=>{
      await db.exec("update billing_candidate.customer_sandbox_receipts set expires_at=statement_timestamp()+interval '10 minutes'");
      await event(type,'14');
      assert.equal((await status()).plan,'free');
      assert.equal(await observe(),'review_series_conflict');
    });
    test('conflicting series '+type+' cannot leave a verified recovery in the report',async()=>{
      await grace();await send();assert.equal((await status()).plan,'family');
      await event(type,'14');
      assert.equal((await status()).plan,'free');
      const [result]=await follow();
      assert.equal(result.observation,'review_series_conflict');
      assert.equal(result.active_receipt,false);
    });
  }
  test('two paid receipts with the same start cannot qualify a baseline',async()=>{
    await db.exec(`update billing_candidate.customer_sandbox_receipts set expires_at=statement_timestamp()+interval '10 minutes';
      insert into billing_candidate.customer_sandbox_receipts
      select '14',original_id,account_id,product_id,purchased_at,expires_at,signed_at,false,recorded_at
      from billing_candidate.customer_sandbox_receipts where transaction_id='12'`);
    assert.equal((await status()).plan,'free');
    assert.equal(await observe(),'ambiguous');
  });
  test('overlapping paid periods require review before the grace test',async()=>{
    await db.exec("update billing_candidate.customer_sandbox_receipts set expires_at=statement_timestamp()+interval '10 minutes'");
    await query("insert into billing_candidate.customer_sandbox_receipts values ('14','11',$1,$2,$3,$4,$5,false,$5)",
      [owner,tx.productId,iso(-3000),iso(1797000),iso(-2000)]);
    assert.equal(await observe(),'ambiguous');
  });
  test('early ordinary renewal alone is not a conflicting series event or a replacement receipt',async()=>{
    await db.exec("update billing_candidate.customer_sandbox_receipts set expires_at=statement_timestamp()+interval '10 minutes'");
    await event('DID_RENEW','14');
    assert.equal((await status()).plan,'family');
    assert.equal(await observe(),'before_paid_end');
    assert.equal(await receipts(),1);
  });
  test('past review events before a new payment cannot erase valid recovery',async()=>{
    await grace();await send();await status();
    await query("select public.billing_record_sandbox_lifecycle($1,$2,$3,'EXPIRED','reconcile','11','14')",
      [uuid(3),'d'.repeat(64),iso(-90000)]);
    assert.equal((await status()).plan,'family');
    assert.equal((await follow())[0].observation,'verified_successor_during_grace');
  });
  test('a grace notice without signed deadline cannot start a recovery check',async()=>{
    await grace({data:{signedRenewalInfo:null}});assert.deepEqual(await follow(),[]);
  });
  for(const phase of ['during','after'])test('verified payment '+phase+' grace replaces deadline with paid expiry',async()=>{
    await grace();assert.equal((await status()).basis,'verified_sandbox_grace');
    if(phase==='after'){
      await query("select public.billing_record_sandbox_lifecycle($1,$2,$3,'GRACE_PERIOD_EXPIRED','reconcile','11','12')",
        [uuid(5),'b'.repeat(64),iso(-50000)]);
      assert.equal((await status()).plan,'free');
    }
    assert.equal((await follow())[0].observation,'awaiting_recovery');
    assert.equal(await send(),200);
    assert.equal((await follow())[0].observation,'proof_awaiting_authenticated_status');
    assert.equal(await receipts(),1);
    const s=await status();assert.equal(s.plan,'family');assert.equal(s.basis,undefined);
    assert.equal(Date.parse(s.expiresAt),tx.expiresDate);assert.equal(await receipts(),2);
    assert.equal((await follow())[0].observation,'verified_successor_'+phase+'_grace');
    await event('REFUND');assert.equal((await status()).plan,'free');
    assert.equal((await follow())[0].observation,'stop_adverse_event');
  });
  for(const type of ['EXPIRED','DID_FAIL_TO_RENEW','GRACE_PERIOD_EXPIRED']){
    test('grace readback cannot label a successor active after '+type,async()=>{
      await grace();await send();assert.equal((await status()).plan,'family');
      await event(type,'13');
      assert.equal((await status()).plan,'free');
      const [report]=await follow();
      assert.equal(report.active_receipt,false);
      assert.equal(report.observation,'stop_successor_ended');
    });
  }
  test('grace readback rejects a superseded payment even when the same plan is still active',async()=>{
    await grace();await send();await status();
    await query("insert into billing_candidate.customer_sandbox_receipts values ('14','11',$1,$2,$3,$4,$5,false,$5)",
      [owner,tx.productId,iso(-3000),iso(1797000),iso(-2000)]);
    assert.equal((await status()).plan,'family');
    const [report]=await follow();
    assert.equal(report.active_receipt,false);
    assert.equal(report.observation,'superseded_or_ambiguous');
  });
  test('grace readback stops while checkout is open even with an existing successor',async()=>{
    await grace();await send();await status();
    await db.exec("insert into billing_candidate.customer_sandbox_window values(true,now(),now()+interval '1 minute')");
    assert.equal((await follow())[0].observation,'stop_controls_or_scope');
  });
  test('grace readback retains an invalidated original as negative evidence',async()=>{
    await grace();await send();await status();
    await db.exec("update billing_candidate.customer_sandbox_receipts set invalidated=true where transaction_id='12'");
    assert.equal((await follow())[0]?.observation,'stop_adverse_event');
  });
  test('ordinary retry without a classified phase cannot qualify as a precheck or a grace pass',async()=>{
    await db.exec("update billing_candidate.customer_sandbox_receipts set expires_at=statement_timestamp()+interval '10 minutes'");
    await event('DID_FAIL_TO_RENEW','12');
    assert.equal((await status()).plan,'free');
    assert.equal(await observe(),'review_unclassified_failure');
  });
  test('two matching grace notices must never yield a single recovery pass',async()=>{
    await grace();await grace({id:10});await send();await status();
    assert.notEqual(await observe(),'signed_grace_active');
    assert.equal((await follow())[0]?.observation,'ambiguous');
  });
  test('grace readback refuses a recovery when paid features are enabled',async()=>{
    await grace();await send();await status();
    await db.exec('update billing_candidate.grace_config set enabled=true');
    const [report]=await follow();
    assert.equal(report.active_receipt,false);assert.equal(report.observation,'stop_controls_or_scope');
  });
  test('a payment after a notice without an associated recovery proof needs device review',async()=>{
    await grace();
    assert.equal(await send({appAccountToken:undefined}),200);
    assert.equal((await follow())[0].observation,'notice_only');
    await query("insert into billing_candidate.customer_sandbox_receipts values ('13','11',$1,$2,$3,$4,$5,false,$5)",
      [owner,tx.productId,iso(-10000),iso(1790000),iso(-9000)]);
    assert.equal((await follow())[0].observation,'other_receipt_check_device_claim');
    assert.equal((await status()).plan,'family');
  });
  test('a later renewal failure must not be attributed to an earlier grace deadline',async()=>{
    await grace();await send();await status();
    await query("select public.billing_record_sandbox_retry($1,$2,$3,'DID_FAIL_TO_RENEW','reconcile','11','13','retry')",
      [uuid(5),'d'.repeat(64),iso(-250)]);
    assert.equal((await follow())[0].observation,'stop_successor_ended');
    assert.equal((await status()).plan,'free');
    assert.equal(await observe(),'review_early_event');
  });
  test('clock alone ends grace without a terminal event',async()=>{
    await grace();assert.equal((await status()).plan,'family');
    await db.exec("update billing_candidate.sandbox_family_grace set deadline=statement_timestamp()-interval '1 second'");
    assert.equal((await status()).plan,'free');assert.equal(await receipts(),1);
  });
  for(const role of ['anon','authenticated'])test('deny grace writer to '+role,async()=>{
    await db.exec('set role '+role);await assert.rejects(grace(),/permission denied/);
    await assert.rejects(proofs(),/permission denied/);
  });
  test('grace and receipt reconciliation stop while checkout is open',async()=>{
    await grace();await db.exec("insert into billing_candidate.customer_sandbox_window values(true,now(),now()+interval '1 minute')");
    assert.equal((await status()).plan,'free');
  });

  const history=async()=>(await db.exec(source('../grace/history.sql'))).find(x=>x.rows.length).rows[0];
  test('history distinguishes a pending proof from a matching receipt without consuming it',async()=>{
    await event('SUBSCRIBED','12');
    await grace();await send();
    const pending=await history();
    assert.equal(pending.pairing,'awaiting_receipt');
    assert.equal(pending.recovery_proofs_pending,1);
    assert.equal(pending.recovery_proofs_missing,0);
    assert.equal(pending.grace_notices,1);assert.equal(pending.grace_deadlines,1);
    assert.equal(pending.proof_matches,0);assert.equal(await receipts(),1);
    await status();
    const paired=await history();
    assert.equal(paired.pairing,'paired_history');assert.equal(paired.proof_matches,1);
    assert.equal(paired.recovery_proofs_pending,0);
    assert.equal(paired.recovery_proofs_inconsistent,0);
    assert.equal(paired.uniquely_matched_receipts,2);assert.equal(paired.recoveries,1);
    assert.equal(paired.unexpired_receipts,1);assert.equal(paired.regular_renewals,0);
    assert.equal(JSON.stringify(paired).includes(owner),false);
  });
  async function pairedRecovery(){
    await event('SUBSCRIBED','12');await grace();await send();await status();
    assert.equal((await history()).proof_matches,1);
  }
  test('history shows pre-tracking recovery separately and flags a new missing proof at cutover',async()=>{
    await pairedRecovery();
    await db.exec("delete from billing_candidate.sandbox_recovery_proofs");
    await db.exec("update billing_candidate.notification_inbox set received_at='2026-12-18 10:23:47.999999+00' where notification_type='DID_RENEW'");
    const old=await history();
    assert.equal(old.pairing,'paired_history');assert.equal(old.recoveries_before_tracking,1);
    assert.equal(old.proof_matches,0);assert.equal(old.recovery_proofs_missing,0);
    await db.exec("update billing_candidate.notification_inbox set received_at='2026-12-18 10:23:48+00' where notification_type='DID_RENEW'");
    const changed=await history();
    assert.equal(changed.pairing,'review_recovery_proof');
    assert.equal(changed.recoveries_before_tracking,0);assert.equal(changed.recovery_proofs_missing,1);
    assert.equal(changed.receipts,2);assert.equal(changed.uniquely_matched_receipts,2);
    assert.equal(await receipts(),2);
  });
  test('history never counts a conflicting recovery timestamp as historical or verified',async()=>{
    await pairedRecovery();
    await db.exec("update billing_candidate.sandbox_recovery_proofs set signed_at=signed_at+interval '1 second'");
    const result=await history();
    assert.equal(result.pairing,'review_recovery_proof');assert.equal(result.proof_matches,0);
    assert.equal(result.recovery_proofs_inconsistent,1);assert.equal(result.recoveries_before_tracking,0);
    assert.equal(result.recovery_proofs_missing,0);
    assert.equal(JSON.stringify(result).includes(owner),false);
  });
  test('history requires earlier failure evidence and prioritizes isolation over recovery warnings',async()=>{
    await pairedRecovery();
    await db.exec("update billing_candidate.notification_inbox set received_at=now()+interval '1 minute' where notification_type='DID_FAIL_TO_RENEW'");
    const result=await history();
    assert.equal(result.pairing,'review_recovery_proof');
    assert.equal(result.recovery_proofs_inconsistent,1);assert.equal(result.proof_matches,0);
    await db.exec('update billing_candidate.grace_config set enabled=true');
    assert.equal((await history()).pairing,'stop_controls_or_scope');
  });
  test('history reports missing notices, unmatched grace and unsafe controls separately',async()=>{
    assert.equal((await history()).pairing,'missing_notice');
    await grace({data:{signedRenewalInfo:null}});
    assert.equal((await history()).pairing,'review_grace_proof');
    await db.exec('update billing_candidate.grace_config set enabled=true');
    assert.equal((await history()).pairing,'stop_controls_or_scope');
  });
  test('history flags conflicting purchase events for the same period',async()=>{
    await event('SUBSCRIBED','12');
    await query("select public.billing_record_sandbox_lifecycle($1,$2,$3,'DID_RENEW','reconcile','11','12')",
      [uuid(4),'f'.repeat(64),iso(-50000)]);
    assert.equal((await history()).pairing,'review_history');
  });
  test('history counts late renewals but never uses them as active coverage',async()=>{
    await event('DID_RENEW','12');
    await db.exec("update billing_candidate.customer_sandbox_receipts set recorded_at=expires_at+interval '1 minute'");
    const row=await history();
    assert.equal(row.recorded_after_expiry,1);assert.equal(row.unexpired_receipts,0);
    assert.equal((await status()).plan,'free');
  });
  test('signed refund and later receipt invalidation are separate evidence for one period',async()=>{
    await db.exec("update billing_candidate.customer_sandbox_receipts set expires_at=statement_timestamp()+interval '10 minutes'");
    await event('DID_RENEW','12');
    assert.equal((await status()).plan,'family');
    assert.equal((await history()).periods_with_refund,0);
    const refund=id=>query("select public.billing_record_sandbox_lifecycle($1,$2,$3,'REFUND','reconcile','11',$4)",
      [uuid(id),String(id).repeat(64),iso(-500),id===4?'99':'12']);
    await refund(4);
    assert.equal((await history()).unexpired_with_refund,0);
    assert.equal((await status()).plan,'family');
    await refund(5);
    const pending=await history();
    assert.equal(pending.periods_with_refund,1);assert.equal(pending.refunded_without_invalidation,1);
    assert.equal(pending.unexpired_receipts,1);assert.equal(pending.unexpired_with_refund,1);
    assert.equal(pending.refunds_invalidated,0);assert.equal((await status()).plan,'free');
    await db.exec("update billing_candidate.customer_sandbox_receipts set invalidated=true where transaction_id='12'");
    const after=await history();
    assert.equal(after.periods_with_refund,1);assert.equal(after.refunded_without_invalidation,0);
    assert.equal(after.unexpired_receipts,0);assert.equal(after.unexpired_with_refund,0);
    assert.equal(after.refunds_invalidated,1);assert.equal((await status()).plan,'free');
  });
  // Only the disposable clock changes. The generated management query has
  // no inputs and cannot start checkout or change the tester's renewal state.
  const snapshot=async(offset=-86400000)=>{
    const sql=preflight.replace(earliest,iso(offset));
    const result=(await db.exec(sql)).find(x=>x.rows.length);
    assert.equal(result.rows.length,1);
    return result.rows[0].next_check;
  };
  test('Build 363 waits for the full window despite an otherwise current paired receipt',async()=>{
    assert.equal(earliest,'2026-12-19T10:53:00.000Z');
    await db.exec("update billing_candidate.customer_sandbox_receipts set expires_at=statement_timestamp()+interval '10 minutes'");
    await event('SUBSCRIBED','12');
    assert.equal(await snapshot(600000),'wait_for_window');
    assert.equal(await snapshot(-5000),'review_period');
    assert.equal(await snapshot(),'compare_with_device_and_apple_settings');
    assert.equal(await receipts(),1);
  });
  test('Build 363 does not reuse expired or empty history after the window',async()=>{
    await event('DID_RENEW','12');
    assert.equal(await snapshot(),'no_paid_period');
    await db.exec('delete from billing_candidate.customer_sandbox_receipts');
    assert.equal(await snapshot(),'no_paid_period');
  });
  test('Build 363 stops on open checkout even before the window elapses',async()=>{
    await db.exec("insert into billing_candidate.customer_sandbox_window values(true,now(),now()+interval '1 minute')");
    assert.equal(await snapshot(600000),'stop_check_controls');
  });
  test('Build 363 rejects a refunded period and incomplete event pairing',async()=>{
    assert.equal(await snapshot(),'review_history');
    await event('REFUND','12');
    assert.equal(await snapshot(),'exclude_refunded_or_revoked');
  });
  test('Build 363 routes signed grace to observation instead of starting another test',async()=>{
    await event('SUBSCRIBED','12');
    await grace();
    assert.equal(await snapshot(),'follow_existing_grace');
  });
  const subscribedBeforeExpiry=()=>query(
    "select public.billing_record_sandbox_lifecycle($1,$2,$3,'SUBSCRIBED','reconcile','11','12')",
    [uuid(3),'d'.repeat(64),iso(-1979000)]);
  const baseline=()=>({next_check:'compare_with_device_and_apple_settings',pairing:'paired_history',
    unexpired_receipts:1,receipts:1,observation:'before_paid_end',signed_deadline:null,
    purchased_at:iso(-1980000),paid_end:iso(-180000),checked_at:iso(-190000)});
  async function compare(patch={},window=-86400000){
    const sql=trackPeriod({...baseline(),...patch}).replace(earliest,iso(window));
    const rows=(await db.exec(sql)).find(x=>x.rows.length).rows;
    assert.equal(rows.length,1);
    const result=rows[0];
    if(!result.device_comparison.startsWith('compare_')){
      assert.equal(result.expected_automatic_plan,null);
      assert.equal(result.compare_from,null);
      assert.equal(result.compare_before,null);
    }
    return result.device_comparison;
  }
  const readTracking=async()=>{
    const sql=trackPeriod(baseline()).replace(earliest,iso(-86400000));
    const {rows}=(await db.exec(sql)).find(r=>r.rows.length);
    assert.equal(rows.length,1);
    return rows[0];
  };
  function compareSyntheticDisplay(row,plan,noticed){
    const data=JSON.parse(JSON.stringify(row,(_,v)=>typeof v==='bigint'?String(v):v));
    const observation={build:363,app:'regular',automatic:true,checkoutPaused:true,sameAccount:true,plan,
      earliest:data.checked_at,latest:data.checked_at};
    assert.deepEqual(comparePhone(data,observation),{result:'matches_observation',
      phase:data.device_comparison,expiryNoticeObserved:noticed});
    assert.equal(comparePhone(data,{...observation,plan:plan==='free'?'family':'free'}).result,'plan_mismatch');
  }
  test('period pin uses full microsecond order and rejects a check before purchase',()=>{
    const paid={...baseline(),purchased_at:'2026-12-20T01:01:01.128222Z',paid_end:'2026-12-20T01:01:01.128225Z'};
    assert.throws(()=>trackPeriod({...paid,checked_at:'2026-12-20T01:01:01.128221Z'}));
    assert.throws(()=>trackPeriod({...paid,checked_at:paid.paid_end}));
    assert.ok(trackPeriod({...paid,checked_at:'2026-12-20T01:01:01.128223Z'}).includes('128223Z'));
  });
  test('automatic Family comparison changes from the grace interval to the signed successor only after confirmation',async()=>{
    await subscribedBeforeExpiry();await grace();
    const graceRow=await readTracking();
    compareSyntheticDisplay(graceRow,'family',false);
    assert.equal(graceRow.expected_automatic_plan,'family');
    assert.equal(+graceRow.compare_from,Math.max(+graceRow.original_paid_end,+graceRow.failure_seen));
    assert.equal(+graceRow.compare_before,+graceRow.grace_end);
    assert.equal(Number(graceRow.expiry_notices),0);
    await send();assert.equal((await readTracking()).expected_automatic_plan,null);
    await status();
    const renewed=await readTracking();
    compareSyntheticDisplay(renewed,'family',false);
    assert.equal(renewed.expected_automatic_plan,'family');
    assert.equal(+renewed.compare_from,Math.max(+renewed.successor_start,+renewed.recovery_signed,+renewed.failure_seen,+renewed.recovery_seen,+renewed.successor_recorded));
    assert.equal(+renewed.compare_before,+renewed.successor_end);
  });
  // Backdate only the synthetic server receipt when modelling timely delivery.
  async function elapsedAfterTimelyDelivery(){
    await db.exec(`update billing_candidate.notification_inbox set received_at=statement_timestamp()-interval '2 minutes'
      where notification_type='DID_FAIL_TO_RENEW';
      update billing_candidate.sandbox_family_grace set deadline=statement_timestamp()-interval '1 minute'`);
  }
  test('an already elapsed grace notice cannot demonstrate an automatic transition',async()=>{
    await subscribedBeforeExpiry();await grace();
    await db.exec("update billing_candidate.sandbox_family_grace set deadline=statement_timestamp()-interval '1 minute'");
    assert.equal(await compare(),'review_grace_delivery');
  });
  test('Free comparison is independent of a matching grace expiry delivery',async()=>{
    await subscribedBeforeExpiry();await grace();
    await elapsedAfterTimelyDelivery();
    const elapsed=await readTracking();
    compareSyntheticDisplay(elapsed,'free',false);
    assert.equal(elapsed.expected_automatic_plan,'free');
    assert.equal(+elapsed.compare_from,+elapsed.grace_end);
    assert.equal(elapsed.compare_before,null);assert.equal(Number(elapsed.expiry_notices),0);
    await query("select public.billing_record_sandbox_lifecycle($1,$2,$3,'GRACE_PERIOD_EXPIRED','reconcile','11','12')",
      [uuid(5),'b'.repeat(64),iso(-50000)]);
    const arrived=await readTracking();
    compareSyntheticDisplay(arrived,'free',true);
    assert.equal(arrived.expected_automatic_plan,'free');assert.equal(Number(arrived.expiry_notices),1);
  });
  test('period tracking requires an eligible baseline and never emits an account or receipt ID',async()=>{
    for(const patch of [{receipts:-1},{pairing:'missing_notice'},{next_check:'wait_for_window'},
      {paid_end:'2026-12-10'},{purchased_at:'invalid'},{checked_at:iso(0)},{signed_deadline:iso(0)}])
      assert.throws(()=>trackPeriod({...baseline(),...patch}));
    assert.equal(trackPeriod({...baseline(),account_id:owner}),trackPeriod(baseline()));
    await subscribedBeforeExpiry();
    assert.equal(await compare(),'no_matching_grace');
    await grace();
    assert.equal(await compare({},-5000),'stop_controls_or_window');
    assert.equal(await compare({paid_end:iso(-179000)}),'stop_invalid_period');
    assert.equal(await compare({receipts:2}),'review_period_count');
    assert.equal(await compare(),'compare_family_in_grace');
    assert.equal(await receipts(),1);
  });
  test('period tracking waits for authenticated recovery and exactly one matching successor',async()=>{
    await subscribedBeforeExpiry();await grace();await send();
    assert.equal(await compare(),'review_history');
    assert.equal(await receipts(),1);
    await status();
    assert.equal(await compare(),'compare_recovery_in_grace');
    assert.equal(await receipts(),2);
    await db.exec("update billing_candidate.customer_sandbox_receipts set invalidated=true where transaction_id='12'");
    assert.equal(await compare(),'stop_invalid_period');
  });
  for(const type of ['EXPIRED','GRACE_PERIOD_EXPIRED'])test('period tracking refuses '+type+' before the signed deadline even on a late check',async()=>{
    await subscribedBeforeExpiry();await grace();
    await query("select public.billing_record_sandbox_lifecycle($1,$2,$3,$4,'reconcile','11','12')",
      [uuid(5),'b'.repeat(64),iso(-90000),type]);
    await elapsedAfterTimelyDelivery();
    assert.equal(await compare(),'review_expiry_timing');
    assert.equal(await receipts(),1);
  });
  test('a signed deadline without an expiry push remains comparable after the original period',async()=>{
    await subscribedBeforeExpiry();await grace();
    await elapsedAfterTimelyDelivery();
    assert.equal(await compare(),'compare_free_at_deadline');
    assert.equal(await receipts(),1);
  });
  test('period tracking distinguishes an early expiry signal from elapsed grace and delayed recovery',async()=>{
    await subscribedBeforeExpiry();await grace();
    await query("select public.billing_record_sandbox_lifecycle($1,$2,$3,'GRACE_PERIOD_EXPIRED','reconcile','11','12')",
      [uuid(5),'b'.repeat(64),iso(-50000)]);
    assert.equal(await compare(),'review_expiry_timing');
    await elapsedAfterTimelyDelivery();
    assert.equal(await compare(),'compare_free_at_deadline');
    await send();await status();
    assert.equal(await compare(),'compare_late_recovery');
  });
  registerScreen({db,owner,session,status,inspect,query,receipts,iso,now,tx,uuid,event,send,grace,source});
  registerHistory({db,owner,session,status,inspect,query,receipts,iso,now,tx,uuid,event,source,history});
  test('guarded rollback restores the earlier status source',async()=>{
    await db.exec(source('../grace/disable.sql'));
    assert.equal((await query("select md5(prosrc) as h from pg_proc where oid='billing_candidate.recover_sandbox_status(uuid,uuid)'::regprocedure")).h,'2758607330b033b7f895e19eeacae55d');
    assert.equal((await status()).plan,'free');
  });
}
