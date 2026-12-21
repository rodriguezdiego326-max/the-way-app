// Dedicated qualification-only operator. Never replace a customer route.
// Platform JWT stays ON: the caller must be service_role and also present a
// one-use random run capability; the secret is SHA-256-bound in a private ledger.
import {createClient} from 'npm:@supabase/supabase-js@2.57.4';
import postgres from 'npm:postgres@3.4.7';
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const origin='https://axlfbhiedcrefyffmfvs.supabase.co';
const check=(v:unknown)=>{if(!v)throw Error('guard_refused')};
const hash=async(v:string)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(v))),b=>b.toString(16).padStart(2,'0')).join('');
const reply=(v:unknown,status=200)=>Response.json(v,{status,headers:{'Cache-Control':'no-store'}});
const iso=(v:unknown)=>new Date(String(v)).valueOf();
const claims=(token:string,id:string,aal:string)=>{
 const p=token.split('.');check(p.length===3);
 const b=p[1].replace(/-/g,'+').replace(/_/g,'/');
 const c=JSON.parse(atob(b.padEnd(Math.ceil(b.length/4)*4,'=')));
 check(c.sub===id&&c.role==='authenticated'&&c.aal===aal&&UUID.test(c.session_id)&&Number.isInteger(c.exp)&&c.exp*1000>Date.now());
 return c;
};
import {totp} from './totp.mjs';
Deno.serve(async(req:Request)=>{
 const empty=()=>reply({ok:false,stage:'closed'},403);
 const service=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')??'';
 const anon=Deno.env.get('SUPABASE_ANON_KEY')??'';
 const db=Deno.env.get('SUPABASE_DB_URL')??'';
 // Access before parsing request or creating any fixture.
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
 const run=input.run_id as string, binding=await hash(input.nonce as string);
 const sql=postgres(db,{prepare:false,max:1,connect_timeout:5,idle_timeout:3,onnotice:()=>{},connection:{statement_timeout:5000,lock_timeout:1500}});
 let stage='claim_run',opened=false,clean=true,expires=0,marker='';
 const results:string[]=[];
 const fixtures:any[]=[];
 const record=(name:string,ok:unknown)=>{stage=name;check(ok===true);results.push(name);};
 const pg=async()=>{const [r]=await sql`select
  public.billing_release_enabled() is false and
  not exists(select from billing_candidate.purchase_binding_config where enabled is distinct from false) and
  not exists(select from billing_candidate.feature_enforcement_config where enabled is distinct from false) and
  not exists(select from billing_candidate.grace_config where enabled is distinct from false) and
  not exists(select from billing_candidate.customer_sandbox_window)  as ok`;return r?.ok===true;};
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
  const rows=await sql`update family_signed_qual_20261221.run set state='preparing' where run_id=${run}::uuid and auth_binding=${binding} and state='armed' and clock_timestamp()>=opens_at and clock_timestamp()<expires_at and expires_at<=clock_timestamp()+interval '20 min' returning marker,expires_at`;
  if(rows.length!==1)return empty();opened=true;marker=rows[0].marker;expires=iso(rows[0].expires_at);
  check(marker==='family-signed-20261221-'+run&&Number.isFinite(expires));demandTime();
  stage='preflight';check(await pg()&&await survivorCheck());
  const intended=await sql`select label,email from family_signed_qual_20261221.fixture where run_id=${run}::uuid order by label`;
  check(intended.length===3);
  for(const i of intended){
   stage='fixture_create';demandTime();check(['owner','adult','reviewer'].includes(i.label)&&i.email==='family-signed-'+run+'-'+i.label+'@example.invalid');
   const password=crypto.randomUUID()+'Qa9!';
   const {data,error}=await admin.auth.admin.createUser({email:i.email,password,email_confirm:true,app_metadata:{solapath_fixture:marker}});
   const u=data.user;check(!error&&u?.id&&UUID.test(u.id)&&u.email===i.email&&u.app_metadata?.solapath_fixture===marker);
   const saved=await sql`update family_signed_qual_20261221.fixture f set account=u.id,created_at=u.created_at from auth.users u where f.run_id=${run}::uuid and f.label=${i.label} and u.id=${u!.id}::uuid and u.email=f.email and u.raw_app_meta_data->>'solapath_fixture'=${marker} and u.created_at>clock_timestamp()-interval '3 min' and f.account is null returning f.account`;check(saved.length===1);
   const pr=await admin.from('profiles').insert({id:u!.id,display_name:'Synthetic Family '+i.label,memory_enabled:false});check(!pr.error);
   stage='fixture_signin';const client=make(anon);const login=await client.auth.signInWithPassword({email:i.email,password});
   check(!login.error&&login.data.user?.id===u!.id&&login.data.session?.access_token);
   const f={label:i.label,id:u!.id,email:i.email,client,token:login.data.session!.access_token,one:claims(login.data.session!.access_token,u!.id,'aal1'),two:null as any};
   fixtures.push(f);
   const verify=async(token:string)=>{const v=await client.auth.getUser(token);return !v.error&&v.data.user?.id===f.id&&v.data.user.email===f.email&&v.data.user.app_metadata?.solapath_fixture===marker;};
   record(i.label+'_signed_aal1',await verify(f.token));
   stage='totp_enroll_'+i.label;const ef=await client.auth.mfa.enroll({factorType:'totp',friendlyName:'Synthetic qualification'});check(!ef.error&&ef.data?.type==='totp'&&ef.data.totp?.secret&&UUID.test(ef.data.id));
   stage='totp_challenge_'+i.label;const ch=await client.auth.mfa.challenge({factorId:ef.data!.id});check(!ch.error&&ch.data?.id);
   stage='totp_verify_'+i.label;const code=await totp(ef.data!.totp.secret);
   const vf=await client.auth.mfa.verify({factorId:ef.data!.id,challengeId:ch.data!.id,code});
   check(!vf.error&&vf.data?.access_token);
   f.token=vf.data!.access_token;f.two=claims(f.token,f.id,'aal2');
   record(i.label+'_signed_aal2',await verify(f.token));
   const sr=await sql`update family_signed_qual_20261221.fixture set session=${f.two.session_id}::uuid where run_id=${run}::uuid and account=${f.id}::uuid and session is null returning session`;check(sr.length===1);
  }
  stage='activate';check(fixtures.length===3&&new Set(fixtures.map(f=>f.id)).size===3&&await survivorCheck()&&await pg());
  const active=await sql`update family_signed_qual_20261221.run set state='active' where run_id=${run}::uuid and state='preparing' and clock_timestamp()<expires_at and (select count(*) from family_signed_qual_20261221.fixture where run_id=${run}::uuid and account is not null and session is not null)=3 returning run_id`;check(active.length===1);
  const f=fixtures.find(f=>f.label==='owner'),a=fixtures.find(f=>f.label==='adult'),r=fixtures.find(f=>f.label==='reviewer');
  const fam=crypto.randomUUID(),fm=crypto.randomUUID(),am=crypto.randomUUID(),fl='999999999999999999999999999983';
  const rollback=new Error('intentional_rollback');
  try{await sql.begin(async(tx:any)=>{
   demandTime();stage='transaction_guard';
   const [g]=await tx`select exists(select from family_signed_qual_20261221.run where run_id=${run}::uuid and state='active' and clock_timestamp()<expires_at)
   and not exists(select from billing_candidate.grace_config where enabled is distinct from false)
   and not exists(select from billing_candidate.customer_sandbox_window)
   and not exists(select from billing_candidate.lineages where original_transaction_id=${fl})
   and not exists(select from billing_candidate.transaction_owners where transaction_id=${fl})
   and not exists(select from pg_trigger where not tgisinternal and tgrelid in ('billing_candidate.purchase_binding_config'::regclass,'billing_candidate.feature_enforcement_config'::regclass,'billing_candidate.lineages'::regclass,'billing_candidate.transaction_owners'::regclass,'billing_candidate.observations'::regclass,'billing_candidate.daily_usage'::regclass,'billing_candidate.family_seats'::regclass,'billing_candidate.family_adult_eligibility'::regclass,'billing_candidate.adult_review_requests'::regclass,'billing_candidate.adult_review_audit'::regclass,'private.app_admins'::regclass,'public.family_profiles'::regclass))
   and not exists(select from pg_trigger where not tgisinternal and tgrelid='public.family_account_memberships'::regclass and (tgtype & 4)<>0)
   and (select jsonb_object_agg(plan,daily_ask) from billing_candidate.usage_limits)='{"free":5,"personal_plus":50,"family":50,"complimentary":50,"owner":200}'::jsonb as ok`;check(g?.ok===true);
   const p=await tx`select enabled from billing_candidate.purchase_binding_config where singleton for update nowait`;const h=await tx`select enabled from billing_candidate.feature_enforcement_config where singleton for update nowait`;check(p.length===1&&p[0].enabled===false&&h.length===1&&h[0].enabled===false);
   for(const actor of fixtures){const [z]=await tx`select public.billing_check_active_session(${actor.id}::uuid,${actor.two.session_id}::uuid) and public.billing_check_active_session(${actor.id}::uuid,${actor.one.session_id}::uuid) and (select count(*) from auth.mfa_factors where user_id=${actor.id}::uuid and status='verified' and factor_type='totp')=1 as ok`;record(actor.label+'_active_signed_sessions_verified_factor',z.ok);}
   const actor=async(w:any,level:string,action:any)=>{
    const c=level==='aal2'?w.two:w.one;
    // Exact Auth-verified claims set unchanged. No network inside transaction.
    await tx`select set_config('request.jwt.claims',${JSON.stringify(c)},true),set_config('request.jwt.claim.sub',${w.id},true)`;
    await tx`set local role authenticated`;const out=await action(tx);await tx`reset role`;return out[0]?.v;
   };
   const denied=async(w:any,l:string,action:any)=>{const c=l==='aal2'?w.two:w.one;try{await tx.savepoint(async(t:any)=>{await t`select set_config('request.jwt.claims',${JSON.stringify(c)},true),set_config('request.jwt.claim.sub',${w.id},true)`;await t`set local role authenticated`;await action(t);await t`reset role`;});return false;}catch(e:any){if(e.code==='42501')return true;throw e;}};
   const svc=async(action:any)=>{await tx`set local role service_role`;const o=await action(tx);await tx`reset role`;return o[0]?.v;};
   stage='synthetic_rollback_fixture';await tx`insert into public.family_profiles(id,profile_id,family_name,memory_enabled) values(${fam}::uuid,${f.id}::uuid,'Synthetic signed review',false)`;
   await tx`insert into public.family_account_memberships(id,family_profile_id,profile_id,role) values(${fm}::uuid,${fam}::uuid,${f.id}::uuid,'OWNER'),(${am}::uuid,${fam}::uuid,${a.id}::uuid,'ADULT')`;
   await tx`insert into private.app_admins(profile_id,role,active) values(${f.id}::uuid,'APP_OWNER',true),(${r.id}::uuid,'APP_OWNER',true)`;
   record('closed_invite_denied',await svc((t:any)=>t`select public.billing_invite_family_seat(${f.id}::uuid,${fam}::uuid,${a.id}::uuid) as v`)===null);
   await tx`update billing_candidate.purchase_binding_config set enabled=true where singleton and enabled=false`;
   await tx`update billing_candidate.feature_enforcement_config set enabled=true where singleton and enabled=false`;
   // MOCK observations only in forced rollback; not an Apple JWS or durable entitlement.
   await tx`insert into billing_candidate.lineages(original_transaction_id,account_id) values(${fl},${f.id}::uuid)`;
   await tx`insert into billing_candidate.transaction_owners(transaction_id,original_transaction_id) values(${fl},${fl})`;
   await tx`insert into billing_candidate.observations(original_transaction_id,account_id,transaction_id,observed_at,signed_at,product_id,apple_status,expires_at,eligible,environment) values(${fl},${f.id}::uuid,${fl},statement_timestamp()-interval '3 seconds',statement_timestamp()-interval '3 seconds','com.rfgforge.solapath.family.monthly',1,statement_timestamp()+interval '1 day',true,'Production')`;
   const invite=()=>svc((t:any)=>t`select public.billing_invite_family_seat(${f.id}::uuid,${fam}::uuid,${a.id}::uuid) as v`);
   const req=(w:any,m:string)=>actor(w,'aal1',(t:any)=>t`select public.request_family_adult_review(${m}::uuid) as v`);
   const review=(w:any,m:string,state:string,ind:boolean)=>actor(w,'aal2',(t:any)=>t`select public.review_family_adult_eligibility(${m}::uuid,${state},${ind}) as v`);
   const approval=(m:string)=>(t:any)=>t`select public.review_family_adult_eligibility(${m}::uuid,'approved',true) as v`;
   const allowance=()=>svc((t:any)=>t`select public.billing_session_ask_allowance(${a.id}::uuid,${a.two.session_id}::uuid,false) as v`);
   record('unreviewed_invite_denied',await invite()===null);
   record('owner_requests_review',await req(f,fm)===true);record('adult_foreign_request_denied',await req(a,fm)===false);record('adult_requests_own_review',await req(a,am)===true);
   record('nonadmin_aal2_denied',await denied(a,'aal2',approval(fm)));
   record('owner_self_approval_denied',await review(f,fm,'approved',true)===false);
   record('reviewer_aal1_denied',await denied(r,'aal1',approval(fm)));
   record('independent_check_required',await review(r,fm,'approved',false)===false);
   record('independent_owner_approved',await review(r,fm,'approved',true)===true);
   record('one_review_insufficient',await invite()===null);
   record('independent_adult_approved',await review(r,am,'approved',true)===true);
   // Separate wire SQL statement; absolutely no fixture timestamp modification.
   const [read]=await tx`select (select count(*) from billing_candidate.family_membership_authoritative where membership_id in (${fm}::uuid,${am}::uuid))=2 and (select count(*) from billing_candidate.family_adult_eligibility where membership_id in (${fm}::uuid,${am}::uuid) and verified_at<=statement_timestamp())=2 and (select count(*) from billing_candidate.adult_review_audit where account_id in(${f.id}::uuid,${a.id}::uuid) and reviewer_id=${r.id}::uuid and action='approved')=2 as v`;
   record('natural_next_statement_eligibility_and_audit',read.v);
   const inv=await invite();record('seat_invited',typeof inv==='string'&&UUID.test(inv));record('duplicate_seat_denied',await invite()===null);
   const pending=await allowance();record('pending_keeps_free',pending?.tier==='free'&&pending?.remaining===5);
   const accept=(w:any)=>svc((t:any)=>t`select public.billing_accept_family_seat(${w.id}::uuid,${inv}::uuid) as v`);
   record('foreign_accept_denied',await accept(r)===false);record('adult_accepts',await accept(a)===true);record('replay_denied',await accept(a)===false);
   const paid=await allowance();record('shared_50_allowance',paid?.plan==='free'&&paid?.tier==='personal_plus'&&paid?.remaining===50);
   const reserve=()=>svc((t:any)=>t`select public.billing_reserve_session_ask(${a.id}::uuid,${a.two.session_id}::uuid,false,true) as v`);
   record('shared_advanced_reservation',await reserve()==='allowed');record('shared_49_remaining',(await allowance())?.remaining===49);
   record('independent_reviewer_revokes',await review(r,am,'revoked',true)===true);
   const [rev]=await tx`select exists(select from billing_candidate.family_seats where invitation_id=${inv}::uuid and state='revoked') and not exists(select from billing_candidate.family_adult_eligibility where membership_id=${am}::uuid) as v`;
   record('revocation_retires_seat',rev.v);const down=await allowance();record('downgrade_keeps_usage',down?.tier==='free'&&down?.remaining===4);
   record('revoked_advanced_denied',await reserve()==='upgrade_required');record('revoked_invite_denied',await invite()===null);
   throw rollback;
  });}catch(e){if(e!==rollback)throw e;}
  const [post]=await sql`select not exists(select from private.app_admins where profile_id in(${f.id}::uuid,${r.id}::uuid)) and not exists(select from public.family_profiles where id=${fam}::uuid) and not exists(select from billing_candidate.lineages where original_transaction_id=${fl}) and not exists(select from billing_candidate.daily_usage where account_id in(${a.id}::uuid,${f.id}::uuid,${r.id}::uuid)) as v`;
  record('forced_rollback_verified',post.v&&await pg()&&await survivorCheck());stage='done';
 }catch{/* never print errors, tokens, OTP seed, user identifiers or response bodies */}
 finally{
  if(opened){
   try{await sql`update family_signed_qual_20261221.run set state='closed' where run_id=${run}::uuid and state in ('preparing','active')`;}catch{clean=false;}
   for(const f of fixtures)try{const out=await f.client.auth.signOut({scope:'local'});if(out.error)clean=false;}catch{clean=false;}
   try{
    check(await survivorCheck());
    const owned=await sql`select u.id,u.email,u.created_at from auth.users u join family_signed_qual_20261221.fixture f on f.email=u.email where f.run_id=${run}::uuid and u.raw_app_meta_data->>'solapath_fixture'=${marker} and u.created_at>clock_timestamp()-interval '25 min' and (f.account is null or f.account=u.id)`;
    check(owned.length<=3);
    for(const f of owned){
     await sql.begin(async tx=>{
      const [a]=await tx`select exists(select from auth.users u join family_signed_qual_20261221.fixture f on f.email=u.email where f.run_id=${run}::uuid and u.id=${f.id}::uuid and (f.created_at is null or u.created_at=f.created_at) and u.created_at>clock_timestamp()-interval '25 min' and u.raw_app_meta_data->>'solapath_fixture'=${marker} and (f.account is null or f.account=u.id)) as ok`;check(a?.ok===true);
      await tx`select public.delete_account_data(${f.id}::uuid,'0.3.1 (Family signed qualification)')`;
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
