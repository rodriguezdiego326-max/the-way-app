// Release candidate: preserve all existing access unless enforcement is explicitly
// enabled on the server. Never take account/plan/usage from the request body.
export type AskGateResult='allowed'|'upgrade_required'|'limit_reached'|'unavailable';
export async function authorizeAskRequest(input:{
 enabled:boolean; safetySupport:boolean; advanced:boolean; account:string;
 verifiedBearer:string;
 reserve:(args:{p_account:string;p_session:string;p_aal2:boolean;p_advanced:boolean})=>Promise<unknown>;
}):Promise<AskGateResult>{
 if(!input.enabled||input.safetySupport)return 'allowed';
 try{
  const claims=verifiedBillingClaims(input.verifiedBearer,input.account);
  if(!claims)return 'unavailable';
  const result=await input.reserve({p_account:input.account,p_session:claims.session,p_aal2:claims.aal2,p_advanced:input.advanced});
  return result==='allowed'||result==='upgrade_required'||result==='limit_reached'?result:'unavailable';
 }catch{return 'unavailable'}
}

// Extract claims ONLY after the caller has independently authenticated this bearer
// with Supabase Auth. This parser is not a signature verifier.
function verifiedBillingClaims(token:string,account:string){
 const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
 try{
  const parts=token.split('.');
  if(parts.length!==3||parts.some(p=>!p||!/^[A-Za-z0-9_-]+$/.test(p))||!uuid.test(account))return null;
  const base=parts[1].replace(/-/g,'+').replace(/_/g,'/');
  const payload=JSON.parse(atob(base.padEnd(Math.ceil(base.length/4)*4,'=')));
  return payload?.sub===account&&typeof payload.session_id==='string'&&uuid.test(payload.session_id)
   ? {session:payload.session_id as string,aal2:payload.aal==='aal2'} : null;
 }catch{return null;}
}
export function verifiedBillingSessionId(token:string,account:string):string|null{
 return verifiedBillingClaims(token,account)?.session??null;
}
export async function requireActiveBillingSession(token:string,account:string,check:(args:{p_account:string;p_session:string})=>Promise<unknown>):Promise<void>{
 const session=verifiedBillingSessionId(token,account);
 if(!session||await check({p_account:account,p_session:session})!==true)throw Error('billing_session_unavailable');
}
