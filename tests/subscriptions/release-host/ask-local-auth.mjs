import {questionAcrossPlans} from './question-across-plans.mjs';
import {profileChange} from './staging-profile-session.mjs';
// Real password sessions on the one-use Supabase stack created by ask-local-auth.sh.
import {chatFixture} from './history-local-schema.mjs';
import {citationFixture,testRight} from './ask-citation-fixture.mjs';
import {exerciseCheckout} from './checkout-local-auth.mjs';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {randomBytes,createHmac} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';
import {build} from 'esbuild';
import {runInNewContext} from 'node:vm';
import {createClient} from '@supabase/supabase-js';
import {installReleaseFixture} from './release-fixture.mjs';
import {installAskFixture} from './ask-session-checks.mjs';
import {prepareLogs} from './ask-log-fixture.mjs';
import {legacy,change} from './ask-rate-legacy.mjs';
import {rateDDL} from './staging-ask-rate.mjs';

const origin='http://127.0.0.1:54321';
const endpoint=origin+'/functions/v1/the-way-intelligence';
const {API_URL,ANON_KEY,SERVICE_ROLE_KEY,GITHUB_RUN_ID,RUNNER_ENVIRONMENT}=process.env;
assert.equal(API_URL,origin);
assert.equal(RUNNER_ENVIRONMENT,'github-hosted');
assert.match(GITHUB_RUN_ID,/^\d+$/);
assert.ok(ANON_KEY&&SERVICE_ROLE_KEY);
const sql=input=>execFileSync('docker',['exec','-i','supabase_db_asklocal'+GITHUB_RUN_ID,
 'psql','-X','-qAt','-v','ON_ERROR_STOP=1','-U','postgres','-d','postgres'],
 {input,encoding:'utf8',timeout:15000}).trim();
assert.equal(sql("select count(*) from auth.users"),'0');
const statements=[];
await installReleaseFixture(s=>statements.push(s),{localSupabase:true});
await installAskFixture(s=>statements.push(s));
statements.push(readFileSync(new URL('./ask-allowance.sql',import.meta.url),'utf8'));
prepareLogs(s=>statements.push(s));
const migrated=process.env.SOLAPATH_COUNTER_TRANSITION==='1';
sql(['begin;',...statements,migrated ? legacy+change : rateDDL,chatFixture,citationFixture,
 readFileSync(new URL('owner-read-candidate.sql',import.meta.url),'utf8'),`
 create table public.memories(id uuid primary key,user_id uuid not null references public.profiles,
  active boolean,category text,content text,created_at timestamptz);
 alter table public.memories enable row level security;
 revoke all on public.memories from public,anon,authenticated,service_role;
 grant select on public.memories to authenticated;
 create policy local_memory_read on public.memories for select to authenticated using(user_id=(select private.staging_export_actor()));
 create table public.checkout_cases(
  tx text primary key,original text not null,owner uuid not null,sku text not null,issued bigint not null,
  expires bigint not null,env text not null,state int not null,latest boolean not null);
 create unique index one_current on public.checkout_cases(original) where latest;
 alter table public.checkout_cases enable row level security;
 revoke all on public.checkout_cases from public,anon,authenticated,service_role;
 grant select on public.checkout_cases to service_role;
 alter table public.profiles add column ai_processing_consent boolean,add column ai_processing_consent_version text,
   add column ai_processing_consent_at timestamptz,add column memory_enabled boolean default false;
 alter table public.profiles enable row level security;
 revoke all on public.profiles from anon,authenticated,public,service_role;
 grant select(id,ai_processing_consent,ai_processing_consent_version,memory_enabled) on public.profiles to service_role;
 grant select on public.profiles to authenticated;
 grant update(ai_processing_consent,ai_processing_consent_at,ai_processing_consent_version,memory_enabled) on public.profiles to authenticated;
 create policy local_profile_read on public.profiles for select to authenticated using(auth.uid()=id);
 create policy local_profile_change on public.profiles for update to authenticated
  using(auth.uid()=id) with check(auth.uid()=id);
 create policy local_profile_add on public.profiles for insert to authenticated with check(auth.uid()=id);
 create policy local_profile_remove on public.profiles for delete to authenticated using(auth.uid()=id);
 update billing_candidate.usage_limits set daily_ask=2 where plan='free';
 update billing_candidate.usage_limits set daily_ask=7 where plan='personal_plus';
 update billing_candidate.usage_limits set daily_ask=11 where plan='family';
 notify pgrst,'reload schema';commit;`].join('\n'));
// Pair the actual Memory route with its new caller-only permission RPC in
// the same disposable authenticated fixture. The hosted route stays gated.
sql('begin;'+readFileSync(new URL('customer-closure/memory-active.sql',import.meta.url),'utf8')+
 "notify pgrst,'reload schema';commit;");
// Only exercise the profile section in this temporary CLI database. The
// wrapper also requires the dedicated Staging project, closed billing and
// pinned routine inventory, all checked separately before a hosted change.
const profilePart=direction=>{
 const source=profileChange(direction);
 const start=source.indexOf(' lock table public.profiles');
 const end=source.indexOf(" perform set_config('lock_timeout',previous_timeout");
 assert.ok(start>0&&end>start);
 return "do $probe$ begin perform set_config('search_path','pg_catalog',true);"+
   source.slice(start,end)+"end; $probe$;";
};
const beforeGuard=sql(readFileSync(new URL('privacy-write-readiness.sql',import.meta.url),'utf8'));
assert.equal(beforeGuard.split('review_profile_session').length,3);
sql(profilePart('forward'));
sql(profilePart('rollback'));
assert.equal(sql(readFileSync(new URL('privacy-write-readiness.sql',import.meta.url),'utf8')),beforeGuard);
sql(profilePart('forward'));
console.log('PASS profile policy round trip returns the initial permissions and retains the reviewed active-session restriction on reinstall');
const profileChecks=sql(readFileSync(new URL('privacy-write-readiness.sql',import.meta.url),'utf8'))
 .split('\n').filter(row=>row.startsWith('profiles|UPDATE|')).map(row=>row.split('|').at(-1));
assert.deepEqual(profileChecks,['test_signed_in','test_signed_in']);
console.log('PASS catalog confirmed restrictive profile checks on both consent and Memory');
console.log('PASS local schema installed with real auth.users and auth.sessions');
await delay(2200);
const client=(key=ANON_KEY)=>createClient(origin,key,{auth:{autoRefreshToken:false,persistSession:false,detectSessionInUrl:false}});
const admin=client(SERVICE_ROLE_KEY);
const ok=({error,data},action)=>{if(error)throw Error(action+' failed, status '+error.status);return data};
const uuid=/^[a-f0-9-]{36}$/;
async function createAccount(){
 const credentials={email:crypto.randomUUID()+'@example.com',password:randomBytes(30).toString('hex')};
 const {user}=ok(await admin.auth.admin.createUser({...credentials,email_confirm:true}),'create');
 assert.match(user.id,uuid);
 sql(`insert into public.profiles(id,ai_processing_consent,ai_processing_consent_version) values('${user.id}',true,'2026-11-05-v1')`);
 return {credentials,id:user.id};
}
async function signIn(account){
 const c=client();
 const {session}=ok(await c.auth.signInWithPassword(account.credentials),'login');
 assert.ok(session?.user?.id===account.id);
 const claims=JSON.parse(Buffer.from(session.access_token.split('.')[1],'base64url'));
 assert.equal(claims.aal,'aal1');
 assert.match(claims.session_id,uuid);
 assert.equal(sql(`select count(*) from auth.sessions where id='${claims.session_id}' and user_id='${account.id}'`),'1');
 return {c,sid:claims.session_id,token:session.access_token};
}
const bundle=(await build({stdin:{contents:`
 export * from './src/lib/intelligenceService';
 export * from './src/lib/ownedAskHistory';
 export * from './src/lib/aiConsent';
 export * from './src/lib/memoryPreference';
 `,resolveDir:process.cwd()},bundle:true,format:'iife',
 globalName:'askClient',write:false,platform:'neutral',define:{
 'import.meta.env.VITE_SUPABASE_URL':'origin','import.meta.env.VITE_SUPABASE_ANON_KEY':'key'},
 plugins:[{name:'live-local-session',setup(ctx){
  ctx.onResolve({filter:/^@capacitor\/browser$/},()=>({path:'browser',namespace:'test'}));
  ctx.onResolve({filter:/^(?:\.|@\/lib)\/supabase$/},()=>({path:'local',namespace:'test'}));
  ctx.onLoad({filter:/.*/,namespace:'test'},args=>({contents:args.path==='browser'?
   'export const Browser={open(){throw Error("no browser")}}':'export const supabase=activeClient'}));
 }}]})).outputFiles[0].text;
