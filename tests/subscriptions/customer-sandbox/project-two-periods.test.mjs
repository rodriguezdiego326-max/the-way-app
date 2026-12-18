import { test } from 'node:test';
import assert from 'node:assert/strict';
import {projectTwoPeriods} from './project-two-periods.ts';
import {classifyNotification} from '../notification-policy.ts';

// Times simulate the 11:59 p.m. Central transition. All identities and signature
// results are synthetic, apart from the existing isolated fixture identifier.
const start=Date.parse('2026-12-18T05:59:51Z'), end=start+1800000;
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

async function run({result='stored',change={},outer={},clock=now,fail=false}={}){
  const calls=[],written=[];
  const req=projectTwoPeriods({
    async verifyAndDecodeNotification(){calls.push('outer');return {...notice,...outer}},
    async verifyAndDecodeTransaction(){calls.push('inner');return {...tx,...change}},
  },async()=>{calls.push('inbox');return result},async proof=>{
    calls.push('projection');
    if(fail)throw Error('offline');
    written.push(proof);
  },()=>clock);
  const event=await classifyNotification(body,req.verifier(),{environment:'Sandbox',appAppleId:6803636196,nowMs:Math.max(now,clock)});
  assert.equal(await req.record(event),result);
  return {calls,written,event};
}
test('both signatures and durable storage precede the bounded comparison',async()=>{
  for(const result of ['stored','already_stored']){
    const {calls,written,event}=await run({result});
    assert.deepEqual(calls,['outer','inner','inbox','projection']);
    assert.deepEqual(written,[{account,product,transaction:'16',original:'11',environment:'Sandbox',
      notice:event.notificationId,hash:event.payloadHash,signed:new Date(notice.signedDate).toISOString(),
      starts:new Date(start).toISOString(),ends:new Date(end).toISOString()}]);
  }
});
test('no period written for failed storage, mismatches, terminal notices or out-of-window delivery',async()=>{
  for(const variant of [{result:'conflict'},{result:'unknown'},{clock:start-60001},{clock:start+120000},
    {change:{purchaseDate:start+1}},{change:{appAccountToken:'other'}},{change:{quantity:2}},
    {change:{isUpgraded:true}},{change:{revocationDate:now}},{outer:{notificationType:'REFUND'}}]){
    assert.equal((await run(variant)).written.length,0);
  }
});
test('a projection error never overrides the existing inbox result',async()=>{
  const {calls,written}=await run({fail:true});
  assert.equal(calls.at(-1),'projection');
  assert.equal(written.length,0);
});

test('only the second independently signed period is accepted in the second window',async()=>{
  const p={purchaseDate:end,expiresDate:end+1800000,signedDate:end-52000,transactionId:'17'};
  const o={signedDate:end-51000,notificationUUID:'00000000-0000-4000-8000-000000000011'};
  const ok=await run({clock:end-50000,change:p,outer:o});
  assert.equal(ok.written.length,1);
  assert.equal(ok.written[0].transaction,'17');
  assert.equal(ok.written[0].starts,new Date(end).toISOString());
  assert.equal(ok.written[0].ends,new Date(end+1800000).toISOString());
  assert.equal((await run({clock:end-50000})).written.length,0);
  assert.equal((await run({clock:end-50000,change:{...p,expiresDate:p.expiresDate-1},outer:o})).written.length,0);
  assert.equal((await run({clock:end+1800000-50000,change:p,outer:o})).written.length,0);
});
