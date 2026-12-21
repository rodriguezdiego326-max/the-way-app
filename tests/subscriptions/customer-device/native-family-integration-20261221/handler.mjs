// Dedicated diagnostic route. Never replace apple-customer-sandbox or the
// production subscription API. No client-provided account/session/run ID.
export const PROJECT='https://axlfbhiedcrefyffmfvs.supabase.co';
export const ROUTE='/functions/v1/sandbox-family-device-qualification';
export const BUNDLE='com.rfgforge.solapath.staging';
export const PRODUCT='com.rfgforge.solapath.staging.family.monthly';
export const UUID=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const JWS=/^[\w-]+\.[\w-]+\.[\w-]+$/;
const row=x=>x&&typeof x==='object'&&!Array.isArray(x);
const exact=(x,keys)=>row(x)&&Object.keys(x).sort().join(',')===[...keys].sort().join(',');
const id=x=>typeof x==='string'&&/^\d{1,30}$/.test(x);
const timestamp=x=>Number.isSafeInteger(x)&&x>0&&x<=8640000000000000;
const actions=new Set(['status','begin_checkout','claim','invite','accept','revoke']);
const matchStatus={status:['available'],begin_checkout:['checkout_leased'],claim:['recorded','already_recorded'],invite:['invited'],accept:['accepted'],revoke:['revoked'],authorize_claim:['available']};

