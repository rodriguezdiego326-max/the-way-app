// One fixed hosted rehearsal. Clients and all credentials exist for this invocation only.
import {createClient,type Session} from 'npm:@supabase/supabase-js@2.57.4';
import type postgres from 'npm:postgres@3.4.7';
import {seedHouseholds,checkHouseholds,cleanupLedger} from './households.ts';

const base='https://axlfbhiedcrefyffmfvs.supabase.co';
const config={auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}};
const aliases=['keeper','adult','sole','leaver','owner','rollback','interrupted'];
const assert=(ok:unknown)=>{if(!ok) throw Error('fixture assertion');};
// In-memory ASCII password for a single confirmed synthetic identity.
// Use one fresh UUID so the string stays inside the provider's 72-byte limit.
function fixturePassword() {
  return crypto.randomUUID()+'Aa1!';
}
const empty=`select not exists(select from auth.users) and not exists(select from auth.sessions)
  and not exists(select from auth.identities) and not exists(select from auth.refresh_tokens where not revoked)
  and not exists(select from public.profiles) and not exists(select from private.app_admins)
  and not exists(select from public.family_profiles) and not exists(select from public.prayers)
  and not exists(select from public.account_deletion_audit) and not exists(select from billing_candidate.daily_usage)
  and not exists(select from billing_candidate.family_seats) and not exists(select from billing_candidate.family_adult_eligibility)
  and not exists(select from billing_candidate.adult_review_requests) and not exists(select from billing_candidate.lineages)
  and not exists(select from billing_candidate.transaction_owners) and not exists(select from billing_candidate.observations)
  and not exists(select from billing_candidate.notification_inbox) and not exists(select from billing_candidate.refresh_jobs)
  and not exists(select from pg_trigger t join pg_class c on c.oid=t.tgrelid where not t.tgisinternal and
    (c.relnamespace in ('public'::regnamespace,'private'::regnamespace,'billing_candidate'::regnamespace) or t.tgrelid='auth.users'::regclass))
  and public.billing_release_enabled() is false and to_regclass('cron.job') is null
  and exists(select from billing_candidate.grace_config where singleton and not enabled)
  and exists(select from billing_candidate.purchase_binding_config where singleton and not enabled)
  and exists(select from billing_candidate.feature_enforcement_config where singleton and not enabled) as clean`;

