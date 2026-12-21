// Staging-only fixture fetch fence. Compiled inline before normal application imports.
// The independent server-side marker, active-session and row policies remain mandatory.
export function customerFixtureFetch(target, key, send, personalOwners, personalColumns) {
  const fail=()=>{throw Error('customer_fixture_request_denied')};
  if(target!=='https://axlfbhiedcrefyffmfvs.supabase.co' || !/^sb_publishable_[\w-]{12,300}$/.test(key)) fail();
  const marker='customer-device-qualification-v1';
  const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
  const address=/^solapath-owner-features-[a-z0-9-]{8,64}@example\.invalid$/;
  const jwt=/^[\w-]+\.[\w-]+\.[\w-]+$/;
  const validUser=u=>u&&uuid.test(u.id??'')&&address.test(u.email??'')&&u.app_metadata?.solapath_fixture===marker;
  const object=o=>!!o&&typeof o==='object'&&!Array.isArray(o);
  const only=(o,keys)=>object(o)&&Object.keys(o).every(k=>keys.includes(k));
  const body=async req=>{try{return await req.clone().json()}catch{fail()}};
  const tokenOf=req=>{const m=/^Bearer ([\w-]+\.[\w-]+\.[\w-]+)$/.exec(req.headers.get('authorization')??'');return m?.[1]??null};
  const headers=req=>{const h=new Headers(req.headers); if(h.has('apikey')&&h.get('apikey')!==key)fail();h.set('apikey',key);return h};
  const transmit=(req)=>send(new Request(req,{redirect:'error',credentials:'omit'}));
  let active=null, revision=0, initial=true, pending=null;
  const ownTables={memories:'user_id',prayers:'user_id',walk_reflections:'user_id',ask_conversations:'user_id',ask_messages:'user_id',reach_people:'user_id',reach_conversations:'user_id',
    sermon_notes:'profile_id',legacy_events:'profile_id',legacy_life_seasons:'profile_id',legacy_letters:'profile_id',legacy_milestones:'profile_id',legacy_testimony:'profile_id',legacy_scripture_refs:'profile_id',legacy_year_reviews:'profile_id',
    family_account_memberships:'profile_id',family_members:'family_profile_id',family_walks:'family_profile_id',family_prayers:'family_profile_id',
    ...personalOwners};
  const noArgs=new Set(['my_account_removal_pending_v1','my_memory_retrieval_allowed_v1','get_my_family_adult_review','export_my_billing_records_v1','export_my_push_records_v1','export_my_community_records_v1','export_my_former_household_invitations_v1','export_my_communication_preferences_v1','export_my_communication_email_history_v1']);
  const exact=(u,k,v)=>u.searchParams.getAll(k).length===1&&u.searchParams.get(k)==='eq.'+v;
  function scoped(u,k,v){if(u.searchParams.has(k)&&!exact(u,k,v))fail();u.searchParams.set(k,'eq.'+v)}
  function validateQuery(u,owner){
    const keys=new Set();
    for(const [k,v] of u.searchParams){
      if(keys.has(k))fail();keys.add(k);
      if(k==='select') {if(v!=='*'&&!/^[a-z_][a-z0-9_]*(?:,[a-z_][a-z0-9_]*)*$/.test(v))fail();}
      else if(k==='order'){if(!/^[a-z_][a-z0-9_]*\.(?:asc|desc)(?:\.nulls(?:first|last))?(?:,[a-z_][a-z0-9_]*\.(?:asc|desc)(?:\.nulls(?:first|last))?)*$/.test(v))fail();}
      else if(k==='limit'||k==='offset'){if(!/^\d{1,6}$/.test(v)||Number(v)>(k==='limit'?1000:50000))fail();}
      else if([owner,'id','conversation_id'].includes(k)){if(!v.startsWith('eq.')||!uuid.test(v.slice(3)))fail();}
      else if(k==='archived_at'){if(v!=='is.null')fail();}
      else if(k==='active'){if(!['eq.true','eq.false'].includes(v))fail();}
      else fail();
    }
  }
  function normalized(req,u){return new Request(u,req)}
  async function authUser(req,token,stamp){
    const h=headers(req);h.set('authorization','Bearer '+token);
    const response=await transmit(new Request(target+'/auth/v1/user',{method:'GET',headers:h,signal:req.signal}));
    if(stamp!==revision)fail();
    if(!response.ok)fail();
    const user=await response.clone().json().catch(()=>null);
    if(stamp!==revision||!validUser(user)||active&&(active.id!==user.id||active.token!==token))fail();
    active={id:user.id,token};initial=false;
    return response;
  }
  async function recover(req,token){
    if(active&&active.token===token&&!pending)return;
    if(!initial||!token||active)fail();
    if(pending){if(pending.kind!=='restore'||pending.token!==token)fail();return pending.task;}
    const stamp=revision;
    const task=authUser(req,token,stamp);
    const entry={kind:'restore',token,task};pending=entry;
    try{return await task}finally{if(pending===entry)pending=null}
  }
  async function currentHouseholds(req,id,stamp){
    const url=new URL(target+'/rest/v1/family_account_memberships');
    url.searchParams.set('select','id,profile_id,family_profile_id,role');
    url.searchParams.set('profile_id','eq.'+id);url.searchParams.set('limit','2');
    const h=headers(req);h.set('accept','application/json');h.delete('prefer');h.delete('range');h.delete('range-unit');
    const res=await transmit(new Request(url,{headers:h,signal:req.signal}));
    if(!res.ok||stamp!==revision)fail();
    const rows=await res.json().catch(()=>null);
    if(stamp!==revision||!Array.isArray(rows)||rows.length>1||rows.some(r=>r.profile_id!==id||!uuid.test(r.family_profile_id??'')||!['OWNER','ADULT'].includes(r.role)))fail();
    return rows.map(r=>r.family_profile_id);
  }
  return async(input,init)=>{
    const req=new Request(input,init),u=new URL(req.url),method=req.method;
    if(u.protocol==='capacitor:'&&u.host==='localhost'&&method==='GET')return transmit(req);
    if(u.origin!==target||u.username||u.password||u.hash)fail();
    headers(req);
    for(const h of ['content-profile','accept-profile'])if(req.headers.has(h)&&req.headers.get(h)!=='public')fail();
    const token=tokenOf(req);
    if(u.pathname==='/auth/v1/token'&&method==='POST'){
      const b=await body(req);let email=null,prior=active,wasInitial=initial;
      if(u.search==='?grant_type=password'){
        if(!only(b,['email','password','gotrue_meta_security'])||!address.test(b.email??'')||typeof b.password!=='string'||!b.password||b.password.length>1024)fail();
        email=b.email;
      }else if(u.search==='?grant_type=refresh_token'){
        if((!active&&!initial)||pending||!only(b,['refresh_token'])||typeof b.refresh_token!=='string'||!b.refresh_token)fail();
      }else fail();
      const stamp=++revision;initial=false;active=null;
      const entry={kind:'transition'};pending=entry;
      try{
        const response=await transmit(req);
        if(stamp!==revision)fail();
        if(!response.ok){if(!email){active=prior;initial=wasInitial;}return response;}
        const reply=await response.clone().json().catch(()=>null);
        if(stamp!==revision||!validUser(reply?.user)||!jwt.test(reply?.access_token??'')||
          (email?reply.user.email!==email:prior&&reply.user.id!==prior.id))fail();
        active={id:reply.user.id,token:reply.access_token};
        return response;
      }finally{if(pending===entry)pending=null;}
    }
    if(u.pathname==='/auth/v1/user'&&method==='GET'&&!u.search&&token){
      if(!active)return recover(req,token);
      if(pending||active.token!==token)fail();
      return authUser(req,token,revision);
    }
    const resource=u.pathname.split('/').pop();
    const exactPath=prefix=>u.pathname===prefix+resource;
    if(!(u.pathname==='/auth/v1/logout'&&method==='POST'||
      exactPath('/functions/v1/')&&['the-way-intelligence','memory-retrieval','delete-account'].includes(resource)&&method==='POST'||
      exactPath('/rest/v1/rpc/')&&(resource==='start_ask_chat_v1'||noArgs.has(resource))&&method==='POST'||
      u.pathname.startsWith('/rest/v1/')&&!exactPath('/rest/v1/rpc/')&&(resource==='profiles'||resource==='family_profiles'||Object.hasOwn(ownTables,resource))))fail();
    if(!token)fail();
    await recover(req,token);
    if(!active||active.token!==token||pending)fail();
    const {id}=active,stamp=revision;
    let out=req;
    if(u.pathname==='/auth/v1/logout'&&method==='POST'){
      // Close local authority before the network attempt. Never resurrect the
      // same persisted bearer after a successful or ambiguous sign-out.
      ++revision;initial=false;active=null;
      return transmit(new Request(target+'/auth/v1/logout?scope=local',{method:'POST',headers:req.headers,signal:req.signal}));
    }
    if(u.pathname.startsWith('/functions/v1/')&&method==='POST'&&!u.search){
      const b=await body(req),route=u.pathname.split('/').pop();
      if(route==='the-way-intelligence'){
        if(!only(b,['question','theological_depth','response_language','profile','relevant_memories','memory_evidence','conversation_history','last_assistant_context','session_id'])||typeof b.question!=='string'||!b.question.trim()||b.question.length>12000)fail();
      }else if(route==='memory-retrieval'){
        if(!only(b,['question','conversation_id'])||typeof b.question!=='string'||!b.question.trim()||b.conversation_id!=null&&!uuid.test(b.conversation_id))fail();
      }else if(route==='delete-account'){
        if(!only(b,['appVersion'])||typeof b.appVersion!=='string'||!b.appVersion||b.appVersion.length>64)fail();
      }else fail();
    }else if(u.pathname.startsWith('/rest/v1/rpc/')&&method==='POST'&&!u.search){
      const rpc=u.pathname.split('/').pop(),b=await body(req);
      if(rpc==='start_ask_chat_v1'){
        if(!only(b,['p_account','p_chat','p_question','p_intent','p_language'])||b.p_account!==id||!uuid.test(b.p_chat??'')||typeof b.p_question!=='string'||!b.p_question.trim()||
          !['passage','theology','life','prayer','doubts','child','evangelism'].includes(b.p_intent)||!['en','es'].includes(b.p_language))fail();
      }else if(!noArgs.has(rpc)||!object(b)||Object.keys(b).length)fail();
    }else if(u.pathname==='/rest/v1/profiles'&&['GET','HEAD','PATCH'].includes(method)){
      validateQuery(u,'id');scoped(u,'id',id);
      if(method==='PATCH'){
        const b=await body(req);
        if(!only(b,['memory_enabled','ai_processing_consent','ai_processing_consent_version','ai_processing_consent_at','app_language','preferred_translation'])||!Object.keys(b).length||
          ('memory_enabled'in b&&typeof b.memory_enabled!=='boolean')||('app_language'in b&&!['en','es'].includes(b.app_language))||('preferred_translation'in b&&!['WEB','RV1909'].includes(b.preferred_translation)))fail();
        if(Object.keys(b).some(k=>k.startsWith('ai_processing_consent'))){
          if(b.ai_processing_consent===true){if(b.ai_processing_consent_version!=='2026-11-05-v1'||typeof b.ai_processing_consent_at!=='string'||!Number.isFinite(Date.parse(b.ai_processing_consent_at)))fail();}
          else if(b.ai_processing_consent!==false||b.ai_processing_consent_version!==null||b.ai_processing_consent_at!==null)fail();
        }
      }
      out=normalized(req,u);
    }else if(u.pathname==='/rest/v1/family_profiles'&&['GET','HEAD'].includes(method)){
      validateQuery(u,'profile_id');
      const family=await currentHouseholds(req,id,stamp);
      if(family.length===1){scoped(u,'id',family[0]);if(u.searchParams.has('profile_id'))scoped(u,'profile_id',id);}
      else {if(u.searchParams.has('id'))fail();scoped(u,'profile_id',id);}
      out=normalized(req,u);
    }else if(u.pathname.startsWith('/rest/v1/')){
      const table=u.pathname.split('/').pop(),owner=Object.hasOwn(ownTables,table)?ownTables[table]:null;
      if(!owner)fail();
      validateQuery(u,owner);
      if(Object.hasOwn(personalColumns,table)){
        const fields=personalColumns[table],projection=u.searchParams.get('select');
        if(!projection||projection==='*'||projection.split(',').some(c=>!fields.includes(c)))fail();
      }
      if(['GET','HEAD'].includes(method)){
        if(owner==='family_profile_id'){
          const ids=await currentHouseholds(req,id,stamp);
          if(ids.length!==1||!exact(u,owner,ids[0]))fail();
        }else scoped(u,owner,id);
        out=normalized(req,u);
      }else if(table==='ask_messages'&&method==='POST'){
        const b=await body(req);
        if(!only(b,['user_id','conversation_id','role','body','response_language','structured_payload'])||b.user_id!==id||!uuid.test(b.conversation_id??'')||typeof b.body!=='string'||!b.body.trim()||
          !['user','assistant'].includes(b.role)||b.role==='assistant'&&(!['en','es'].includes(b.response_language)||!object(b.structured_payload)))fail();
      }else if(table==='ask_conversations'&&['PATCH','DELETE'].includes(method)){
        scoped(u,owner,id);if(!u.searchParams.has('id')||u.searchParams.get('archived_at')!=='is.null')fail();
        if(method==='PATCH'){const b=await body(req);if(!only(b,['archived_at'])||typeof b.archived_at!=='string'||!Number.isFinite(Date.parse(b.archived_at)))fail();}
        out=normalized(req,u);
      }else if(table==='memories'&&method==='POST'){
        const b=await body(req);
        if(!only(b,['user_id','category','content','source','active','user_confirmed','sensitivity'])||b.user_id!==id||b.active!==true||b.user_confirmed!==true||b.source!=='user_input'||
          typeof b.content!=='string'||!b.content.trim()||b.content.length>4000||!['low','medium','high'].includes(b.sensitivity)||
          !['life_stage','life','family','work','school','spiritual_growth','bible_study','prayer','church','goals','important_event','struggle','recurring_question','reflection','walk','life_event','preference'].includes(b.category))fail();
      }else if(table==='memories'&&['PATCH','DELETE'].includes(method)){
        if(!exact(u,owner,id))fail(); // Bulk deletion must name the current owner explicitly.
        if(method==='PATCH'){const b=await body(req);if(!u.searchParams.has('id')||!only(b,['active'])||typeof b.active!=='boolean')fail();}
        out=normalized(req,u);
      }else fail(); // Family mutations remain unavailable.
    }else fail();
    if(stamp!==revision||!active||active.token!==token||pending)fail();
    const res=await transmit(out);
    if(stamp!==revision||!active||active.token!==token)fail();
    return res;
  };
}
