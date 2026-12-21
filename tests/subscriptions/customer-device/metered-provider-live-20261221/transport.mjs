import {validatePayload} from './provider-qualification-budget.mjs';
export const ORIGIN='https://axlfbhiedcrefyffmfvs.supabase.co';
export const ENDPOINT='https://api.openai.com/v1/chat/completions';
const sha=async value=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))),b=>b.toString(16).padStart(2,'0')).join('');
const assert=x=>{if(!x)throw Error('scope_denied')};
const same=(actual,expected)=>actual===expected;
const exact=(obj,expected)=>obj!==null&&typeof obj==='object'&&Object.keys(obj).length===Object.keys(expected).length&&Object.entries(expected).every(([k,v])=>obj[k]===v);
export function createFixtureFence({fixture,slot,service,anon,key,check,reserve,claim,recordHTTP,send,expires,now=Date.now,dryRun=false,quotaDenial=false}){
 let attempted=false, captured=null, violation=false, reserved=false, reserveCalled=false;
 const guard=()=>assert(now()<expires&&!!key&&fixture.id&&fixture.session&&fixture.token);
 const reject=()=>{violation=true;throw Error('scope_denied')};
 const sameService=h=>h.get('authorization')==='Bearer '+service&&h.get('apikey')===service;
 const output=async(url,init={})=>{
  try{
   guard();
   assert(typeof url==='string'||url instanceof URL);
   const u=new URL(String(url)),m=init.method??'GET',h=new Headers(init.headers);
   let body=null;
   if(init.body!==undefined&&init.body!==null){assert(typeof init.body==='string');body=JSON.parse(init.body);}
   if(u.href===ENDPOINT){
    assert(m==='POST'&&h.get('authorization')==='Bearer '+key&&h.get('content-type')==='application/json'&&!attempted&&reserved&&!quotaDenial);
    const bound=validatePayload(init.body);const hash=await sha(init.body);
    assert(bound.bytes===slot.bodyBytes&&bound.output===slot.maxOutput&&hash===slot.sha256&&slot.premiumStressReservedMicros===Math.ceil((bound.bytes+1024)*1.2+bound.output*1.8)&&slot.premiumStressReservedMicros<=40000);
    assert(!String(init.body).includes(fixture.id)&&!String(init.body).includes(fixture.session)&&!String(init.body).includes(fixture.token)&&!String(init.body).includes(key));
    attempted=true;captured=hash;
    if(dryRun)return Response.json({}, {status:429}); // deliberately no egress or claim
    assert(await check(fixture,slot)===true);guard();
    assert(await claim(fixture,slot,hash,bound.bytes)===true);guard();
    assert(await check(fixture,slot)===true);guard();
    // One request only. Any uncertain claim or transport failure consumes the slot.
    const response=await send(ENDPOINT,{method:'POST',headers:{authorization:'Bearer '+key,'content-type':'application/json'},body:init.body,redirect:'error',credentials:'omit',signal:AbortSignal.timeout(16000)});
    if(!response.ok){await recordHTTP(response.status,null,null);void response.body?.cancel().catch(()=>{});return Response.json({}, {status:response.status});}
    let data;
    try{data=await response.json();}catch{await recordHTTP(response.status,null,null);throw Error('provider_unreadable');}
    const p=data?.usage?.prompt_tokens,c=data?.usage?.completion_tokens;
    const validUsage=Number.isSafeInteger(p)&&p>0&&p<=bound.bytes+1024&&Number.isSafeInteger(c)&&c>=0&&c<=bound.output&&data.usage.total_tokens===p+c;
    const model=typeof data?.model==='string'&&/^gpt-6-luna(?:-\d{4}-\d{2}-\d{2})?$/.test(data.model);
    await recordHTTP(response.status,validUsage?p:null,validUsage?c:null);
    assert(validUsage&&model&&data?.choices?.length===1);
    return Response.json(data);
   }
   assert(u.origin===ORIGIN&&!u.hash&&!u.username&&!u.password);
   if(u.pathname==='/auth/v1/user'){
    assert(m==='GET'&&!u.search&&h.get('authorization')==='Bearer '+fixture.token&&h.get('apikey')===anon);
   }else if(u.pathname==='/rest/v1/rpc/billing_check_active_session'){
    assert(m==='POST'&&!u.search&&sameService(h)&&exact(body,{p_account:fixture.id,p_session:fixture.session}));
   }else if(u.pathname==='/rest/v1/rpc/billing_reserve_session_ask'){
    assert(m==='POST'&&!u.search&&sameService(h)&&!reserveCalled&&exact(body,{p_account:fixture.id,p_session:fixture.session,p_aal2:false,p_advanced:false}));
    reserveCalled=true;
    const result=await reserve(fixture,slot,quotaDenial?'denial':dryRun?'dry':'live');
    assert(result===(quotaDenial?'limit_reached':'allowed'));
    reserved=result==='allowed';
    return Response.json(result);
   }else if(u.pathname==='/rest/v1/profiles'){
    assert(m==='GET'&&sameService(h)&&u.searchParams.size===3&&same(u.searchParams.get('id'),'eq.'+fixture.id)&&same(u.searchParams.get('select'),'ai_processing_consent,ai_processing_consent_version,memory_enabled')&&same(u.searchParams.get('limit'),'1'));
   }else if(u.pathname==='/rest/v1/rate_limit_buckets'){
    assert(sameService(h));
    if(m==='GET'){
     assert(u.searchParams.size===3&&same(u.searchParams.get('identifier'),'eq.'+fixture.id)&&same(u.searchParams.get('endpoint'),'eq.intelligence')&&same(u.searchParams.get('select'),'tokens,last_refill_at'));
    }else if(m==='POST'){
     assert(u.searchParams.size===1&&same(u.searchParams.get('select'),'tokens')&&Object.keys(body??{}).length===4&&body.identifier===fixture.id&&body.endpoint==='intelligence'&&Number.isFinite(body.tokens)&&body.tokens>=0&&body.tokens<=20&&Number.isFinite(Date.parse(body.last_refill_at)));
    }else if(m==='PATCH'){
     assert(u.searchParams.size===5&&same(u.searchParams.get('identifier'),'eq.'+fixture.id)&&same(u.searchParams.get('endpoint'),'eq.intelligence')&&same(u.searchParams.get('select'),'tokens')&&u.searchParams.get('tokens')?.startsWith('eq.')&&u.searchParams.get('last_refill_at')?.startsWith('eq.')&&Object.keys(body??{}).length===2&&Number.isFinite(body.tokens)&&body.tokens>=0&&body.tokens<=20&&Number.isFinite(Date.parse(body.last_refill_at)));
    }else reject();
   }else if(u.pathname==='/rest/v1/ai_usage_log'||u.pathname==='/rest/v1/audit_trail'){
    // General telemetry is not account-scoped; keep this run's actual usage in
    // the private ledger instead of adding unattributed records to shared logs.
    assert(m==='POST'&&!u.search&&sameService(h));
    return new Response(null,{status:201});
   }else reject(); // No catalog/cache, storage, personal record, other route or provider.
   return await send(u.href,{...init,redirect:'error'});
  }catch(e){violation=true;throw e;}
 };
 return {fetch:output,status:()=>({attempted,captured,violation,reserved,reserveCalled})};
}
