/** Authenticated subscription API candidate. No live deployment or activation.
 * Authentication must validate the bearer token AND the current server session.
 * The request never supplies a user ID, plan, status or authorization claims.
 */
import {bindVerifiedPurchase} from './purchase-ownership-binding';
import type {createAppleServerAdapter} from './apple-server-adapter';
import type {Observation} from './reconciliation-worker';
type Apple=ReturnType<typeof createAppleServerAdapter>;
type Plan='free'|'personal_plus'|'family';
type FamilyAction={action:'family_list'}|{action:'family_invite';familyId:string;recipientId:string}|{action:'family_accept'|'family_revoke';invitationId:string};
type Deps={
 family?:(account:string,action:FamilyAction)=>Promise<unknown>;
 enabled:()=>Promise<boolean>;
 askAllowance?:(account:string,session:string,aal2:boolean)=>Promise<unknown>;
 checkoutLimits?:()=>Promise<unknown>;
 // This switch controls starting a new Apple sheet only. Signed receipts,
 // restores and in-flight confirmations must still be verified during a pause.
 checkoutEnabled?:()=>boolean;
 authenticate:(bearer:string)=>Promise<{account:string;session:string;aal2?:boolean}|null>;
 sessionActive:(account:string,session:string)=>Promise<boolean>;
 apple:()=>Apple;
 write:(o:Observation)=>Promise<'stored'|'already_stored'|'ownership_conflict'|'rejected'|'stale'|'snapshot_conflict'>;
 resolve:(account:string)=>Promise<Plan|null>;
 now?:()=>number;
};
const headers={'Cache-Control':'no-store','Content-Type':'application/json','Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'authorization, apikey, content-type, x-client-info','Access-Control-Allow-Methods':'POST, OPTIONS'};
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers});
const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
const jws=(x:unknown):x is string=>typeof x==='string'&&x.length<=65536&&/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(x);
const limit=67584;
// Leave time for the session recheck and receipt recovery even when
// the optional terms lookup stalls. This read never changes usage.
async function readLimits(read:()=>Promise<unknown>){
 let timer:ReturnType<typeof setTimeout>|undefined;
 try{
  return await Promise.race([read(),new Promise<null>(resolve=>{
   timer=setTimeout(()=>resolve(null),1500);
  })]);
 }finally{clearTimeout(timer)}
}
function publicLimits(value:unknown){
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).length!==3)return;
 const {free,personal_plus,family}=value as Record<string,number>;
 if([free,personal_plus,family].every(n=>Number.isInteger(n)&&n>=1&&n<=10000))
  return {free,personal_plus,family};
}
export function makeAuthenticatedSubscriptionHandler(deps:Deps){
 return async(req:Request):Promise<Response>=>{
  if(req.method==='OPTIONS')return new Response(null,{status:204,headers});
  if(req.method!=='POST')return json({status:'method_not_allowed'},405);
  const token=req.headers.get('authorization')?.match(/^Bearer ([^\s]{1,8192})$/i)?.[1];
  if(!token)return json({status:'unauthorized'},401);
  // Pin both verified IDs for the request. A new login, even for the same
  // account, cannot take over a request from a session that has ended.
  const unauthorized=()=>json({status:'unauthorized'},401);
  let identity:Awaited<ReturnType<Deps['authenticate']>>;
  try{identity=await deps.authenticate(token)}catch{return json({status:'unavailable'},503)}
  if(!identity||!uuid(identity.account)||!uuid(identity.session))return unauthorized();
  const {account,session}=identity;
  const current=async()=>await deps.sessionActive(account,session)===true;
  try{if(!await current())return unauthorized()}catch{return json({status:'unavailable'},503)}
  if(req.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!=='application/json')return json({status:'invalid_content_type'},415);
  const length=req.headers.get('content-length');
  if(length!==null&&(!/^\d+$/.test(length)||Number(length)>limit))return json({status:'too_large'},413);
  if(!req.body)return json({status:'invalid_request'},400);
  const reader=req.body.getReader();const decoder=new TextDecoder('utf-8',{fatal:true});let raw='',size=0,body:unknown;
  try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>limit){void reader.cancel().catch(()=>{});return json({status:'too_large'},413)}raw+=decoder.decode(value,{stream:true});}body=JSON.parse(raw+decoder.decode());}
  catch{return json({status:'invalid_request'},400)}finally{reader.releaseLock()}
  if(!body||typeof body!=='object'||Array.isArray(body))return json({status:'invalid_request'},400);
  const b=body as Record<string,unknown>;
  if(b.action==='status'&&(Object.keys(b).length===1||(Object.keys(b).length===2&&b.termsVersion===1))){
   try{
    const enabled=await deps.enabled();
    if(!enabled)return json({status:'disabled',checkoutEnabled:false});
    const plan=await deps.resolve(account);
    // Older clients can still resolve access and recover paid receipts.
    // Independent, bounded reads. A missing balance cannot change checkout or Restore.
    const versioned=b.termsVersion===1;
    const [terms,balance]=await Promise.all([
     versioned&&deps.checkoutLimits?readLimits(async()=>deps.checkoutEnabled?.()===true?deps.checkoutLimits!():null).catch(()=>null):null,
     versioned&&deps.askAllowance?readLimits(()=>deps.askAllowance!(account,session,identity.aal2===true)).catch(()=>null):null
    ]);
    if(!await current())return unauthorized();
    if(!plan||!['free','personal_plus','family'].includes(plan))return json({status:'unavailable'},503);
    const dailyAsk=publicLimits(terms);
    let askAllowance;
    if(balance&&typeof balance==='object'){
     const row=balance as Record<string,unknown>;
     const caps=publicLimits(row.caps);
     const tier=row.tier===plan?plan:plan==='free'&&row.tier==='personal_plus'?'personal_plus':null;
     const {day,remaining}=row;
     if(row.plan===plan&&caps&&tier&&(!dailyAsk||JSON.stringify(caps)===JSON.stringify(dailyAsk))&&
        day===new Date((deps.now??Date.now)()).toISOString().slice(0,10)&&
        typeof remaining==='number'&&Number.isInteger(remaining)&&remaining>=0&&remaining<=caps[tier]){
      // Only the verified shared allowance combines a Free purchaser with
      // a Personal Plus tier. Send no seat, purchaser or household identifier.
      const viaFamily=plan==='free'&&tier==='personal_plus';
      askAllowance={day,remaining,limit:caps[tier],...(viaFamily?{viaFamily:true}:{})};
     }
    }
    return json({status:'available',checkoutEnabled:!!dailyAsk,plan,dailyAsk,askAllowance});
   }catch{return json({status:'unavailable'},503)}
  }
  if(typeof b.action==='string'&&b.action.startsWith('family_')){
   const action=b.action;
   const valid=(action==='family_list'&&Object.keys(b).length===1)||
     (action==='family_invite'&&Object.keys(b).length===3&&uuid(b.familyId)&&uuid(b.recipientId))||
     (['family_accept','family_revoke'].includes(action)&&Object.keys(b).length===2&&uuid(b.invitationId));
   if(!valid)return json({status:'invalid_request'},400);
   try{
    if(!deps.family||(!await deps.enabled()&&action!=='family_revoke'))return json({status:'disabled'},403);
    if(action!=='family_list'&&!await current())return unauthorized();
    const result=await deps.family(account,b as FamilyAction);
    if(!await current())return unauthorized();
    return json({status:'ok',result});
   }catch{return json({status:'unavailable'},503)}
  }
  if(b.action!=='claim'||Object.keys(b).length!==2||!jws(b.signedTransaction))return json({status:'invalid_request'},400);
  try{
   if(!await deps.enabled())return json({status:'disabled'},403);
   if(!await current())return unauthorized();
   const apple=deps.apple();let proofId:unknown,sessionEnded=false;
   // Capture the exact presented transaction ID ONLY from verified Apple proof.
   // Never acknowledge a client-supplied identifier or finish a different transaction.
   const outcome=await bindVerifiedPurchase(account,b.signedTransaction,{
    ...apple,verifyAndDecodeTransaction:async value=>{
     const verified=await apple.verifyAndDecodeTransaction(value);
     if(value===b.signedTransaction&&proofId===undefined)proofId=verified.transactionId;
     return verified;
    }
   },async observation=>{
    // Verification can outlive the session. Do not persist the receipt or
    // tell StoreKit to finish it when its original session has ended.
    if(!await current()){sessionEnded=true;return 'rejected';}
    return deps.write(observation);
   },{enabled:true,now:deps.now});
   if(sessionEnded)return unauthorized();
   if(outcome==='bound'||outcome==='already_bound'){
    // A completed write stays bound to its owner. Recheck before sending
    // the transaction identifier so a new session must retry with proof.
    if(!await current())return unauthorized();
    if(typeof proofId!=='string'||!/^\d{1,30}$/.test(proofId))return json({status:'unavailable'},503);
    return json({status:outcome,transactionId:proofId,environment:'Production'});
   }
   return json({status:outcome},outcome==='retry'?503:outcome==='ownership_conflict'?409:403);
  }catch{return json({status:'unavailable'},503)}
 };
}
