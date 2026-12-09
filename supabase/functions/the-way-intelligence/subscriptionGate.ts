// Release candidate: preserve all existing access unless enforcement is explicitly
// enabled on the server. Never take account/plan/usage from the request body.
export type AskGateResult='allowed'|'upgrade_required'|'limit_reached'|'unavailable';
export async function authorizeAskRequest(input:{
 enabled:boolean; safetySupport:boolean; advanced:boolean; account:string;
 preview:()=>Promise<unknown>; reserve:(args:{p_account:string;p_owner:boolean;p_complimentary:boolean;p_advanced:boolean})=>Promise<unknown>;
}):Promise<AskGateResult>{
 if(!input.enabled||input.safetySupport)return 'allowed';
 try{
  const p=await input.preview();
  if(!p||typeof p!=='object'||Array.isArray(p))return 'unavailable';
  const row=p as Record<string,unknown>;
  if(typeof row.owner!=='boolean'||typeof row.subscription!=='boolean')return 'unavailable';
  const result=await input.reserve({p_account:input.account,p_owner:row.owner,p_complimentary:row.subscription,p_advanced:input.advanced});
  return result==='allowed'||result==='upgrade_required'||result==='limit_reached'?result:'unavailable';
 }catch{return 'unavailable'}
}

// Extract claims ONLY after the caller has independently authenticated this bearer
// with Supabase Auth. This parser is not a signature verifier.
export function verifiedBillingSessionId(token:string,account:string):string|null{
 const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
 try{
  const parts=token.split('.');
  if(parts.length!==3||parts.some(p=>!p||!/^[A-Za-z0-9_-]+$/.test(p))||!uuid.test(account))return null;
  const base=parts[1].replace(/-/g,'+').replace(/_/g,'/');
  const payload=JSON.parse(atob(base.padEnd(Math.ceil(base.length/4)*4,'=')));
  return payload?.sub===account&&typeof payload.session_id==='string'&&uuid.test(payload.session_id)?payload.session_id:null;
 }catch{return null;}
}
export async function requireActiveBillingSession(token:string,account:string,check:(args:{p_account:string;p_session:string})=>Promise<unknown>):Promise<void>{
 const session=verifiedBillingSessionId(token,account);
 if(!session||await check({p_account:account,p_session:session})!==true)throw Error('billing_session_unavailable');
}