let accepted=0,requests=0;
async function ask(device,status,expected='',deep=false,language='English',question='What is hope?',nextLogin=null){
 let response,calls=0,active=device.c;
 const client={auth:{getSession:()=>active.auth.getSession()}};
 const transport=async(url,init)=>{
  assert.equal(url,endpoint);
  calls++;requests++;
  // Simulate another device holding a request prepared while Memory was on.
  const payload=JSON.parse(init.body);
  payload.profile={display_name:'excluded-marker'};
  payload.conversation_history=[{role:'user',body:'excluded-marker'}];
  payload.last_assistant_context={topic:'excluded-marker',scripture_references:[]};
  payload.relevant_memories=[{category:'study',content:'hope excluded-marker'}];
  payload.memory_evidence=[{source_id:'x',source_type:'study',created_at:'2026-01-01',factual_summary:'excluded-marker'}];
  payload.study_memory_evidence=[{id:'y',source_type:'study',created_at:'2026-01-01',summary:'excluded-marker'}];
  response=await fetch(url,{...init,body:JSON.stringify(payload),redirect:'error',signal:AbortSignal.timeout(15000)});
  if(status==='lost-reply'){
   assert.equal(response.status,200);
   await response.arrayBuffer();
   throw new TypeError('response lost after the server completed');
  }
  if(status==='changed-login')active=nextLogin.c;
  if(status==='refreshed-login'){
   const prior=ok(await active.auth.getSession(),'prior session').session;
   const refreshed=ok(await active.auth.refreshSession(),'refresh').session;
   assert.notEqual(prior.access_token,refreshed.access_token);
   assert.equal(JSON.parse(Buffer.from(refreshed.access_token.split('.')[1],'base64url')).session_id,device.sid);
  }
  return response;
 };
 const app=runInNewContext(bundle+'\naskClient',{activeClient:client,origin,key:ANON_KEY,fetch:transport,atob,AbortController,setTimeout,clearTimeout});
 let result,message;
 try{result=await app.fetchIntelligenceResponse(question,null,deep?'deep_study':'simple',[],undefined,language)}
 catch(e){message=e.message}
 if(status==='signed-out'){
  assert.equal(calls,0);
  assert.ok(!result&&message?.includes('session changed'));
  return;
 }
 assert.equal(calls,1);
 if(status==='lost-reply'){
  assert.equal(response?.status,200);
  assert.ok(!result&&message?.includes(language==='Spanish'?'Membresía':'Membership'));
  accepted++; // Server-side completion, despite the lost client response.
  return;
 }
 if(status==='changed-login'){
  assert.equal(response.status,200);
  assert.equal(result,undefined);
  assert.ok(message.includes(language==='Spanish'?'La sesión cambió':'Your session changed'));
  assert.ok(message.includes(language==='Spanish'?'Membresía':'Membership'));
  accepted++;
  return;
 }
 if(status==='refreshed-login')status=200;
 if(status==='closing'){
  assert.ok(!result&&[401,503].includes(response?.status),'closure must deny Ask HTTP '+response?.status);
  return;
 }
 if(status==='last-use'){
  if(response?.status!==200){
   const daily=response?.status===429&&message?.includes(language==='Spanish'?'límite diario':'daily limit');
   const busy=response?.status===503&&message?.includes(language==='Spanish'?'verificar tu acceso':'verify your access');
   assert.ok(!result&&(daily||busy),'unexpected result while competing for one use');
   return 'stopped';
  }
  status=200;
 }
 assert.equal(response?.status,status,'Ask request '+requests+' HTTP '+response?.status+', expected '+status);
 if(status===200){
  assert.equal(result?.answer_summary,'A local fixture response.');
  assert.equal(result.automatic_reflection_retry_allowed,false);
  accepted++;
  return result;
 }else assert.ok(!result&&message?.includes(expected),'unexpected localized denial at '+requests);
}
const utcDay="(now() at time zone 'UTC')::date";
const used=id=>Number(sql(`select coalesce(sum(used),0) from billing_candidate.daily_usage where account_id='${id}' and day_utc=${utcDay}`));
const owner=await createAccount(),member=await createAccount();
const a=await signIn(member),b=await signIn(member),o=await signIn(owner);
assert.ok(a.sid!==b.sid);
console.log('PASS independent local logins on two accounts and three sessions');
const health=await fetch(endpoint+'/health',{headers:{apikey:ANON_KEY,Authorization:'Bearer '+a.token}});
assert.equal(health.status,200,'local Edge health HTTP '+health.status);
assert.equal((await health.json()).provider_check,'not_run');
await ask(a,503,'verify your access');
assert.equal(used(member.id),0);
// An ended session cannot spend even a short-term token, including with
// billing disabled. Retain the same profile consent and independent login.
const ownRate=()=>sql(`select coalesce(jsonb_agg(to_jsonb(r) order by endpoint),'[]') from public.rate_limit_buckets r where identifier='${member.id}'`);
const priorRate=ownRate(),priorLogs=sql('select count(*) from public.ai_usage_log');
const originalDeadline=sql(`select coalesce(not_after::text,'NULL') from auth.sessions where id='${a.sid}' and user_id='${member.id}'`);
assert.ok(originalDeadline==='NULL'||/^\d{4}-\d\d-\d\d /.test(originalDeadline));
try{
 sql(`update auth.sessions set not_after=now()-interval '1 minute' where id='${a.sid}' and user_id='${member.id}'`);
 for(const question of ['What is hope?','I am in immediate danger.']){
  const r=await fetch(endpoint,{method:'POST',headers:{apikey:ANON_KEY,Authorization:'Bearer '+a.token,'Content-Type':'application/json'},body:JSON.stringify({question})});
  assert.ok([401,503].includes(r.status),'expired session HTTP '+r.status);
 }
 assert.equal(ownRate(),priorRate);assert.equal(used(member.id),0);
 assert.equal(sql('select count(*) from public.ai_usage_log'),priorLogs);
 assert.equal(sql(`select count(*) from auth.sessions where id='${b.sid}' and (not_after is null or not_after>now())`),'1');
}finally{
 sql(`update auth.sessions set not_after=${originalDeadline==='NULL'?'null':"'"+originalDeadline.replaceAll("'","''")+"'::timestamptz"} where id='${a.sid}' and user_id='${member.id}'`);
}
console.log('PASS expired signed session denied before rate, quota or logs in ordinary and safety support, independent login retained');
sql('update billing_candidate.purchase_binding_config set enabled=true');
(await import('./customer-closure/ask-profile-local.mjs')).verifyClosedAsk(sql,member.id,a.sid,b.sid,owner.id,o.sid);
if(migrated){
 // Exercise a paused UPDATE and INSERT over the real local REST boundary.
 // The short-term token bucket is independent of the daily allowance.
 // The closed-release request above consumes a short-term token before
 // the billing denial. Its daily allowance remains intact. Reuse that row.
 assert.equal(sql(`select count(*) from public.rate_limit_buckets where identifier='${member.id}'`),'1');
 assert.equal(sql(`select count(*) from public.rate_limit_buckets where identifier='${owner.id}'`),'0');
 sql(`update public.rate_limit_buckets set tokens=19.123456,last_refill_at=clock_timestamp() where identifier='${member.id}';
 revoke insert(identifier,endpoint,tokens,last_refill_at),update(tokens,last_refill_at)
 on public.rate_limit_buckets from service_role;`);
 const counters=()=>sql('select id,identifier,tokens::text,last_refill_at from public.rate_limit_buckets order by id');
 const before=counters();
 assert.ok(before.includes('19.123456'));
 const logs=sql('select count(*) from public.ai_usage_log');
 await Promise.all([ask(a,503,'verify your access'),ask(o,503,'verificar tu acceso',false,'Spanish')]);
 assert.equal(counters(),before);
 assert.equal(used(member.id),0);
 assert.equal(used(owner.id),0);
 assert.equal(sql('select count(*) from public.ai_usage_log'),logs);
 sql(`grant insert(identifier,endpoint,tokens,last_refill_at),update(tokens,last_refill_at)
 on public.rate_limit_buckets to service_role;`);
 assert.equal(counters(),before);
 // A service-role read alone did not detect this regression. A real
 // representation write needs the single-column primary key on this layout.
 const project=()=>admin.from('rate_limit_buckets').update({tokens:19.123456})
  .eq('identifier',member.id).eq('endpoint','intelligence').select('tokens');
 sql('revoke select(id) on public.rate_limit_buckets from service_role');
 const denied=await project();
 assert.equal(denied.error?.code,'42501');
 assert.equal(counters(),before);
 sql('grant select(id) on public.rate_limit_buckets to service_role');
 assert.deepEqual(ok(await project(),'returning counter'),[{tokens:19.123456}]);
 assert.equal(counters(),before);
 for(const device of [client(),a.c,b.c])assert.ok((await device.from('rate_limit_buckets').select('id')).error);
 for(const field of ['profile_id','created_at'])assert.ok((await admin.from('rate_limit_buckets').select(field)).error);
 console.log('PASS returning update requires legacy key read, no client, generated owner or creation time access');
 console.log('PASS paused insert and update through PostgREST denied in both languages, precise counters and daily allowance unchanged');
}
await ask(a,200);
ok(await b.c.auth.refreshSession(),'refresh');
await ask(b,200);
await ask(a,429,'límite diario',false,'Spanish');
assert.equal(used(member.id),2);
assert.equal(used(owner.id),0);
console.log('PASS closed release, token refresh, shared daily quota and Spanish daily limit');
const preferences=device=>runInNewContext(bundle+'\naskClient',{activeClient:device.c,origin,key:ANON_KEY,crypto,AbortSignal,atob,setTimeout,clearTimeout});
const prefs=preferences(a);
await assert.rejects(prefs.withdrawAiConsent(owner.id),/Could not withdraw/);
await assert.rejects(prefs.saveMemoryPreference(owner.id,true),/account_changed/);
assert.equal(sql(`select ai_processing_consent and not memory_enabled from public.profiles where id='${owner.id}'`),'t');
assert.equal(await prefs.saveMemoryPreference(member.id,true),true);
const readMember=async()=>ok(await b.c.from('profiles').select('*').eq('id',member.id).single(),'independent profile');
assert.equal((await readMember()).memory_enabled,true);
const removed=await prefs.withdrawAiConsent(member.id);
assert.equal(removed.ai_processing_consent,false);
assert.equal((await readMember()).ai_processing_consent_version,null);
const logged=sql("select count(*) from public.ai_usage_log");
await ask(b,403,'permiso',false,'Spanish');
assert.equal(sql("select count(*) from public.ai_usage_log"),logged);
assert.equal(used(member.id),2);
const restored=await prefs.grantAiConsent(member.id);
assert.equal(restored.ai_processing_consent_version,'2026-11-05-v1');
assert.ok(prefs.hasCurrentAiConsent(await readMember()));
assert.equal(await prefs.saveMemoryPreference(member.id,false),false);
assert.equal((await readMember()).memory_enabled,false);
console.log('PASS two signed-in sessions agree on consent withdrawal, renewed consent and memory controls, no cross-account change');
ok(await a.c.auth.signOut({scope:'local'}),'local sign out');
assert.equal(sql(`select count(*) from auth.sessions where id='${a.sid}'`),'0');
await ask(a,'signed-out');
const unsigned=await fetch(endpoint,{method:'POST',headers:{apikey:ANON_KEY,
 'Content-Type':'application/json'},body:JSON.stringify({question:'What is hope?'})});
