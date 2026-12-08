import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import ts from 'typescript';
import { SignedDataVerifier, Environment } from '@apple/app-store-server-library';

async function load(path) {
 const source=readFileSync(new URL(path,import.meta.url),'utf8');
 const {outputText}=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ES2022}});
 return import('data:text/javascript;base64,'+Buffer.from(outputText).toString('base64'));
}
const {classifyNotification:classify,processNotification:process}=await load('./notification-policy.ts');
const {appleRootG3}=await load('../../supabase/functions/apple-subscription-sandbox/appleRoot.ts');
const now=Date.UTC(2026,11,7,20);
const options={environment:'Production',appAppleId:1234567890,nowMs:now};
const bundleId='com.rfgforge.solapath';
const body={signedPayload:'fixture.outer.signature'};
const nested='fixture.inner.signature';
const data={bundleId,environment:'Production',appAppleId:options.appAppleId,signedTransactionInfo:nested};
const envelope={version:'2.0',notificationUUID:'bb60bd46-25f0-4baa-abe0-bbd09ffb2bf7',signedDate:now,notificationType:'DID_RENEW',data};
const transaction={bundleId,environment:'Production',type:'Auto-Renewable Subscription',inAppOwnershipType:'PURCHASED',productId:bundleId+'.plus.monthly',originalTransactionId:'10001',transactionId:'10002',signedDate:now};
function fixture(n={},tx={}){
 const calls=[];
 const verifier={
  async verifyAndDecodeNotification(jws){calls.push('outer');assert.equal(jws,body.signedPayload);return {...envelope,...n};},
  async verifyAndDecodeTransaction(jws){calls.push('inner');assert.equal(jws,nested);return {...transaction,...tx};}
 };
 return {verifier,calls};
}
test('supported lifecycle events queue reconciliation rather than granting or revoking directly',async()=>{
 for(const notificationType of ['SUBSCRIBED','DID_RENEW','DID_CHANGE_RENEWAL_STATUS','DID_CHANGE_RENEWAL_PREF','DID_FAIL_TO_RENEW','GRACE_PERIOD_EXPIRED','EXPIRED','REFUND','REFUND_REVERSED','OFFER_REDEEMED','RENEWAL_EXTENDED','PRICE_INCREASE','REVOKE']){
  const f=fixture({notificationType});
  const result=await classify(body,f.verifier,options);
  assert.equal(result.kind,'reconcile');
  assert.equal(result.originalTransactionId,'10001');
  assert.equal(result.transactionId,'10002');
  assert.equal(result.notificationType,notificationType);
  assert.equal(result.environment,'Production');
  assert.match(result.payloadHash,/^[a-f0-9]{64}$/);
  assert.deepEqual(f.calls,['outer','inner']);
  assert.equal(Object.hasOwn(result,'accountId'),false);
  assert.equal(Object.hasOwn(result,'eligible'),false);
  assert.equal(Object.hasOwn(result,'signedPayload'),false);
 }
});
test('test notification has no transaction or reconciliation side effect',async()=>{
 const f=fixture({notificationType:'TEST'});
 const event=await classify(body,f.verifier,options);
 assert.equal(event.kind,'test');assert.deepEqual(f.calls,['outer']);
 assert.equal(Object.hasOwn(event,'originalTransactionId'),false);
});
test('unknown, summary and multiseat events require manual review',async()=>{
 for(const [n,tx] of [[{notificationType:'UNCLAIM_SEATS'},{}],[{notificationType:'RENEWAL_EXTENSION',data:undefined},{}],[{notificationType:'FUTURE_EVENT'},{}],[{notificationType:'REFUND',subtype:'SEATS'},{}],[{subtype:'INCREASE_QUANTITY'},{}],[{},{multiSeatInfo:{}}],[{},{inAppOwnershipType:'FAMILY_SHARED'}],[{},{productId:'unrecognized'}]]){
  const f=fixture(n,tx);
  const event=await classify(body,f.verifier,options);
  assert.equal(event.kind,'manual_review');
  assert.equal(Object.hasOwn(event,'originalTransactionId'),false);
 }
});
test('both verified layers must match environment and application',async()=>{
 for(const [n,tx] of [[{data:{...data,bundleId:'wrong.app'}},{}],[{data:{...data,environment:'Sandbox'}},{}],[{data:{...data,appAppleId:12}},{}],[{},{bundleId:'wrong.app'}],[{},{environment:'Sandbox'}],[{data:undefined},{}],[{data:{...data,signedTransactionInfo:undefined}},{}]]){
  const f=fixture(n,tx);await assert.rejects(classify(body,f.verifier,options),/invalid_apple_notification/);
 }
});
test('sandbox events are isolated and require their own verifier and matching environment',async()=>{
 const f=fixture({data:{...data,environment:'Sandbox'}},{environment:'Sandbox'});
 const event=await classify(body,f.verifier,{...options,environment:'Sandbox'});
 assert.equal(event.environment,'Sandbox');assert.equal(event.kind,'reconcile');
 await assert.rejects(classify(body,f.verifier,options),/invalid_apple_notification/);
});
test('missing app ID, malformed notification metadata and transaction IDs reject',async()=>{
 for(const n of [{version:'1.0'},{notificationUUID:'invalid'},{signedDate:now+60001},{notificationType:'bad event'}]){
  await assert.rejects(classify(body,fixture(n).verifier,options),/invalid_apple_notification/);
 }
 await assert.rejects(classify(body,fixture({}, {originalTransactionId:'invalid'}).verifier,options),/invalid_apple_notification/);
 await assert.rejects(classify(body,fixture().verifier,{...options,appAppleId:undefined}),/invalid_apple_notification/);
});
test('invalid outer and nested verification never reach writer',async()=>{
 for(const method of ['verifyAndDecodeNotification','verifyAndDecodeTransaction']){
  const f=fixture();f.verifier[method]=async()=>{throw new Error('verification failed')};
  let calls=0;assert.equal(await process(body,f.verifier,options,async()=>{calls++;return 'stored'}),400);assert.equal(calls,0);
 }
 const f=fixture();
 assert.equal(await process({signedPayload:'not-a-jws'},f.verifier,options,async()=>{throw Error('must not run')}),400);
 assert.equal(await process({signedPayload:'a'.repeat(65537)+'.b.c'},f.verifier,options,async()=>{throw Error('must not run')}),400);
 assert.deepEqual(f.calls,[]);
});
test('Apple real signature verifier rejects a forged outer payload',async()=>{
 const verifier=new SignedDataVerifier([Buffer.from(appleRootG3,'base64')],true,Environment.SANDBOX,bundleId);
 const encoded=x=>Buffer.from(JSON.stringify(x)).toString('base64url');
 const forged={signedPayload:encoded({alg:'ES256',x5c:[appleRootG3]})+'.'+encoded({...envelope,data:{...data,environment:'Sandbox'}})+'.'+Buffer.alloc(64).toString('base64url')};
 let written=0;
 assert.equal(await process(forged,verifier,{environment:'Sandbox',nowMs:now},async()=>{written++;return 'stored'}),400);
 assert.equal(written,0);
});
test('acknowledge only confirmed durable insertion or exact duplicate; failures remain retryable',async()=>{
 for(const [outcome,status] of [['stored',200],['already_stored',200],['conflict',503],['unknown',503]]){
  assert.equal(await process(body,fixture().verifier,options,async()=>outcome),status);
 }
 assert.equal(await process(body,fixture().verifier,options,async()=>{throw Error('db unavailable')}),503);
});
test('normalized notification identity and payload hash are stable for retries',async()=>{
 const a=await classify(body,fixture().verifier,options);
 const b=await classify(body,fixture().verifier,options);
 assert.deepEqual(a,b);
});
