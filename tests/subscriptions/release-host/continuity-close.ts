// Fixed Staging fixtures only. No independently exposed customer endpoint.
// The signed-in request goes through the candidate handler with a guarded
// adapter. The missing tables and audit are transaction-local models.
import postgres from 'npm:postgres@3.4.7';
import {handle} from './close-handler.ts';
import {block} from './closure-block.ts';
import type { ClosureArgs, FixturePerson } from './continuity-exercise.ts';
type RpcArgs={p_user_id?:string;p_app_version?:string;[key:string]:unknown};
type AuditFailure={code?:string;constraint_name?:string};
const expect=(ok:unknown)=>{if(!ok)throw Error('closure check')};
export async function closeFixture({a,b,previousToken,second,secondId,admin,marker,read,dispose,checks,progress}:ClosureArgs){
 expect(Deno.env.get('SUPABASE_URL')==='https://axlfbhiedcrefyffmfvs.supabase.co');
 const email='probe-continuity-en-'+marker+'@example.invalid';
 const owned=async()=>{
  const {data,error}=await admin.auth.admin.getUserById(a.id);
  expect(!error&&data.user?.id===a.id&&data.user.email===email&&data.user.app_metadata.solapath_fixture==='continuity-v1'
   &&data.user.app_metadata.solapath_run===marker&&a.id!==b.id);
 };
 await owned();
 const sql=postgres(Deno.env.get('SUPABASE_DB_URL')!,{prepare:false,max:1,connect_timeout:8,idle_timeout:4,onnotice:()=>{}});
 const token=(await second.auth.getSession()).data.session.access_token;
 let mode='deny',attempts=0,removed=false;
 let auditFailed=false;
 const scope={
  auth:{
   getUser:async(value:string)=>{
    const {data,error}=await admin.auth.getUser(value);
    const u=data?.user;
    if(error||!u||u.id!==a.id||u.email!==email||u.app_metadata.solapath_run!==marker||
      u.app_metadata.solapath_fixture!=='continuity-v1')return {data:{user:null},error:true};
    // Map the run-marked continuity fixture to the handler's test marker
    // in memory only. Never update Auth metadata or weaken the session guard.
    return {data:{user:{...u,app_metadata:{...u.app_metadata,solapath_fixture:'deletion-v1'}}},error:null};
   },
   admin:{deleteUser:async(id:string)=>{
    expect(id===a.id&&attempts>0);
    if(mode==='auth')return {error:{status:503}};
    expect(mode==='finish'&&attempts===3);
    await owned();await dispose(a.id);removed=true;
    return {error:null};
   }}
  },
  rpc:async(name:string,args:RpcArgs)=>{
   if(name==='billing_check_active_session')return admin.rpc(name,args);
   expect(mode!=='deny'&&name==='delete_account_data'&&args.p_user_id===a.id&&args.p_app_version==='unknown');
   attempts++;
   await owned();
   try{
    await sql.begin(async tx=>{
     await tx.unsafe("set local lock_timeout='500ms'");
     await tx.unsafe("set local statement_timeout='6s'");
     const [guard]=await tx`select billing_candidate.release_enabled() is false
       and not exists(select from billing_candidate.customer_sandbox_window)
       and billing_candidate.check_active_session(${a.id},${secondId})
       and not exists(select from public.family_account_memberships where profile_id=${a.id})
       and not exists(select from public.family_profiles where profile_id=${a.id})
       and exists(select from auth.users where id=${a.id} and email=${email}
         and raw_app_meta_data->>'solapath_run'=${marker} and raw_app_meta_data->>'solapath_fixture'='continuity-v1'
         and created_at>now()-interval '5 minutes') as ok`;
     expect(guard?.ok===true);
     await tx`select set_config('solapath.fixture_id',${a.id},true)`;
     await tx`select set_config('solapath.fixture_peer',${b.id},true),
       set_config('solapath.fail_audit',${mode==='data'?'yes':'no'},true)`;
     await tx.unsafe(block);
     const [state]=await tx`select not exists(select from public.profiles where id=${a.id})
      and not exists(select from public.ask_messages where user_id=${a.id})
      and not exists(select from public.ask_conversations where user_id=${a.id})
      and not exists(select from public.memories where user_id=${a.id})
      and exists(select from public.memories where user_id=${b.id})
      and exists(select from public.ask_messages where user_id=${b.id}) as ok`;
     expect(state.ok===true);
     expect(mode!=='data');
    });
   }catch(e:unknown){
    if(mode!=='data'||(e as AuditFailure).code!=='23514'||(e as AuditFailure).constraint_name!=='continuity_audit_check')throw e;
    auditFailed=true;
    return {error:{code:'fixture_interruption'}};
   }
   return {error:null};
  }
 };
 const invoke=async(value:string,status:number,step?:string)=>{
  const response=await handle(new Request('https://fixture.invalid/',{method:'POST',
   headers:{authorization:'Bearer '+value,'content-type':'application/json'},
   body:JSON.stringify({userId:b.id,p_user_id:b.id,appVersion:'fixture-private-text'})}),scope);
  const body=await response.json();
  expect(response.status===status&&body.ok===(status===200)&&body.step===step);
 };
 const preserved=async(person:FixturePerson)=>{
  const v=await read(person.c,person.id);
  expect(v.ask_messages.length===1&&v.ask_messages[0].body==='history-'+person.name&&
   v.memories.length===1&&v.memories[0].content==='memory-'+person.name);
 };
 try{
  progress('closure_ended');
  await invoke(previousToken!,401);
  expect(!attempts&&!removed);
  checks.push('ended_login_cannot_start_closure');
  progress('closure_rollback');
  mode='data';await invoke(token,500,'data');
  expect(auditFailed);
  checks.push('temporary_audit_refusal_rolled_back_deletion');
  await preserved({c:second,id:a.id,name:a.name});await preserved(b);
  checks.push('failed_cleanup_restored_both_private_downloads');
  progress('closure_retry');
  mode='auth';await invoke(token,500,'auth');
  await owned();await preserved(b);
  const [state]=await sql`select not exists(select from public.profiles where id=${a.id})
    and not exists(select from public.ask_messages where user_id=${a.id})
    and not exists(select from public.memories where user_id=${a.id})
    and billing_candidate.check_active_session(${a.id},${secondId}) as ok`;
  expect(state.ok===true&&!removed);
  checks.push('committed_data_cleanup_before_interrupted_auth');
  progress('closure_finish');
  mode='finish';await invoke(token,200);
  expect(removed&&attempts===3);
  checks.push('pinned_body_45_installed_14_temporary_peer_rows_and_audit');
  await invoke(token,401);await preserved(b);
  checks.push('retry_closed_only_original_login_and_preserved_peer_data');
 }finally{await sql.end({timeout:2}).catch(()=>{})}
}