export async function exercise(sql:postgres.Sql,sha:string) {
  const admin=createClient(base,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,config);
  const key=Deno.env.get('SUPABASE_ANON_KEY')!;
  const ordinary=()=>createClient(base,key,config);
  const actors:Record<string,string>={};
  const sessions:Record<string,Session>={};
  const credential:Record<string,{email:string;password:string}>={};
  const passed:string[]=[];
  const statuses:Record<string,number>={};
  const marker='stage-'+crypto.randomUUID().slice(0,18);
  let stage='preflight', failed='', cleanup=false;
  const one=async (text:string,values:string[]=[])=>{
    const rows=await sql.unsafe(text,values);
    assert(rows.length===1);
    return rows[0];
  };
  async function login(alias:string) {
    const result=await ordinary().auth.signInWithPassword(credential[alias]);
    assert(!result.error && result.data.session?.user.id===actors[alias]);
    return result.data.session!;
  }
  async function invoke(alias:string,session:Session,code:number,step?:string) {
    const response=await fetch(base+'/functions/v1/delete-account',{
      method:'POST',headers:{apikey:key,Authorization:'Bearer '+session.access_token,'Content-Type':'application/json'},
      body:JSON.stringify({appVersion:marker}),redirect:'error',signal:AbortSignal.timeout(18000),
    });
    statuses[stage+'_'+alias]=response.status;
    assert(response.status===code);
    const body=await response.json();
    if(code===200) assert(body.ok===true && !body.error);
    if(code===500) assert(body.ok===false && body.error==='deletion_failed' && body.step===step);
    if(code===401) assert(body.ok!==true);
  }
  async function state(alias:string) {
    return await one(`select
      exists(select from auth.users where id=$1::uuid) as account,
      exists(select from auth.sessions where user_id=$1::uuid) as session,
      exists(select from auth.refresh_tokens where user_id=($1::uuid)::text and not revoked) as refresh,
      exists(select from auth.identities where user_id=$1::uuid) as identity,
      exists(select from public.profiles where id=$1::uuid) as profile,
      exists(select from public.prayers where user_id=$1::uuid) as prayer,
      exists(select from billing_candidate.daily_usage where account_id=$1::uuid) as usage,
      (select md5(row_to_json(p)::text) from public.profiles p where id=$1::uuid) as profile_hash,
      (select md5(row_to_json(p)::text) from public.prayers p where user_id=$1::uuid) as prayer_hash`,[actors[alias]]);
  }
  async function stale(alias:string,session:Session) {
    await invoke(alias,session,401);
    const get=await ordinary().auth.getUser(session.access_token);
    statuses[stage+'_'+alias+'_user']=get.error?.status??0;
    assert(!get.data.user && [401,403,404].includes(get.error?.status??0));
    const result=await ordinary().auth.refreshSession({refresh_token:session.refresh_token});
    statuses[stage+'_'+alias+'_refresh']=result.error?.status??0;
    assert(!result.data.session && [400,401,403].includes(result.error?.status??0));
  }
  const audits=async()=>Number((await one('select count(*) as n from public.account_deletion_audit where app_version=$1',[marker])).n);
  const release=async()=>{await sql.unsafe('update private.deletion_rehearsal set block_data=null,block_auth=null where revision=$1',[sha]);};
  async function finish(alias:string) {
    stage='delete_'+alias;
    const prev=await audits();
    await invoke(alias,sessions[alias],200);
    assert((await audits())===prev+1);
    stage='post_delete_'+alias;
    const after=await state(alias);
    assert(Object.values(after).every(x=>!x));
    await stale(alias,sessions[alias]);
    passed.push(alias+'_removed_and_revoked');
  }
  if(Deno.env.get('SUPABASE_URL')!==base || !key || !(await one(empty)).clean) return {ok:false,failed:stage,cleanup:false,passed,statuses};
  try{
    for(const alias of aliases){
      stage='create_'+alias;
      const email='probe-'+alias+'-'+crypto.randomUUID().slice(0,12)+'@example.invalid';
      credential[alias]={email,password:fixturePassword()};
      const result=await admin.auth.admin.createUser({...credential[alias],email_confirm:true,
        app_metadata:{solapath_fixture:'deletion-v1',solapath_run:marker}});
      if(result.error) statuses[stage]=result.error.status??0;
      assert(!result.error && result.data.user?.id && result.data.user.email===email);
      actors[alias]=result.data.user!.id;
      stage='login_'+alias;
      sessions[alias]=await login(alias);
      stage='seed_'+alias;
      const id=actors[alias];
      await sql.unsafe("insert into public.profiles(id,display_name) values ($1,'Synthetic')",[id]);
      await sql.unsafe("insert into public.prayers(user_id,title) values($1,'Fixture')",[id]);
      await sql.unsafe("insert into billing_candidate.daily_usage(account_id,day_utc,feature,used) values($1,current_date,'ask',1)",[id]);
      assert(Object.values(await state(alias)).every(Boolean));
    }
    passed.push('seven_confirmed_password_sessions');
    stage='seed_households';
    await seedHouseholds(sql,actors);
    await checkHouseholds(sql,actors,'seed');
    const keeper=JSON.stringify(await state('keeper'));
    passed.push('families_pending_seats_reviews_and_ledger');
    stage='revoke_one_session';
    const old=await login('owner');
    const revoked=await admin.auth.admin.signOut(old.access_token,'local');
    assert(!revoked.error);
    await invoke('owner',old,401);
    assert((await state('owner')).profile && (await audits())===0);
    passed.push('signed_out_session_denied_with_other_session_active');

    stage='transaction_fault';
    const before=JSON.stringify(await state('rollback'));
    await sql.unsafe('update private.deletion_rehearsal set block_data=$2 where revision=$1',[sha,actors.rollback]);
    await invoke('rollback',sessions.rollback,500,'data');
    assert(JSON.stringify(await state('rollback'))===before && (await audits())===0);
    passed.push('late_data_failure_preserved_profile_prayer_and_session');
    await release();
    await finish('rollback');

    stage='auth_fault';
    await sql.unsafe('update private.deletion_rehearsal set block_auth=$2 where revision=$1',[sha,actors.interrupted]);
    await invoke('interrupted',sessions.interrupted,500,'auth');
    const partial=await state('interrupted');
    assert(partial.account && partial.session && partial.usage && !partial.profile && !partial.prayer && (await audits())===2);
    passed.push('auth_failure_after_committed_profile_removal');
    await release();
    stage='reenter';
    const previous=sessions.interrupted;
    sessions.interrupted=await login('interrupted');
    assert(previous.access_token!==sessions.interrupted.access_token && !(await state('interrupted')).profile);
    await finish('interrupted');
    stage='previous_session';
    await stale('interrupted',previous);
    passed.push('fresh_client_retry_and_both_sessions_denied');
    for(const alias of ['leaver','owner','sole'] as const){
      await finish(alias);
      stage='household_'+alias;
      await checkHouseholds(sql,actors,alias);
      assert(JSON.stringify(await state('keeper'))===keeper);
      passed.push(alias+'_household_verified');
    }
    stage='survivor_control';
    const control=await ordinary().auth.getUser(sessions.keeper.access_token);
    assert(control.data.user?.id===actors.keeper && (await audits())===6);
    passed.push('survivor_session_valid_six_audits');
    await finish('keeper');
    await finish('adult');
    stage='final_checks';
    assert((await audits())===8);
    passed.push('eight_synthetic_audit_events_for_seven_users');
  }catch{failed=stage;}
  finally{
    // Only this invocation's server-tagged identities. Never accept external IDs.
    try{
      await release();
      const leftovers=await sql.unsafe(`select id from auth.users where raw_app_meta_data->>'solapath_run'=$1
        and raw_app_meta_data->>'solapath_fixture'='deletion-v1' and email like 'probe-%@example.invalid'`,[marker]);
      for(const row of leftovers) {
        const id=String(row.id);
        const data=await admin.rpc('delete_account_data',{p_user_id:id,p_app_version:marker});
        if(!data.error) await admin.auth.admin.deleteUser(id);
      }
      if(actors.owner) await cleanupLedger(sql,actors);
      await sql.unsafe("delete from public.account_deletion_audit where event='account_deletion' and app_version=$1",[marker]);
      cleanup=(await one(empty)).clean===true;
    }catch{cleanup=false;}
  }
  return {ok:!failed && cleanup,failed:failed||(!cleanup?'cleanup':''),passed,statuses,cleanup};
}
