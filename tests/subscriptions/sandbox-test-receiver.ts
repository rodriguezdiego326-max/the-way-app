// Sandbox TEST-only HTTP receiver candidate. No entitlement or purchase writes.
import { createHash } from 'node:crypto';
type Verified = Record<string, unknown>;
type Receipt = { notificationId: string; payloadHash: string; signedAt: string };
type Dependencies = {
 verify: (jws:string)=>Promise<Verified>;
 record: (receipt:Receipt)=>Promise<'stored'|'already_stored'|'conflict'|'unknown'>;
 now: ()=>number;
};
const LIMIT = 65536;
const reply = (status:number)=>new Response(null,{status,headers:{'Cache-Control':'no-store'}});
const object = (v:unknown):v is Verified=>!!v&&typeof v==='object'&&!Array.isArray(v);
export function makeSandboxTestReceiver(deps:Dependencies) {
 return async (req:Request):Promise<Response>=>{
  if(req.method!=='POST')return reply(405);
  if(req.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!=='application/json')return reply(415);
  if(!req.body)return reply(400);
  const declared=req.headers.get('content-length');
  if(declared!==null&&(!/^\d+$/.test(declared)||Number(declared)>LIMIT))return reply(413);
  const reader=req.body.getReader();
  const decoder=new TextDecoder('utf-8',{fatal:true});
  let raw='', size=0;
  try{
   while(true){
    const {value,done}=await reader.read();
    if(done)break;
    size+=value.byteLength;
    if(size>LIMIT){void reader.cancel().catch(()=>{});return reply(413);}
    raw+=decoder.decode(value,{stream:true});
   }
   raw+=decoder.decode();
  }catch{return reply(400);}finally{reader.releaseLock();}
  let body:unknown;
  try{body=JSON.parse(raw);}catch{return reply(400);}
  if(!object(body)||typeof body.signedPayload!=='string'||! /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(body.signedPayload))return reply(400);
  const jws=body.signedPayload;
  let n:Verified;
  try{n=await deps.verify(jws);}catch{return reply(400);}
  if(!object(n)||n.version!=='2.0'||n.notificationType!=='TEST'||
     typeof n.notificationUUID!=='string'||! /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(n.notificationUUID)||
     typeof n.signedDate!=='number'||!Number.isSafeInteger(n.signedDate)||n.signedDate<=0||
     n.signedDate>deps.now()+60000||n.signedDate>8640000000000000||
     !object(n.data)||n.data.bundleId!=='com.rfgforge.solapath'||n.data.environment!=='Sandbox'||
     (n.data.appAppleId!=null&&n.data.appAppleId!==6803636196)||
     n.data.signedTransactionInfo!=null||n.data.signedRenewalInfo!=null)return reply(400);
  try{
   const outcome=await deps.record({notificationId:n.notificationUUID.toLowerCase(),payloadHash:createHash('sha256').update(jws).digest('hex'),signedAt:new Date(n.signedDate).toISOString()});
   return reply(outcome==='stored'||outcome==='already_stored'?200:503);
  }catch{return reply(503);}
 };
}