assert.equal(unsigned.status,401);
console.log('PASS signed-out client makes no call and the gateway independently rejects unsigned requests');
const revoked=await fetch(endpoint,{method:'POST',headers:{apikey:ANON_KEY,Authorization:'Bearer '+a.token,
 'Content-Type':'application/json'},body:JSON.stringify({question:'What is hope?'})});
assert.ok([401,503].includes(revoked.status),'revoked session HTTP '+revoked.status);
assert.equal(used(member.id),2);
await ask(b,429,'daily limit');
console.log('PASS withdrawn consent, sign-out, ended bearer denied and second session retained');
const family=crypto.randomUUID(),m1=crypto.randomUUID(),m2=crypto.randomUUID();
const rpc=expression=>sql('set role service_role;select '+expression);
sql(`insert into public.family_account_memberships values
 ('${m1}','${family}','${owner.id}','OWNER'),('${m2}','${family}','${member.id}','ADULT')`);
assert.equal(rpc(`public.billing_bind_purchase('9501','${owner.id}','9601',now(),now()-interval '1 second',
 'com.rfgforge.solapath.family.monthly',now()+interval '1 day')`),'stored');
// Exercise the restrictive INSERT policies through PostgREST. The fixture
// models household authorization with two minimal tables, never child data.
sql('update billing_candidate.feature_enforcement_config set enabled=true');
const resources=['family_members','family_walks'];
async function createContent(device,allowed,household=family){
 for(const table of resources){
  const {error}=await device.c.from(table).insert({id:crypto.randomUUID(),family_profile_id:household});
  assert.equal(error?.code,allowed?undefined:'42501',table+' creation');
 }
}
async function visibleContent(device,count){
 for(const table of resources){
  const records=ok(await device.c.from(table).select('id'),'household records');
  assert.equal(records.length,count);
 }
}
await createContent(o,true);
await createContent(b,false);
await visibleContent(b,1);
// Use the actual app service against the CLI gateway. Only the native build
// marker is simulated. No Apple methods or local receipt storage are provided.
const familySource=(await build({entryPoints:['src/lib/customerAppleSubscriptions.ts'],bundle:true,
 format:'iife',globalName:'familyApp',write:false,platform:'neutral',plugins:[{name:'local',setup(ctx){
  const mocks={
   '@/lib/supabase':'export const supabase=activeClient',
   '@/lib/secureStorage':'export const checkoutStorage={}',
   '@capacitor/core':"export const Capacitor={getPlatform:()=> 'ios'}, registerPlugin=()=>({productionCheckoutStatus:async()=>({enabled:true})})",
  };
  ctx.onResolve({filter:/^@/},a=>({path:a.path,namespace:'local'}));
  ctx.onLoad({filter:/.*/,namespace:'local'},a=>({contents:mocks[a.path]}));
 }}]})).outputFiles[0].text;
