// Restricted v3 qualification transport; foreign fixture reads are deliberate RLS probes.
import {STAGING_PUBLISHABLE_KEY} from '../../../../scripts/run-staging-expired-token-ci.mjs';
import {ORIGIN,TABLES,EMAILS,UUID,exact,requireThat,specs} from '../hosted/model.mjs';
import {strictJson} from '../hosted/json.mjs';
import {specs as personal} from './synthetic-fixture.mjs';
export const projection=table=>personal[table]?[...new Set([personal[table].key,personal[table].owner,...Object.keys(personal[table].fields)])].join(','):table==='family_account_memberships'?'id,profile_id,family_profile_id,role':'*';
export const primary=table=>personal[table]?.key??'id';
export const owner=table=>personal[table]?.owner??(table==='family_account_memberships'?'profile_id':specs[table]?.ownerColumn);
const tableNames=[...TABLES,...Object.keys(personal),'family_account_memberships'];
const REASONS=new Set(['configuration_invalid','source_changed','route_blocked','network_failure','response_invalid',
  'response_too_large','token_invalid','expired_or_near_expiry','identity_mismatch','expected_records_mismatch','prerequisite_failed']);
export const reasonOf=e=>REASONS.has(e?.code)?e.code:'check_failed';
export function inspectBearer(token,id,now=Date.now()) {
  requireThat(typeof token==='string'&&token.length<8192&&/^[\w-]+\.[\w-]+\.[\w-]+$/.test(token),'token_invalid');
  let h,c;try{[h,c]=token.split('.').slice(0,2).map(s=>strictJson(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(Buffer.from(s,'base64url'))));}catch{requireThat(false,'token_invalid');}
  requireThat(['ES256','RS256'].includes(h?.alg)&&c?.iss===ORIGIN+'/auth/v1'&&c.aud==='authenticated'&&
    c.role==='authenticated'&&c.aal==='aal1'&&c.sub===id&&UUID.test(c.session_id??''),'token_invalid');
  requireThat(Number.isSafeInteger(c.exp)&&c.exp*1000>now+30000&&c.exp*1000<=now+90*60000,'expired_or_near_expiry');
  return c; // Structural checks only; genuine issuance and Auth acceptance are checked separately.
}
export function allowRoute(path,method,body) {
  let ok=false;
  if(path==='/auth/v1/token?grant_type=password'&&method==='POST')ok=exact(body,['email','password'])&&
    Object.values(EMAILS).includes(body.email)&&typeof body.password==='string'&&body.password.length>=20&&body.password.length<=256;
  else if(['/auth/v1/user','/auth/v1/logout?scope=local'].includes(path))ok=body===undefined&&method===(path.includes('logout')?'POST':'GET');
  else if(method==='GET'&&body===undefined){
    const u=new URL(ORIGIN+path),table=u.pathname.slice('/rest/v1/'.length),keys=[...u.searchParams.keys()];
    if(tableNames.includes(table)&&u.pathname==='/rest/v1/'+table&&keys.length===5&&new Set(keys).size===5){
      const filter=keys.filter(k=>!['select','order','offset','limit'].includes(k));
      ok=filter.length===1&&[primary(table),owner(table)].includes(filter[0])&&
        /^eq\.[0-9a-f-]+$/.test(u.searchParams.get(filter[0]))&&UUID.test(u.searchParams.get(filter[0]).slice(3))&&
        u.searchParams.get('select')===projection(table)&&u.searchParams.get('order')===primary(table)+'.asc'&&
        /^(0|[1-9]\d{0,3})$/.test(u.searchParams.get('offset'))&&u.searchParams.get('limit')==='250';
    }
  }
  requireThat(ok&&path.startsWith('/')&&!path.startsWith('//')&&!path.includes('#'),'route_blocked');return ORIGIN+path;
}
export function transport({fetchImpl=fetch,now=Date.now,monotonic=()=>performance.now()}={}) {
  const deadline=monotonic()+8*60000;
  const counts={requests:0,passwordSignins:0,authReads:0,tableReads:0,localSignouts:0,refreshRequests:0,privilegedRequests:0};
  async function request(path,method='GET',body,{token,id,signal}={}){
    const url=allowRoute(path,method,body);
    const logout=path==='/auth/v1/logout?scope=local';
    const remaining=(logout?deadline+60000:deadline)-monotonic();
    requireThat(remaining>0,'prerequisite_failed');
    requireThat(counts.requests<600,'route_blocked');counts.requests++;
    if(path.includes('grant_type=password'))counts.passwordSignins++;
    else if(path.startsWith('/rest/v1/'))counts.tableReads++;
    else if(path.includes('logout'))counts.localSignouts++;else counts.authReads++;
    requireThat(counts.passwordSignins<=3&&counts.localSignouts<=3,'route_blocked');
    if(!path.includes('grant_type=password'))inspectBearer(token,id,now());
    const headers={apikey:STAGING_PUBLISHABLE_KEY,'content-type':'application/json','accept':'application/json'};
    if(token)headers.authorization='Bearer '+token;
    if(path.startsWith('/rest/v1/')){headers.Prefer='count=exact';headers['Accept-Profile']='public';}
    const timeout=AbortSignal.timeout(Math.max(1,Math.min(20000,Math.floor(remaining)))),combined=signal?AbortSignal.any([signal,timeout]):timeout;
    let response;
    try{response=await fetchImpl(url,{method,headers,...(body===undefined?{}:{body:JSON.stringify(body)}),redirect:'error',signal:combined});}
    catch{requireThat(false,'network_failure');}
    requireThat(response&&Number.isInteger(response.status)&&!(response.status>=300&&response.status<400)&&!response.redirected,'response_invalid');
    if(response.url)requireThat(new URL(response.url).origin===ORIGIN,'response_invalid');
    if(response.status===204){requireThat(path==='/auth/v1/logout?scope=local','response_invalid');return {status:204,body:null};}
    requireThat(response.headers.get('content-type')?.split(';')[0]==='application/json','response_invalid');
    const reader=response.body?.getReader();requireThat(reader,'response_invalid');const parts=[];let size=0;
    try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;
      if(size>2*1024*1024){await reader.cancel().catch(()=>{});requireThat(false,'response_too_large');}parts.push(value);}}
    catch(e){if(e.code)throw e;requireThat(false,'response_invalid');}finally{reader.releaseLock();}
    let data;try{data=strictJson(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(Buffer.concat(parts)));}catch{requireThat(false,'response_invalid');}
    return {status:response.status,body:data,range:response.headers.get('content-range')};
  }
  async function rows(table,column,value,offset,context){
    const qs=new URLSearchParams({select:projection(table),[column]:'eq.'+value,order:primary(table)+'.asc',offset:String(offset),limit:'250'});
    const r=await request('/rest/v1/'+table+'?'+qs,'GET',undefined,context);
    requireThat([200,206].includes(r.status)&&Array.isArray(r.body)&&r.body.length<=250,'response_invalid');
    if(projection(table)!=='*')requireThat(r.body.every(row=>exact(row,projection(table).split(','))),'response_invalid');
    const m=/^(?:(\d+)-(\d+)|\*)\/(\d+)$/.exec(r.range??'');requireThat(m,'response_invalid');
    const count=Number(m[3]);requireThat(Number.isSafeInteger(count)&&count<=50000,'response_invalid');
    if(r.body.length)requireThat(Number(m[1])===offset&&Number(m[2])===offset+r.body.length-1&&offset+r.body.length<=count,'response_invalid');
    else requireThat(m[1]===undefined&&offset>=count,'response_invalid');
    return {data:r.body,count,error:null};
  }
  return {request,rows,counts};
}
export function clientAdapter(channel,ctx){
  return {auth:{
    // Same read-only context as getUser. Never issue an extra transport request.
    async getSession(){return {data:{session:{user:{id:ctx.id},access_token:ctx.token}},error:null};},
    async getUser(){const r=await channel.request('/auth/v1/user','GET',undefined,ctx);
      requireThat(r.status===200&&r.body?.id===ctx.id&&r.body.email===ctx.email&&typeof r.body.email_confirmed_at==='string','identity_mismatch');
      return {data:{user:{id:ctx.id}},error:null};},
    // Runner identities are immutable; app event delivery remains an offline/device gate.
    onAuthStateChange(){return {data:{subscription:{unsubscribe(){}}}};},
  },from(table){const q={table};return {
    select(columns,options){requireThat(columns===projection(table)&&exact(options,['count'])&&options.count==='exact');return this;},
    eq(column,value){q.column=column;q.value=value;return this;},
    order(column,options){requireThat(column===primary(table)&&exact(options,['ascending'])&&options.ascending);return this;},
    range(from,to){requireThat(to-from===249);q.offset=from;return this;},
    abortSignal(signal){return channel.rows(table,q.column,q.value,q.offset,{...ctx,signal});},
  };}};
}
