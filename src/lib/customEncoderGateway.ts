import { supabase } from '@/lib/supabase';
import { encoderGatewayEndpoints, expectedReceivingUrl } from './encoderGatewayEndpoints';

type GatewayState = 'not_staged'|'staged'|'registered'|'unavailable';
export interface GatewayStatus {state:GatewayState;serverUrl?:string}

function configuredEndpoints(){
 return encoderGatewayEndpoints(import.meta.env.VITE_ENCODER_GATEWAY_ENABLED,import.meta.env.VITE_ENCODER_GATEWAY_URL,import.meta.env.VITE_ENCODER_GATEWAY_MEDIA_BASE_URL);
}
export function gatewayOrigin():string|null {
 return configuredEndpoints()?.origin??null;
}

export async function encoderGatewayRequest(churchId:string,action:'status'|'register',key?:string):Promise<GatewayStatus>{
 const config=configuredEndpoints();
 if(!config)throw new Error('gateway_unavailable');
 const expected=expectedReceivingUrl(config.mediaBase,churchId);
 if(!expected)throw new Error('gateway_unavailable');
 const origin=config.origin;
 const {data,error}=await supabase.auth.getSession();
 if(error||!data.session?.access_token)throw new Error('sign_in_required');
 const response=await fetch(origin+'/v1/encoder',{method:'POST',redirect:'error',cache:'no-store',credentials:'omit',
  headers:{'Content-Type':'application/json',Authorization:'Bearer '+data.session.access_token},
  body:JSON.stringify({churchId,action,...(action==='register'?{key,dedicated:true}:{})}),signal:AbortSignal.timeout(15000)});
 if(!response.ok)throw new Error('gateway_request_not_confirmed');
 const result=await response.json() as GatewayStatus;
 if(!['not_staged','staged','registered','unavailable'].includes(result.state))throw new Error('gateway_unavailable');
 if(result.state==='registered'){
  if(result.serverUrl!==expected)throw new Error('gateway_unavailable');
  return {state:result.state,serverUrl:expected};
 }
 return {state:result.state};
}
