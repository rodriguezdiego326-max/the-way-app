import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { supabase } from '@/lib/supabase';
import { encoderGatewayEndpoints, expectedReceivingUrl } from './encoderGatewayEndpoints';

const PILOT_ORIGIN = 'https://encoder-gateway-staging.up.railway.app';
const PILOT_MEDIA_BASE = 'rtmps://encoder.solapath.app:46286/live';
const PILOT_CHURCH = 'b2317dd2-ab8a-407c-8dbb-1b38ca67593c';
type GatewayState = 'not_staged'|'staged'|'registered'|'unavailable';
export interface GatewayStatus {state:GatewayState;serverUrl?:string}

function configuredEndpoints(){
 const config=encoderGatewayEndpoints(import.meta.env.VITE_ENCODER_GATEWAY_ENABLED,import.meta.env.VITE_ENCODER_GATEWAY_URL,import.meta.env.VITE_ENCODER_GATEWAY_MEDIA_BASE_URL);
 // Pin the pilot destination before attaching an access token or dedicated key.
 return config?.origin===PILOT_ORIGIN && config.mediaBase===PILOT_MEDIA_BASE ? config : null;
}
export function gatewayOrigin():string|null {
 return configuredEndpoints()?.origin??null;
}

function rejectStatus(status:number){
 if(status===401)throw new Error('gateway_auth');
 if(status===403)throw new Error('gateway_forbidden');
 if(status===409)throw new Error('gateway_conflict');
 if(status===400)throw new Error('gateway_invalid');
 if(status<200||status>=300)throw new Error('gateway_http');
}
function parseStatus(value:unknown,expected:string):GatewayStatus {
 if(!value||typeof value!=='object')throw new Error('gateway_response');
 const result=value as GatewayStatus;
 if(!['not_staged','staged','registered','unavailable'].includes(result.state))throw new Error('gateway_response');
 if(result.state==='registered'){
  if(result.serverUrl!==expected)throw new Error('gateway_response');
  return {state:result.state,serverUrl:expected};
 }
 return {state:result.state};
}

export async function encoderGatewayRequest(churchId:string,action:'status'|'register',key?:string):Promise<GatewayStatus>{
 const config=configuredEndpoints();
 if(!config||churchId!==PILOT_CHURCH)throw new Error('gateway_unavailable');
 const expected=expectedReceivingUrl(config.mediaBase,churchId);
 if(!expected)throw new Error('gateway_unavailable');
 if(action==='register'&&(!key||!/^[A-Za-z0-9_-]{24,128}$/.test(key)))throw new Error('gateway_invalid');
 if(action==='register'){
  const allowed=await supabase.rpc('community_access_allowed');
  if(allowed.error||allowed.data!==true)throw new Error('gateway_forbidden');
 }
 const url=config.origin+'/v1/encoder';
 const {data,error}=await supabase.auth.getSession();
 if(error||!data.session?.access_token)throw new Error('sign_in_required');
 const headers={'Content-Type':'application/json',Authorization:'Bearer '+data.session.access_token,'Cache-Control':'no-store'};
 const body={churchId,action,...(action==='register'?{key,dedicated:true}:{})};
 if(Capacitor.getPlatform()==='ios'&&Capacitor.isNativePlatform()){
  // Explicitly use the native HTTPS client for this pinned pilot only. Do not patch global fetch.
  let response;
  try {
   response=await CapacitorHttp.request({url,method:'POST',headers,data:body,connectTimeout:15000,readTimeout:15000,disableRedirects:true,responseType:'json'});
  }catch{
   throw new Error('gateway_native_transport');
  }
  if(response.url!==url)throw new Error('gateway_response');
  rejectStatus(response.status);
  return parseStatus(response.data,expected);
 }
 const controller=new AbortController();
 const timer=setTimeout(()=>controller.abort(),15000);
 try {
  let response;
  try{
   response=await fetch(url,{method:'POST',redirect:'error',cache:'no-store',credentials:'omit',headers,body:JSON.stringify(body),signal:controller.signal});
  }catch{
   throw new Error('gateway_web_transport');
  }
  rejectStatus(response.status);
  let result:unknown;
  try{result=await response.json();}catch{throw new Error('gateway_response');}
  return parseStatus(result,expected);
 }finally{clearTimeout(timer);}
}
