// Fixed synthetic rehearsal. No caller-provided account, query, content or destination.
// The runtime builds the admin client only after authenticating the job.
type Conn=any;
const expect=(ok:unknown)=>{if(!ok)throw Error('unexpected result')};
const data=(result:Conn)=>{if(result.error)throw Error('operation');return result.data};
export async function exercise(admin:Conn,ordinary:()=>Conn,app:(client:Conn)=>Conn){
 const owned=new Map<string,string>();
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
  await change(true);await change(false);
  checks.push('consent_and_memory_shared_across_logins_only');
  stage='family';
  for(const c of [a.c,b.c]){
   expect(data(await c.rpc('get_my_family_adult_review'))===null);
   const pending=await c.rpc('list_pending_family_adult_reviews');
   expect(pending.error&&pending.data===null);
  }
  checks.push('no_shared_eligibility_or_reviewer_access');
  stage='download';
  const verify=async(self:Conn,peer:Conn)=>{
   const result=await read(self.c,self.id);
   expect(result.profile.length===1&&result.profile[0].display_name===self.name);
   const json=JSON.stringify(result);
   expect(!json.includes(peer.name)&&!json.includes(self.id)&&!json.includes(peer.id));
   expect(result.export_manifest.schema_version===1&&result.ask_messages.length===0);
  };
  await Promise.all([verify(a,b),verify(b,a)]);
  checks.push('two_private_app_exports');
  stage='signout';
  data(await a.c.auth.signOut({scope:'local'}));
  await rejectExport(a.c,a.id);
  expect((await profile(second,a.id)).memory_enabled===false);
  checks.push('signout_stops_export_and_preserves_second_login');
  stage='remove_fixture';
  await dispose(a.id);
  await rejectExport(second,a.id);
  await verify(b,a);
  checks.push('fixture_removal_blocks_download_and_preserves_peer');
  stage='end';
  data(await b.c.auth.signOut({scope:'local'}));
  await requireClosed();
 }catch{failed=stage}
 finally{
  for(const id of Array.from(owned.keys()))try{await dispose(id)}catch{clean=false}
 }
 return {ok:!failed&&clean&&owned.size===0,failed,checks,clean:clean&&owned.size===0};
}
