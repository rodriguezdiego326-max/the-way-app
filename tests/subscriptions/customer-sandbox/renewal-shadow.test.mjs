import { test } from 'node:test';
import assert from 'node:assert/strict';
import { observeSandboxRequest, inspectFamilyRenewal, compareFamilyRenewal } from './renewal-shadow.ts';

// Times reproduce the 9:59 p.m. Central transition. All identities and signature
// results are synthetic, apart from the existing isolated fixture identifier.
const start=Date.parse('2026-12-18T03:59:51Z'), end=start+1800000;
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
const anchor={account,product,original:'11',transaction:'15',start:start-1800000,end:start,invalidated:false};
function inspect(change={},outer={},calls=[]){
  return inspectFamilyRenewal(body,{
    async verifyAndDecodeNotification(s){calls.push(s);return {...notice,...outer}},
    async verifyAndDecodeTransaction(s){calls.push(s);return {...tx,...change}},
  },now);
}
const snapshot=c=>({controlsOff:true,checkoutPaused:true,fixtureActive:true,seriesBlocked:false,
  storedEvent:{...c.event},receipts:[anchor]});

test('early signed renewal never advances the start, and expires exactly at the end',async()=>{
  const calls=[];
  const c=await inspect({},{},calls), db=snapshot(c);
  assert.deepEqual(calls,[body.signedPayload,notice.data.signedTransactionInfo]);
  assert.equal(JSON.stringify(c).includes('fixture.signature'),false);
  for(const [t,expected] of [[now,'future'],[start-1,'future'],[start,'aligned'],[start+2123,'aligned'],
    [end-1,'aligned'],[end,'expired'],[end+1,'expired']])assert.equal(compareFamilyRenewal(c,db,t),expected);
  assert.deepEqual(db.receipts,[anchor]);
});

test('matching device receipt is recognized on replay and conflicting periods fail closed',async()=>{
  const c=await inspect(),db=snapshot(c);
  db.receipts.push(c.period);
  for(let i=0;i<2;i++)assert.equal(compareFamilyRenewal(c,db,start+4127),'matched');
  for(const change of [{start:start-1},{end:end+1},{transaction:'17'}]){
    assert.equal(compareFamilyRenewal(c,{...db,receipts:[anchor,{...c.period,...change}]},start),'conflict');
  }
});

test('unverified outer or nested signatures cannot produce an observation',async()=>{
  const reject=async()=>{throw Error('signature')};
  for(const verifyAndDecodeNotification of [reject,async()=>notice]){
    await assert.rejects(inspectFamilyRenewal(body,{verifyAndDecodeNotification,verifyAndDecodeTransaction:reject},now),/signature/);
  }
  await assert.rejects(inspect({environment:'Production'}));
  await assert.rejects(inspect({bundleId:app.bundleId+'.staging'}));
  await assert.rejects(inspect({},{data:{...notice.data,appAppleId:1}}));
});

test('unsupported and terminal events stay on the inbox path without a renewal observation',async()=>{
  for(const notificationType of ['EXPIRED','REFUND','REVOKE','DID_FAIL_TO_RENEW','GRACE_PERIOD_EXPIRED','SUBSCRIBED','TEST']){
    const c=await inspect({},{notificationType});
    assert.equal(c.event.notificationType,notificationType);
    assert.equal(c.period,null);
  }
  for(const change of [{appAccountToken:undefined},{appAccountToken:'wrong'},{inAppOwnershipType:'FAMILY_SHARED'},
    {productId:'com.rfgforge.solapath.plus.monthly'},{productId:'com.rfgforge.solapath.family.annual'},
    {multiSeatInfo:{}},{transactionReason:'PURCHASE'},{quantity:2},{transactionId:'11'},{revocationDate:1},
    {isUpgraded:true},{purchaseDate:start+20000},{expiresDate:start},{expiresDate:NaN},{expiresDate:end+1},{signedDate:start-61000}]){
    assert.equal((await inspect(change)).period,null);
  }
});

test('event identity, account, controls and a unique contiguous predecessor are required',async()=>{
  const c=await inspect(), db=snapshot(c);
  for(const k of Object.keys(db.storedEvent)){
    const storedEvent={...db.storedEvent,[k]:null};
    assert.equal(compareFamilyRenewal(c,{...db,storedEvent},start),'blocked');
  }
  for(const patch of [{controlsOff:false},{checkoutPaused:false},{fixtureActive:false},{seriesBlocked:true},
      {seriesBlocked:undefined}])assert.equal(compareFamilyRenewal(c,{...db,...patch},start),'blocked');
  for(const patch of [{account:'other'},{original:'99'},{invalidated:true},{product:product+'x'}]){
    assert.equal(compareFamilyRenewal(c,{...db,receipts:[{...anchor,...patch}]},start),'blocked');
  }
  for(const receipts of [[],[anchor,anchor],[{...anchor,end:start-1}]]){
    assert.equal(compareFamilyRenewal(c,{...db,receipts},start),'unlinked');
  }
});

test('observer runs only after a durable inbox acknowledgement and never changes its outcome',async()=>{
  const {event}=await inspect();
  for(const outcome of ['stored','already_stored','unknown','conflict']){
    const steps=[];
    const request=observeSandboxRequest({verifyAndDecodeTransaction:async()=>tx},
      async()=>{steps.push('write');return outcome},()=>{steps.push('observe');throw Error('offline')},()=>now);
    await request.verifier().verifyAndDecodeTransaction('fixture');
    assert.equal(await request.record(event),outcome);
    assert.deepEqual(steps,['stored','already_stored'].includes(outcome)?['write','observe']:['write']);
  }
});

test('overlapping requests cannot mix verified transactions or observe a production event',async()=>{
  const {event}=await inspect(), seen=[];
  const make=t=>observeSandboxRequest({verifyAndDecodeTransaction:async()=>t},
    async()=> 'stored',c=>seen.push(c.period.transaction),()=>now);
  const good=make(tx), other=make({...tx,transactionId:'777'}), prod=make(tx);
  for(const r of [good,other,prod])await r.verifier().verifyAndDecodeTransaction('fixture');
  await other.record(event);
  await prod.record({...event,environment:'Production'});
  assert.deepEqual(seen,[]);
  await good.record(event);
  assert.deepEqual(seen,['16']);
});