const appFor=device=>runInNewContext(familySource+'\nfamilyApp',{activeClient:device.c,atob,setTimeout,clearTimeout});
// Compare the customer app response with the account's counter through a separate SQL connection.
async function checkBalance(device,account,plan,limit,remaining){
 const before=used(account.id);
 const status=await appFor(device).loadCustomerBillingStatus();
 assert.equal(status.plan,plan);
 assert.equal(status.checkoutEnabled,false);
 assert.equal(status.askAllowance?.limit,limit);
 assert.equal(status.askAllowance?.remaining,remaining);
 // The fixture sets Free to 2 and shared adults to 7. The client must
 // receive an explicit flag and must never derive sharing from a number.
 assert.equal(status.askAllowance?.viaFamily,plan==='free'&&limit===7?true:undefined);
 assert.equal(remaining,Math.max(0,limit-before));
 assert.equal(used(account.id),before);
}
// Seed yesterday without modifying a system clock or waiting through midnight.
const competitor=await createAccount();
const devices=await Promise.all([signIn(competitor),signIn(competitor)]);
assert.notEqual(devices[0].sid,devices[1].sid);
sql(`insert into billing_candidate.daily_usage values ('${competitor.id}',${utcDay}-1,'ask',2)`);
for(const device of devices)await checkBalance(device,competitor,'free',2,2);
await ask(devices[0],200);
for(const device of devices)await checkBalance(device,competitor,'free',2,1);
const starting=accepted;
const both=await Promise.all(devices.map((device,i)=>ask(device,'last-use','',false,i?'Spanish':'English')));
assert.equal(both.filter(r=>r==='stopped').length,1);
assert.equal(accepted,starting+1);
assert.equal(used(competitor.id),2);
for(const device of devices)await checkBalance(device,competitor,'free',2,0);
await ask(devices[1],429,'límite diario',false,'Spanish');
assert.equal(sql(`select used from billing_candidate.daily_usage where account_id='${competitor.id}' and day_utc=${utcDay}-1`),'2');
assert.equal(used(competitor.id),2);
console.log('PASS two real sign-ins ignore prior UTC usage, spend the last use once and agree on zero remaining');
await checkBalance(b,member,'free',2,0);
await checkBalance(o,owner,'family',11,11);
const purchaser=appFor(o),adult=appFor(b);
const own=()=>purchaser.loadFamilySharing(owner.id),shared=()=>adult.loadFamilySharing(member.id);
const invite=()=>purchaser.manageCustomerFamilySeat({action:'family_invite',familyId:family,recipientId:member.id},owner.id);
assert.equal((await own()).plan,'family');
assert.equal((await shared()).review.state,'not_requested');
assert.equal(await adult.updateFamilyReview(member.id,m1,'request'),false);
assert.equal(await purchaser.updateFamilyReview(owner.id,m1,'request'),true);
assert.equal(await adult.updateFamilyReview(member.id,m2,'request'),true);
assert.equal((await shared()).review.state,'pending');
assert.equal(await invite(),false);
console.log('PASS real Family read, membership isolation, two voluntary requests and pending denial');
const reviewer=await createAccount(),reviewerDevice=await signIn(reviewer);
const pending=()=>reviewerDevice.c.rpc('list_pending_family_adult_reviews');
const approve=(id,checked)=>reviewerDevice.c.rpc('review_family_adult_eligibility',
 {p_membership:id,p_decision:'approved',p_independent_check:checked});
assert.ok((await pending()).error);
sql(`insert into private.app_admins(profile_id,role) values ('${reviewer.id}','APP_OWNER')`);
assert.ok((await pending()).error);
assert.ok((await approve(m1,true)).error);
// Bundle the opt-in client with the real local session and no direct table adapter.
const ownerCode=(await build({stdin:{contents:`
 export {searchLibraryPreview} from './src/lib/libraryEngine';
 export {getAiUsageStats,getUsageDetails} from './src/lib/serviceDiagnostics';
 `,resolveDir:process.cwd()},bundle:true,write:false,format:'iife',globalName:'ownerApp',platform:'neutral',
 define:{'import.meta.env':'{"VITE_SOLAPATH_OWNER_READS":"metadata-v1"}'},
 plugins:[{name:'private-access',setup(b){
  b.onResolve({filter:/^(?:\.|@\/lib)\/supabase$/},()=>({path:'client',namespace:'local'}));
  b.onLoad({filter:/.*/,namespace:'local'},()=>({contents:'export const supabase=restricted'}));
 }}]})).outputFiles[0].text;
const seenViews=[];
const ownerApp=runInNewContext(ownerCode+'\nownerApp',{AbortSignal,restricted:{
 auth:reviewerDevice.c.auth,
 rpc:(name,params)=>{
  assert.equal(name,'solapath_owner_snapshot');
  assert.deepEqual(Object.keys(params),['p_view']);
  assert.ok(['openai','usage','sources','catalog'].includes(params.p_view));
  seenViews.push(params.p_view);
  return reviewerDevice.c.rpc(name,params);
 }
}});
const readOwner=(c,p_view)=>c.rpc('solapath_owner_snapshot',{p_view});
for(const who of [client(),o.c,reviewerDevice.c])for(const view of ['catalog','usage','openai','sources']){
 const result=await readOwner(who,view);
 assert.ok(result.error&&result.data===null,'private view denied');
}
await assert.rejects(ownerApp.searchLibraryPreview('Catalog fixture','all'));
assert.equal(await ownerApp.getAiUsageStats(),null);
await verifyFactor(reviewerDevice);
// Separate verified metadata from private fields just for the owner read.
sql(`update public.library_sources set title='Second verified reference' where id='local-unreviewed';
 insert into public.library_sources(id,title,verified,content_status) values
 ('owner-draft','excluded-marker draft',true,'draft'),('owner-unverified','excluded-marker unverified',false,'verified');`);
const allowed=async view=>ok(await readOwner(reviewerDevice.c,view),'owner '+view);
assert.equal(await allowed('sources'),2);
const privateMatch=await ownerApp.searchLibraryPreview('Catalog fixture','all');
assert.equal(privateMatch.answer.citations.length,1);
assert.equal(privateMatch.answer.citations[0].display_title,'Catalog fixture');
assert.ok(!JSON.stringify(privateMatch).includes('excluded-marker'));
assert.equal((await ownerApp.searchLibraryPreview('Catalog fixture','creed')).answer.citations.length,0);
assert.equal((await ownerApp.searchLibraryPreview('unrelated search','all')).answer.citations.length,0);
const dashboard=await ownerApp.getUsageDetails(AbortSignal.timeout(12000));
assert.equal(dashboard?.totalRequests,Number(sql('select count(*) from public.ai_usage_log')));
assert.equal(dashboard?.recent.length,0);
assert.equal((await ownerApp.getAiUsageStats())?.totalRequests,Number(sql("select count(*) from public.ai_usage_log where provider='openai'")));
assert.ok(seenViews.includes('openai')&&seenViews.includes('usage')&&seenViews.includes('catalog'));
console.log('PASS app owner search stays local, verified title filtering and aggregate diagnostics without a table client');
const catalog=await allowed('catalog');
assert.deepEqual(catalog,[
 {id:'local-reviewed',title:'Catalog fixture',author:'Synthetic author',kind:'scripture',level:1,section:'1',tags:['soteriology_faith']},
 {id:'local-unreviewed',title:'Second verified reference',author:'Synthetic author',kind:'scripture',level:1,section:'2',tags:['soteriology_faith']}
]);
assert.equal((await ownerApp.searchLibraryPreview('What is faith?','all')).answer.citations.length,2);
assert.equal((await ownerApp.searchLibraryPreview('excluded-marker draft','all')).answer.citations.length,0);
sql(`delete from public.library_sources where id in ('owner-draft','owner-unverified');
 update public.library_sources set title='excluded-marker' where id='local-unreviewed';`);
