// Adds only the own-action RPC, inactive-role read and private-function routing probe.
import {transport as communityTransport,communityClient,inspectBearer,reasonOf} from '../community/transport.mjs';
import {ORIGIN,UUID,exact,requireThat} from '../hosted/model.mjs';
import {strictJson} from '../hosted/json.mjs';
import {STAGING_PUBLISHABLE_KEY} from '../../../../scripts/run-staging-expired-token-ci.mjs';
export {reasonOf,inspectBearer};
export const RPC='/rest/v1/rpc/export_my_former_household_invitations_v1';
export const PRIVATE_PROBE='/rest/v1/rpc/former_household_invitation_records_v1';
export const ROLE_RPC='/rest/v1/rpc/get_app_admin_role';
export function allowFormerHouseholdRoute(path,method,body){
 const ok=path===RPC&&method==='POST'&&(exact(body,[])||(exact(body,['p_profile_id'])&&UUID.test(body.p_profile_id)))||path===PRIVATE_PROBE&&method==='POST'&&exact(body,[])||path===ROLE_RPC&&method==='POST'&&exact(body,[]);
 requireThat(ok,'route_blocked');return ORIGIN+path;
}
export function transport({fetchImpl=fetch,now=Date.now,monotonic=()=>performance.now()}={}){
 const ordinary=communityTransport({fetchImpl,now,monotonic}),deadline=monotonic()+9*60000;let formerHouseholdRequests=0;
 async function formerHousehold(path=RPC,method='POST',body,ctx){
  if(path===RPC&&body===undefined)body={};
  const url=allowFormerHouseholdRoute(path,method,body);requireThat(formerHouseholdRequests<30&&monotonic()<deadline,'route_blocked');
  if(ctx)inspectBearer(ctx.token,ctx.id,now());else requireThat(path===RPC&&exact(body,[]),'route_blocked');
  formerHouseholdRequests++;
  const headers={apikey:STAGING_PUBLISHABLE_KEY,'content-type':'application/json',accept:'application/json'};
  if(ctx)headers.authorization='Bearer '+ctx.token;
  if(path===PRIVATE_PROBE)headers['Content-Profile']='private';else headers['Content-Profile']='public';
  const timeout=AbortSignal.timeout(20000),signal=ctx?.signal?AbortSignal.any([ctx.signal,timeout]):timeout;
  let response;try{response=await fetchImpl(url,{method,headers,...(body===undefined?{}:{body:JSON.stringify(body)}),redirect:'error',credentials:'omit',signal});}catch{requireThat(false,'network_failure');}
  requireThat(response&&!response.redirected&&!(response.status>=300&&response.status<400)&&(!response.url||response.url===url),'response_invalid');
  requireThat(response.headers.get('content-type')?.split(';')[0]==='application/json','response_invalid');
  const reader=response.body?.getReader();requireThat(reader,'response_invalid');let size=0;const chunks=[];
  try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>2*1024*1024){await reader.cancel().catch(()=>{});requireThat(false,'response_too_large');}chunks.push(value);}}
  catch(e){if(e.code)throw e;requireThat(false,'response_invalid');}finally{reader.releaseLock();}
  let data;try{data=strictJson(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(Buffer.concat(chunks)));}catch{requireThat(false,'response_invalid');}
  return {status:response.status,body:data};
 }
 return {...ordinary,formerHousehold,getCounts:()=>{const c=ordinary.getCounts();return{...c,requests:c.requests+formerHouseholdRequests,formerHouseholdRequests};}};
}
export function formerHouseholdClient(channel,ctx){
 const api=communityClient(channel,ctx);
 return {...api,rpc(name,args){
  if(['export_my_push_records_v1','export_my_billing_records_v1','export_my_community_records_v1'].includes(name))return api.rpc(name,args);
  requireThat(name==='export_my_former_household_invitations_v1'&&exact(args,[]),'route_blocked');
  return {async abortSignal(signal){const r=await channel.formerHousehold(RPC,'POST',{}, {...ctx,signal});return r.status===200?{data:r.body,error:null}:{data:null,error:{message:'staging_former_household_read_failed'}};}};
 }};
}
