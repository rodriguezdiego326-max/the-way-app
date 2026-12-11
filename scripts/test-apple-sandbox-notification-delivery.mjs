import { AppStoreServerAPIClient, Environment } from '@apple/app-store-server-library';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { validateConfig } from './probe-apple-sandbox-api.mjs';
const outcomes=new Set(['SUCCESS','CIRCULAR_REDIRECT','INVALID_RESPONSE','NO_RESPONSE','OTHER','PREMATURE_CLOSE','SOCKET_ISSUE','TIMED_OUT','TLS_ISSUE','UNSUCCESSFUL_HTTP_RESPONSE_CODE','UNSUPPORTED_CHARSET']);
const errorStatus=e=>{
 const httpStatus=e?.httpStatusCode;
 if(!Number.isInteger(httpStatus)||httpStatus<400||httpStatus>599)return {};
 const apiError=e?.apiError;
 return {httpStatus,...(Number.isInteger(apiError)&&apiError>=4000000&&apiError<=5999999?{appleErrorCode:apiError}:{}),...(apiError===4040007?{reason:'notification_url_not_found'}:{})};
};
export async function testDelivery(env,{makeClient=c=>new AppStoreServerAPIClient(c.privateKey,c.keyId,c.issuerId,'com.rfgforge.solapath',Environment.SANDBOX),pause=()=>new Promise(r=>setTimeout(r,5000))}={}){
 let config;
 try{config=validateConfig(env);}catch{return {status:'invalid_configuration'};}
 if(env.SOLAPATH_SANDBOX_TEST_APPROVED!=='true')return {status:'not_approved'};
 let client,token;
 try{
  client=makeClient(config);
  const r=await client.requestTestNotification();
  token=r?.testNotificationToken;
  if(typeof token!=='string'||!token||token.length>8192)return {status:'invalid_test_response'};
 }catch(e){return {status:'request_failed',...errorStatus(e)};}
 // Never submit a second notification automatically. Bounded read-only polling.
 for(let i=0;i<8;i++){
  try{
   const r=await client.getTestNotificationStatus(token);
   const attempts=Array.isArray(r?.sendAttempts)?r.sendAttempts:[];
   const result=attempts.at(-1)?.sendAttemptResult;
   if(outcomes.has(result)){
    const validPayload=typeof r.signedPayload==='string'&&r.signedPayload.length<=65536&&/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(r.signedPayload);
    const correlation=validPayload?{receiptHash:createHash('sha256').update(r.signedPayload).digest('hex')}:{};
    if(result!=='SUCCESS')return {status:'delivery_failed',environment:'Sandbox',result,...correlation};
    if(!validPayload)return {status:'invalid_delivery_payload'};
    // A hash is used solely to correlate the independently verified private DB receipt.
    return {status:'apple_reported_delivery',environment:'Sandbox',result,...correlation};
   }
   if(result!=null)return {status:'unknown_delivery_result'};
  }catch(e){
   if(e?.httpStatusCode!==404)return {status:'status_lookup_failed',...errorStatus(e)};
  }
  if(i<7)await pause();
 }
 return {status:'delivery_unconfirmed',environment:'Sandbox'};
}
const clockValue=now=>{
 try{const value=now();return Number.isSafeInteger(value)&&value>0&&value<=8640000000000000?value:null;}catch{return null;}
};
export async function testDeliveryEvidence(env,{now=Date.now,...dependencies}={}){
 const started=clockValue(now);
 let result;
 if(started===null)result={status:'invalid_clock'};
 else{
  // Keep unexpected adapter/clock failures from printing credentials or raw SDK errors.
  try{result=await testDelivery(env,dependencies);}catch{result={status:'diagnostic_failed'};}
 }
 const completed=started===null?null:clockValue(now);
 const validCompletion=completed!==null&&completed>=started;
 return {
  schemaVersion:1,
  startedAtUtc:started===null?null:new Date(started).toISOString(),
  completedAtUtc:validCompletion?new Date(completed).toISOString():null,
  clockStatus:started===null?'invalid_start_clock':validCompletion?'valid':'invalid_completion_clock',
  environment:'Sandbox',bundleId:'com.rfgforge.solapath',appleAppId:6803636196,
  endpoint:'https://api.storekit-sandbox.apple.com/inApps/v1/notifications/test',
  // This is a sanitized diagnostic summary, never the raw Apple HTTP body.
  resultFormat:'sanitized_summary',rawResponseCaptured:false,result,
 };
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const r=await testDeliveryEvidence(process.env);
 console.log(JSON.stringify(r));
 process.exitCode=r.result.status==='apple_reported_delivery'?0:1;
}