export function normalize(tx,account,now){
 if(!row(tx)||tx.environment!=='Sandbox'||tx.bundleId!==BUNDLE||tx.productId!==PRODUCT||
 typeof tx.appAccountToken!=='string'||tx.appAccountToken.toLowerCase()!==account||
 tx.type!=='Auto-Renewable Subscription'||tx.inAppOwnershipType!=='PURCHASED'||tx.multiSeatInfo!=null||
 (tx.isUpgraded!=null&&typeof tx.isUpgraded!=='boolean')||!id(tx.transactionId)||!id(tx.originalTransactionId)||
 !timestamp(tx.purchaseDate)||!timestamp(tx.expiresDate)||!timestamp(tx.signedDate)||
 tx.purchaseDate>now||tx.expiresDate<=tx.purchaseDate||tx.signedDate<tx.purchaseDate||tx.signedDate>now+60000)return null;
 return {environment:'Sandbox',bundleId:BUNDLE,product:PRODUCT,account,original:tx.originalTransactionId,transaction:tx.transactionId,
 purchased:new Date(tx.purchaseDate).toISOString(),expires:new Date(tx.expiresDate).toISOString(),signed:new Date(tx.signedDate).toISOString(),
 invalidated:tx.revocationDate!=null||tx.isUpgraded===true};
}
async function read(req){
 const len=req.headers.get('content-length'),max=67584;
 if(!req.body||(len!==null&&(!/^\d+$/.test(len)||Number(len)>max)))return null;
 const reader=req.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});let bytes=0,raw='';
 try{for(;;){const p=await reader.read();if(p.done)break;bytes+=p.value.byteLength;if(bytes>max){void reader.cancel().catch(()=>{});return null;}raw+=decoder.decode(p.value,{stream:true});}return JSON.parse(raw+decoder.decode());}
 catch{return null;}finally{reader.releaseLock();}
}
export function validDiagnostic(v,action,proof,now,run,account){
 if(!exact(v,['status','environment','bundleId','productId','grantsAccess','sandboxPlan','sandboxFeatureTier','testSeat','checkoutEnabled','checkoutAuthorized','expiresAt','evaluatedAt','transactionId','runId','accountId','scopeExpiresAt','checkoutClosesAt'])
 ||v.runId!==run||v.accountId!==account||!UUID.test(run??'')||!UUID.test(account??'')
 ||typeof v.scopeExpiresAt!=='string'||!(Date.parse(v.scopeExpiresAt)>now)||Date.parse(v.scopeExpiresAt)>Date.parse(v.evaluatedAt)+7200000
 ||((v.checkoutAuthorized||v.checkoutEnabled)?(typeof v.checkoutClosesAt!=='string'||!(Date.parse(v.checkoutClosesAt)>now)||Date.parse(v.checkoutClosesAt)>Date.parse(v.scopeExpiresAt)||Date.parse(v.checkoutClosesAt)>Date.parse(v.evaluatedAt)+600000):v.checkoutClosesAt!==null)
 ||!matchStatus[action]?.includes(v.status)||v.environment!=='Sandbox'||v.bundleId!==BUNDLE||v.productId!==PRODUCT||v.grantsAccess!==false
 ||!['free','family'].includes(v.sandboxPlan)||!['free','family','personal_plus'].includes(v.sandboxFeatureTier)
 ||!['none','pending','accepted','inactive','revoked'].includes(v.testSeat)||typeof v.checkoutEnabled!=='boolean'||typeof v.checkoutAuthorized!=='boolean'
 ||v.checkoutAuthorized!==(action==='begin_checkout')||(v.checkoutAuthorized&&v.checkoutEnabled)
 ||typeof v.evaluatedAt!=='string'||!Number.isFinite(Date.parse(v.evaluatedAt))||Math.abs(Date.parse(v.evaluatedAt)-now)>60000
 ||(v.sandboxPlan==='family')!==(v.sandboxFeatureTier==='family')
 ||(v.sandboxFeatureTier==='personal_plus'&&v.testSeat!=='accepted')
 ||(v.sandboxFeatureTier==='free'?v.expiresAt!==null:
 typeof v.expiresAt!=='string'||!(Date.parse(v.expiresAt)>Date.parse(v.evaluatedAt))||Date.parse(v.expiresAt)>Date.parse(v.evaluatedAt)+7200000)
 ||(action==='claim'?(proof?!id(proof.transaction)||v.transactionId!==proof.transaction:!id(v.transactionId)):v.transactionId!==null)
 ||(v.checkoutEnabled&&(v.sandboxPlan!=='free'||v.sandboxFeatureTier!=='free'||v.testSeat!=='none')))
 return false;
 return true;
}
export function scopedSandbox({authenticate,verify,dispatch,now=Date.now,run,project=PROJECT}){
 if(project!==PROJECT||!UUID.test(run??'')||typeof authenticate!=='function'||typeof verify!=='function'||typeof dispatch!=='function')throw Error('qualification_closed');
 return async req=>{
  const headers={'Cache-Control':'no-store','Access-Control-Allow-Origin':'capacitor://localhost','Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':'authorization, apikey, x-client-info, content-type'};
  const fail=(status)=>Response.json({status:'unavailable',grantsAccess:false},{status,headers});
  const url=new URL(req.url);
  if(![ROUTE,'/sandbox-family-device-qualification'].includes(url.pathname)||url.search||url.hash||(req.headers.has('origin')&&req.headers.get('origin')!=='capacitor://localhost'))return fail(403);
  if(req.method==='OPTIONS')return new Response(null,{status:204,headers});
  if(req.method!=='POST')return fail(405);
  if(req.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!=='application/json')return fail(415);
  const bearer=req.headers.get('authorization')?.match(/^Bearer ([^\s]{1,8192})$/i)?.[1];
  if(!bearer||!JWS.test(bearer))return fail(401);
  try{
   const actor=await authenticate(bearer);
   if(!exact(actor,['account','session'])||!UUID.test(actor.account)||!UUID.test(actor.session))return fail(401);
   const body=await read(req);
   if(!row(body)||!actions.has(body.action)||!exact(body,body.action==='claim'?['action','signedTransaction']:['action']))return fail(400);
   let proof=null;
   if(body.action==='claim'){
    if(typeof body.signedTransaction!=='string'||body.signedTransaction.length>65536||!JWS.test(body.signedTransaction))return fail(400);
    const pre=await dispatch(run,actor,'authorize_claim',null);
    if(!validDiagnostic(pre,'authorize_claim',null,now(),run,actor.account))return fail(403);
    proof=normalize(await verify(body.signedTransaction),actor.account,now());
    if(!proof)return fail(409);
   }
   // Atomic DB dispatch rechecks the exact bound account/session, availability,
   // marker, expiry, review, receipt scope and release flags after verification.
   const result=await dispatch(run,actor,body.action,proof);
   if(!validDiagnostic(result,body.action,proof,now(),run,actor.account))return fail(result?.status==='denied'?403:result?.status==='rejected'||result?.status==='conflict'?409:503);
   return Response.json(result,{headers});
  }catch{return fail(503);}
 };
}