assert.equal(JSON.stringify(catalog).includes('excluded-marker'),false);
assert.deepEqual(catalog.find(row=>row.id==='local-reviewed').tags,['soteriology_faith']);
assert.deepEqual(Object.keys(catalog[0]).sort(),['author','id','kind','level','section','tags','title']);
assert.ok((await readOwner(reviewerDevice.c,'raw')).error);
for(const view of ['usage','openai']){
 const data=await allowed(view);
 assert.equal(data.n,Number(sql("select count(*) from public.ai_usage_log"+(view==='openai'?" where provider='openai'":''))));
 assert.ok(data.n>0);
 assert.equal(data.models.reduce((n,m)=>n+m.n,0),data.n);
 assert.deepEqual(Object.keys(data).sort(),['failed','input','known','latency','models','n','output','samples']);
}
for(const table of ['library_sources','library_authors','source_chunks','ai_usage_log','audit_trail','rate_limit_buckets']){
 assert.ok((await reviewerDevice.c.from(table).select('*')).error,'no direct table grant');
}
const ownerJWT=ok(await reviewerDevice.c.auth.getSession(),'owner session').session.access_token;
const ownerSession=JSON.parse(Buffer.from(ownerJWT.split('.')[1],'base64url')).session_id;
assert.match(ownerSession,uuid);
sql("update auth.sessions set not_after=now()-interval '1 minute' where id='"+ownerSession+"'");
assert.ok((await readOwner(reviewerDevice.c,'catalog')).error);
sql("update auth.sessions set not_after=null where id='"+ownerSession+"'");
assert.equal(await allowed('sources'),2);
console.log('PASS real owner MFA, six blocked direct reads, verified metadata and bounded usage, expired session denied');
assert.equal(ok(await pending(),'pending').length,2);
assert.equal(ok(await approve(m1,false),'missing check'),false);
// Synthetic reviewer and check only. No real eligibility decision is made.
assert.equal(ok(await approve(m1,true),'first review'),true);
assert.equal(await invite(),false);
assert.equal(ok(await approve(m2,true),'second review'),true);
assert.equal(ok(await pending(),'empty queue').length,0);
assert.equal((await shared()).review.state,'approved');
assert.equal(sql('select count(*) from billing_candidate.adult_review_audit'),'2');
sql(`delete from private.app_admins where profile_id='${reviewer.id}'`);
assert.ok((await pending()).error);
for(const view of ['catalog','usage','openai','sources'])assert.ok((await readOwner(reviewerDevice.c,view)).error);
await assert.rejects(ownerApp.searchLibraryPreview('Catalog fixture','all'));
assert.equal(await ownerApp.getUsageDetails(AbortSignal.timeout(10000)),null);
console.log('PASS role removal stopped every private read on the original session');
console.log('PASS reviewer MFA, independent-check requirement, both approvals, audit and removed reviewer');
assert.equal(await invite(),true);
const seat=(await shared()).seats[0].invitation_id;
assert.match(seat,uuid);
assert.equal((await own()).seats[0].state,'pending');
assert.equal((await appFor(reviewerDevice).listCustomerFamilySeats()).length,0);
assert.equal(await purchaser.manageCustomerFamilySeat({action:'family_accept',invitationId:seat},owner.id),false);
await ask(b,403,'Deep study',true);
assert.equal(await adult.manageCustomerFamilySeat({action:'family_accept',invitationId:seat},member.id),true);
assert.equal((await shared()).plan,'free');
await checkBalance(b,member,'free',7,5);
assert.equal((await own()).seats[0].state,'accepted');
await exerciseCheckout({sql,used,sharedBuyer:{buyer:member,login:b,memberships:[m1,m2]}});
await checkBalance(b,member,'free',7,5);
await checkBalance(o,owner,'family',11,11);
assert.equal((await own()).seats[0].invitation_id,seat);
await createContent(b,true);
await visibleContent(o,2);
await createContent(reviewerDevice,false);
await visibleContent(reviewerDevice,0);
const memberChat=preferences(b),ownerChat=preferences(o);
const chatId=await memberChat.startAskChat(member.id,'What is hope?','theology','en');
const sharedAnswer=await ask(b,200,'',true);
await memberChat.saveTurn(member.id,chatId,{role:'assistant',body:sharedAnswer.answer_summary,
 response_language:'en',structured_payload:sharedAnswer});
async function privateChat(){
 const rows=await memberChat.readConversation(member.id,chatId);
 assert.equal(rows.length,2);
 assert.equal(rows[0].body,'What is hope?');
 assert.equal(rows[1].structured_payload.answer_summary,sharedAnswer.answer_summary);
 await assert.rejects(ownerChat.readConversation(owner.id,chatId),/history_unavailable/);
 for(const [table,key] of [['ask_conversations','id'],['ask_messages','conversation_id']]){
  const {data,error}=await o.c.from(table).select('id').eq(key,chatId);
  assert.equal(error,null);
  assert.equal(data.length,0);
 }
}
await privateChat();
// A second real session can read the same owner's chat. After that session
// ends, its still unexpired bearer must not read or change any private row.
const companion=await signIn(member);
assert.equal((await preferences(companion).readConversation(member.id,chatId)).length,2);
ok(await companion.c.auth.signOut({scope:'local'}),'close second chat session');
assert.equal(sql(`select count(*) from auth.sessions where id='${companion.sid}'`),'0');
for(const [route,method,body] of [
 ['ask_conversations?id=eq.'+chatId,'GET'],
 ['ask_messages?conversation_id=eq.'+chatId,'GET'],
 ['ask_conversations?id=eq.'+chatId,'DELETE'],
 ['profiles?id=eq.'+member.id,'GET'],
 ['profiles?id=eq.'+member.id,'PATCH',{memory_enabled:true}],
 ['profiles?id=eq.'+member.id,'PATCH',{ai_processing_consent:false,ai_processing_consent_version:null,ai_processing_consent_at:null}],
 ['rpc/start_ask_chat_v1','POST',{p_account:member.id,p_chat:crypto.randomUUID(),p_question:'Ended session',p_intent:'life',p_language:'en'}]
]){
 const response=await fetch(origin+'/rest/v1/'+route,{method,redirect:'error',signal:AbortSignal.timeout(6000),
   headers:{apikey:ANON_KEY,Authorization:'Bearer '+companion.token,'Content-Type':'application/json'},
   body:body?JSON.stringify(body):undefined});
 assert.ok([401,403].includes(response.status),method+' ended session HTTP '+response.status);
 await response.arrayBuffer();
}
assert.equal((await readMember()).memory_enabled,false);
assert.ok(prefs.hasCurrentAiConsent(await readMember()));
await privateChat();
console.log('PASS same account retains consent and Memory after the second login ends');
console.log('PASS ended second login denied chat reads, creation, deletion and Memory changes while first login remains active');
await checkBalance(b,member,'free',7,4);
// Keep the accepted seat intact while the purchaser's paid state changes.
// These are synthetic normalized observations, never live Apple transactions.
const renewFamily=tx=>assert.equal(rpc(`public.billing_bind_purchase('9501','${owner.id}','${tx}',now(),now(),
 'com.rfgforge.solapath.family.monthly',now()+interval '1 day')`),'stored');
assert.equal(rpc(`billing_candidate.record_observation('9501','${owner.id}','9601',now(),now(),
 'com.rfgforge.solapath.family.monthly',2,now(),false,'Production')`),'stored');
