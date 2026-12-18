import {test} from 'node:test';
import assert from 'node:assert/strict';
import {customerSandbox} from '../../handler.ts';

// Use the real HTTP and SQL paths with synthetic decoded StoreKit proofs.
export function registerHistory({db,owner,session,status,inspect,query,receipts,iso,now,tx,uuid,event,source,history}){
  const apply=source('../grace/history-apply.sql'),revert=source('../grace/history-revert.sql');
  const gap={...tx,purchaseDate:now-1980000,expiresDate:now-180000,signedDate:now-179900};
  async function claim(change={},identity={account:owner,session}){
    const handler=customerSandbox({
      authenticate:async()=>identity,verify:async()=>({...gap,...change}),now:()=>now,
      ledger:async(actor,proof)=>(await query('select public.billing_customer_sandbox($1,$2,$3) as m',
        [actor.account,actor.session,proof])).m
    });
    return handler(new Request('https://example.invalid',{method:'POST',
      headers:{authorization:'Bearer synthetic','content-type':'application/json'},
      body:JSON.stringify({action:'claim',signedTransaction:'fixture.device.proof'})}));
  }
  async function fixture(){
    await query("update billing_candidate.customer_sandbox_receipts set purchased_at=$1,expires_at=$2,signed_at=$3,recorded_at=$3 where transaction_id='12'",
      [iso(-3780000),iso(-1980000),iso(-3779000)]);
    await query("insert into billing_candidate.customer_sandbox_receipts values('14','11',$1,$2,$3,$4,$5,false,$5)",
      [owner,tx.productId,iso(-180000),iso(1620000),iso(-179000)]);
    for(const [n,id,offset] of [[1,'12',-3823000],[2,'13',-2023000],[3,'14',-223000]]){
      await query("select public.billing_record_sandbox_lifecycle($1,$2,$3,'DID_RENEW','reconcile','11',$4)",
        [uuid(40+n),String(n).repeat(64),iso(offset),id]);
    }
  }
  const run=(name,fn)=>test('Superseded period / '+name,async()=>{
    await db.exec('begin');
    try{await fixture();await db.exec(apply);await fn()}finally{await db.exec('rollback')}
  });
  test('Superseded period / original rejects, verified device pairs once, rollback preserves paid end',async()=>{
    await fixture();
    assert.equal((await claim()).status,409);
    await db.exec(apply);
    const before=await status();
    assert.equal(before.plan,'family');assert.equal((await history()).pairing,'awaiting_receipt');
    assert.equal(await receipts(),2);
    for(const expected of ['recorded','already_recorded']){
      const response=await claim();assert.equal(response.status,200);
      const body=await response.json();assert.equal(body.status,expected);
      assert.equal(body.transactionId,'13');assert.equal(body.grantsAccess,false);
      assert.equal(body.checkoutEnabled,false);assert.equal(body.sandboxPlan,'family');
      assert.equal(body.expiresAt,before.expiresAt);assert.equal(await receipts(),3);
    }
    const paired=await history();assert.equal(paired.pairing,'paired_history');
    assert.equal(paired.recorded_after_expiry,1);assert.equal(paired.unexpired_receipts,1);
    await db.exec(revert);
    assert.equal((await inspect()).expiresAt,before.expiresAt);assert.equal(await receipts(),3);
    assert.equal((await claim()).status,200);
  });
  run('bad proofs and inactive sessions are refused',async()=>{
    for(const change of [{transactionId:'15'},{originalTransactionId:'15'},{purchaseDate:now-1980001},
      {expiresDate:now-179999},{productId:tx.bundleId+'.plus.monthly'},{appAccountToken:uuid(42)},
      {signedDate:now-1980001},{environment:'Production'}])assert.equal((await claim(change)).status,409);
    assert.equal((await claim({},null)).status,401);
    assert.equal((await claim({},{account:owner,session:uuid(99)})).status,403);
    assert.equal(await receipts(),2);
  });
  for(const [name,sql] of [
    ['missing predecessor',"delete from billing_candidate.customer_sandbox_receipts where transaction_id='12'"],
    ['missing successor',"delete from billing_candidate.customer_sandbox_receipts where transaction_id='14'"],
    ['revoked neighbor',"update billing_candidate.customer_sandbox_receipts set invalidated=true where transaction_id='12'"],
    ['unrelated successor',"update billing_candidate.customer_sandbox_receipts set original_id='15' where transaction_id='14'"],
    ['overlap',"update billing_candidate.customer_sandbox_receipts set expires_at=expires_at+interval '1 second' where transaction_id='12'"],
    ['no matching notice',"delete from billing_candidate.notification_inbox where transaction_id='13'"],
    ['notice too early',"update billing_candidate.notification_inbox set signed_at=signed_at-interval '2 minutes' where transaction_id='13'"],
    ['recovery notice',"insert into billing_candidate.sandbox_retry_evidence(notification_id,phase) select notification_id,'recovery' from billing_candidate.notification_inbox where transaction_id='13'"],
    ['open checkout',"insert into billing_candidate.customer_sandbox_window values(true,now(),now()+interval '1 minute')"]
  ])run(name,async()=>{
    await db.exec(sql);const count=await receipts();
    assert.equal((await claim()).status,409);assert.equal(await receipts(),count);
  });
  for(const [type,id] of [['REFUND','13'],['REVOKE','13'],['DID_RENEW','13'],['EXPIRED','14']]){
    run(type+' on '+id,async()=>{
      await event(type,id);
      assert.equal((await claim()).status,409);assert.equal(await receipts(),2);
    });
  }
}
