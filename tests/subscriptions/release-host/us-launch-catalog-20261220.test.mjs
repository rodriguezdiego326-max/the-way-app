import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {reconcile} from './us-launch-catalog.mjs';

const observation=JSON.parse(readFileSync(new URL('../evidence/APPLE-LAUNCH-READBACK-2026-12-20.json',import.meta.url)));
test('dated recorded readback matches four approved base prices, mapped periods and storefront',()=>{
 const results=reconcile(observation.products,observation.products);
 assert.deepEqual(results.map(p=>[p.appleId,p.approvedUSD,p.state]),[
  ['6840272143','5.99','price_match'],['6840272973','49.99','price_match'],
  ['6840273137','9.99','price_match'],['6840273488','89.99','price_match']
 ]);
 for(const p of observation.products) {
  assert.equal(p.selectedTerritoryCount,1);
  assert.equal(p.upcomingPriceChanges,0);
  assert.equal(p.customerEligibilityVerified,false);
  assert.equal(p.introductoryOffer,'Free for the first week');
  assert.equal(p.annualBilling,p.duration==='1 year'?'one year upfront':null);
 }
});
test('recorded business agreements are active without retaining sensitive account details',()=>{
 const result=observation.commercialPrerequisites;
 for(const id of ['freeAppsAgreement','paidAppsAgreement','usBanking','usW9','digitalServicesAct'])assert.equal(result[id],'Active');
 assert.equal(result.sensitiveAccountDetailsRetained,false);
});
test('channel, seat and localization differences remain explicit rather than implying release approval',()=>{
 assert.deepEqual(observation.scope.proposedChannels,['The App Store']);
 assert.equal(observation.scope.ownerApprovalForScopeRecorded,false);
 for(const p of observation.products) {
  assert.deepEqual(p.purchaseChannels,['The App Store','Apple Business','Apple School Manager']);
  assert.equal(p.multiseatPurchases,'Allowed');
  assert.equal(p.appleFamilySharingEnabled,false);
  assert.deepEqual(p.localizationsObserved,['English (U.S.)']);
  assert.equal(p.status,'Prepare for Submission');
  assert.match(p.reviewScreenshotObservation,/no attached image visible/);
 }
});
test('dated readback never substitutes for physical candidate or submission decision',()=>{
 assert.equal(observation.reviewDateCentral,'2026-12-20');
 assert.equal(observation.freshBrowserReadPerformedByThisAudit,false);
 assert.equal(observation.externalMutations,0);
 assert.equal(observation.app.newMembershipRequiresNewAppVersion,true);
 assert.equal(observation.app.visibleSavedGraceDuration,null);
 for(const key of ['actualSignedCustomerEligibleSheetVerified','reviewerAccessVerified','externalSupportVerifiedForFinalBuild','providerRightsAndLimitsApproved','retentionApproved','submissionAuthorized'])assert.equal(observation.scope[key],false);
 assert.equal(observation.releaseReady,false);
});
test('catalog mismatch still fails despite latest dated readback',()=>{
 const products=structuredClone(observation.products);
 products[1].price=products[0].price;
 assert.equal(reconcile(products,products)[1].state,'price_difference');
 products[1].appleId=products[0].appleId;
 assert.throws(()=>reconcile(products,products));
});
