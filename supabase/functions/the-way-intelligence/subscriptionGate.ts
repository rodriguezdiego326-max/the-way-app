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
