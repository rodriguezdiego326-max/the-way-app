// Sandbox notifications. TEST receipts stay local; a verified lifecycle event may be forwarded.
import { createHash } from 'node:crypto';
type Verified = Record<string, unknown>;
type Receipt = { notificationId: string; payloadHash: string; signedAt: string };
type Reason = 'method_not_allowed'|'unsupported_content_type'|'missing_body'|'body_too_large'|
 'invalid_body'|'invalid_json'|'invalid_signed_payload'|'verification_failed'|'invalid_envelope'|
 'unsupported_version'|'unsupported_notification_type'|'invalid_notification_id'|'invalid_signed_date'|
 'missing_data'|'bundle_id_mismatch'|'environment_mismatch'|'app_apple_id_mismatch'|
 'unsupported_signed_metadata'|'receipt_stored'|'receipt_duplicate'|'receipt_conflict'|'persistence_unavailable'|
 'lifecycle_forwarded'|'lifecycle_forward_unavailable';
type Diagnostic = {
 event:'apple_sandbox_test_receiver'; revision:'diagnostic-v2'; reason:Reason;
 httpStatus:number; verified:boolean; payloadHash?:string;
 verificationStatus?:string; appAppleIdState?:'zero'|'unexpected';
};
type Dependencies = {
 verify: (jws:string)=>Promise<Verified>;
 record: (receipt:Receipt)=>Promise<'stored'|'already_stored'|'conflict'|'unknown'>;
 forwardLifecycle?: (jws:string, signedTransaction:string)=>Promise<'forwarded'|'unsupported'|'unavailable'>;
 now: ()=>number;
 log?: (event:Diagnostic)=>void;
};
const LIMIT = 65536;
const reply = (status:number)=>new Response(null,{status,headers:{'Cache-Control':'no-store'}});
const object = (v:unknown):v is Verified=>!!v&&typeof v==='object'&&!Array.isArray(v);
// Pinned Apple SDK 3.1.0 statuses. Never log exception messages, causes, stacks or arbitrary values.
const verificationStatuses:Record<number,string>={1:'VERIFICATION_FAILURE',2:'RETRYABLE_VERIFICATION_FAILURE',
 3:'INVALID_APP_IDENTIFIER',4:'INVALID_ENVIRONMENT',5:'INVALID_CHAIN_LENGTH',6:'INVALID_CERTIFICATE',7:'FAILURE'};
const verificationStatus=(error:unknown):string=>{
 try {
  const status=object(error)?error.status:undefined;
  return typeof status==='number'&&Number.isInteger(status)?verificationStatuses[status]??'UNKNOWN':'UNKNOWN';
 }catch{return 'UNKNOWN';}
};
export function makeSandboxTestReceiver(deps:Dependencies) {
 return async (req:Request):Promise<Response>=>{
  let verified=false,payloadHash:string|undefined;
  const finish=(httpStatus:number,reason:Reason,extra:Pick<Diagnostic,'verificationStatus'|'appAppleIdState'>={})=>{
   try{deps.log?.({event:'apple_sandbox_test_receiver',revision:'diagnostic-v2',reason,httpStatus,verified,
    ...(payloadHash?{payloadHash}:{}),...extra});}catch{/* Logging cannot change acceptance or acknowledgement. */}
   return reply(httpStatus);
  };
  if(req.method!=='POST')return finish(405,'method_not_allowed');
  if(req.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!=='application/json')return finish(415,'unsupported_content_type');
  if(!req.body)return finish(400,'missing_body');
  const declared=req.headers.get('content-length');
  if(declared!==null&&(!/^\d+$/.test(declared)||Number(declared)>LIMIT))return finish(413,'body_too_large');
  const reader=req.body.getReader();
  const decoder=new TextDecoder('utf-8',{fatal:true});
  let raw='', size=0;
  try{
   while(true){
    const {value,done}=await reader.read();
    if(done)break;
    size+=value.byteLength;
    if(size>LIMIT){void reader.cancel().catch(()=>{});return finish(413,'body_too_large');}
    raw+=decoder.decode(value,{stream:true});
   }
   raw+=decoder.decode();
  }catch{return finish(400,'invalid_body');}finally{reader.releaseLock();}
  let body:unknown;
  try{body=JSON.parse(raw);}catch{return finish(400,'invalid_json');}
  if(!object(body)||typeof body.signedPayload!=='string'||! /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(body.signedPayload))return finish(400,'invalid_signed_payload');
  const jws=body.signedPayload;
  payloadHash=createHash('sha256').update(jws).digest('hex');
  let n:Verified;
  try{n=await deps.verify(jws);}catch(error){return finish(400,'verification_failed',{verificationStatus:verificationStatus(error)});}
  verified=true;
  if(!object(n))return finish(400,'invalid_envelope');
  if(n.version!=='2.0')return finish(400,'unsupported_version');
  const isTest=n.notificationType==='TEST';
  const forward=isTest?undefined:deps.forwardLifecycle;
  if(!isTest&&!forward)return finish(400,'unsupported_notification_type');
  if(typeof n.notificationUUID!=='string'||! /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(n.notificationUUID))return finish(400,'invalid_notification_id');
  if(typeof n.signedDate!=='number'||!Number.isSafeInteger(n.signedDate)||n.signedDate<=0||
     n.signedDate>deps.now()+60000||n.signedDate>8640000000000000)return finish(400,'invalid_signed_date');
  if(!object(n.data))return finish(400,'missing_data');
  if(n.data.bundleId!=='com.rfgforge.solapath')return finish(400,'bundle_id_mismatch');
  if(n.data.environment!=='Sandbox')return finish(400,'environment_mismatch');
  if(n.data.appAppleId!=null&&n.data.appAppleId!==6803636196)return finish(400,'app_apple_id_mismatch',
   {appAppleIdState:n.data.appAppleId===0?'zero':'unexpected'});
  if(forward){
   const transaction=n.data.signedTransactionInfo;
   if(typeof transaction!=='string'||!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(transaction))
    return finish(400,'unsupported_signed_metadata');
   try{
    const result=await forward(jws,transaction);
    if(result==='forwarded')return finish(200,'lifecycle_forwarded');
    if(result==='unsupported')return finish(400,'unsupported_notification_type');
   }catch{/* The notice is unacknowledged when delivery is uncertain. */}
   return finish(503,'lifecycle_forward_unavailable');
  }
  if(n.data.signedTransactionInfo!=null||n.data.signedRenewalInfo!=null)return finish(400,'unsupported_signed_metadata');
  try{
   const outcome=await deps.record({notificationId:n.notificationUUID.toLowerCase(),payloadHash,signedAt:new Date(n.signedDate).toISOString()});
   if(outcome==='stored')return finish(200,'receipt_stored');
   if(outcome==='already_stored')return finish(200,'receipt_duplicate');
   return finish(503,outcome==='conflict'?'receipt_conflict':'persistence_unavailable');
  }catch{return finish(503,'persistence_unavailable');}
 };
}
