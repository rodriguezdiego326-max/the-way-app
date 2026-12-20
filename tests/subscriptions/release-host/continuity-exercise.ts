// Fixed synthetic rehearsal. No caller-provided account, query, content or destination.
// The runtime builds the admin client only after authenticating the job.
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2.57.4';
type Conn=SupabaseClient;
export type FixtureClient=Conn;
export type FixturePerson={c:Conn;id:string;name:string};
export type FixtureExport={
 profile:{display_name:string}[];
 ask_messages:{body:string}[];
 ask_conversations:{id:string;archived_at:string|null}[];
 memories:{content:string}[];
 export_manifest:{schema_version:number};
};
export type FixtureRead=(client:Conn,id:string)=>Promise<FixtureExport>;
export type FixtureProgress=(value:string)=>void;
export type FixturePair={a:FixturePerson;b:FixturePerson;second:Conn;checks:string[];progress:FixtureProgress};
export type PopulatedArgs=FixturePair&{marker:string;familyId:string;ownerId:string;adultId:string;change:(enabled:boolean)=>Promise<void>;read:FixtureRead};
export type ClosureArgs=FixturePair&{previousToken:string|undefined;secondId:string;admin:Conn;marker:string;read:FixtureRead;dispose:(id:string)=>Promise<void>};
const expect=(ok:unknown)=>{if(!ok)throw Error('unexpected result')};
const data=<T>(result:{error:unknown;data:T})=>{if(result.error)throw Error('operation');return result.data};
export async function exercise(admin:Conn,ordinary:()=>Conn,app:(client:Conn)=>{exportUserData:(id:string,signal:AbortSignal)=>Promise<FixtureExport>},hosted=false,inspectMemory?: (c:Conn,id:string,on:boolean,q:string)=>Promise<void>, populated?: (args:PopulatedArgs)=>Promise<void>,closure?: (args:ClosureArgs)=>Promise<void>){
 const owned=new Map<string,string>();
 let cleanupFamily:(()=>Promise<void>)|null=null;
 const checks:string[]=[];
 const marker=crypto.randomUUID();
 let stage='initial',failed='',clean=true;
 const requireClosed=async()=>expect(data(await admin.rpc('billing_release_enabled'))===false);
 async function dispose(id:string){
  const email=owned.get(id);
  if(!email)throw Error('not owned');
  const account=data(await admin.auth.admin.getUserById(id)).user;
  expect(account.id===id&&account.email===email&&account.app_metadata.solapath_run===marker
   &&account.app_metadata.solapath_fixture==='continuity-v1'&&email.endsWith('@example.invalid'));
  data(await admin.auth.admin.deleteUser(id));
  owned.delete(id);
 }
 async function create(lang:string){
  stage='create_'+lang;
  const email='probe-continuity-'+lang+'-'+marker+'@example.invalid';
  const credentials={email,password:crypto.randomUUID()+'Xa3!'};
  const {user}=data(await admin.auth.admin.createUser({...credentials,email_confirm:true,
   app_metadata:{solapath_fixture:'continuity-v1',solapath_run:marker}}));
  expect(user?.id&&user?.email===email);
  owned.set(user.id,email);
  const name='Demo '+lang+' '+marker.slice(0,6);
  stage='profile_'+lang;
  data(await admin.from('profiles').insert({id:user.id,display_name:name,app_language:lang,memory_enabled:false}));
  async function login(){
   const c=ordinary();
   const {session}=data(await c.auth.signInWithPassword(credentials));
   expect(session.user.id===user.id);
   return c;
  }
  stage='login_'+lang;
  const c=await login();
  return {c,id:user.id,name,login};
 }
 const profile=async(c:Conn,id:string)=>data(await c.from('profiles')
  .select('app_language,memory_enabled,ai_processing_consent').eq('id',id).single());
 const read=async(c:Conn,id:string)=>app(c).exportUserData(id,AbortSignal.timeout(18000));
 async function rejectExport(c:Conn,id:string){
  let denied=false;
  try{await read(c,id)}catch(e){denied=e instanceof Error&&e.message==='data_export_unavailable'}
  expect(denied);
 }
 try{
  await requireClosed();
  const a=await create('en'),b=await create('es');
  stage='second_login';
  const second=await a.login();
  checks.push('two_accounts_three_sessions');
  stage='isolation';
  for(const [self,peer] of [[a,b],[b,a]]){
   expect(data(await self.c.from('profiles').select('id').eq('id',peer.id)).length===0);
   await rejectExport(self.c,peer.id);
  }
  checks.push('both_wrong_owner_exports_denied');
  stage='consent';
  const change=async(enable:boolean)=>{
   const row=data(await a.c.from('profiles').update({memory_enabled:enable,ai_processing_consent:enable,
    ai_processing_consent_at:enable?new Date().toISOString():null,
    ai_processing_consent_version:enable?'2026-11-05-v1':null}).eq('id',a.id).select('id').single());
   expect(row.id===a.id);
   const current=await profile(second,a.id);
   expect(current.app_language==='en'&&current.memory_enabled===enable&&current.ai_processing_consent===enable);
   const peer=await profile(b.c,b.id);
   expect(peer.app_language==='es'&&peer.memory_enabled===false);
  };
  await change(true);
  if(inspectMemory){
   stage='memory_allowed';
   await inspectMemory(second,a.id,true,'Patience');
   await inspectMemory(second,a.id,true,'Paciencia');
   stage='memory_peer';
   await inspectMemory(b.c,b.id,false,'Paciencia');
   checks.push('seven_private_readers_both_languages_only_when_allowed');
   stage='memory_withdraw_consent';
   data(await a.c.from('profiles').update({ai_processing_consent:false,
    ai_processing_consent_at:null,ai_processing_consent_version:null}).eq('id',a.id).select('id').single());
   expect((await profile(second,a.id)).memory_enabled===true);
   await inspectMemory(second,a.id,false,'Patience');
   stage='memory_opt_out';
   await change(true);
   data(await a.c.from('profiles').update({memory_enabled:false}).eq('id',a.id).select('id').single());
   expect((await profile(second,a.id)).ai_processing_consent===true);
   await inspectMemory(second,a.id,false,'Paciencia');
   checks.push('consent_withdrawal_and_memory_opt_out_each_stop_reads');
  }
  await change(false);
  checks.push('consent_and_memory_shared_across_logins_only');
  stage='family';
  for(const c of [a.c,b.c]){
   expect(data(await c.rpc('get_my_family_adult_review'))===null);
   const pending=await c.rpc('list_pending_family_adult_reviews');
   expect(pending.error&&pending.data===null);
  }
  checks.push('no_shared_eligibility_or_reviewer_access');
  stage='temporary_household';
  const label='QA '+marker.slice(0,8);
  const one=<T>(r:T|T[])=>Array.isArray(r)?r[0]:r;
  cleanupFamily=async()=>{
   const removed=data(await admin.from('family_profiles').delete()
     .eq('profile_id',a.id).eq('family_name',label).select('id'));
   expect(removed.length<=1);
   cleanupFamily=null;
  };
  const createHousehold=async(c:Conn)=>one(data(await c.rpc('create_family_profile',{p_family_name:label})));
  const household=await createHousehold(a.c);
  const familyId=household.id;
  expect(familyId&&household.profile_id===a.id&&household.family_name===label);
  expect((await createHousehold(second)).id===familyId);
  const issue=async()=>one(data(await a.c.rpc('create_family_invitation',
    {p_family_profile_id:familyId,p_expires_in_hours:24})));
  const preview=async(code:string)=>data(await b.c.rpc('preview_family_invitation',{p_code:code}));
  const accept=(code:string)=>b.c.rpc('accept_family_invitation',{p_code:code});
  const revoke=(c:Conn,id:string)=>c.rpc('revoke_family_invitation',{p_invitation_id:id});
  stage='revoke_invite';
  const cancelled=await issue();
  expect((await preview(cancelled.invite_code)).status==='valid');
  expect((await revoke(b.c,cancelled.id)).error);
  data(await revoke(second,cancelled.id));
  expect((await preview(cancelled.invite_code)).status==='revoked');
  expect((await accept(cancelled.invite_code)).error);
  expect(data(await b.c.rpc('get_my_family_adult_review'))===null);
  checks.push('owner_revocation_prevents_join');
  stage='accept_invite';
  const invite=await issue();
  const pending=await preview(invite.invite_code);
  expect(invite.id!==cancelled.id&&pending.status==='valid'&&pending.family_name===label&&pending.adult_count===1);
  expect(data(await accept(invite.invite_code)).status==='joined');
  expect((await preview(invite.invite_code)).status==='used');
  expect((await accept(invite.invite_code)).error);
  expect((await revoke(a.c,invite.id)).error);
  const ownerId=data(await a.c.rpc('get_my_family_adult_review')).membership_id;
  const adultId=data(await b.c.rpc('get_my_family_adult_review')).membership_id;
  expect(ownerId&&adultId&&ownerId!==adultId);
  expect((await b.c.rpc('create_family_invitation',{p_family_profile_id:familyId,p_expires_in_hours:24})).error);
  checks.push('new_invite_joined_once_by_second_account');
  const state=async(c:Conn,id:string,value:string)=>{
   const r=data(await c.rpc('get_my_family_adult_review'));
   expect(r?.membership_id===id&&r?.state===value);
  };
  const request=async(c:Conn)=>data(await c.rpc('request_family_adult_review',{p_membership:adultId}));
  const withdraw=async(c:Conn)=>data(await c.rpc('withdraw_family_adult_review',{p_membership:adultId}));
  stage='request';
  await state(second,ownerId,'not_requested');
  await state(b.c,adultId,'not_requested');
  expect(await request(a.c)===false);
  expect(await request(b.c)===true);
  expect(await request(b.c)===true);
  await state(b.c,adultId,'pending');
  if(hosted&&populated)await populated({a,b,second,marker,familyId,ownerId,adultId,change,read,checks,
   progress:(value:string)=>{stage=value}});
  stage='review';
  for(const c of [a.c,b.c]){
   const attempt=await c.rpc('review_family_adult_eligibility',
    {p_membership:adultId,p_decision:'approved',p_independent_check:false});
   expect(attempt.error&&attempt.data===null);
  }
  expect(await withdraw(second)===false);
  await state(b.c,adultId,'pending');
  await state(a.c,ownerId,'not_requested');
  stage='withdraw';
  expect(await withdraw(b.c)===true);
  await state(b.c,adultId,'withdrawn');
  expect(await request(b.c)===false);
  await state(b.c,adultId,'withdrawn');
  stage='remove_adult';
  const remove=(client:Conn,target:string)=>client.rpc('remove_family_adult',
   {p_family_profile_id:familyId,p_target_profile_id:target});
  expect((await remove(b.c,a.id)).error);
  await state(second,ownerId,'not_requested');
  data(await remove(second,b.id));
  expect(data(await b.c.rpc('get_my_family_adult_review'))===null);
  expect(await request(b.c)===false);
  expect((await accept(invite.invite_code)).error);
  expect(data(await b.c.rpc('get_my_family_adult_review'))===null);
  await state(second,ownerId,'not_requested');
  if(hosted&&populated){
   stage='after_separation';
   for(const [person,other] of [[a,b],[b,a]]){
    const result=await read(person.c,person.id);
    const text=JSON.stringify(result);
    expect(result.ask_messages.length===1&&result.memories.length===1&&
      text.includes('history-'+person.name)&&text.includes('memory-'+person.name)&&!text.includes(other.name));
   }
   checks.push('both_private_downloads_after_adult_removal');
  }
  await cleanupFamily();
  expect(data(await a.c.rpc('get_my_family_adult_review'))===null);
  checks.push('adult_request_retry_withdrawal_and_removal');
  const active=async(account:string,session:string)=>data(await admin.rpc('billing_check_active_session',
   {p_account:account,p_session:session}));
  const checkAsk=async(c:Conn,id:string,peerId:string)=>{
   stage='session_check';
   const claims=data(await c.auth.getClaims()).claims;
   expect(claims.sub===id&&claims.aal==='aal1'&&typeof claims.session_id==='string');
   const sid=claims.session_id;
   expect(await active(id,sid)===true&&await active(peerId,sid)===false);
   stage='preview';
   const preview=data(await c.rpc('get_my_membership_preview_status'));
   expect(preview.owner===false&&preview.subscription===false&&preview.translation===false);
   stage='allowance';
   const args={p_account:id,p_session:sid,p_aal2:false};
   expect(data(await admin.rpc('billing_session_ask_allowance',args))===null);
   expect((await c.rpc('billing_session_ask_allowance',args)).error);
   return sid;
  };
  let firstId='',secondId='',peerId='';
  if(hosted){
   await requireClosed();
   firstId=await checkAsk(a.c,a.id,b.id);
   secondId=await checkAsk(second,a.id,b.id);
   peerId=await checkAsk(b.c,b.id,a.id);
   expect(new Set([firstId,secondId,peerId]).size===3);
   checks.push('three_session_bindings_and_closed_ask_balance');
  }
  stage='download';
  const verify=async(self:FixturePerson,peer:FixturePerson)=>{
   const result=await read(self.c,self.id);
   expect(result.profile.length===1&&result.profile[0].display_name===self.name);
   const json=JSON.stringify(result);
   expect(!json.includes(peer.name)&&!json.includes(self.id)&&!json.includes(peer.id));
   expect(result.export_manifest.schema_version===1&&result.ask_messages.length===(hosted&&populated?1:0));
  };
  await Promise.all([verify(a,b),verify(b,a)]);
  checks.push('two_private_app_exports');
  stage='signout';
  const previousToken=hosted&&closure?data(await a.c.auth.getSession()).session.access_token:undefined;
  data(await a.c.auth.signOut({scope:'local'}));
  if(hosted){
   stage='ended_session';
   expect(await active(a.id,firstId)===false&&await active(a.id,secondId)===true&&await active(b.id,peerId)===true);
   checks.push('only_the_ended_session_lost_service_access');
  }
  await rejectExport(a.c,a.id);
  expect((await profile(second,a.id)).memory_enabled===false);
  checks.push('signout_stops_export_and_preserves_second_login');
  stage='remove_fixture';
  if(hosted&&populated&&closure){
   await closure({a,b,previousToken,second,secondId,admin,marker,read,dispose,checks,progress:(v:string)=>{stage=v}});
  }else await dispose(a.id);
  await rejectExport(second,a.id);
  await verify(b,a);
  if(hosted&&populated){
   const survivor=await read(b.c,b.id);
   expect(survivor.memories.length===1&&survivor.ask_messages[0].body==='history-'+b.name);
   checks.push('surviving_chat_and_memory_after_peer_cleanup');
  }
  checks.push('fixture_removal_blocks_download_and_preserves_peer');
  stage='end';
  data(await b.c.auth.signOut({scope:'local'}));
  await requireClosed();
 }catch{failed=stage}
 finally{
  if(cleanupFamily)try{await cleanupFamily()}catch{clean=false}
  for(const id of Array.from(owned.keys()))try{await dispose(id)}catch{clean=false}
 }
 return {ok:!failed&&clean&&owned.size===0,failed,checks,clean:clean&&owned.size===0};
}
