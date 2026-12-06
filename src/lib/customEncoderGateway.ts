import { supabase } from '@/lib/supabase';

type GatewayState = 'not_staged'|'staged'|'registered'|'unavailable';
export interface GatewayStatus {state:GatewayState;serverUrl?:string}

/** Host is configured at build time by the operator, never supplied by a user. */
export function gatewayOrigin():string|null {
 if(import.meta.env.VITE_ENCODER_GATEWAY_ENABLED!=='true')return null;
 try {
  const url=new URL(import.meta.env.VITE_ENCODER_GATEWAY_URL||'');
  if(url.protocol!=='https:'||url.username||url.password||url.port||url.pathname!=='/'||url.search||url.hash||!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(url.hostname))return null;
  return url.origin;
 }catch{return null;}
}

export async function encoderGatewayRequest(churchId:string,action:'status'|'register',key?:string):Promise<GatewayStatus>{
 const origin=gatewayOrigin();
 if(!origin)throw new Error('gateway_unavailable');
 const {data,error}=await supabase.auth.getSession();
 if(error||!data.session?.access_token)throw new Error('sign_in_required');
 const response=await fetch(origin+'/v1/encoder',{method:'POST',redirect:'error',cache:'no-store',credentials:'omit',
  headers:{'Content-Type':'application/json',Authorization:'Bearer '+data.session.access_token},
  body:JSON.stringify({churchId,action,...(action==='register'?{key,dedicated:true}:{})}),signal:AbortSignal.timeout(15000)});
 if(!response.ok)throw new Error('gateway_request_not_confirmed');
 const result=await response.json() as GatewayStatus;
 if(!['not_staged','staged','registered','unavailable'].includes(result.state))throw new Error('gateway_unavailable');
 if(result.state==='registered'){
  const expected='rtmps://'+new URL(origin).hostname+':1936/live/'+churchId;
  if(result.serverUrl!==expected)throw new Error('gateway_unavailable');
  return {state:result.state,serverUrl:expected};
 }
 return {state:result.state};
}
