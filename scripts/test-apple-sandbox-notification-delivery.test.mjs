import {test} from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,createHash} from 'node:crypto';
import {testDelivery} from './test-apple-sandbox-notification-delivery.mjs';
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
