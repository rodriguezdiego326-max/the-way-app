import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { probeSandbox } from './probe-apple-sandbox-api.mjs';
const key=generateKeyPairSync('ec',{namedCurve:'prime256v1',privateKeyEncoding:{type:'pkcs8',format:'pem'},publicKeyEncoding:{type:'spki',format:'pem'}}).privateKey;
const env={SOLAPATH_IAP_ISSUER_ID:'bb60bd46-25f0-4baa-abe0-bbd09ffb2bf7',SOLAPATH_IAP_KEY_ID:'ABCDEFGHIJ',SOLAPATH_IAP_PRIVATE_KEY:key};
const clock=()=>Date.UTC(2026,11,8,20);
test('missing or invalid credentials never call Apple',async()=>{
 for(const patch of [{SOLAPATH_IAP_PRIVATE_KEY:''},{SOLAPATH_IAP_KEY_ID:'bad'},{SOLAPATH_IAP_ISSUER_ID:'bad'}]){
  assert.deepEqual(await probeSandbox({...env,...patch},{makeClient:()=>assert.fail('must not call')}),{status:'invalid_configuration'});
 }
});
test('empty history confirms authentication and sends only a bounded read-only request',async()=>{
 let calls=0;
 const result=await probeSandbox(env,{now:clock,makeClient:()=>({getNotificationHistory:async(token,range)=>{
  calls++;assert.equal(token,null);assert.deepEqual(range,{startDate:clock()-3601000,endDate:clock()-1000});
  return {notificationHistory:[],hasMore:false};
 }})});
 assert.equal(calls,1);assert.deepEqual(result,{status:'authenticated',environment:'Sandbox'});
});
test('history content and pagination tokens never appear in probe output',async()=>{
 const result=await probeSandbox(env,{makeClient:()=>({getNotificationHistory:async()=>({notificationHistory:[{signedPayload:'private-payload'}],hasMore:true,paginationToken:'private-token'})})});
 assert.deepEqual(result,{status:'authenticated',environment:'Sandbox'});
});
test('HTTP failures and SDK errors return sanitized non-success states',async()=>{
 for(const [code,status] of [[401,'authentication_rejected'],[404,'account_or_resource_not_found'],[429,'rate_limited'],[500,'apple_request_failed']]){
  assert.deepEqual(await probeSandbox(env,{makeClient:()=>({getNotificationHistory:async()=>{throw {httpStatusCode:code,message:key}}})}),{status,httpStatus:code});
 }
 assert.deepEqual(await probeSandbox(env,{makeClient:()=>{throw Error(key)}}),{status:'connection_or_sdk_failure'});
});
test('malformed response cannot claim authentication',async()=>{
 assert.deepEqual(await probeSandbox(env,{makeClient:()=>({getNotificationHistory:async()=>({})})}),{status:'unexpected_response'});
});