await checkBalance(o,owner,'free',2,2);
await checkBalance(b,member,'free',2,0);
await ask(b,403,'estudio profundo',true,'Spanish');
await ask(o,403,'Deep study',true);
await createContent(b,false);
await createContent(o,false);
await visibleContent(b,2);
await visibleContent(o,2);
await privateChat();
renewFamily('9602');
await checkBalance(o,owner,'family',11,11);
await checkBalance(b,member,'free',7,4);
assert.equal((await own()).seats[0].invitation_id,seat);
assert.equal((await own()).seats[0].state,'accepted');
await privateChat();
console.log('PASS Family lapse removes paid access for both accounts and preserves prior content, then renewal restores only the accepted seat');
// A revocation before the paid end must be seen across the purchaser,
// two adult sessions and both languages. No tester or live StoreKit data.
const extra=await signIn(member);
await checkBalance(extra,member,'free',7,4);
// The paid period and accepted seat are still current. Each adult review
// is an independent requirement. Use only the two synthetic memberships.
for(const membership of [m1,m2]){
 const previous=sql(`select verified_at::text||'|'||expires_at::text from billing_candidate.family_adult_eligibility where membership_id='${membership}'`);
 assert.match(previous,/^[0-9. :+-]+\|[0-9. :+-]+$/);
 const [start,end]=previous.split('|');
 sql(`update billing_candidate.family_adult_eligibility set verified_at=now()-interval '2 days',expires_at=now()-interval '1 day' where membership_id='${membership}'`);
 await checkBalance(o,owner,'family',11,11);
 for(const login of [b,extra])await checkBalance(login,member,'free',2,0);
 await ask(extra,403,'estudio profundo',true,'Spanish');
 assert.equal(used(member.id),3);
 await privateChat();
 sql(`update billing_candidate.family_adult_eligibility set verified_at='${start}',expires_at='${end}' where membership_id='${membership}'`);
 for(const login of [b,extra])await checkBalance(login,member,'free',7,4);
 assert.equal((await own()).seats[0].invitation_id,seat);
 assert.equal((await own()).seats[0].state,'accepted');
}
console.log('PASS expiry of either adult review suspended paid sharing on both logins, preserving purchaser access, chat, seat and usage');
const familySku='com.rfgforge.solapath.family.monthly';
const reversalTime=sql("select (statement_timestamp() at time zone 'UTC')::text||'+00'");
assert.match(reversalTime,/^[0-9. :+-]+$/);
const revoke=()=>rpc(`billing_candidate.record_observation('9501','${owner.id}','9602','${reversalTime}','${reversalTime}',
 '${familySku}',5,'${reversalTime}'::timestamptz+interval '1 day',false,'Production')`);
assert.equal(revoke(),'stored');
assert.equal(revoke(),'already_stored');
assert.equal(rpc(`billing_candidate.record_observation('9501','${owner.id}','9602',now(),'${reversalTime}',
 '${familySku}',1,now()+interval '1 day',true,'Production')`),'stale');
await checkBalance(o,owner,'free',2,2);
for(const login of [b,extra])await checkBalance(login,member,'free',2,0);
await ask(extra,403,'estudio profundo',true,'Spanish');
await ask(b,429,'daily limit');
await ask(o,403,'Deep study',true);
assert.equal(used(member.id),3);
await privateChat();
await visibleContent(extra,2);
await createContent(extra,false);
renewFamily('9698');
await checkBalance(o,owner,'family',11,11);
for(const login of [b,extra])await checkBalance(login,member,'free',7,4);
await privateChat();
ok(await extra.c.auth.signOut({scope:'local'}),'close third login');
console.log('PASS early revocation denied both accounts across three sessions, replay failed and a new paid period restored the accepted seat without resetting usage');
// A seat and an independent Personal Plus purchase may overlap. Neither
// switching the source of access nor losing the seat resets today's usage.
const personalSku='com.rfgforge.solapath.plus.annual';
const activatePersonal=tx=>assert.equal(rpc(`public.billing_bind_purchase('9510','${member.id}','${tx}',now(),now(),
 '${personalSku}',now()+interval '1 day')`),'stored');
const endPersonal=tx=>assert.equal(rpc(`billing_candidate.record_observation('9510','${member.id}','${tx}',now(),now(),
 '${personalSku}',2,now(),false,'Production')`),'stored');
activatePersonal('9610');
await checkBalance(b,member,'personal_plus',7,4);
assert.equal((await shared()).plan,'personal_plus');
// A member with an independent purchase never borrows access from an
// expired approval. Expire both paths before restoring only the approval.
const personalLogin=await signIn(member);
const approvalTimes=sql(`select verified_at::text||'|'||expires_at::text from billing_candidate.family_adult_eligibility where membership_id='${m2}'`);
assert.match(approvalTimes,/^[0-9. :+-]+\|[0-9. :+-]+$/);
const [verifiedAt,expiresAt]=approvalTimes.split('|');
sql(`update billing_candidate.family_adult_eligibility set verified_at=now()-interval '2 days',expires_at=now()-interval '1 day' where membership_id='${m2}'`);
for(const login of [b,personalLogin])await checkBalance(login,member,'personal_plus',7,4);
await checkBalance(o,owner,'family',11,11);
endPersonal('9610');
for(const login of [b,personalLogin])await checkBalance(login,member,'free',2,0);
await privateChat();
assert.equal(used(member.id),3);
sql(`update billing_candidate.family_adult_eligibility set verified_at='${verifiedAt}',expires_at='${expiresAt}' where membership_id='${m2}'`);
for(const login of [b,personalLogin])await checkBalance(login,member,'free',7,4);
assert.equal((await own()).seats[0].invitation_id,seat);
ok(await personalLogin.c.auth.signOut({scope:'local'}),'close separate buyer login');
console.log('PASS independent Personal Plus survived review expiry, double expiry denied sharing and reapproval restored only prior remaining uses on both logins');
await checkBalance(b,member,'free',7,4);
assert.equal((await own()).seats[0].state,'accepted');
const finishInterrupted=await questionAcrossPlans({origin,bundle,key:ANON_KEY,member,owner,b,o,signIn,used,checkBalance,sql});
requests++;accepted++;
await checkBalance(b,member,'free',7,3);
activatePersonal('9611');
await checkBalance(b,member,'personal_plus',7,3);
assert.equal(await purchaser.manageCustomerFamilySeat({action:'family_revoke',invitationId:seat},owner.id),true);
assert.equal((await shared()).seats.length,0);
await checkBalance(b,member,'personal_plus',7,3);
await createContent(b,false);
await visibleContent(b,2);
await privateChat();
await finishInterrupted();
requests++;accepted++;
await checkBalance(b,member,'personal_plus',7,2);
await checkBalance(o,owner,'family',11,11);
endPersonal('9611');
await privateChat();
console.log('PASS Personal Plus expiry keeps the accepted seat, removal keeps the separate purchase, neither resets usage');
await checkBalance(b,member,'free',2,0);
await ask(b,403,'estudio profundo',true,'Spanish');
renewFamily('9603');
await checkBalance(o,owner,'family',11,11);
await checkBalance(b,member,'free',2,0);
await createContent(b,false);
await privateChat();
console.log('PASS a later purchaser renewal cannot reactivate a removed adult');
console.log('PASS private Ask history retained across Family removal, hidden from purchaser before and after');
assert.equal(await invite(),true);
// A delayed accept or revoke for an earlier invitation must not modify
// its replacement, even as the other adult responds from a second session.
const pendingSeat=(await shared()).seats[0].invitation_id;
const remote=await signIn(member);
const remoteApp=appFor(remote);
const respond=id=>remoteApp.manageCustomerFamilySeat({action:'family_accept',invitationId:id},member.id);
const retire=id=>purchaser.manageCustomerFamilySeat({action:'family_revoke',invitationId:id},owner.id);
assert.equal(await respond(seat),false);
assert.equal((await own()).seats[0].state,'pending');
// An outstanding invitation is not proof of current adult eligibility.
// Delay acceptance until after each approval has independently expired.
for(const membership of [m1,m2]){
 const prior=sql(`select verified_at::text||'|'||expires_at::text from billing_candidate.family_adult_eligibility where membership_id='${membership}'`);
 assert.match(prior,/^[0-9. :+-]+\|[0-9. :+-]+$/);
 const [start,end]=prior.split('|');
 sql(`update billing_candidate.family_adult_eligibility set verified_at=now()-interval '2 days',expires_at=now()-interval '1 day' where membership_id='${membership}'`);
 assert.equal(await respond(pendingSeat),false,'expired approval must stop a pending invitation');
 for(const login of [b,remote])await checkBalance(login,member,'free',2,0);
 await checkBalance(o,owner,'family',11,11);
 assert.equal(used(member.id),5);
 await privateChat();
 sql(`update billing_candidate.family_adult_eligibility set verified_at='${start}',expires_at='${end}' where membership_id='${membership}'`);
 assert.equal((await own()).seats[0].state,'pending');
 assert.equal((await own()).seats[0].invitation_id,pendingSeat);
}
console.log('PASS pending invitation denied after either approval expired, no shared quota or automatic acceptance after reapproval');
const [acceptedFirst,retired]=await Promise.all([respond(pendingSeat),retire(pendingSeat)]);
assert.equal(typeof acceptedFirst,'boolean');
assert.equal(retired,true);
assert.equal((await own()).seats.length,0);
assert.equal((await shared()).seats.length,0);
await checkBalance(remote,member,'free',2,0);
await ask(remote,403,'estudio profundo',true,'Spanish');
await privateChat();
assert.equal(await invite(),true);
assert.equal(await respond(pendingSeat),false);
assert.equal(await retire(pendingSeat),false);
assert.equal((await own()).seats[0].state,'pending');
assert.notEqual((await own()).seats[0].invitation_id,pendingSeat);
ok(await remote.c.auth.signOut({scope:'local'}),'close concurrent invitation login');
console.log('PASS concurrent acceptance and removal, no lingering shared access, old actions cannot change a new invitation');
const nextSeat=(await shared()).seats[0].invitation_id;
assert.notEqual(nextSeat,seat);
assert.equal(await adult.manageCustomerFamilySeat({action:'family_accept',invitationId:nextSeat},member.id),true);
// A re-invited adult has two uses left from the earlier shared and
// independent periods. No counter is reset or seeded for this race.
const paired=await signIn(member);
assert.notEqual(paired.sid,b.sid);
await checkBalance(paired,member,'free',7,2);
await ask(paired,200,'',true,'Spanish');
await preferences(b).withdrawAiConsent(member.id);
await ask(paired,403,'permiso',true,'Spanish');
assert.equal(used(member.id),6);
await preferences(paired).grantAiConsent(member.id);
for(const device of [paired,b])await checkBalance(device,member,'free',7,1);
const beforeRace=accepted;
const lastShared=await Promise.all([ask(b,'last-use','',true),ask(paired,'last-use','',true,'Spanish')]);
assert.equal(lastShared.filter(r=>r==='stopped').length,1);
assert.equal(accepted,beforeRace+1);
for(const device of [paired,b])await checkBalance(device,member,'free',7,0);
// Keep the short burst limiter separate from the daily limit, removal
// and MFA assertions below. Let seven real tokens refill if needed. No
// counter edits or retry of a denied call, even on very fast runners.
const waitMs=Number(sql(`select ceil(greatest(0,(7-tokens)*6000-
 extract(epoch from clock_timestamp()-last_refill_at)*1000))::int
 from public.rate_limit_buckets where identifier='${member.id}' and endpoint='intelligence'`));
