// Exact Staging V2 fixture network fence for an owner-only native qualification.
// Not production behavior; use alongside the server's independent fixture gate.
export function customerFixtureFetch(target, send) {
  if (target !== 'https://axlfbhiedcrefyffmfvs.supabase.co') throw Error('customer_fixture_wrong_origin');
  const marker='customer-device-qualification-v1';
  let active=null;
  const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
  const fixtureAddress=/^solapath-owner-features-[a-z0-9-]{8,64}@example\.invalid$/;
  const deny=()=>{throw Error('customer_fixture_request_denied')};
  const validUser=u=>u&&typeof u.id==='string'&&uuid.test(u.id)&&typeof u.email==='string'&&fixtureAddress.test(u.email)&&u.app_metadata?.solapath_fixture===marker;
  const tokenOf=request=>/^Bearer ([\w-]+\.[\w-]+\.[\w-]+)$/.exec(request.headers.get('Authorization')??'')?.[1]??null;
  const ownerTables=new Set(['ask_conversations','ask_messages','memories']);
  const routes=new Set(['/functions/v1/the-way-intelligence','/functions/v1/memory-retrieval','/functions/v1/delete-account']);
  const rpc=new Set(['/rest/v1/rpc/start_ask_chat_v1','/rest/v1/rpc/my_account_removal_pending_v1','/rest/v1/rpc/my_memory_retrieval_allowed_v1']);
  function scopedQuery(url,key,id){return url.searchParams.getAll(key).length===1&&url.searchParams.get(key)==='eq.'+id;}
  function idFilter(url,key,id){if(url.searchParams.has(key)&&!scopedQuery(url,key,id))deny();url.searchParams.set(key,'eq.'+id);}
  return async (input,init)=>{
    const req=new Request(input,init),url=new URL(req.url),method=req.method;
    if(url.protocol==='capacitor:'&&url.host==='localhost'&&method==='GET')return send(req);
    if(url.origin!==target||url.username||url.password||url.hash)deny();
    const token=tokenOf(req);
    let auth=false,expectedEmail=null,out=req;
    if(url.pathname==='/auth/v1/token'&&method==='POST'){
      const b=await req.clone().json().catch(()=>null);
      if(!b||typeof b!=='object'||Array.isArray(b))deny();
      if(url.search==='?grant_type=password'){
        if(!fixtureAddress.test(b.email)||typeof b.password!=='string'||Object.keys(b).some(k=>!['email','password','gotrue_meta_security'].includes(k)))deny();
        expectedEmail=b.email;
      }else if(url.search==='?grant_type=refresh_token'){
        if(typeof b.refresh_token!=='string'||Object.keys(b).some(k=>k!=='refresh_token'))deny();
      }else deny();
      auth=true;
    }else if(url.pathname==='/auth/v1/user'&&method==='GET'&&!url.search&&token){
      auth=true;
    }else{
      if(!active||!token||token!==active.token)deny();
      const id=active.id;
      if(url.pathname==='/auth/v1/logout'&&method==='POST'){
        out=new Request(target+'/auth/v1/logout?scope=local',{method:'POST',headers:req.headers});
      }else if(routes.has(url.pathname)&&method==='POST'&&!url.search){
        // Server verifies caller and independent fixture marker for all three.
        if(url.pathname==='/functions/v1/the-way-intelligence'){
          const b=await req.clone().json().catch(()=>null);
          if(!b||typeof b.question!=='string'||!b.question.trim()||b.operation!=null)deny();
        }
      }else if(rpc.has(url.pathname)&&method==='POST'&&!url.search){
        // These functions bind Auth subject in SQL. No arbitrary user function.
      }else if(url.pathname==='/rest/v1/profiles'&&['GET','PATCH'].includes(method)){
        idFilter(url,'id',id);
        if(method==='PATCH'){
          const b=await req.clone().json().catch(()=>null);
          if(!b||typeof b!=='object'||Array.isArray(b)||Object.keys(b).some(k=>!['memory_enabled','ai_processing_consent','ai_processing_consent_version','ai_processing_consent_at','language','preferred_language'].includes(k)))deny();
        }
        out=new Request(url,req);
      }else if(url.pathname.startsWith('/rest/v1/')&&ownerTables.has(url.pathname.slice('/rest/v1/'.length))){
        if(['GET','PATCH','DELETE'].includes(method)){
          idFilter(url,'user_id',id);
          if(method==='PATCH'){
            const b=await req.clone().json().catch(()=>null);
            if(!b||typeof b!=='object'||Array.isArray(b)||Object.keys(b).some(k=>['user_id','id','conversation_id'].includes(k)))deny();
          }
          out=new Request(url,req);
        }else if(method==='POST'){
          const b=await req.clone().json().catch(()=>null),rows=Array.isArray(b)?b:[b];
          if(!rows.length||rows.length>20||rows.some(row=>!row||row.user_id!==id))deny();
        }else deny();
      }else deny();
    }
    const res=await send(new Request(out,{redirect:'error',credentials:'omit'}));
    if(auth&&res.ok){
      const b=await res.clone().json().catch(()=>null);
      const u=url.pathname==='/auth/v1/token'?b?.user:b;
      const t=url.pathname==='/auth/v1/token'?b?.access_token:token;
      if(!validUser(u)||(expectedEmail&&u.email!==expectedEmail)||typeof t!=='string'||!/^([\w-]+\.){2}[\w-]+$/.test(t))deny();
      active={id:u.id,token:t};
    }
    if(url.pathname==='/auth/v1/logout'&&res.ok)active=null;
    return res;
  };
}
