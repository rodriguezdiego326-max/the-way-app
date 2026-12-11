import {test} from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,createHash} from 'node:crypto';
import {testDelivery,testDeliveryEvidence} from './test-apple-sandbox-notification-delivery.mjs';
const env={SOLAPATH_SANDBOX_TEST_APPROVED:'true',SOLAPATH_IAP_ISSUER_ID:'bb60bd46-25f0-4baa-abe0-bbd09ffb2bf7',SOLAPATH_IAP_KEY_ID:'ABCDEFGHIJ',SOLAPATH_IAP_PRIVATE_KEY:generateKeyPairSync('ec',{namedCurve:'prime256v1',privateKeyEncoding:{type:'pkcs8',format:'pem'},publicKeyEncoding:{type:'spki',format:'pem'}}).privateKey};
const payload='abc.def.ghi';
test('approval and valid credentials required before any request',async()=>{
 for(const patch of [{SOLAPATH_SANDBOX_TEST_APPROVED:'false'},{SOLAPATH_IAP_PRIVATE_KEY:''}]){
  const result=await testDelivery({...env,...patch},{makeClient:()=>assert.fail('must not contact Apple')});
  assert.ok(['not_approved','invalid_configuration'].includes(result.status));
 }
});
test('one test request and bounded polling; success output contains hash only',async()=>{
 let sends=0,polls=0;
 const result=await testDelivery(env,{pause:async()=>{},makeClient:()=>({
  requestTestNotification:async()=>{sends++;return {testNotificationToken:'private-token'};},
  getTestNotificationStatus:async token=>{assert.equal(token,'private-token');polls++;return polls===1?{sendAttempts:[]}:{sendAttempts:[{sendAttemptResult:'SUCCESS'}],signedPayload:payload};}
 })});
 assert.equal(sends,1);assert.equal(polls,2);
 assert.deepEqual(result,{status:'apple_reported_delivery',environment:'Sandbox',result:'SUCCESS',receiptHash:createHash('sha256').update(payload).digest('hex')});
});
test('failed delivery cannot be reported as successful',async()=>{
 const result=await testDelivery(env,{makeClient:()=>({requestTestNotification:async()=>({testNotificationToken:'private-token'}),getTestNotificationStatus:async()=>({sendAttempts:[{sendAttemptResult:'TIMED_OUT'}]})})});
 assert.deepEqual(result,{status:'delivery_failed',environment:'Sandbox',result:'TIMED_OUT'});
});
test('failed Apple delivery includes only a bounded payload hash for rejection correlation',async()=>{
 for(const signedPayload of [payload,undefined,'private-invalid-payload','a'.repeat(65537)+'.b.c']){
  let sends=0;
  const result=await testDelivery(env,{makeClient:()=>({requestTestNotification:async()=>{sends++;return {testNotificationToken:'private-token'};},getTestNotificationStatus:async()=>({sendAttempts:[{sendAttemptResult:'UNSUCCESSFUL_HTTP_RESPONSE_CODE'}],signedPayload})})});
  assert.equal(sends,1);
  assert.deepEqual(result,{status:'delivery_failed',environment:'Sandbox',result:'UNSUCCESSFUL_HTTP_RESPONSE_CODE',...(signedPayload===payload?{receiptHash:createHash('sha256').update(payload).digest('hex')}:{})});
  assert.doesNotMatch(JSON.stringify(result),/private-|abc\.def\.ghi/);
 }
});
test('no retry of notification POST and no secret disclosure on errors',async()=>{
 let count=0;
 const result=await testDelivery(env,{makeClient:()=>({requestTestNotification:async()=>{count++;throw {httpStatusCode:401,message:env.SOLAPATH_IAP_PRIVATE_KEY};}})});
 assert.equal(count,1);assert.deepEqual(result,{status:'request_failed',httpStatus:401});
});
test('unconfirmed delivery stops after eight status queries',async()=>{
 let count=0;
 const result=await testDelivery(env,{pause:async()=>{},makeClient:()=>({requestTestNotification:async()=>({testNotificationToken:'private-token'}),getTestNotificationStatus:async()=>{count++;return {sendAttempts:[]};}})});
 assert.equal(count,8);assert.equal(result.status,'delivery_unconfirmed');
});

test('Apple URL-not-found error is distinguished without exposing arbitrary messages',async()=>{
 const result=await testDelivery(env,{makeClient:()=>({requestTestNotification:async()=>{throw {httpStatusCode:404,apiError:4040007,errorMessage:'private token or response'};}})});
 assert.deepEqual(result,{status:'request_failed',httpStatus:404,appleErrorCode:4040007,reason:'notification_url_not_found'});
});
test('arbitrary error values cannot leak into diagnostic output',async()=>{
 const result=await testDelivery(env,{makeClient:()=>({requestTestNotification:async()=>{throw {httpStatusCode:404,apiError:env.SOLAPATH_IAP_PRIVATE_KEY,errorMessage:'secret'};}})});
 assert.deepEqual(result,{status:'request_failed',httpStatus:404});
});

