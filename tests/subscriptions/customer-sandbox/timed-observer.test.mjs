import { test } from 'node:test';
import assert from 'node:assert/strict';
import { timedObserver } from './timed-observer.ts';

// Times simulate the 10:29 p.m. Central transition. All identities and signature
// results are synthetic, apart from the existing isolated fixture identifier.
const start=Date.parse('2026-12-18T04:29:51Z'), end=start+1800000;
const now=start-46403;
const account='38bd8279-0a13-462b-9563-45d5c830ea5d', product='com.rfgforge.solapath.family.monthly';
const app={environment:'Sandbox',bundleId:'com.rfgforge.solapath'};
const body={signedPayload:'outer.fixture.signature'};
const notice={version:'2.0',notificationUUID:'00000000-0000-4000-8000-000000000010',
  notificationType:'DID_RENEW',signedDate:start-47459,
  data:{...app,appAppleId:6803636196,signedTransactionInfo:'inner.fixture.signature'}};
const tx={...app,originalTransactionId:'11',transactionId:'16',productId:product,appAccountToken:account,
  type:'Auto-Renewable Subscription',inAppOwnershipType:'PURCHASED',transactionReason:'RENEWAL',
  purchaseDate:start,expiresDate:end,signedDate:start-47500,quantity:1};

import { classifyNotification } from '../notification-policy.ts';
async function run({clock=now,change={},result='stored',emit,override={}}={}){
  const lines=[];
  let writes=0;
  const req=timedObserver({
    async verifyAndDecodeNotification(){return {...notice,...override}},
    async verifyAndDecodeTransaction(){return {...tx,...change}},
  }, async()=>{writes++;return result},emit??(line=>lines.push(line)),()=>clock);
  const event=await classifyNotification(body,req.verifier(),{environment:'Sandbox',appAppleId:6803636196,nowMs:Math.max(clock,now)});
  assert.equal(await req.record(event),result);
  assert.equal(writes,1);
  return lines;
}
test('one eligible renewal emits only verified timing after durable storage',async()=>{
  for(const result of ['stored','already_stored']){
    assert.deepEqual(await run({result}),['solapath361_verified_period '+notice.signedDate+' '+start+' '+end]);
  }
});
test('outside the window, an unrelated tester, a different period or a terminal event emits nothing',async()=>{
  for(const args of [{clock:start-120001},{clock:start+120000},{change:{appAccountToken:'other'}},
    {change:{purchaseDate:start+1}},{override:{notificationType:'REFUND'}},{change:{revocationDate:now}},
    {result:'unknown'},{result:'conflict'}])assert.deepEqual(await run(args),[]);
});
test('telemetry failure does not change the inbox acknowledgement',async()=>{
  let attempted=false;
  await run({emit:()=>{attempted=true;throw Error('offline')}});
  assert.ok(attempted);
});
