// Adds only the reviewed projection and zero-row permission probes to v3 reads.
import {transport as personalTransport,clientAdapter,inspectBearer,reasonOf} from '../personal/transport.mjs';
import {ORIGIN,UUID,exact,requireThat} from '../hosted/model.mjs';
import {strictJson} from '../hosted/json.mjs';
import {STAGING_PUBLISHABLE_KEY} from '../../../../scripts/run-staging-expired-token-ci.mjs';
export {reasonOf,inspectBearer};
export const RPC='/rest/v1/rpc/export_my_push_records_v1';
export function allowPushRoute(path,method,body){
 const ok=path===RPC&&method==='POST'&&(exact(body,[])||(exact(body,['p_profile_id'])&&UUID.test(body.p_profile_id)))||
  ['/rest/v1/push_devices?select=*&limit=0','/rest/v1/push_deliveries?select=*&limit=0'].includes(path)&&method==='GET'&&body===undefined;
 requireThat(ok,'route_blocked');return ORIGIN+path;
}
export function transport({fetchImpl=fetch,now=Date.now,monotonic=()=>performance.now()}={}){
 const ordinary=personalTransport({fetchImpl,now,monotonic}),deadline=monotonic()+8*60000;
 let pushRequests=0;
 async function push(path=RPC,method='POST',body,ctx){
  if(path===RPC&&body===undefined)body={};
  const url=allowPushRoute(path,method,body);requireThat(pushRequests<40&&monotonic()<deadline+60000,'route_blocked');
  if(ctx)inspectBearer(ctx.token,ctx.id,now());else requireThat(path===RPC&&exact(body,[]),'route_blocked');
  pushRequests++;
  const headers={apikey:STAGING_PUBLISHABLE_KEY,'content-type':'application/json',accept:'application/json'};
  if(ctx)headers.authorization='Bearer '+ctx.token;
  const signal=ctx?.signal?AbortSignal.any([ctx.signal,AbortSignal.timeout(20000)]):AbortSignal.timeout(20000);
  let response;try{response=await fetchImpl(url,{method,headers,...(body===undefined?{}:{body:JSON.stringify(body)}),redirect:'error',credentials:'omit',signal});}catch{requireThat(false,'network_failure');}
  requireThat(response&&!response.redirected&&!(response.status>=300&&response.status<400)&&(!response.url||response.url===url),'response_invalid');
  requireThat(response.headers.get('content-type')?.split(';')[0]==='application/json','response_invalid');
  const reader=response.body?.getReader();requireThat(reader,'response_invalid');let size=0;const chunks=[];
  try{for(;;){const{done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>2*1024*1024){await reader.cancel().catch(()=>{});requireThat(false,'response_too_large');}chunks.push(value);}}
  catch(e){if(e.code)throw e;requireThat(false,'response_invalid');}finally{reader.releaseLock();}
  let data;try{data=strictJson(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(Buffer.concat(chunks)));}catch{requireThat(false,'response_invalid');}
  return {status:response.status,body:data};
 }
 return {...ordinary,push,getCounts:()=>({...ordinary.counts,requests:ordinary.counts.requests+pushRequests,pushRequests})};
}
export function pushClient(channel,ctx){
 return {...clientAdapter(channel,ctx),rpc(name,args){requireThat(name==='export_my_push_records_v1'&&exact(args,[]),'route_blocked');return{async abortSignal(signal){
  const r=await channel.push(RPC,'POST',{}, {...ctx,signal});return r.status===200?{data:r.body,error:null}:{data:null,error:{message:'staging_push_read_failed'}};
 } };}};
}
