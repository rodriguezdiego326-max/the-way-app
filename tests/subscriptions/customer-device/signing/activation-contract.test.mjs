import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {digest} from './fixture-binding.mjs';
import {activation,branch,routeScope,validateActivation} from './activation-contract.mjs';
const now=1700000000000,source='a'.repeat(40),tree='b'.repeat(40),key='sb_publishable_1234567890abcdefghijklmnop';
const marker='customer-device-qualification-v1',project='axlfbhiedcrefyffmfvs',a='a54596bf-7248-4e60-a144-2312b631bfb0',b='a54596bf-7248-4e60-a144-2312b631bfb1',family='a54596bf-7248-4e60-a144-2312b631bfb3';
const configuration={fixtures:{'solapath-owner-features-test-fixture-a@example.invalid':a,'solapath-owner-features-test-fixture-b@example.invalid':b},families:{[family]:[a,b]}};
const binding={version:1,project,bundle:'com.rfgforge.solapath.staging',source,marker,configuration,publicKeySha256:createHash('sha256').update(key).digest('hex'),configurationSha256:digest(configuration),issuedAt:now-1000,expiresAt:now+2*3600000-1000,releaseEnabled:false,familyMutations:false,providerCalls:0};
const fixtures=Object.entries(configuration.fixtures).map(([email,id])=>({id,email,marker,createdAt:now-2000,authVerified:true,profileVerified:true}));
const receipt={status:'STAGING_CUSTOMER_FIXTURE_HOST_READBACK',source,project,bindingSha256:digest(binding),configurationSha256:digest(configuration),observedAt:now-500,expiresAt:binding.expiresAt,fixtures,families:configuration.families,routes:['the-way-intelligence','memory-retrieval','delete-account'].map(name=>({name,version:5,verifyJwt:true,handlerSha256:'c'.repeat(64),scopeSha256:digest(routeScope(binding,fixtures,name)),ready:true})),releaseEnabled:false,purchaseWindows:0,pendingAuth:0,closureLeases:0,providerCalls:0,familyMutations:false,cleanupOwnerVerified:true};
const env={CM_BRANCH:branch,CM_COMMIT:source,CM_BUILD_ID:'run',CUSTOMER_REVIEWED_COMMIT:source,CUSTOMER_REVIEWED_TREE:tree,CUSTOMER_DEVICE_ACTIVATION:activation,CUSTOMER_APPLE_INVENTORY_DIGEST:'d'.repeat(64),CUSTOMER_FIXTURE_BINDING_SHA256:digest(binding),CUSTOMER_HOST_RECEIPT_SHA256:digest(receipt)};
const check=(other={})=>validateActivation({env,source,tree,binding,receipt,key,now,...other});
test('exact reviewed host, source, tree and current receipt qualify shape only',()=>assert.deepEqual(check(),{expiresAt:receipt.expiresAt,fixtureCount:2,routeCount:3,receiptSha:digest(receipt)}));
test('wrong branch, build tree, PR, actual activation and digest fail closed',()=>{
 for(const change of [{CM_BRANCH:'main'},{CM_PULL_REQUEST_NUMBER:'7'},{CUSTOMER_REVIEWED_TREE:'f'.repeat(40)},{CUSTOMER_DEVICE_ACTIVATION:'yes'},{CUSTOMER_HOST_RECEIPT_SHA256:'f'.repeat(64)},{CUSTOMER_APPLE_INVENTORY_DIGEST:''}])assert.throws(()=>check({env:{...env,...change}}));
});
test('unexpected customer, changed household and missing route refuse even with changed digest',()=>{
 for(const r of [{...receipt,fixtures:[{...fixtures[0],email:'outsider@example.invalid'},fixtures[1]]},{...receipt,families:{}},{...receipt,routes:receipt.routes.slice(0,2)},{...receipt,routes:[{...receipt.routes[0],verifyJwt:false},...receipt.routes.slice(1)]},{...receipt,routes:[{...receipt.routes[0],scopeSha256:'e'.repeat(64)},...receipt.routes.slice(1)]},{...receipt,releaseEnabled:true},{...receipt,purchaseWindows:1},{...receipt,cleanupOwnerVerified:false},{...receipt,observedAt:now-11*60000}]){
  assert.throws(()=>check({receipt:r,env:{...env,CUSTOMER_HOST_RECEIPT_SHA256:digest(r)}}));
 }
});
test('expired or insufficient fixture lifetime, provider and shared credentials refuse',()=>{
 assert.throws(()=>check({now:receipt.expiresAt-10*60000}));
 assert.throws(()=>check({key:'sb_secret_not_allowed'}));
 const r={...receipt,providerCalls:1};assert.throws(()=>check({receipt:r,env:{...env,CUSTOMER_HOST_RECEIPT_SHA256:digest(r)}}));
});

test('route scope has deterministic identity order and a two-hour maximum',()=>{
 assert.deepEqual(routeScope(binding,fixtures,'delete-account'),routeScope(binding,[...fixtures].reverse(),'delete-account'));
 const extended={...binding,expiresAt:binding.expiresAt+60000};
 const r={...receipt,bindingSha256:digest(extended),expiresAt:extended.expiresAt,routes:receipt.routes.map(x=>({...x,scopeSha256:digest(routeScope(extended,fixtures,x.name))}))};
 assert.throws(()=>check({binding:extended,receipt:r,env:{...env,CUSTOMER_FIXTURE_BINDING_SHA256:digest(extended),CUSTOMER_HOST_RECEIPT_SHA256:digest(r)}}),/host_receipt_stale/);
});
