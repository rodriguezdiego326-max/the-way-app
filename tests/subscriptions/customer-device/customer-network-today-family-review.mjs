// Owner-only Staging fixture transport. Server-side fixture qualification is
// independently required; this browser fence is never an authorization boundary.
export function customerFixtureFetchTodayFamilyReview(target, send, configuration) {
  const deny = () => { throw Error('customer_fixture_request_denied'); };
  const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
  const emailPattern = /^solapath-owner-features-[a-z0-9-]{8,70}@example\.invalid$/;
  const jwt = /^[\w-]+\.[\w-]+\.[\w-]+$/;
  const marker = 'customer-device-qualification-v1';
  const row = x => x && typeof x === 'object' && !Array.isArray(x);
  const keys = (x, allowed) => row(x) && Object.keys(x).every(k => allowed.includes(k));
  if (target !== 'https://axlfbhiedcrefyffmfvs.supabase.co' || !row(configuration) ||
      !keys(configuration, ['fixtures', 'families', 'dailyFamilyScope']) || !row(configuration.fixtures) || !row(configuration.families)) deny();
  const entries = Object.entries(configuration.fixtures);
  if (!entries.length || entries.length > 3 || entries.some(([email,id]) => !emailPattern.test(email) || !uuid.test(id)) ||
      new Set(entries.map(([,id])=>id)).size !== entries.length) deny();
  const fixtures = new Map(entries);
  const families = new Map(Object.entries(configuration.families));
  for (const [family, members] of families) {
    if (!uuid.test(family) || !Array.isArray(members) || !members.length || members.length > 3 ||
        new Set(members).size !== members.length || members.some(id => ![...fixtures.values()].includes(id))) deny();
  }
  // Review-only successor: require a separate short-lived exact scope. The
  // server still owns authorization; client time/manifest are defense in depth.
  const scope = configuration.dailyFamilyScope;
  const date = /^\d{4}-\d{2}-\d{2}$/;
  const safePassage = /^[A-Za-zÀ-ÿ0-9 :–-]{1,120}$/u;
  if (!keys(scope,['expiresAt','day','passages','owners']) ||
      Object.keys(scope).length !== 4 || !Number.isSafeInteger(scope.expiresAt) ||
      scope.expiresAt <= Date.now() || scope.expiresAt > Date.now()+30*60*1000 ||
      typeof scope.day !== 'string' || !date.test(scope.day) ||
      !row(scope.passages) || !row(scope.owners)) deny();
  const day=scope.day, expiresAt=scope.expiresAt;
  const approvedPassages=new Map(), approvedOwners=new Map();
  for(const [id,list] of Object.entries(scope.passages)) {
    if(![...fixtures.values()].includes(id) || !Array.isArray(list) || !list.length ||
       list.length>4 || new Set(list).size!==list.length ||
       list.some(v=>typeof v!=='string'||!safePassage.test(v))) deny();
    approvedPassages.set(id,new Set(list));
  }
  for(const [fid,id] of Object.entries(scope.owners)) {
    if(!families.get(fid)?.includes(id)) deny();
    approvedOwners.set(fid,id);
  }
  const stillOpen=()=>Date.now()<expiresAt;
  const exactParams=(u,spec)=>[...u.searchParams].length===Object.keys(spec).length &&
    Object.entries(spec).every(([k,v])=>u.searchParams.getAll(k).length===1&&u.searchParams.get(k)===v);
  const allKeys=(b,allowed)=>keys(b,allowed)&&Object.keys(b).length===allowed.length;
  const textField=(s,n)=>typeof s==='string'&&s.length>0&&s.length<=n;
  let active = null, epoch = 0, authInFlight = false, signedOut = false, bootstrapToken = null;
  const tokenOf = req => /^Bearer ([\w-]+\.[\w-]+\.[\w-]+)$/.exec(req.headers.get('Authorization') ?? '')?.[1] ?? null;
  const validUser = u => row(u) && typeof u.email === 'string' && fixtures.get(u.email) === u.id && u.app_metadata?.solapath_fixture === marker;
  const payload = async req => { const b = await req.clone().json().catch(()=>null); if (!row(b)) deny(); return b; };
  const outbound = req => send(new Request(req, {redirect:'error', credentials:'omit'}));
  const sessionResponse = async (res, token, expectedEmail, oldId, at) => {
    if (!res.ok) return;
    const b = await res.clone().json().catch(()=>null);
    const u = token ? b : b?.user;
    const t = token || b?.access_token;
    if (epoch !== at || !validUser(u) || typeof t !== 'string' || !jwt.test(t) ||
        (expectedEmail && u.email !== expectedEmail) || (oldId && u.id !== oldId)) deny();
    active = {id:u.id, token:t};
    bootstrapToken = t;
    signedOut = false;
  };
  const exact = (u,k,v) => u.searchParams.getAll(k).length === 1 && u.searchParams.get(k) === 'eq.'+v;
  const scoped = (u,k,v) => { if (u.searchParams.has(k) && !exact(u,k,v)) deny(); u.searchParams.set(k,'eq.'+v); };
  const identifier = /^[a-z][a-z0-9_]*$/;
  const validateQuery = u => {
    for (const [k,v] of u.searchParams) {
      if (!identifier.test(k) || u.searchParams.getAll(k).length !== 1 || v.length > 3000) deny();
      if (k === 'select') { if (v !== '*' && !v.split(',').every(s=>identifier.test(s.trim()))) deny(); }
      else if (k === 'order') { if (!v.split(',').every(s=>/^[a-z][a-z0-9_]*\.(asc|desc)(\.(nullsfirst|nullslast))?$/.test(s))) deny(); }
      else if (k === 'limit' || k === 'offset') { if (!/^\d{1,6}$/.test(v) || Number(v) > (k==='limit'?250:50000)) deny(); }
      else if (!/^(eq\.[a-zA-Z0-9_:.+ -]{1,180}|is\.null|not\.is\.null)$/.test(v)) deny();
    }
  };
  const own = Object.fromEntries([
    ...['memories','prayers','walk_reflections','ask_conversations','ask_messages','reach_people','reach_conversations','bible_bookmarks','bible_chapter_notes','bible_highlights','bible_keywords','bible_keyword_marks','bible_notes','bible_reading_history','conversation_practice','daily_checkins','prayer_sessions','prayer_updates','prodigal_journey','prodigal_updates','reach_prayer_updates','sermon_transcripts','sermon_transcript_parts','walks'].map(t=>[t,'user_id']),
    ...['sermon_notes','legacy_events','legacy_life_seasons','legacy_letters','legacy_milestones','legacy_testimony','legacy_scripture_refs','legacy_year_reviews','family_account_memberships','activity_preferences','beta_feedback','current_studies','growth_areas','legacy_designated_persons','life_areas','life_stages','notification_preferences','push_preferences'].map(t=>[t,'profile_id']),
    ['activity_notifications','recipient_profile_id'],['profiles','id'],
  ]);
  const familyTables = new Set(['family_members','family_walks','family_prayers','catechism_progress']);
  const familyAllowed = (family,id) => uuid.test(family) && families.get(family)?.includes(id);
  const scopedFamily = (u, key, id) => {
    const f = u.searchParams.get(key)?.replace(/^eq\./,'');
    if (!familyAllowed(f,id) || !exact(u,key,f)) deny();
  };
  return async(input,init)=>{
    const req = new Request(input,init), u = new URL(req.url), method=req.method;
    if (u.protocol==='capacitor:' && u.hostname==='localhost' && method==='GET' && !u.username && !u.password) return send(req);
    if (u.origin!==target || u.username || u.password || u.hash || !stillOpen()) deny();
    const token=tokenOf(req);
    if (u.pathname==='/auth/v1/token' && method==='POST') {
      if (authInFlight) deny();
      const b=await payload(req); let expectedEmail=null, oldId=null;
      if (u.search==='?grant_type=password') {
        if (!keys(b,['email','password','gotrue_meta_security']) || !fixtures.has(b.email) || typeof b.password!=='string') deny();
        expectedEmail=b.email;
      } else if (u.search==='?grant_type=refresh_token') {
        if (!keys(b,['refresh_token']) || typeof b.refresh_token!=='string' || signedOut) deny();
        oldId=active?.id;
      } else deny();
      if (authInFlight) deny();
      authInFlight=true; active=null; bootstrapToken=null; const at=++epoch;
      try { const res=await outbound(req); await sessionResponse(res,null,expectedEmail,oldId,at); return res; }
      finally { authInFlight=false; }
    }
    if (u.pathname==='/auth/v1/user' && method==='GET' && !u.search && token) {
      if (authInFlight || signedOut || (active && active.token!==token) || (bootstrapToken && bootstrapToken!==token)) deny();
      bootstrapToken=token;
      const at=epoch, oldId=active?.id;
      const res=await outbound(req);
      await sessionResponse(res,token,null,oldId,at); return res;
    }
    if(u.pathname.startsWith('/auth/v1/') && !(u.pathname==='/auth/v1/logout'&&method==='POST'))deny();
    // Native cold launch can restore a namespaced SDK session before getUser.
    // Verify it with Auth first, never learn authority from cached JWT claims.
    if (!active && !authInFlight && !signedOut && token) {
      if (bootstrapToken && bootstrapToken!==token) deny();
      bootstrapToken=token;
      const at=epoch;
      const headers=new Headers(req.headers); headers.delete('content-type'); headers.delete('prefer');
      const res=await outbound(new Request(target+'/auth/v1/user',{headers,signal:req.signal}));
      if (!res.ok) deny();
      await sessionResponse(res,token,null,null,at);
    }
    if (!active || !token || token!==active.token || authInFlight || signedOut) deny();
    const id=active.id, at=epoch;
    let out=req, summaryFamily=null, walkRequest=false, inviteFamily=null;
    if (u.pathname==='/auth/v1/logout' && method==='POST') {
      active=null; bootstrapToken=null; signedOut=true; ++epoch;
      return outbound(new Request(target+'/auth/v1/logout?scope=local',{method:'POST',headers:req.headers,signal:req.signal}));
    }
    if (u.pathname.startsWith('/functions/v1/') && method==='POST' && !u.search) {
      const b=await payload(req);
      if (u.pathname==='/functions/v1/the-way-intelligence') {
        if (!keys(b,['question','theological_depth','response_language','profile','relevant_memories','memory_evidence','conversation_history','last_assistant_context','session_id']) || typeof b.question!=='string' || !b.question.trim() || b.question.length>12000) deny();
      } else if (u.pathname==='/functions/v1/memory-retrieval') {
        if (!keys(b,['question','conversation_id']) || typeof b.question!=='string' || !b.question.trim() || b.question.length>12000 || (b.conversation_id!=null&&!uuid.test(b.conversation_id))) deny();
      } else if (u.pathname==='/functions/v1/delete-account') {
        if (!keys(b,['appVersion']) || (b.appVersion!=null && typeof b.appVersion!=='string')) deny();
      } else deny();
    } else if (u.pathname.startsWith('/rest/v1/rpc/') && method==='POST' && !u.search) {
      const b=await payload(req), name=u.pathname.slice('/rest/v1/rpc/'.length);
      if (name==='start_ask_chat_v1') {
        if (!keys(b,['p_account','p_chat','p_question','p_intent','p_language']) || b.p_account!==id || !uuid.test(b.p_chat) || typeof b.p_question!=='string' || !b.p_question.trim() || typeof b.p_intent!=='string' || !['en','es'].includes(b.p_language)) deny();
      } else if (['my_account_removal_pending_v1','my_memory_retrieval_allowed_v1','get_my_membership_preview_status',
        'export_my_push_records_v1','export_my_billing_records_v1','export_my_community_records_v1',
        'export_my_former_household_invitations_v1','export_my_communication_preferences_v1','export_my_communication_email_history_v1'].includes(name)) {
        if (Object.keys(b).length) deny();
      } else if (name==='get_family_account_summaries') {
        if (!keys(b,['p_family_profile_id']) || !familyAllowed(b.p_family_profile_id,id)) deny();
        summaryFamily=b.p_family_profile_id;
      } else deny();
    } else if (u.pathname.startsWith('/rest/v1/')) {
      const table=u.pathname.slice('/rest/v1/'.length);
      validateQuery(u);
      if (method==='GET') {
        if (table==='walks') {
          if (!approvedPassages.has(id)||!exactParams(u,{select:'*',user_id:'eq.'+id,walk_date:'eq.'+day})) deny();
          walkRequest=true;
        } else if (table==='family_invitations') {
          const fid=u.searchParams.get('family_profile_id')?.replace(/^eq\./,'');
          if(approvedOwners.get(fid)!==id||!familyAllowed(fid,id)||
             !exactParams(u,{select:'id,invite_code,expires_at,created_at',family_profile_id:'eq.'+fid,
                accepted_at:'is.null',revoked_at:'is.null',order:'created_at.desc'}))deny();
          inviteFamily=fid;
        } else if (Object.hasOwn(own,table)) scoped(u,own[table],id);
        else if (familyTables.has(table)) scopedFamily(u,'family_profile_id',id);
        else if (table==='family_profiles') {
          if (u.searchParams.has('id')) scopedFamily(u,'id',id);
          else if(u.searchParams.has('profile_id')) scoped(u,'profile_id',id);
          else {
            const permitted=[...families].filter(([,members])=>members.includes(id));
            if(permitted.length===1)scoped(u,'id',permitted[0][0]);
            else if(!permitted.length)scoped(u,'profile_id',id);
            else deny();
          }
        } else deny();
        out=new Request(u,req);
      } else if (method==='PATCH') {
        const b=await payload(req);
        if (table==='profiles') {
          if (!keys(b,['memory_enabled','ai_processing_consent','ai_processing_consent_version','ai_processing_consent_at','app_language','preferred_translation','guide_completed_at'])) deny();
          scoped(u,'id',id);
        } else if (table==='memories' || table==='ask_conversations') {
          if (!keys(b,table==='memories'?['active']:['archived_at']) || !uuid.test(u.searchParams.get('id')?.replace(/^eq\./,''))) deny();
          scoped(u,'user_id',id);
        } else deny();
        out=new Request(u,req);
      } else if (method==='DELETE') {
        if (!['memories','ask_conversations'].includes(table) || !uuid.test(u.searchParams.get('id')?.replace(/^eq\./,''))) deny();
        scoped(u,'user_id',id); out=new Request(u,req);
      } else if (method==='POST') {
        const b=await payload(req);
        if (table==='walks') {
          if(!exactParams(u,{select:'*'})||
             !allKeys(b,['user_id','walk_date','passage_reference','reading_objective','observation_prompt','estimated_minutes','status'])||
             b.user_id!==id||b.walk_date!==day||!approvedPassages.get(id)?.has(b.passage_reference)||
             b.status!=='pending'||!textField(b.reading_objective,1000)||!textField(b.observation_prompt,1000)||
             !Number.isInteger(b.estimated_minutes)||b.estimated_minutes<1||b.estimated_minutes>60)deny();
          // No automatic replay of a request with an uncertain result.
          walkRequest=true;
        } else if (table==='ask_messages') {
          if (!keys(b,['user_id','conversation_id','role','body','structured_payload','response_language']) || b.user_id!==id || !uuid.test(b.conversation_id) || !['user','assistant'].includes(b.role) || typeof b.body!=='string') deny();
        } else if (table==='memories') {
          if (!keys(b,['user_id','category','content','source','active','user_confirmed','sensitivity']) || (b.user_id!=null && b.user_id!==id) || typeof b.content!=='string') deny();
          const h=new Headers(req.headers); h.delete('content-length');
          out=new Request(u,{method,headers:h,body:JSON.stringify({...b,user_id:id}),signal:req.signal});
        } else deny();
      } else deny();
    } else deny();
    if (epoch!==at || !active || active.token!==token || !stillOpen()) deny();
    const res=await outbound(out);
    // An already-sent mutation may have committed. Never surface its response
    // into a replacement login or try to repeat it automatically.
    if (epoch!==at || !active || active.token!==token || !stillOpen()) deny();
    if (res.ok && method==='GET' && ['/rest/v1/family_profiles','/rest/v1/family_account_memberships'].includes(u.pathname)) {
      const b=await res.clone().json().catch(()=>null);
      const rows=Array.isArray(b)?b:b?[b]:[];
      if (rows.some(r=>!row(r)||!familyAllowed(u.pathname.endsWith('/family_profiles')?r.id:r.family_profile_id,id))) deny();
    }
    if(res.ok && walkRequest) {
      const b=await res.clone().json().catch(()=>undefined);
      if(b===undefined)deny();
      const rows=Array.isArray(b)?b:b===null?[]:[b];
      if(rows.length>1||rows.some(r=>!row(r)||!uuid.test(r.id)||r.user_id!==id||r.walk_date!==day||
         !approvedPassages.get(id)?.has(r.passage_reference)))deny();
    }
    if(res.ok && inviteFamily) {
      const b=await res.clone().json().catch(()=>null);
      if(!Array.isArray(b)||b.length>25||b.some(r=>!allKeys(r,['id','invite_code','expires_at','created_at'])||
         !uuid.test(r.id)||typeof r.invite_code!=='string'||!(/^[a-zA-Z0-9_-]{32}$/).test(r.invite_code)||
         (r.expires_at!==null&&typeof r.expires_at!=='string')||typeof r.created_at!=='string'))deny();
    }
    if(res.ok && u.pathname==='/rest/v1/rpc/get_family_account_summaries') {
      const b=await res.clone().json().catch(()=>null);
      if(!Array.isArray(b)||b.some(r=>!row(r)||!families.get(summaryFamily)?.includes(r.profile_id)))deny();
    }
    return res;
  };
}
