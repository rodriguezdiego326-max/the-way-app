// Future Apple callback only; no JWT because Apple signs the envelope.
// Path capability is bounded/rate-limited defense, NOT the signature authority.
import {BUNDLE,PRODUCT,UUID,normalize} from './handler.mjs';
export const NOTICE_ROUTE='/functions/v1/sandbox-family-device-notifications';
const jws=/^[\w-]+\.[\w-]+\.[\w-]+$/;
const types=new Set(['DID_RENEW','REFUND','REVOKE','EXPIRED','DID_FAIL_TO_RENEW']);
const hex=bytes=>Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,'0')).join('');
const sha=async raw=>hex(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(raw)));
function sameHash(a,b){if(a.length!==b.length)return false;let diff=0;for(let i=0;i<a.length;i++)diff|=a.charCodeAt(i)^b.charCodeAt(i);return diff===0;}
async function body(req){
 const size=req.headers.get('content-length');if(size!==null&&(!/^\d+$/.test(size)||Number(size)>67584))return null;
 if(!req.body)return null;
 const reader=req.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});let raw='',bytes=0;
 try{for(;;){const p=await reader.read();if(p.done)break;bytes+=p.value.byteLength;if(bytes>67584){void reader.cancel().catch(()=>{});return null;}raw+=decoder.decode(p.value,{stream:true});}return JSON.parse(raw+decoder.decode());}
 catch{return null;}finally{reader.releaseLock();}
}
export function makeNoticeHandler({run,owner,capabilityDigest,allocate,verifyNotice,verifyTransaction,apply,now=Date.now}){
 if(!UUID.test(run??'')||!UUID.test(owner??'')||!/^[0-9a-f]{64}$/.test(capabilityDigest??'')||[allocate,verifyNotice,verifyTransaction,apply].some(x=>typeof x!=='function'))throw Error('notification_closed');
 return async req=>{
  const respond=status=>new Response(null,{status,headers:{'Cache-Control':'no-store'}});
  try {
   const u=new URL(req.url),base=[NOTICE_ROUTE,'/sandbox-family-device-notifications'].find(x=>u.pathname.startsWith(x+'/'));
   const cap=base?u.pathname.slice(base.length+1):'';
   if(req.method!=='POST'||u.search||u.hash||req.headers.has('origin')||!/^[A-Za-z0-9_-]{43}$/.test(cap)||!sameHash(await sha(cap),capabilityDigest))return respond(404);
   if(req.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!=='application/json')return respond(415);
   const payload=await body(req);
   if(!payload||typeof payload!=='object'||Array.isArray(payload)||Object.keys(payload).join(',')!=='signedPayload'||typeof payload.signedPayload!=='string'||payload.signedPayload.length>65536||!jws.test(payload.signedPayload))return respond(400);
   if(await allocate(run)!==true)return respond(403);
   const n=await verifyNotice(payload.signedPayload);
   const id=n?.notificationUUID?.toLowerCase();
   if(!UUID.test(id??'')||!types.has(n?.notificationType)||!Number.isSafeInteger(n.signedDate)||n.signedDate<=0||n.signedDate>now()+60000||n.signedDate<now()-7200000||
   n.data?.environment!=='Sandbox'||n.data?.bundleId!==BUNDLE||typeof n.data?.signedTransactionInfo!=='string'||n.data.signedTransactionInfo.length>65536||!jws.test(n.data.signedTransactionInfo))return respond(409);
   const tx=await verifyTransaction(n.data.signedTransactionInfo);
   const proof=normalize(tx,owner,now());
   if(!proof||proof.product!==PRODUCT||(['REFUND','REVOKE'].includes(n.notificationType)&&(!proof.invalidated||tx.revocationDate==null))||
   (n.notificationType==='DID_RENEW'&&proof.invalidated))return respond(409);
   const result=await apply(run,id,n.notificationType,new Date(n.signedDate).toISOString(),proof,await sha(payload.signedPayload));
   return respond(result==='recorded'||result==='duplicate'?200:result==='denied'?403:409);
  } catch {return respond(503);}
 };
}