assert.ok(Number.isInteger(waitMs)&&waitMs>=0&&waitMs<=43000);
if(waitMs)await delay(waitMs+100);
await ask(paired,429,'límite diario',true,'Spanish');
await ask(b,429,'daily limit',true);
await checkBalance(o,owner,'family',11,11);
await privateChat();
console.log('PASS re-invited Family adult, cross-login consent denial, one shared last use and untouched purchaser allowance');
// Distinguish a temporary lapse from deliberately ending the arrangement.
sql(`update billing_candidate.family_adult_eligibility set verified_at=now()-interval '2 days',
 expires_at=now()-interval '1 day' where membership_id='${m2}'`);
assert.equal((await shared()).review.state,'expired');
assert.equal((await own()).seats[0].invitation_id,nextSeat);
assert.equal(await adult.updateFamilyReview(member.id,m2,'withdraw'),true);
await checkBalance(paired,member,'free',2,0);
await ask(paired,403,'estudio profundo',true,'Spanish');
await privateChat();
ok(await paired.c.auth.signOut({scope:'local'}),'close paired login');
assert.equal((await shared()).review.state,'withdrawn');
await createContent(b,false);
await visibleContent(b,2);
assert.equal((await own()).seats.length,0);
assert.equal(await adult.updateFamilyReview(member.id,m2,'request'),false);
assert.equal(await invite(),false);
await checkBalance(b,member,'free',2,0);
await ask(b,403,'estudio profundo',true,'Spanish');
// Advance the synthetic request timestamp beyond the cooldown. A new
// independent review must not restore consent for the withdrawn seat.
sql(`update billing_candidate.adult_review_requests set requested_at=now()-interval '25 hours'
 where membership_id='${m2}';
 insert into private.app_admins(profile_id,role) values ('${reviewer.id}','APP_OWNER')`);
