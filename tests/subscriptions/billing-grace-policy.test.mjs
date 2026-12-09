import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {fileURLToPath} from 'node:url';
const compiled=await build({entryPoints:[fileURLToPath(new URL('./billing-grace-policy.ts',import.meta.url))],bundle:true,write:false,format:'esm',platform:'node'});
const {evaluateVerifiedGrace:run}=await import('data:text/javascript;base64,'+Buffer.from(compiled.outputFiles[0].text).toString('base64'));
const now=Date.now(),day=86400000,accountId='bb60bd46-25f0-4baa-abe0-bbd09ffb2bf7',originalTransactionId='12345',productId='com.rfgforge.solapath.plus.monthly';
const tx={environment:'Production',bundleId:'com.rfgforge.solapath',type:'Auto-Renewable Subscription',inAppOwnershipType:'PURCHASED',transactionId:'34567',originalTransactionId,appAccountToken:accountId,productId,purchaseDate:now-30*day,expiresDate:now-day,signedDate:now-1000,price:5990};
const ctx={accountId,boundOriginalTransactionId:originalTransactionId,appleStatus:4,observedAtMs:now,nowMs:now,maximumSnapshotAgeMs:120000};
const renewal={environment:'Production',originalTransactionId,productId,signedDate:now-1000,isInBillingRetryPeriod:true,gracePeriodExpiresDate:now+2*day,renewalDate:tx.expiresDate};
const cfg={enabled:true,days:3,renewals:'paid_only'};
const jws='fixture.renewal.signature';
const verify=async()=>renewal;
const noVerify=async()=>assert.fail('unexpected verification');
test('default disabled configuration cannot grant grace or invoke verifier',async()=>{
 for(const config of [{...cfg,enabled:false},{...cfg,days:7},{...cfg,renewals:'unknown'}])
  assert.equal((await run(tx,ctx,jws,config,noVerify)).reason,'disabled');
});
test('verified matching paid renewal grants only until signed grace expiry',async()=>{
 assert.deepEqual(await run(tx,ctx,jws,cfg,verify),{eligible:true,plan:'personal_plus',expiresAtMs:renewal.gracePeriodExpiresDate,basis:'verified_grace'});
 const family='com.rfgforge.solapath.family.annual';
 assert.equal((await run({...tx,productId:family},ctx,jws,cfg,async()=>({...renewal,productId:family}))).plan,'family');
});
test('wrong status, ownership, sandbox, revocation, stale and upgraded records cannot extend access',async()=>{
 for(const patch of [{environment:'Sandbox'},{appAccountToken:'wrong'},{revocationDate:now-1},{isUpgraded:true},{multiSeatInfo:{}},{productId:'unknown'},{expiresDate:now+day}]){
  assert.equal((await run({...tx,...patch},ctx,jws,cfg,noVerify)).eligible,false);
 }
 for(const patch of [{appleStatus:3},{appleStatus:5},{nowMs:now+120001}]){
  assert.equal((await run(tx,{...ctx,...patch},jws,cfg,noVerify)).eligible,false);
 }
});
test('paid-only policy excludes free trial and absent or invalid price evidence',async()=>{
 for(const patch of [{price:0},{price:undefined},{price:-1},{offerDiscountType:'FREE_TRIAL'}]){
  assert.equal((await run({...tx,...patch},ctx,jws,cfg,noVerify)).reason,'not_paid');
 }
 assert.equal((await run({...tx,price:0},ctx,jws,{...cfg,renewals:'all'},verify)).eligible,true);
});
test('mismatched or malformed renewal information is denied, including a future-product swap',async()=>{
 for(const patch of [{environment:'Sandbox'},{originalTransactionId:'999'},{productId:'com.rfgforge.solapath.family.annual'},{appAccountToken:'wrong'},{multiSeatInfo:{}},{isInBillingRetryPeriod:false},{signedDate:now+60001},{gracePeriodExpiresDate:Infinity},{renewalDate:now}]){
  assert.equal((await run(tx,ctx,jws,cfg,async()=>({...renewal,...patch}))).reason,'invalid_renewal');
 }
 assert.equal((await run(tx,ctx,jws,cfg,async()=>({...renewal,autoRenewProductId:'com.rfgforge.solapath.family.annual'}))).plan,'personal_plus');
});
test('expired grace and deadline exceeding configured cap never grant',async()=>{
 assert.equal((await run(tx,ctx,jws,cfg,async()=>({...renewal,gracePeriodExpiresDate:now}))).reason,'expired_grace');
 assert.equal((await run(tx,ctx,jws,cfg,async()=>({...renewal,gracePeriodExpiresDate:now+2*day+1}))).reason,'invalid_renewal');
});
test('signature failure and malformed JWS do not grant',async()=>{
 assert.equal((await run(tx,ctx,'bad',cfg,noVerify)).reason,'invalid_renewal');
 assert.equal((await run(tx,ctx,jws,cfg,async()=>{throw Error('verification failed')})).reason,'verification_unavailable');
});
