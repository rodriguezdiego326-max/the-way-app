// Isolated Staging signed qualification, no provider, purchase, or real user access.
// JWT verification ON plus service-role proof and one-use private capability.
import {createClient} from 'npm:@supabase/supabase-js@2.57.4';
import postgres from 'npm:postgres@3.4.7';
const origin='https://axlfbhiedcrefyffmfvs.supabase.co';
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const wantHash='aadacf07d79d05f3015365bed4c8d09d6c86bde6fdea1beed5fb7b3ea4d0d258';
const walksHash='1abbaf128884d59ff03edd89ee0a1f01c7fa0f6233effaf27d6456559cb8a736';
const must=(v:unknown)=>{if(!v)throw Error('qualification_refused')};
const sha=async(s:string)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))),x=>x.toString(16).padStart(2,'0')).join('');
const response=(data:unknown,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store'}});
const passage:Record<string,string|null>={a:'Romans 8:28',b:'John 3:16',c:null};
const day='2026-12-21';
function claims(t:string){const p=t.split('.');must(p.length===3);const s=p[1].replace(/-/g,'+').replace(/_/g,'/');return JSON.parse(atob(s.padEnd(Math.ceil(s.length/4)*4,'=')));}
Deno.serve(async(req:Request)=>{
 const closed=()=>response({ok:false,stage:'closed'},403);
 const service=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')??'', anon=Deno.env.get('SUPABASE_ANON_KEY')??'', db=Deno.env.get('SUPABASE_DB_URL')??'';
 if(Deno.env.get('SUPABASE_URL')!==origin||req.method!=='POST'||new URL(req.url).search||!service||!anon||!db)return closed();
 const supplied=req.headers.get('authorization')??'';
 if(await sha(supplied)!==await sha('Bearer '+service)){
  try{
   if(!supplied.startsWith('Bearer ')||claims(supplied.slice(7)).role!=='service_role')return closed();
   const proof=await fetch(origin+'/rest/v1/rpc/billing_check_active_session',{method:'POST',headers:{apikey:anon,Authorization:supplied,'Content-Type':'application/json'},body:JSON.stringify({p_account:'00000000-0000-0000-0000-000000000000',p_session:'00000000-0000-0000-0000-000000000000'}),redirect:'error',signal:AbortSignal.timeout(5000)});
   if(!proof.ok||await proof.json()!==false)return closed();
  }catch{return closed();}
 }
 let input:any;
 try{const raw=await req.text();if(raw.length>512)return closed();input=JSON.parse(raw);if(!input||Object.keys(input).length!==2||typeof input.run_id!=='string'||!UUID.test(input.run_id)||typeof input.nonce!=='string'||!(/^[a-f0-9]{64}$/.test(input.nonce)))return closed();}catch{return closed();}
 const run=input.run_id as string,binding=await sha(input.nonce);
 const sql=postgres(db,{prepare:false,max:1,connect_timeout:5,idle_timeout:3,onnotice:()=>{},connection:{statement_timeout:5000,lock_timeout:1500}});
 const make=(k:string)=>createClient(origin,k,{global:{fetch:(url,init)=>{const u=new URL(url instanceof Request?url.url:String(url));must(u.origin===origin&&u.pathname.startsWith('/auth/v1/'));return fetch(url,{...init,redirect:'error',signal:AbortSignal.timeout(6000)});}},auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
 const admin=make(service);
 type Fixture={slot:string,email:string,id:string,session:string,token:string,client:ReturnType<typeof createClient>,signedOut:boolean};
 const fixtures:Fixture[]=[];
 const results:{case:string,passed:boolean,http?:number}[]=[];
 let stage='claim',opened=false,clean=true,marker='',expires=0,fa='',fc='',ia='',ic='';
 const demand=()=>must(Date.now()<expires);
 const safety=async()=>{const [r]=await sql`select public.billing_release_enabled() is false and not exists(select from billing_candidate.customer_sandbox_window)
 and not exists(select from billing_candidate.purchase_binding_config where enabled is distinct from false)
 and not exists(select from billing_candidate.feature_enforcement_config where enabled is distinct from false)
 and not exists(select from billing_candidate.grace_config where enabled is distinct from false)
 and exists(select from pg_index where indexrelid=to_regclass('public.idx_walks_user_date_unique') and indisunique and indisvalid and indisready) as ok`;return r?.ok===true};
 const survivors=async()=>{const [r]=await sql`select
 (select count(*)::int from auth.users where raw_app_meta_data->>'solapath_fixture' is distinct from ${marker}) ac,
 (select count(*)::int from public.profiles p where not exists(select from auth.users u where u.id=p.id and u.raw_app_meta_data->>'solapath_fixture'=${marker})) pc,
 (select encode(sha256(convert_to(string_agg(id::text,',' order by id::text),'UTF8')),'hex') from auth.users where raw_app_meta_data->>'solapath_fixture' is distinct from ${marker}) ah,
 (select encode(sha256(convert_to(string_agg(p.id::text,',' order by p.id::text),'UTF8')),'hex') from public.profiles p where not exists(select from auth.users u where u.id=p.id and u.raw_app_meta_data->>'solapath_fixture'=${marker})) ph,
 (select count(*)::int from public.walks w where not exists(select from auth.users u where u.id=w.user_id and u.raw_app_meta_data->>'solapath_fixture'=${marker})) wc,
 (select encode(sha256(convert_to(string_agg(to_jsonb(w)::text,',' order by w.id::text),'UTF8')),'hex') from public.walks w where not exists(select from auth.users u where u.id=w.user_id and u.raw_app_meta_data->>'solapath_fixture'=${marker})) wh`;
 return r?.ac===4&&r.pc===4&&r.ah===wantHash&&r.ph===wantHash&&r.wc===3&&r.wh===walksHash;};
 const record=(label:string,ok:boolean,http?:number)=>{results.push({case:label,passed:ok,...(http===undefined?{}:{http})});must(ok)};
 const get=(slot:string)=>{const f=fixtures.find(f=>f.slot===slot);must(f);return f!};
 // The raw signed API probes use only fixed URLs, exact synthetic UUIDs, and bodies.
 // No arbitrary endpoint/SQL/body/user inputs. No invocation of the AI or Apple route.
 const api=async(f:Fixture,table:'walks'|'family_invitations',params:Record<string,string>,method='GET',body?:unknown)=>{
  demand();must(fixtures.includes(f));
  const u=new URL(origin+'/rest/v1/'+table);for(const [k,v] of Object.entries(params))u.searchParams.set(k,v);
  const resp=await fetch(u,{method,headers:{apikey:anon,authorization:'Bearer '+f.token,'content-type':'application/json',accept:'application/json',...(method==='POST'?{prefer:'return=representation'}:{})},...(body===undefined?{}:{body:JSON.stringify(body)}),redirect:'error',signal:AbortSignal.timeout(5000)});
  const data=await resp.json().catch(()=>null);return{status:resp.status,ok:resp.ok,data};
 };
 const readWalk=(f:Fixture,owner=f.id,date=day)=>{must(fixtures.some(x=>x.id===owner));return api(f,'walks',{select:'*',user_id:'eq.'+owner,walk_date:'eq.'+date})};
 const makeWalk=(f:Fixture,patch:Record<string,unknown>={})=>({user_id:f.id,walk_date:day,passage_reference:passage[f.slot]??'Romans 8:28',reading_objective:'Synthetic daily reading',observation_prompt:'Synthetic observation',estimated_minutes:7,status:'pending',...patch});
 const postWalk=(f:Fixture,patch:Record<string,unknown>={})=>api(f,'walks',{select:'*'},'POST',makeWalk(f,patch));
 const readInv=(f:Fixture,family:string)=>{must(family===fa||family===fc);return api(f,'family_invitations',{select:'id,invite_code,expires_at,created_at',family_profile_id:'eq.'+family,accepted_at:'is.null',revoked_at:'is.null',order:'created_at.desc'})};
 const rows=(r:any,n:number)=>r.ok&&Array.isArray(r.data)&&r.data.length===n;
 const denial=(r:any)=>r.status===401||r.status===403||(r.ok&&Array.isArray(r.data)&&r.data.length===0);
 const refusedWrite=(r:any)=>!r.ok&&(r.status===401||r.status===403)&&r.data?.code==='42501';
 const ownWalk=(r:any,f:Fixture,id?:string)=>rows(r,1)&&UUID.test(r.data[0].id)&&(!id||r.data[0].id===id)&&r.data[0].user_id===f.id&&r.data[0].walk_date===day&&r.data[0].passage_reference===passage[f.slot];
 try{
  const claimed=await sql`update daily_family_signed_qa_20261221.run set state='preparing'
 where run_id=${run}::uuid and binding=${binding} and state='armed' and clock_timestamp()>=opens_at and clock_timestamp()<expires_at and expires_at<=clock_timestamp()+interval '15 min' and day=${day}::date returning marker,expires_at`;
  if(claimed.length!==1)return closed();
  opened=true;marker=claimed[0].marker;expires=new Date(claimed[0].expires_at).valueOf();
  must(marker==='daily-family-signed-'+run&&Number.isFinite(expires));demand();
  stage='preflight';must(await safety()&&await survivors());
  const intended=await sql`select slot,email,passage from daily_family_signed_qa_20261221.fixture where run_id=${run}::uuid order by slot`;
  must(intended.length===3&&intended.every((x,i)=>x.slot===['a','b','c'][i]&&x.email==='daily-family-'+run+'-'+x.slot+'@example.invalid'&&x.passage===passage[x.slot]));
  for(const intent of intended){
   stage='provision_'+intent.slot;demand();
   const password=crypto.randomUUID()+'Qa9!';
   const {data,error}=await admin.auth.admin.createUser({email:intent.email,password,email_confirm:true,app_metadata:{solapath_fixture:marker}});
   const u=data.user;must(!error&&u?.id&&UUID.test(u.id)&&u.email===intent.email&&u.app_metadata?.solapath_fixture===marker);
   const bound=await sql`update daily_family_signed_qa_20261221.fixture f set account=u.id,created_at=u.created_at from auth.users u where f.run_id=${run}::uuid and f.slot=${intent.slot} and u.id=${u!.id}::uuid and u.email=f.email and u.raw_app_meta_data->>'solapath_fixture'=${marker} and u.created_at>clock_timestamp()-interval '3 min' and f.account is null returning f.account`;must(bound.length===1);
   await sql`insert into public.profiles(id,display_name,app_language,memory_enabled) values(${u!.id}::uuid,${'Synthetic daily fixture '+intent.slot},${intent.slot==='b'?'es':'en'},false)`;
   stage='sign_in_'+intent.slot;
   const client=make(anon),sign=await client.auth.signInWithPassword({email:intent.email,password});
   const token=sign.data.session?.access_token;must(!sign.error&&sign.data.user?.id===u!.id&&typeof token==='string');
   const verified=await client.auth.getUser(token!);must(!verified.error&&verified.data.user?.id===u!.id&&verified.data.user.email===intent.email&&verified.data.user.app_metadata?.solapath_fixture===marker);
   const c=claims(token!);must(c.sub===u!.id&&c.role==='authenticated'&&UUID.test(c.session_id)&&Number.isInteger(c.exp)&&c.exp*1000>Date.now());
   const saved=await sql`update daily_family_signed_qa_20261221.fixture set session=${c.session_id}::uuid where run_id=${run}::uuid and account=${u!.id}::uuid and session is null and billing_candidate.check_active_session(${u!.id}::uuid,${c.session_id}::uuid) returning session`;must(saved.length===1);
   fixtures.push({slot:intent.slot,email:intent.email,id:u!.id,session:c.session_id,token:token!,client,signedOut:false});record('verified_signed_'+intent.slot,true);
  }
  stage='seed_households';must(await safety()&&await survivors());
  const a=get('a'),b=get('b'),c=get('c');
  fa=crypto.randomUUID();fc=crypto.randomUUID();ia=crypto.randomUUID();ic=crypto.randomUUID();
  const codeA=crypto.randomUUID().replaceAll('-',''),codeC=crypto.randomUUID().replaceAll('-','');
  await sql.begin(async tx=>{
   const x=await tx`update daily_family_signed_qa_20261221.run set family_a=${fa}::uuid,family_c=${fc}::uuid where run_id=${run}::uuid and state='preparing' and clock_timestamp()<expires_at returning run_id`;must(x.length===1);
   await tx`insert into public.family_profiles(id,profile_id,family_name,memory_enabled) values(${fa}::uuid,${a.id}::uuid,${marker+'-a'},false),(${fc}::uuid,${c.id}::uuid,${marker+'-c'},false)`;
   await tx`insert into public.family_account_memberships(family_profile_id,profile_id,role) values(${fa}::uuid,${a.id}::uuid,'OWNER'),(${fa}::uuid,${b.id}::uuid,'ADULT'),(${fc}::uuid,${c.id}::uuid,'OWNER')`;
   await tx`insert into public.family_invitations(id,family_profile_id,created_by_profile_id,invite_code,expires_at) values(${ia}::uuid,${fa}::uuid,${a.id}::uuid,${codeA},clock_timestamp()+interval '15 min'),(${ic}::uuid,${fc}::uuid,${c.id}::uuid,${codeC},clock_timestamp()+interval '15 min')`;
   const active=await tx`update daily_family_signed_qa_20261221.run set state='active' where run_id=${run}::uuid and state='preparing' and clock_timestamp()<expires_at and (select count(*) from daily_family_signed_qa_20261221.fixture where run_id=${run}::uuid and account is not null and session is not null)=3 returning run_id`;must(active.length===1);
  });
  stage='daily_acceptance';
  for(const f of [a,b]){
   let r=await readWalk(f);record('empty_'+f.slot,rows(r,0),r.status);
   r=await postWalk(f);record('create_'+f.slot,ownWalk(r,f),r.status);const id=r.data[0].id;
   r=await readWalk(f);record('reload_'+f.slot,ownWalk(r,f,id),r.status);
   r=await postWalk(f);record('duplicate_conflict_'+f.slot,r.status===409&&r.data?.code==='23505',r.status);
   r=await readWalk(f);record('same_winner_'+f.slot,ownWalk(r,f,id),r.status);
  }
  stage='daily_denials';
  for(const [f,owner] of [[a,b],[b,a],[c,a]] as const){const r=await readWalk(f,owner.id);record('foreign_read_'+f.slot+'_'+owner.slot,denial(r),r.status)}
  let r=await readWalk(a,a.id,'2026-12-22');record('wrong_date_read',denial(r),r.status);
  r=await postWalk(a,{user_id:b.id});record('foreign_write',refusedWrite(r),r.status);
  r=await postWalk(a,{walk_date:'2026-12-22'});record('wrong_date_write',refusedWrite(r),r.status);
  r=await postWalk(a,{passage_reference:'John 3:16'});record('wrong_passage_write',refusedWrite(r),r.status);
  r=await postWalk(a,{status:'complete'});record('wrong_status_write',refusedWrite(r),r.status);
  r=await postWalk(c);record('unbound_write',refusedWrite(r),r.status);
  stage='invitation_acceptance';
  for(const [f,fid,expected] of [[a,fa,ia],[a,fc,null],[b,fa,null],[b,fc,null],[c,fa,null],[c,fc,ic]] as const){
   r=await readInv(f,fid);let ok=expected?rows(r,1)&&r.data[0].id===expected&&r.data[0].invite_code===(expected===ia?codeA:codeC):denial(r);
   record('invite_'+f.slot+'_'+(fid===fa?'a':'c'),ok,r.status);
  }
  stage='revoked_session';
  const logout=await a.client.auth.signOut({scope:'local'});must(!logout.error);a.signedOut=true;
  const [active]=await sql`select billing_candidate.check_active_session(${a.id}::uuid,${a.session}::uuid) as ok`;record('server_session_revoked',active?.ok===false);
  r=await readWalk(a);record('revoked_walk_denied',denial(r),r.status);
  r=await readInv(a,fa);record('revoked_invite_denied',denial(r),r.status);
  stage='scope_closed';
  const close=await sql`update daily_family_signed_qa_20261221.run set state='closed' where run_id=${run}::uuid and state='active' returning run_id`;must(close.length===1);
  r=await readWalk(b);record('closed_scope_read_denied',denial(r),r.status);
  r=await postWalk(b);record('closed_scope_write_denied',refusedWrite(r),r.status);
  stage='done';
 }catch{/* fixed stage and numeric results only */}
 finally{
  if(opened){
   try{await sql`update daily_family_signed_qa_20261221.run set state='closed' where run_id=${run}::uuid and state in ('preparing','active')`;}catch{clean=false}
   for(const f of fixtures)if(!f.signedOut)try{const x=await f.client.auth.signOut({scope:'local'});if(x.error)clean=false;}catch{clean=false}
   try{
    must(await safety()&&await survivors());
    // Delete only the two exact synthetic household rows (FK cascades invitation / membership).
    await sql.begin(async tx=>{
     const [r]=await tx`select family_a,family_c from daily_family_signed_qa_20261221.run where run_id=${run}::uuid and state='closed'`;must(!!r);
     for(const [slot,key] of [['a','family_a'],['c','family_c']]){
      if(!r[key])continue;
      const removed=await tx`delete from public.family_profiles fp using daily_family_signed_qa_20261221.fixture f,auth.users u
       where fp.id=${r[key]}::uuid and f.run_id=${run}::uuid and f.slot=${slot} and fp.profile_id=f.account and u.id=f.account and u.email=f.email and u.raw_app_meta_data->>'solapath_fixture'=${marker} and fp.family_name=${marker+'-'+slot} returning fp.id`;
      must(removed.length<=1);
     }
    });
    const owned=await sql`select u.id,u.email,u.created_at,f.slot from auth.users u join daily_family_signed_qa_20261221.fixture f on f.email=u.email where f.run_id=${run}::uuid and u.raw_app_meta_data->>'solapath_fixture'=${marker} and u.created_at>clock_timestamp()-interval '20 min' and (f.account is null or f.account=u.id)`;must(owned.length<=3);
    for(const f of owned){
     await sql.begin(async tx=>{
      const [v]=await tx`select exists(select from auth.users u join daily_family_signed_qa_20261221.fixture f on f.email=u.email where f.run_id=${run}::uuid and u.id=${f.id}::uuid and (f.created_at is null or f.created_at=u.created_at) and (f.account is null or f.account=u.id) and u.raw_app_meta_data->>'solapath_fixture'=${marker} and u.created_at>clock_timestamp()-interval '20 min') as ok,exists(select from public.profiles where id=${f.id}::uuid) as profile`;must(v?.ok===true);
      if(v.profile)await tx`select public.delete_account_data(${f.id}::uuid,'0.3.1 (signed daily-family qualification)')`;
     });
     const del=await admin.auth.admin.deleteUser(f.id);must(!del.error);
    }
    const [remain]=await sql`select (select count(*)::int from auth.users) ac,(select count(*)::int from public.profiles) pc,(select count(*)::int from public.walks) wc,(select count(*)::int from auth.users where raw_app_meta_data->>'solapath_fixture'=${marker}) remaining,(select count(*)::int from public.family_profiles where family_name in (${marker+'-a'},${marker+'-c'})) families`;must(remain?.ac===4&&remain.pc===4&&remain.wc===3&&remain.remaining===0&&remain.families===0&&await survivors()&&await safety());
   }catch{clean=false;}
  }
  await sql.end({timeout:2}).catch(()=>{clean=false});
 }
 return response({ok:stage==='done'&&clean,stage,clean,results},stage==='done'&&clean?200:409);
});
