import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {verifyProductMap} from '../../../scripts/verify-membership-bundle.mjs';
const read=f=>readFileSync(f,'utf8');
const native=read('plugins/apple-subscriptions/ios/Sources/AppleSubscriptionsPlugin/AppleSubscriptionsPlugin.swift');
const draft=read('tests/subscriptions/APP-STORE-SUBMISSION-DRAFT.md');
const record=JSON.parse(read('tests/subscriptions/evidence/APPLE-LAUNCH-READBACK-2026-12-15.json'));
test('regular group and four products pass even if reordered',()=>{
 const copy=structuredClone(record);
 copy.products.reverse();
 assert.equal(verifyProductMap(native,draft,copy).length,4);
});
test('changing the native group or the evidence fails independently',()=>{
 assert.throws(()=>verifyProductMap(native.replaceAll('22633810','22633811'),draft,record),/group mismatch/);
 const copy=structuredClone(record);
 copy.app.groupId='22633811';
 assert.throws(()=>verifyProductMap(native,draft,copy));
});
test('Apple sharing is distinct from an accepted additional SOLAPATH adult',()=>{
 for(const value of [true,undefined,'false']){
  const copy=structuredClone(record);
  copy.products[2].appleFamilySharingEnabled=value;
  assert.throws(()=>verifyProductMap(native,draft,copy),/unexpected Apple family sharing/);
 }
});
test('reject a coordinated swap of Apple IDs even with matching links and reviewer rows',()=>{
 const copy=structuredClone(record);
 const [a,b]=copy.products;
 const swap=text=>text.replaceAll(a.appleId,'TEMP_ID').replaceAll(b.appleId,a.appleId).replaceAll('TEMP_ID',b.appleId);
 const altered=JSON.parse(swap(JSON.stringify(copy)));
 assert.throws(()=>verifyProductMap(native,swap(draft),altered),/product mapping/);
});
