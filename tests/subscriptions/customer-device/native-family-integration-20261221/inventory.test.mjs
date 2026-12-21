import test from 'node:test';import assert from 'node:assert/strict';import {inspectSku,combineInventory,skuRoot} from './inventory-contract.mjs';
const sku='com.rfgforge.solapath.staging.family.monthly',group={type:'subscriptionGroups',id:'123'},s={type:'subscriptions',id:'456',attributes:{productId:sku,subscriptionPeriod:'ONE_MONTH',state:'READY_TO_SUBMIT',familySharable:false}};
function stub(over={}){const calls=[];return {calls,read:async path=>{calls.push(path);return over[path]??({[skuRoot]:[group],'/v1/subscriptionGroups/123/subscriptions?limit=200':[s],'/v1/subscriptions/456/introductoryOffers?limit=200':[]})[path];}};}
test('exact sandbox monthly SKU, bounded GET paths',async()=>{const x=stub();const r=await inspectSku(x.read);assert.equal(r.sku,sku);assert.equal(r.introOfferCount,0);assert.deepEqual(x.calls,[skuRoot,'/v1/subscriptionGroups/123/subscriptions?limit=200','/v1/subscriptions/456/introductoryOffers?limit=200']);});
for(const [name,attrs] of Object.entries({regularProduct:{productId:'com.rfgforge.solapath.family.monthly'},annual:{subscriptionPeriod:'ONE_YEAR'},familySharing:{familySharable:true},incomplete:{state:'MISSING_METADATA'}}))test(name+' rejected',async()=>{const x=stub({'/v1/subscriptionGroups/123/subscriptions?limit=200':[{...s,attributes:{...s.attributes,...attrs}}]});await assert.rejects(inspectSku(x.read));});
test('intro offers denied',async()=>{const x=stub({'/v1/subscriptions/456/introductoryOffers?limit=200':[{}]});await assert.rejects(inspectSku(x.read));});
test('opaque path traversal refused',async()=>{const x=stub({[skuRoot]:[{...group,id:'../apps'}]});await assert.rejects(inspectSku(x.read));assert.deepEqual(x.calls,[skuRoot]);});
test('ambiguous SKU denied',async()=>{const x=stub({'/v1/subscriptionGroups/123/subscriptions?limit=200':[s,{...s,id:'789'}]});await assert.rejects(inspectSku(x.read));});
test('allocate only after existing build 365 or newer and exact owner-only gate',async()=>{const skuReceipt=await inspectSku(stub().read);const o={status:'STAGING_OWNER_READ_ONLY_PREFLIGHT',app:'6845691284',bundle:'com.rfgforge.solapath.staging',ownerCount:1,automaticDistribution:false,readOnly:true,upload:false,assignment:false,highest:365,proposedBuild:366,inventoryDigest:'a'.repeat(64)};assert.equal(combineInventory(o,skuReceipt).proposedBuild,366);for(const patch of [{highest:364,proposedBuild:365},{proposedBuild:367},{ownerCount:2},{automaticDistribution:true},{upload:true}])assert.throws(()=>combineInventory({...o,...patch},skuReceipt));});
test('failed gate reports redacted period, state and sharing without weakening denial',async()=>{
 for(const [attrs,expected] of [[{subscriptionPeriod:'ONE_YEAR'},'periodMatches'],[{state:'MISSING_METADATA'},'stateMatches'],[{familySharable:true},'sharingMatches'],[{familySharable:null},'sharingMatches']]){
  const notes=[];const x=stub({'/v1/subscriptionGroups/123/subscriptions?limit=200':[{...s,attributes:{...s.attributes,...attrs}}]});
  await assert.rejects(inspectSku(x.read,n=>notes.push(n)),/staging_sku_not_standard_monthly/);
  assert.equal(notes.length,1);assert.equal(notes[0][expected],false);
  assert.equal(notes[0].productMatches,true);assert.equal('subscriptionId' in notes[0],false);
  assert.equal(x.calls.length,2);
 }
});
test('redacted observation preserves missing or unexpected fields as null, denies',async()=>{
 const notes=[],x=stub({'/v1/subscriptionGroups/123/subscriptions?limit=200':[{...s,attributes:{productId:sku,state:'https://secret.invalid',familySharable:'false'}}]});
 await assert.rejects(inspectSku(x.read,n=>notes.push(n)),/staging_sku_not_standard_monthly/);
 assert.equal(notes[0].state,null);assert.equal(notes[0].subscriptionPeriod,null);assert.equal(notes[0].familySharable,null);
});
test('intro count observed on refusal and no additional paths',async()=>{
 const notes=[],x=stub({'/v1/subscriptions/456/introductoryOffers?limit=200':[{}]});
 await assert.rejects(inspectSku(x.read,n=>notes.push(n)),/staging_intro_offer_present/);
 assert.deepEqual(notes[1],{kind:'staging_intro_offers_observed',count:1});
 assert.equal(x.calls.length,3);
});