assert.equal(await adult.updateFamilyReview(member.id,m2,'request'),true);
assert.equal((await shared()).review.state,'pending');
assert.equal(ok(await approve(m2,false),'missing renewed check'),false);
assert.equal(ok(await approve(m2,true),'independent reapproval'),true);
sql(`delete from private.app_admins where profile_id='${reviewer.id}'`);
assert.equal((await shared()).review.state,'approved');
assert.equal((await shared()).seats.length,0);
assert.equal(await adult.manageCustomerFamilySeat({action:'family_accept',invitationId:nextSeat},member.id),false);
await checkBalance(b,member,'free',2,0);
await privateChat();
assert.equal(await invite(),true);
const replacement=(await shared()).seats[0].invitation_id;
assert.match(replacement,uuid);
assert.notEqual(replacement,nextSeat);
await checkBalance(b,member,'free',2,0);
assert.equal(await adult.manageCustomerFamilySeat({action:'family_accept',invitationId:replacement},member.id),true);
await checkBalance(b,member,'free',7,0);
assert.equal(await retire(replacement),true);
await checkBalance(b,member,'free',2,0);
await privateChat();
console.log('PASS withdrawal while expired, independent reapproval, old seat refused, fresh invitation and acceptance without a usage reset');
console.log('PASS actual seat client and Edge, consent withdrawal, cooldown and immediate loss of shared Deep study');
assert.equal(used(member.id),7);
assert.equal(used(owner.id),0);
await ask(o,200,'',true);
assert.equal(used(owner.id),1);
await checkBalance(o,owner,'family',11,10);
console.log('PASS separate Family allowances, invitation, adult acceptance and immediate removal');
function totp(secret) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let value = 0, bits = 0;
  const bytes = [];
  for (const char of secret.replace(/=+$/, '').toUpperCase()) {
    const index = alphabet.indexOf(char);
    assert.ok(index >= 0, 'invalid local TOTP secret');
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) { bytes.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now()/30000)));
  const digest = createHmac('sha1', Buffer.from(bytes)).update(counter).digest();
  return String((digest.readUInt32BE(digest[19] & 15) & 0x7fffffff) % 1000000).padStart(6,'0');
}
sql(`insert into private.app_admins(profile_id,role) values ('${member.id}','APP_OWNER')`);
await ask(b,403,'Deep study',true);
await createContent(b,false);
await verifyFactor(b);
assert.equal((await appFor(b).loadCustomerBillingStatus()).askAllowance,undefined);
await createContent(b,true);
await createContent(b,false,crypto.randomUUID());
async function verifyFactor(device){
const factor=ok(await device.c.auth.mfa.enroll({factorType:'totp',friendlyName:'local test'}),'MFA enrollment');
const wait=30000-Date.now()%30000;
if(wait<4000)await delay(wait+100);
ok(await device.c.auth.mfa.challengeAndVerify({factorId:factor.id,code:totp(factor.totp.secret)}),'MFA challenge');
}
await ask(b,200,'',true);
sql(`update private.app_admins set active=false where profile_id='${member.id}'`);
await ask(b,403,'Deep study',true);
assert.equal(used(member.id),8);
await createContent(b,false);
await visibleContent(b,3);
console.log('PASS new profiles and walks require payment, sharing or current owner MFA, with existing household records preserved');
console.log('PASS owner access requires real second factor and stops on role removal');
// Synthetic normalized observations on this disposable database only. No StoreKit.
let lineage=9700;
for(const product of ['plus.monthly','plus.annual','family.monthly','family.annual']){
 const account=await createAccount(),device=await signIn(account);
 const plan=product.startsWith('plus.')?'personal_plus':'family',limit=plan==='family'?11:7;
 const sku='com.rfgforge.solapath.'+product;
 lineage++;
 await checkBalance(device,account,'free',2,2);
 assert.equal(rpc(`public.billing_bind_purchase('${lineage}','${account.id}','${lineage}',now()-interval '1 second',
  now()-interval '2 seconds','${sku}',now()+interval '1 day')`),'stored');
 await checkBalance(device,account,plan,limit,limit);
 await ask(device,200,'',true);
 await checkBalance(device,account,plan,limit,limit-1);
 assert.equal(rpc(`billing_candidate.record_observation('${lineage}','${account.id}','${lineage}',now(),now(),
  '${sku}',2,now(),false,'Production')`),'stored');
 await ask(device,403,'Deep study',true);
 await checkBalance(device,account,'free',2,1);
 console.log('PASS signed-in app balance and Deep study before and after simulated expiration',product);
}
// Repeat the last-use race with every paid SKU on separate accounts.
// Short-lived test limits stay private to the disposable database.
for(const sku of ['plus.monthly','plus.annual','family.monthly','family.annual']){
 const account=await createAccount(),clients=await Promise.all([signIn(account),signIn(account)]);
 const tier=sku.startsWith('family.')?'family':'personal_plus',cap=tier==='family'?11:7;
 const ref=String(++lineage);
 assert.equal(rpc(`public.billing_bind_purchase('${ref}','${account.id}','${ref}',now()-interval '2 seconds',
  now()-interval '3 seconds','com.rfgforge.solapath.${sku}',now()+interval '1 day')`),'stored');
 sql(`insert into billing_candidate.daily_usage values ('${account.id}',${utcDay}-1,'ask',${cap}),('${account.id}',${utcDay},'ask',${cap-4})`);
 for(const client of clients)await checkBalance(client,account,tier,cap,4);
 const lang=sku.endsWith('annual')?'Spanish':'English';
 await ask(clients[0],'changed-login','',true,lang,'What is hope?',clients[1]);
 assert.equal(used(account.id),cap-3);
 for(const device of clients)await checkBalance(device,account,tier,cap,3);
 await ask(clients[1],'refreshed-login','',true,lang);
 assert.equal(used(account.id),cap-2);
 console.log('PASS replacement login withheld a paid answer, same-login refresh kept it, exactly two uses',sku);
 for(const client of clients)await checkBalance(client,account,tier,cap,2);
 await ask(clients[0],'lost-reply','',true,sku.endsWith('annual')?'Spanish':'English');
 assert.equal(used(account.id),cap-1);
 console.log('PASS lost Ask reply after completion, single request and localized balance guidance',sku);
 for(const client of clients)await checkBalance(client,account,tier,cap,1);
 await preferences(clients[0]).withdrawAiConsent(account.id);
 await ask(clients[1],403,'permiso',true,'Spanish');
 assert.equal(used(account.id),cap-1);
 await preferences(clients[1]).grantAiConsent(account.id);
 const first=accepted;
 const results=await Promise.all(clients.map((device,i)=>ask(device,'last-use','',true,i?'Spanish':'English')));
 assert.equal(results.filter(v=>v==='stopped').length,1);
 assert.equal(accepted,first+1);
 assert.equal(used(account.id),cap);
 for(const client of clients)await checkBalance(client,account,tier,cap,0);
 await ask(clients[0],429,'daily limit',true);
 await ask(clients[1],429,'límite diario',true,'Spanish');
 for(const login of clients)ok(await login.c.auth.signOut({scope:'local'}),'finish race');
 console.log('PASS paid last-use race, consent withdrawal, daily boundary and bilingual exhausted limits',sku);
}
const report=sql(readFileSync(new URL('ask-service-readiness.sql',import.meta.url),'utf8'));
const readings=report.split('\n').filter(s=>s.startsWith('citations|'));
assert.equal(readings.length,3);
assert.ok(readings.every(s=>s.endsWith('|catalog_match')));
for(const [table,column,hidden] of [['source_chunks','source_id','body'],['library_sources','id','private_note'],['library_authors','name','private_note']]){
 for(const c of [client(),o.c])assert.ok((await c.from(table).select(column)).error);
 assert.ok((await admin.from(table).select(hidden)).error);
}
const reader=await createAccount(),testSession=await signIn(reader);
const citation=await ask(testSession,200,'',false,'Spanish','¿Qué es la fe?');
assert.deepEqual(citation.rag_retrieved_source_ids,[testRight.sourceId]);
assert.equal(citation.rag_citations.length,1);
assert.equal(citation.rag_citations[0].display_author,'Synthetic author');
assert.equal(citation.rag_citations[0].display_title,testRight.title);
assert.ok(!JSON.stringify(citation).includes('excluded-marker'));
sql("update public.library_sources set title='Changed edition' where id='local-reviewed'");
const changed=await ask(testSession,200,'',false,'English','What is faith?');
assert.deepEqual(changed.rag_citations,[]);
assert.equal(changed.verification_state,'SOURCES_UNAVAILABLE');
assert.equal(used(reader.id),2);
assert.equal(sql("select count(*) from public.audit_trail where retrieved_source_ids=array['local-reviewed']"),'1');
console.log('PASS metadata-only Spanish citation through Auth, Edge and PostgREST, blocked text and changed-edition rejection');
for(const table of ['ai_usage_log','audit_trail']){
 assert.equal(Number(sql('select count(*) from public.'+table)),accepted);
 const records=sql('select to_jsonb(t) from public.'+table+' t');
 for(const secret of [reader.id,'excluded-marker','¿Qué es la fe?','What is faith?',owner.id,member.id,a.sid,b.sid,o.sid,'What is hope?','A local fixture response.','Bearer '])
  assert.ok(!records.includes(secret),'unexpected private information in '+table);
 const {error}=await o.c.from(table).select('provider');
 assert.ok(error,'direct signed-in access to logs');
}
assert.equal(sql('select count(*) from public.ai_usage_log where user_id is not null or session_id is not null'),'0');
// Install just the two closure tables, profile trigger and reviewed billing
// predicate in this disposable Ask fixture. No deletion RPC is exposed here.
const closure=readFileSync(new URL('customer-closure/session.sql',import.meta.url),'utf8');
const endTables=closure.indexOf('create function account_closure.erase_data(');
const billingGuard=closure.indexOf("do $check$");
assert.ok(endTables>0 && billingGuard>endTables);
sql(['begin;',closure.slice(0,endTables),closure.slice(billingGuard),
 readFileSync(new URL('customer-closure/ask-profile.sql',import.meta.url),'utf8'),
 readFileSync(new URL('customer-closure/ordered-reservation.sql',import.meta.url),'utf8'),'commit;'].join('\n'));
await exerciseCheckout({sql,createAccount,signIn,ask,used,checkBalance});
for(const table of ['ai_usage_log','audit_trail']){
 assert.equal(Number(sql('select count(*) from public.'+table)),accepted);
}
sql('update billing_candidate.purchase_binding_config set enabled=false');
await ask(o,503,'verify your access');
await privateChat();
await visibleContent(b,3);
sql('update billing_candidate.purchase_binding_config set enabled=true');
await checkBalance(o,owner,'family',11,10);
await checkBalance(b,member,'free',2,0);
await privateChat();
await visibleContent(b,3);
sql('update billing_candidate.purchase_binding_config set enabled=false');
console.log('PASS temporary service shutdown and restart preserve paid balance, private chat and household rows with checkout paused');
assert.equal(used(owner.id),1);
console.log('PASS optional record privacy and shutdown with active sessions');
if(migrated){
 assert.equal(sql("select count(*) from public.rate_limit_buckets where identifier='anonymous' and tokens=3.25 and profile_id is null"),'1');
 assert.equal(sql("select count(*) from public.rate_limit_buckets where identifier<>'anonymous' and profile_id is null"),'0');
 console.log('PASS migrated counters stayed linked through Family changes, sentinel preserved');
}
console.log('Real client calls:',requests,'accepted:',accepted,'plus one revoked session check');
