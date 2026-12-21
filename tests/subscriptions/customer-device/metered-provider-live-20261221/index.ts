// Dedicated qualification-only operator. Never replace a customer route.
// Platform JWT stays ON: the caller must be service_role and also present a
// one-use random run capability; the secret is SHA-256-bound in a private ledger.
import {createClient} from 'npm:@supabase/supabase-js@2.57.4';
import postgres from 'npm:postgres@3.4.7';
import {createScopedHandler} from './ask-handler.ts';
import {createFixtureFence,ORIGIN} from './transport.mjs';
import manifest from './provider-qualification-prompt-manifest.json' with {type:'json'};
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const origin=ORIGIN;
const check=(v:unknown)=>{if(!v)throw Error('guard_refused')};
const hash=async(v:string)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(v))),b=>b.toString(16).padStart(2,'0')).join('');
const reply=(v:unknown,status=200)=>Response.json(v,{status,headers:{'Cache-Control':'no-store'}});
const iso=(v:unknown)=>new Date(String(v)).valueOf();
const tokenSession=(token:string,id:string)=>{
 const p=token.split('.');check(p.length===3);
 const s=p[1].replace(/-/g,'+').replace(/_/g,'/');
 const c=JSON.parse(atob(s.padEnd(Math.ceil(s.length/4)*4,'=')));
 check(c.sub===id&&UUID.test(c.session_id)&&Number.isInteger(c.exp)&&c.exp*1000>Date.now());
 return c.session_id as string;
};
Deno.serve(async(req:Request)=>{
 const empty=()=>reply({ok:false,stage:'closed'},403);
 const service=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')??'';
 const anon=Deno.env.get('SUPABASE_ANON_KEY')??'';
 const db=Deno.env.get('SUPABASE_DB_URL')??'';
 const key=Deno.env.get('SOLAPATH_STAGING_ASK_OPENAI_API_KEY')??'';
 // Access before parsing request or checking dedicated provider secret.
 if(Deno.env.get('SUPABASE_URL')!==origin||req.method!=='POST'||new URL(req.url).search||!service||!anon||!db)return empty();
 const supplied=req.headers.get('authorization')??'';
 // Dashboard's legacy JWT can differ from the server environment's service key.
 // Require gateway JWT verification AND an actual same-project service-only RPC
 // with a sentinel UUID; never trust an unverified role claim as authorization.
 if(await hash(supplied)!==await hash('Bearer '+service)){
  try{
   const b=supplied.replace(/^Bearer /,'').split('.')[1].replace(/-/g,'+').replace(/_/g,'/');
   const c=JSON.parse(atob(b.padEnd(Math.ceil(b.length/4)*4,'=')));
   if(c.role!=='service_role')return empty();
   const proof=await fetch(origin+'/rest/v1/rpc/billing_check_active_session',{method:'POST',headers:{apikey:anon,Authorization:supplied,'Content-Type':'application/json'},body:JSON.stringify({p_account:'00000000-0000-0000-0000-000000000000',p_session:'00000000-0000-0000-0000-000000000000'}),redirect:'error',signal:AbortSignal.timeout(5000)});
   if(!proof.ok||await proof.json()!==false)return empty();
  }catch{return empty();}
 }
 let input:Record<string,unknown>;
 try{const raw=await req.text();if(raw.length>512)return empty();input=JSON.parse(raw);if(!input||Object.keys(input).length!==2||typeof input.run_id!=='string'||!UUID.test(input.run_id)||typeof input.nonce!=='string'||!(/^[a-f0-9]{64}$/.test(input.nonce)))return empty();}catch{return empty();}
 if(!key||key.length<20||key.trim()!==key)return reply({ok:false,stage:'ask_credential_missing'},409);
 const run=input.run_id as string, binding=await hash(input.nonce as string);
 const sql=postgres(db,{prepare:false,max:1,connect_timeout:5,idle_timeout:3,onnotice:()=>{},connection:{statement_timeout:5000,lock_timeout:1500}});
 let stage='claim_run',opened=false,clean=true,expires=0,marker='';
 const results:Record<string,unknown>[]=[];
 type Fixture={lang:string,email:string,id:string,session:string,token:string,client:ReturnType<typeof createClient>};
 const fixtures:Fixture[]=[];
 const pg=async()=>{const [r]=await sql`select
  public.billing_release_enabled() is false and
  not exists(select from billing_candidate.purchase_binding_config where enabled is distinct from false) and
  not exists(select from billing_candidate.feature_enforcement_config where enabled is distinct from false) and
  not exists(select from billing_candidate.grace_config where enabled is distinct from false) and
  not exists(select from billing_candidate.customer_sandbox_window) and
  not exists(select from public.library_sources) and not exists(select from public.source_chunks) as ok`;return r?.ok===true;};
 const make=(k:string)=>createClient(origin,k,{global:{fetch:(url,init)=>{const u=new URL(url instanceof Request?url.url:String(url));check(u.origin===origin&&(u.pathname.startsWith('/auth/v1/')||u.pathname==='/rest/v1/profiles'));return fetch(url,{...init,redirect:'error',signal:AbortSignal.timeout(6000)});}},auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
 const admin=make(service);
 const demandTime=()=>check(Date.now()<expires);
 const survivorCheck=async()=>{
 const [b]=await sql`select
  (select count(*)::int from auth.users where raw_app_meta_data->>'solapath_fixture' is distinct from ${marker}) as ac,
  (select count(*)::int from public.profiles p where not exists(select from auth.users u where u.id=p.id and u.raw_app_meta_data->>'solapath_fixture'=${marker})) as pc,
  (select encode(sha256(convert_to(string_agg(id::text, ',' order by id::text),'UTF8')),'hex') from auth.users where raw_app_meta_data->>'solapath_fixture' is distinct from ${marker}) as ah,
  (select encode(sha256(convert_to(string_agg(p.id::text, ',' order by p.id::text),'UTF8')),'hex') from public.profiles p where not exists(select from auth.users u where u.id=p.id and u.raw_app_meta_data->>'solapath_fixture'=${marker})) as ph`;
 const expected='aadacf07d79d05f3015365bed4c8d09d6c86bde6fdea1beed5fb7b3ea4d0d258';
 return b?.ac===4&&b.pc===4&&b.ah===expected&&b.ph===expected;};
 try{
  // Atomic run claim: a second isolate, retry, or replay cannot provision users.
  const rows=await sql`update ask_metered_qual_20261221.run set state='preparing'
  where run_id=${run}::uuid and auth_binding=${binding} and state='armed' and clock_timestamp()>=opens_at and clock_timestamp()<expires_at and expires_at<=clock_timestamp()+interval '30 min'
  returning marker,expires_at`;
  if(rows.length!==1)return empty();
  opened=true;marker=rows[0].marker;expires=iso(rows[0].expires_at);
  check(marker==='ask-metered-20261221-'+run&&Number.isFinite(expires));demandTime();
  stage='preflight';check(await pg()&&await survivorCheck());
  const intended=await sql`select lang,email from ask_metered_qual_20261221.fixture where run_id=${run}::uuid order by lang`;
  const slots=await sql`select slot,lang,sha,body_bytes,cost from ask_metered_qual_20261221.slot where run_id=${run}::uuid order by slot`;
  check(intended.length===2&&slots.length===4&&manifest.slots.length===4);
  for(const s of manifest.slots){const a=slots.find(x=>x.slot===s.slot);check(a?.sha===s.sha256&&a?.lang===s.language&&a.body_bytes===s.bodyBytes&&a.cost===s.premiumStressReservedMicros);}
  check(manifest.slots.reduce((sum,s)=>sum+s.premiumStressReservedMicros,0)===90710);
  for(const intent of intended){
   stage='create_fixture';demandTime();
   check(['English','Spanish'].includes(intent.lang)&&intent.email==='ask-metered-'+run+'-'+(intent.lang==='English'?'en':'es')+'@example.invalid');
   const password=crypto.randomUUID()+'Qa9!';
   stage='auth_create_fixture';
   const {data,error}=await admin.auth.admin.createUser({email:intent.email,password,email_confirm:true,app_metadata:{solapath_fixture:marker}});
   const u=data.user;check(!error&&u?.id&&UUID.test(u.id)&&u.email===intent.email&&u.app_metadata?.solapath_fixture===marker);
   stage='bind_created_fixture';
   const saved=await sql`update ask_metered_qual_20261221.fixture f set account=u.id,created_at=u.created_at from auth.users u
   where f.run_id=${run}::uuid and f.lang=${intent.lang} and u.id=${u!.id}::uuid and u.email=f.email and u.raw_app_meta_data->>'solapath_fixture'=${marker} and u.created_at>clock_timestamp()-interval '3 min' and f.account is null returning f.account`;
   check(saved.length===1);
   stage='profile_fixture';
   const display='Synthetic Ask '+intent.lang;
   const pr=await admin.from('profiles').insert({id:u!.id,display_name:display,app_language:intent.lang==='English'?'en':'es',memory_enabled:true,ai_processing_consent:true,ai_processing_consent_version:'2026-11-05-v1',ai_processing_consent_at:new Date().toISOString()});check(!pr.error);
   stage='signin_fixture';
   const client=make(anon), signin=await client.auth.signInWithPassword({email:intent.email,password});
   const session=signin.data.session, token=session?.access_token;
   check(!signin.error&&signin.data.user?.id===u!.id&&typeof token==='string');
   stage='bind_session';
   const sid=tokenSession(token!,u!.id);
   const f={lang:intent.lang,email:intent.email,id:u!.id,session:sid,token:token!,client};
   fixtures.push(f);
   const sr=await sql`update ask_metered_qual_20261221.fixture set session=${sid}::uuid where run_id=${run}::uuid and account=${f.id}::uuid and session is null returning session`;check(sr.length===1);
  }
  stage='activate';check(fixtures.length===2&&fixtures[0].id!==fixtures[1].id&&await survivorCheck()&&await pg());
  const active=await sql`update ask_metered_qual_20261221.run set state='active' where run_id=${run}::uuid and state='preparing' and clock_timestamp()<expires_at and (select count(*) from ask_metered_qual_20261221.fixture where run_id=${run}::uuid and account is not null and session is not null)=2 returning run_id`;check(active.length===1);
  async function verify(f:Fixture,slot:typeof manifest.slots[number]){
   const id=await f.client.auth.getUser(f.token);
   if(id.error||id.data.user?.id!==f.id||id.data.user.email!==f.email||id.data.user.app_metadata?.solapath_fixture!==marker)return false;
   const [r]=await sql`select ask_metered_qual_20261221.fixture_ok(${run}::uuid,${slot.language},${f.id}::uuid,${f.session}::uuid) as ok`;return r?.ok===true;
  }
  // Actual service-only RPC, called with the verified real synthetic session.
  // This is a transaction-local bridge, NOT the public REST/customer route.
  // The purchase release flag is never committed true; feature/grace stay false.
  // No network call takes place inside the transaction.
  async function reserve(f:Fixture,s:typeof manifest.slots[number],mode:string){
   check(await verify(f,s));
   let observed='';
   const rollback=new Error('intentional_dry_rollback');
   try{
    await sql.begin(async tx=>{
     const [scope]=await tx`select ask_metered_qual_20261221.fixture_ok(${run}::uuid,${s.language},${f.id}::uuid,${f.session}::uuid) as ok`;
     check(scope?.ok===true);
     const locked=await tx`select enabled from billing_candidate.purchase_binding_config where singleton for update nowait`;
     check(locked.length===1&&locked[0].enabled===false);
     const [guard]=await tx`select
      not exists(select from billing_candidate.feature_enforcement_config where enabled is distinct from false)
      and not exists(select from billing_candidate.grace_config where enabled is distinct from false)
      and not exists(select from billing_candidate.customer_sandbox_window)
      and not exists(select from pg_trigger where not tgisinternal and tgrelid in ('billing_candidate.purchase_binding_config'::regclass,'billing_candidate.daily_usage'::regclass))
      and (select daily_ask from billing_candidate.usage_limits where plan='free')=5
      and (select encode(sha256(convert_to(p.prosrc,'UTF8')),'hex') from pg_proc p where p.oid='public.billing_reserve_session_ask(uuid,uuid,boolean,boolean)'::regprocedure)='8515ff1b8df3998ff9a56ea0d053037fb9a75cc26d5301819926d5eaef229883'
      and (select encode(sha256(convert_to(p.prosrc,'UTF8')),'hex') from pg_proc p where p.oid='billing_candidate.reserve_session_ask(uuid,uuid,boolean,boolean)'::regprocedure)='2e880de05b758e28c034755e7c792ec82f76c9f0b58fc88c2d251e579886c88a'
      and (select encode(sha256(convert_to(p.prosrc,'UTF8')),'hex') from pg_proc p where p.oid='billing_candidate.reserve_ask(uuid,boolean,boolean,boolean)'::regprocedure)='9a8438ef719f1ae7565c3bba6a5f3e94ab9837c7bc98b2f4a84b3d97fb05cb6d'
      and (select encode(sha256(convert_to(p.prosrc,'UTF8')),'hex') from pg_proc p where p.oid='billing_candidate.release_enabled()'::regprocedure)='f639f5a16179ca865ee190876ac15962f27a9cf14b0fc41ee84d2624f6baf4e1'
      as ok`;
     check(guard?.ok===true);
     const [slot]=await tx`select reserved_at,claimed_at from ask_metered_qual_20261221.slot where run_id=${run}::uuid and slot=${s.slot} for update`;
     check(slot&&slot.reserved_at===null&&slot.claimed_at===null);
     const [day]=await tx`select ((clock_timestamp() at time zone 'UTC')::date)::text as day`;
     const [old]=await tx`select coalesce((select used from billing_candidate.daily_usage where account_id=${f.id}::uuid and day_utc=${day.day}::date and feature='ask'),0)::int as used`;
     const expected=mode==='live'&&s.slot.endsWith('follow-up')?1:0;
     check(old?.used===expected);
     if(mode==='denial')await tx`insert into billing_candidate.daily_usage(account_id,day_utc,feature,used) values(${f.id}::uuid,${day.day}::date,'ask',5)`;
     const enabled=await tx`update billing_candidate.purchase_binding_config set enabled=true where singleton and enabled=false returning singleton`;check(enabled.length===1);
     await tx`set local role service_role`;
     const [out]=await tx`select public.billing_reserve_session_ask(${f.id}::uuid,${f.session}::uuid,false,false) as result`;
     await tx`reset role`;
     observed=out?.result;
     const disabled=await tx`update billing_candidate.purchase_binding_config set enabled=false where singleton and enabled=true returning singleton`;check(disabled.length===1);
     const [after]=await tx`select public.billing_release_enabled() is false as paused,(select used from billing_candidate.daily_usage where account_id=${f.id}::uuid and day_utc=${day.day}::date and feature='ask')::int as used`;
     check(after?.paused===true&&observed===(mode==='denial'?'limit_reached':'allowed')&&after.used===(mode==='denial'?5:expected+1));
     if(mode!=='live')throw rollback;
     const updates=await tx`update ask_metered_qual_20261221.slot set reserved_at=clock_timestamp(),reserved_day=${day.day}::date,usage_after=${after.used} where run_id=${run}::uuid and slot=${s.slot} and reserved_at is null returning slot`;check(updates.length===1);
    });
   }catch(e){if(e!==rollback)throw e;}
   check(await pg());
   return observed;
  }
  function build(f:Fixture,s:typeof manifest.slots[number],dryRun:boolean,quotaDenial=false){
   const fence=createFixtureFence({fixture:f,slot:s,service,anon,key,expires,check:verify,reserve,quotaDenial,
    claim:async(f,slot,sha,bytes)=>{const[r]=await sql`select ask_metered_qual_20261221.claim(${run}::uuid,${slot.slot},${f.id}::uuid,${f.session}::uuid,${sha},${bytes}) as ok`;return r?.ok===true;},
    recordHTTP:async(status,p,c)=>{const a=await sql`update ask_metered_qual_20261221.slot set http_status=${status},prompt_tokens=${p},completion_tokens=${c} where run_id=${run}::uuid and slot=${s.slot} and claimed_at is not null and http_status is null returning slot`;check(a.length===1);},
    send:fetch,dryRun});
   const env:Record<string,string>={OPENAI_API_KEY:key,OPENAI_MODEL:'gpt-6-luna',AI_PROVIDER:'openai',AI_RETRY_COUNT:'0',AI_MAX_OUTPUT_TOKENS:'2000',AI_TEMPERATURE:'0.3',AI_TIMEOUT_MS:'18000',SUPABASE_URL:origin,SUPABASE_ANON_KEY:anon,SUPABASE_SERVICE_ROLE_KEY:service,SOLAPATH_COMMERCIAL_CONTENT_ENFORCEMENT_ENABLED:'true',SOLAPATH_PREMIUM_ENFORCEMENT_ENABLED:'true',SOLAPATH_PRODUCTION_BILLING_ENABLED:'false'};
   const handler=createScopedHandler(k=>env[k],fence.fetch);
   const request=new Request(origin+'/functions/v1/fixture-only',{method:'POST',headers:{authorization:'Bearer '+f.token,'content-type':'application/json'},body:JSON.stringify({question:s.question,theological_depth:'balanced',response_language:s.language,conversation_history:s.history})});
   return {handler,request,fence};
  }
  // Dry-run all exact prompts with real fixture sessions before first paid call.
  for(const s of manifest.slots){
   stage='dry_'+s.slot;demandTime();const f=fixtures.find(x=>x.lang===s.language)!;check(await verify(f,s));
   const {handler,request,fence}=build(f,s,true);
   await (await handler(request)).body?.cancel();
   const r=fence.status();check(r.attempted&&r.captured===s.sha256&&!r.violation&&r.reserved&&r.reserveCalled);
  }
  for(const s of manifest.slots.filter(s=>s.slot.endsWith('initial'))){
   stage='quota_denial_'+s.slot;const f=fixtures.find(x=>x.lang===s.language)!;
   const {handler,request,fence}=build(f,s,false,true);
   const denied=await handler(request);await denied.body?.cancel();
   const status=fence.status();check(denied.status===429&&status.reserveCalled&&!status.reserved&&!status.attempted&&!status.violation);
  }
  stage='ledger_preflight';
  const [untouched]=await sql`select not exists(select from billing_candidate.daily_usage d join ask_metered_qual_20261221.fixture f on f.account=d.account_id where f.run_id=${run}::uuid) and not exists(select from ask_metered_qual_20261221.slot where run_id=${run}::uuid and reserved_at is not null) as ok`;check(untouched?.ok===true);
  const [zero]=await sql`select used_calls,reserved_micros from ask_metered_qual_20261221.run where run_id=${run}::uuid`;check(zero?.used_calls===0&&zero.reserved_micros===0);
  for(const s of manifest.slots){
   stage='live_'+s.slot;demandTime();const f=fixtures.find(x=>x.lang===s.language)!;check(await verify(f,s));
   const {handler,request,fence}=build(f,s,false);
   const res=await handler(request);const a=await res.json();const st=fence.status();
   const [usage]=await sql`select http_status,prompt_tokens,completion_tokens,usage_after from ask_metered_qual_20261221.slot where run_id=${run}::uuid and slot=${s.slot}`;
   // No model output other than allowed synthetic answer and Bible references.
   const ok=res.status===200&&a.provider==='openai'&&a.model_version==='gpt-6-luna'&&a.validation_passed===true&&typeof a.answer_summary==='string'&&a.answer_summary.trim().length>=20&&a.answer_summary.length<=3000&&a.source_confidence==='unavailable'&&a.verification_state==='SOURCES_UNAVAILABLE'&&['rag_citations','confessional_sources','historical_sources','modern_sources','scripture_sources'].every(k=>Array.isArray(a[k])&&a[k].length===0)&&st.attempted&&st.reserved&&!st.violation&&usage?.usage_after===(s.slot.endsWith('follow-up')?2:1)&&usage?.http_status===200&&usage.prompt_tokens>0&&usage.completion_tokens>0;
   const refs=Array.isArray(a.biblical_basis)?a.biblical_basis.map((x:Record<string,unknown>)=>typeof x.reference==='string'?x.reference:'').filter((x:string)=>x.length<=80).slice(0,8):[];
   results.push({slot:s.slot,status:res.status,providerHTTP:usage?.http_status??null,promptTokens:usage?.prompt_tokens??null,completionTokens:usage?.completion_tokens??null,accepted:ok,usageAfter:usage?.usage_after??null,answer:ok?a.answer_summary:null,refs:ok?refs:[],sourceUnavailable:ok});
   stage='bind_created_fixture';
   const saved=await sql`update ask_metered_qual_20261221.slot set accepted=${ok} where run_id=${run}::uuid and slot=${s.slot} and claimed_at is not null returning slot`;check(saved.length===1);
   check(ok); // no subsequent calls after any provider or response-gate failure.
  }
  stage='done';
 }catch{ /* stage is fixed, no exception detail, key, tokens, prompt or body logs */ }
 finally{
  if(opened){
   try{await sql`update ask_metered_qual_20261221.run set state='closed' where run_id=${run}::uuid and state in ('preparing','active')`;}catch{clean=false;}
   for(const f of fixtures)try{const out=await f.client.auth.signOut({scope:'local'});if(out.error)clean=false;}catch{clean=false;}
   try{
    check(await survivorCheck());
    const owned=await sql`select u.id,u.email,u.created_at,f.lang from auth.users u join ask_metered_qual_20261221.fixture f on f.email=u.email
    where f.run_id=${run}::uuid and u.raw_app_meta_data->>'solapath_fixture'=${marker} and u.created_at>clock_timestamp()-interval '35 min' and (f.account is null or f.account=u.id)`;
    check(owned.length<=2);
    for(const f of owned){
     // Exact intended email + server app marker + recent timestamp + exact ledger ID if recorded.
     await sql.begin(async tx=>{
      const [a]=await tx`select exists(select from auth.users u join ask_metered_qual_20261221.fixture f on f.email=u.email where f.run_id=${run}::uuid and u.id=${f.id}::uuid and (f.created_at is null or u.created_at=f.created_at) and u.created_at>clock_timestamp()-interval '35 min' and u.raw_app_meta_data->>'solapath_fixture'=${marker} and (f.account is null or f.account=u.id)) as ok`;check(a?.ok===true);
      // Delete only this freshly bound fixture's usage, not survivor rows.
      await tx`delete from billing_candidate.daily_usage where account_id=${f.id}::uuid`;
      await tx`select public.delete_account_data(${f.id}::uuid,'0.3.1 (Ask qualification)')`;
     });
     const out=await admin.auth.admin.deleteUser(f.id);check(!out.error);
    }
    const [remain]=await sql`select (select count(*)::int from auth.users) as ac,(select count(*)::int from public.profiles) as pc,(select count(*)::int from auth.users where raw_app_meta_data->>'solapath_fixture'=${marker}) as remaining`;
    check(remain?.ac===4&&remain.pc===4&&remain.remaining===0&&await survivorCheck()&&await pg());
   }catch{clean=false;}
  }
  await sql.end({timeout:2}).catch(()=>{clean=false;});
 }
 return reply({ok:stage==='done'&&clean,stage,clean,results},stage==='done'&&clean?200:409);
});
