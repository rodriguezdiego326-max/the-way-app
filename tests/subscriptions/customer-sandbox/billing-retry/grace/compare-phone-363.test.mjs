import assert from 'node:assert/strict';
import test from 'node:test';
import {comparePhone} from './compare-phone-363.mjs';
const at=t=>'2026-12-20T01:'+t+'Z';
const tracking={device_comparison:'compare_family_in_grace',pairing:'paired_history',
 original_paid_end:at('01:00.000001'),grace_end:at('06:00'),checked_at:at('03:20'),
 expected_automatic_plan:'family',compare_from:at('01:00.000001'),compare_before:at('06:00'),expiry_notices:0};
const observation={build:363,app:'regular',automatic:true,sameAccount:true,checkoutPaused:true,
 earliest:at('03:00'),latest:at('03:10'),plan:'family'};
const result=(row={},phone={})=>comparePhone({...tracking,...row},{...observation,...phone}).result;
test('requires the same regular app and an automatic display with paused checkout',()=>{
 assert.equal(result(),'matches_observation');
 assert.equal(result({},{plan:'free'}),'plan_mismatch');
 for(const patch of [{automatic:false},{checkoutPaused:false},{sameAccount:false},{app:'staging'},{build:362},
   {earliest:at('03:11')},{latest:at('03:21')},{plan:'unknown'},{latest:'bad'}])
  assert.equal(result({},patch),'inconclusive');
});
test('only accept a time range entirely inside one verified interval',()=>{
 assert.equal(result({},{earliest:at('01:00')}),'inconclusive');
 assert.equal(result({},{earliest:at('01:00.000001')}),'matches_observation');
 for(const patch of [{checked_at:at('06:00')},{expiry_notices:1},{device_comparison:'review_history'},
  {pairing:'unknown'},{expected_automatic_plan:'free'},{compare_from:at('00:00')},{compare_before:null}])
  assert.equal(result(patch),'inconclusive');
});
test('an automatic Free observation has independent expiry delivery evidence',()=>{
 const row={...tracking,device_comparison:'compare_free_at_deadline',expected_automatic_plan:'free',
  checked_at:at('06:09'),compare_from:at('06:00'),compare_before:null};
 const phone={...observation,plan:'free',earliest:at('06:00'),latest:at('06:06')};
 for(const n of [0,1])assert.deepEqual(comparePhone({...row,expiry_notices:n},phone),
   {result:'matches_observation',phase:row.device_comparison,expiryNoticeObserved:!!n});
 assert.equal(result({...row,expiry_notices:2},phone),'inconclusive');
 assert.equal(result(row,{...phone,earliest:at('05:59.999999')}),'inconclusive');
});
test('a verified successor must start and be signed on the same side of the deadline',()=>{
 for(const [phase,start] of [['compare_recovery_in_grace','02:00'],['compare_late_recovery','06:00']]){
  const row={device_comparison:phase,successor_start:at(start),recovery_signed:at(start+'.100'),
   successor_end:at('30:00'),compare_from:at(start+'.100'),compare_before:at('30:00'),checked_at:at('09:00')};
  const phone={earliest:at('07:00'),latest:at('07:30')};
  assert.equal(result(row,phone),'matches_observation');
  assert.equal(result(row,{...phone,earliest:at(start)}),'inconclusive');
  assert.equal(result({...row,successor_start:at(start==='02:00'?'07:00':'02:00')},phone),'inconclusive');
 }
});