test('evidence records deterministic UTC interval and fixed sandbox identity around the sanitized result',async()=>{
 const times=[Date.parse('2026-12-09T16:00:00.000Z'),Date.parse('2026-12-09T16:00:02.250Z')];
 let requests=0;
 const result=await testDeliveryEvidence({...env,environment:'Production',bundleId:'private-override',appleAppId:1,endpoint:'private-override'},{now:()=>times.shift(),makeClient:()=>({requestTestNotification:async()=>{
  requests++;throw {httpStatusCode:404,apiError:4040007,errorMessage:'private-response',body:'private-response'};
 }})});
 assert.equal(requests,1);assert.equal(times.length,0);
 assert.deepEqual(result,{
  schemaVersion:1,startedAtUtc:'2026-12-09T16:00:00.000Z',completedAtUtc:'2026-12-09T16:00:02.250Z',clockStatus:'valid',
  environment:'Sandbox',bundleId:'com.rfgforge.solapath',appleAppId:6803636196,
  endpoint:'https://api.storekit-sandbox.apple.com/inApps/v1/notifications/test',resultFormat:'sanitized_summary',rawResponseCaptured:false,
  result:{status:'request_failed',httpStatus:404,appleErrorCode:4040007,reason:'notification_url_not_found'},
 });
});
test('evidence wrapper preserves approval/configuration gates and rejects invalid starting clocks before client creation',async()=>{
 const mustNotContact=()=>assert.fail('must not contact Apple');
 for(const [patch,status] of [[{SOLAPATH_SANDBOX_TEST_APPROVED:'false'},'not_approved'],[{SOLAPATH_IAP_PRIVATE_KEY:''},'invalid_configuration']]){
  const result=await testDeliveryEvidence({...env,...patch},{now:()=>1796832000000,makeClient:mustNotContact});
  assert.deepEqual(result.result,{status});assert.equal(result.clockStatus,'valid');
 }
 for(const now of [()=>NaN,()=>Infinity,()=>-1,()=>8640000000000001,()=>env.SOLAPATH_IAP_PRIVATE_KEY,()=>{throw Error('private-clock-error');}]){
  const result=await testDeliveryEvidence(env,{now,makeClient:mustNotContact});
  assert.deepEqual(result.result,{status:'invalid_clock'});
  assert.equal(result.startedAtUtc,null);assert.equal(result.completedAtUtc,null);assert.equal(result.clockStatus,'invalid_start_clock');
  assert.equal(result.rawResponseCaptured,false);
  assert.ok(!JSON.stringify(result).includes('private-clock-error'));
  assert.ok(!JSON.stringify(result).includes(env.SOLAPATH_IAP_PRIVATE_KEY));
 }
});
test('an invalid completion clock keeps the safe operation result without inventing a completion time',async()=>{
 const times=[1796832000000,1796831999000];
 let sends=0,polls=0;
 const result=await testDeliveryEvidence(env,{now:()=>times.shift(),makeClient:()=>({
  requestTestNotification:async()=>{sends++;return {testNotificationToken:'private-token'};},
  getTestNotificationStatus:async()=>{polls++;return {sendAttempts:[{sendAttemptResult:'SUCCESS'}],signedPayload:payload};},
 })});
 assert.equal(sends,1);assert.equal(polls,1);assert.equal(result.clockStatus,'invalid_completion_clock');
 assert.equal(result.completedAtUtc,null);
 assert.deepEqual(result.result,{status:'apple_reported_delivery',environment:'Sandbox',result:'SUCCESS',receiptHash:createHash('sha256').update(payload).digest('hex')});
 assert.ok(!JSON.stringify(result).includes('private-token'));assert.ok(!JSON.stringify(result).includes(payload));
});
test('unexpected adapter failures are sanitized without another test notification',async()=>{
 let sends=0,polls=0;
 const result=await testDeliveryEvidence(env,{now:()=>1796832000000,pause:async()=>{throw Error('private-adapter-error '+env.SOLAPATH_IAP_PRIVATE_KEY);},makeClient:()=>({
  requestTestNotification:async()=>{sends++;return {testNotificationToken:'private-token'};},
  getTestNotificationStatus:async()=>{polls++;return {sendAttempts:[]};},
 })});
 assert.equal(sends,1);assert.equal(polls,1);assert.deepEqual(result.result,{status:'diagnostic_failed'});
 const output=JSON.stringify(result);
 for(const secret of ['private-adapter-error','private-token',env.SOLAPATH_IAP_PRIVATE_KEY])assert.ok(!output.includes(secret));
});
