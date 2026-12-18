import test from 'node:test';
import assert from 'node:assert/strict';
import {inspectFamilyRenewal} from './renewal-shadow.ts';
import {projectFamilySeries} from './family-series.ts';

const start=Date.parse('2026-12-18T05:29:51Z'), duration=1800000, next=start+duration, end=next+duration;
const account='38bd8279-0a13-462b-9563-45d5c830ea5d', product='com.rfgforge.solapath.family.monthly';
const app={environment:'Sandbox',bundleId:'com.rfgforge.solapath'};
async function observed(t,id) {
  const acceptedAt=t-50000;
  const candidate=await inspectFamilyRenewal({signedPayload:'outer.fixture.'+id},{
    async verifyAndDecodeNotification(){
      return {version:'2.0',notificationUUID:'00000000-0000-4000-8000-'+id.padStart(12,'0'),
        notificationType:'DID_RENEW',signedDate:t-51000,data:{...app,appAppleId:6803636196,
        signedTransactionInfo:'inner.fixture.'+id}};
    },
    async verifyAndDecodeTransaction(){
      return {...app,transactionId:id,originalTransactionId:'11',productId:product,appAccountToken:account,
        type:'Auto-Renewable Subscription',inAppOwnershipType:'PURCHASED',transactionReason:'RENEWAL',
        purchaseDate:t,expiresDate:t+duration,signedDate:t-52000,quantity:1};
    },
  },acceptedAt);
  assert.ok(candidate.period);
  return {candidate,inbox:{...candidate.event},acceptedAt};
}

const first=await observed(start,'16'),second=await observed(next,'17');
const gappedPeriod=await observed(next+1,'19');
const anchor={account,product,original:'11',transaction:'15',start:start-duration,end:start,invalidated:false};
const base={controlsOff:true,checkoutPaused:true,fixtureActive:true,seriesBlocked:false,anchor,
  observations:[first,second],deviceUpdates:[]};
const read=(at,patch={})=>projectFamilySeries({...base,...patch},at);
const none={source:'none',expiresAt:null};

test('two early notices without a phone start at their own boundaries, then expire',()=>{
  assert.deepEqual(read(start-1),none);
  for(const t of [start,next-51000,next-1])assert.deepEqual(read(t),{source:'server',expiresAt:next});
  for(const t of [next,end-1])assert.deepEqual(read(t),{source:'server',expiresAt:end});
  assert.deepEqual(read(end),none);
});
test('out-of-order read and repeated delivery never add another period',()=>{
  const observations=[second,first,second,first];
  assert.deepEqual(read(next+1,{observations}),{source:'server',expiresAt:end});
  assert.deepEqual(read(end,{observations}),none);
});
test('a missing predecessor or late delivery never grants time before admission',()=>{
  assert.deepEqual(read(next,{observations:[second]}),none);
  const observations=[{...first,acceptedAt:start+4000},second];
  assert.deepEqual(read(start+3999,{observations}),none);
  assert.equal(read(start+4000,{observations}).source,'server');
  assert.deepEqual(read(next,{observations:[first,gappedPeriod]}),none);
});
test('matching phone catch-up wins once without extending the term',()=>{
  for(const deviceUpdates of [[second.candidate.period],[first.candidate.period,second.candidate.period,second.candidate.period]]){
    assert.deepEqual(read(next+1,{deviceUpdates}),{source:'device',expiresAt:end});
    assert.deepEqual(read(end,{deviceUpdates}),none);
  }
  assert.deepEqual(read(next+1,{deviceUpdates:[first.candidate.period]}),{source:'server',expiresAt:end});
});
test('conflicting receipts and invalidated or unrelated predecessors block projection',()=>{
  for(const patch of [{account:'other'},{product:'other'},{original:'22'},{invalidated:true},{end:start-1}]){
    assert.deepEqual(read(next,{anchor:{...anchor,...patch}}),none);
    assert.deepEqual(read(next,{deviceUpdates:[{...second.candidate.period,...patch}]}),none);
  }
});
test('adverse events and controls override the chain even on replay',()=>{
  for(const patch of [{seriesBlocked:true},{seriesBlocked:undefined},{controlsOff:false},{checkoutPaused:false},{fixtureActive:false}]){
    assert.deepEqual(read(next,patch),none);
  }
});
test('altered events, competing periods and duplicate conflicts fail closed',async()=>{
  const clash=await observed(next,'18');
  const mutated={...second,candidate:{...second.candidate,period:{...second.candidate.period,end:end-1}}};
  for(const bad of [clash,mutated,{...second,inbox:{...second.inbox,payloadHash:'wrong'}}]){
    assert.deepEqual(read(next,{observations:[first,second,bad]}),none);
  }
});
