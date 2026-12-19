import {query as legacyCatalog,sessionCatalog} from './deletion-catalog.mjs';
// Real Auth and HTTP, disposable local accounts only. No live service settings.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {randomBytes,createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {setTimeout as delay} from 'node:timers/promises';
import {createClient} from '@supabase/supabase-js';
import {buildBootstrap} from '../../../scripts/assemble-subscription-staging-bootstrap.mjs';
import {buildDeletionExtension} from '../../../scripts/assemble-deletion-extension.mjs';
import {reviewedFamilyTrigger} from './current-family-fixtures.mjs';
import {rateDDL} from './staging-ask-rate.mjs';

const origin='http://127.0.0.1:54321';
const {API_URL,ANON_KEY,SERVICE_ROLE_KEY,GITHUB_RUN_ID,RUNNER_ENVIRONMENT}=process.env;
assert.equal(API_URL,origin);
assert.equal(RUNNER_ENVIRONMENT,'github-hosted');
assert.match(GITHUB_RUN_ID,/^\d+$/);
assert.ok(ANON_KEY&&SERVICE_ROLE_KEY);
const sql=input=>execFileSync('docker',['exec','-i','supabase_db_deletionlocal'+GITHUB_RUN_ID,
 'psql','-X','-qAt','-v','ON_ERROR_STOP=1','-U','postgres','-d','postgres'],
 {input,encoding:'utf8',timeout:30000}).trim();
const candidate=readFileSync(process.argv[2],'utf8');
const bootstrap=buildBootstrap().sql;
const deletion=buildDeletionExtension({withTranslation:true});
const sha=s=>createHash('sha256').update(s).digest('hex');
assert.equal(sha(candidate),'5dc3cbdd12d59c895a13a100a8a39be26f290e1319412f192241aa1998d111ce');
assert.equal(sha(bootstrap),'7204e87872adddbcc9e8b1db508f9e5dc2689ba04ff456703f215b3fffc50f3a');
assert.equal(deletion.sha256,'cc07501a4f241100ad4b5a1afe8634faf4177f496ff63b2c63a29b87f02db12e');
const customer=process.env.SOLAPATH_CUSTOMER_CLOSURE==='1';
const sessionGuard=customer?readFileSync(new URL('./customer-closure/session.sql',import.meta.url),'utf8'):'';
sql(['begin;',bootstrap,candidate,deletion.sql,sessionGuard,
 'alter table public.rate_limit_buckets rename to historical_buckets;',rateDDL,
 "notify pgrst,'reload schema';commit;"].join('\n'));
assert.equal(sql('select public.billing_release_enabled()'),'f');
// The baseline retains the original single-trigger check. Only the paired
// customer fixture also requires this exact profile trigger and its body.
const reviewedClosureTriggers=reviewedFamilyTrigger.replace('count(*)=1 and count(*) filter(where',`
 count(*)=2 and count(*) filter(where
  t.tgrelid='public.profiles'::regclass and t.tgname='prevent_closed_profile_return'
  and t.tgenabled='O' and t.tgtype=21 and t.tgnargs=0 and t.tgqual is null and t.tgconstraint=0
  and t.tgoldtable is null and t.tgnewtable is null and cardinality(t.tgattr)=1
  and exists(select from pg_attribute a where a.attrelid=t.tgrelid and a.attnum=any(t.tgattr)
    and not a.attisdropped and a.attname='id')
  and p.oid=to_regprocedure('account_closure.check_new_profile()')
  and p.prorettype='trigger'::regtype and p.prosecdef and p.provolatile='v'
  and p.proowner='postgres'::regrole and p.proconfig=array['search_path=""','lock_timeout=3s']
  and p.prolang=(select oid from pg_language where lanname='plpgsql')
  and encode(sha256(convert_to(p.prosrc,'UTF8')),'hex')='e873d768b592f0349ccd3a4bf0fb26f0388e95cb97f96e348ba4fc8d283a5ab4'
  and not exists(select from unnest(array['anon','authenticated','service_role']) r
    where has_function_privilege(r,p.oid,'execute'))
 )=1 and count(*) filter(where`);
assert.notEqual(reviewedClosureTriggers,reviewedFamilyTrigger);
const expectedTriggers=customer?reviewedClosureTriggers:reviewedFamilyTrigger;
if(customer){
 assert.equal(sql('select '+reviewedFamilyTrigger),'f');
 assert.equal(sql('select '+reviewedClosureTriggers.replace('e873d768b592f0349ccd3a4bf0fb26f0388e95cb97f96e348ba4fc8d283a5ab4','changed')),'f');
 assert.equal(sql('begin; alter table public.profiles disable trigger prevent_closed_profile_return; select '+reviewedClosureTriggers+'; rollback;'),'f');
}

// Check the same catalog query as Staging, before creating any login.
// Vary only the expected result inputs. Neither probe changes a permission.
const catalogRows=query=>sql(query).split('\n').map(row=>row.split('|').slice(1));
const deletionCatalog=customer?sessionCatalog:legacyCatalog;
if(customer)assert.ok(catalogRows(legacyCatalog).every(row=>row.at(-1)==='review_permissions'));
const baseline=catalogRows(deletionCatalog);
for(const [index,[direct,total,ready,absent,review,rpc]] of baseline.entries()){
 assert.equal(direct,index===0?'t':'f');
 assert.equal(Number(total),index===0?59:3);
 assert.equal(absent,'');
 assert.equal(Number(ready)+(review?review.slice(1,-1).split(',').length:0),Number(total));
 assert.equal(rpc,'definition_match_only');
}
assert.equal(baseline.length,2);
const wrongBody=deletionCatalog.replace(/'[0-9a-f]{64}'/,"'changed'");
assert.ok(catalogRows(wrongBody).every(row=>row.at(-1)==='review_definition'));
const missing=catalogRows(deletionCatalog.replace("('ask_messages',true)","('absent_in_fixture',true)"));
assert.equal(missing[0][3],'{absent_in_fixture}');
assert.ok(catalogRows(deletionCatalog.replace('public.delete_account_data(uuid,text)','public.absent_in_fixture(uuid,text)')).every(row=>row.at(-1)==='absent'));
console.log('PASS catalog matched 59 direct and 3 related relations and the deletion function, then detected missing inputs and changed expected body');
console.log('PASS verified bootstrap, current ledger, deletion RPC and current Ask counter installed');
// Reuse the real grant resolver against the full church_profiles table.
if(customer){
 const ask=[];
 const {installAskFixture}=await import('./ask-session-checks.mjs');
 await installAskFixture(stmt=>ask.push(stmt.replace(/^create table public\.church_profiles\(id uuid primary key\);/,'')));
 const read=file=>readFileSync(new URL(file,import.meta.url),'utf8');
 const input=read('family-closure-local.sql');
 assert.ok(input.trimEnd().endsWith('rollback;'));
 assert.doesNotMatch(input,/\bcommit\s*;|delete from auth\./i);
 const proof=JSON.parse(sql(input.replace('begin;',()=>['begin;',...ask,read('ask-allowance.sql')].join('\n'))));
 assert.equal(Object.keys(proof).length,24);
 assert.ok(Object.values(proof).every(v=>v===true));
 assert.equal(sql(`select (select count(*) from auth.users),(select count(*) from account_closure.in_flight),
  (select count(*) from public.account_deletion_audit),(select count(*) from billing_candidate.lineages),
  (select count(*) from billing_candidate.daily_usage),public.billing_release_enabled(),
  to_regprocedure('public.billing_session_ask_allowance(uuid,uuid,boolean)') is null`),'0|0|0|0|0|f|t');
 console.log('PASS isolated cross-service rollback',Object.keys(proof).length,JSON.stringify(proof));
}
await delay(2000);
const client=(key=ANON_KEY)=>createClient(origin,key,{auth:{autoRefreshToken:false,persistSession:false,detectSessionInUrl:false}});
const admin=client(SERVICE_ROLE_KEY);
const ok=({error,data},action)=>{if(error)throw Error(action+' failed, status '+error.status);return data};
async function login(credentials){
 const c=client();
 const {session}=ok(await c.auth.signInWithPassword(credentials),'local login');
 return {c,token:session.access_token};
}
async function create(mark){
 const credentials={email:crypto.randomUUID()+'@example.invalid',password:randomBytes(30).toString('hex')};
 const {user:{id}}=ok(await admin.auth.admin.createUser({...credentials,email_confirm:true,
  app_metadata:mark?{solapath_fixture:'deletion-v1'}:{}}),'create');
 assert.match(id,/^[a-f0-9-]{36}$/);
 sql(`insert into public.profiles(id,display_name) values('${id}','Test');
 insert into public.rate_limit_buckets(identifier,endpoint,tokens,last_refill_at) values('${id}','intelligence',17.123456,now());
 insert into billing_candidate.daily_usage values('${id}',current_date,'ask',2);
 insert into public.ai_usage_log(session_id,provider,model) values('${id}','test','fixture');
 insert into public.ai_usage_log(user_id,provider,model) values('${id}','test','fixture');`);
 return {id,credentials,...await login(credentials)};
}
const account=await create(!customer),peer=await create(false),other=await login(account.credentials);
// Model a question with a lost reply, a separate archived chat and two
// Memory choices for each account. Never emit content or account keys.
function seedPrivate(id,tag){
 sql(`insert into public.ask_conversations(user_id,title,archived_at)
       values ('${id}','${tag}-pending',null),('${id}','${tag}-archived',now());
      insert into public.ask_messages(conversation_id,user_id,role,body)
       select id,user_id,'user',title from public.ask_conversations where user_id='${id}';
      insert into public.ask_messages(conversation_id,user_id,role,body,structured_payload)
       select id,user_id,'assistant','${tag}-answer',jsonb_build_object('answer_summary','${tag}-answer')
       from public.ask_conversations where user_id='${id}' and archived_at is not null;
      insert into public.memories(user_id,category,content,active)
       values('${id}','reflection','${tag}-enabled',true),('${id}','reflection','${tag}-disabled',false);`);
}
seedPrivate(account.id,'first-private');
seedPrivate(peer.id,'second-private');
// This models current usage telemetry without an account or session link.
// It is distinct from the two historical linked records per account.
sql("insert into public.ai_usage_log(provider,model,input_tokens,success) values('offline','unlinked-attempt',21,true)");
const privateDigest=id=>['ask_conversations','ask_messages','memories'].map(table=>{
 const result=sql(`select count(*),coalesce(jsonb_agg(to_jsonb(t) order by id)::text,'[]')
  from public.${table} t where user_id='${id}'`);
 return [Number(result.split('|')[0]),sha(result)];
});
const original=privateDigest(account.id),preserved=privateDigest(peer.id);
for(const digest of [original,preserved])assert.deepEqual(digest.map(row=>row[0]),[2,3,2]);
function verifyPrivate(erased){
 const actual=privateDigest(account.id);
 if(erased)assert.deepEqual(actual.map(row=>row[0]),[0,0,0]);
 else assert.deepEqual(actual,original);
 assert.deepEqual(privateDigest(peer.id),preserved);
 for(const table of ['ask_conversations','ask_messages','memories']){
  assert.equal(sql('select count(*) from public.'+table),String((erased?1:2)*(table==='ask_messages'?3:2)));
 }
 assert.equal(sql("select count(*) from public.ai_usage_log where user_id is null and session_id is null and model='unlinked-attempt'"),'1');
 assert.equal(sql(`select count(*) from public.account_deletion_audit a where
   (to_jsonb(a)-array['id','event','app_version','occurred_at']) <> '{}'::jsonb
   or event is distinct from 'account_deletion' or app_version is distinct from 'unknown'`),'0');
}
verifyPrivate(false);
const state=id=>sql(`select (select count(*) from auth.users where id='${id}'),
 (select count(*) from auth.sessions where user_id='${id}'),
 (select count(*) from public.profiles where id='${id}'),
 (select count(*) from public.rate_limit_buckets where profile_id='${id}'),
 (select count(*) from public.ai_usage_log where user_id='${id}' or session_id='${id}'),
 (select count(*) from billing_candidate.daily_usage where account_id='${id}')`);
const audits=()=>Number(sql('select count(*) from public.account_deletion_audit'));
const intact='1|2|1|1|2|1';
const peerIntact=()=>assert.equal(state(peer.id),'1|1|1|1|2|1');
assert.equal(state(account.id),intact);
async function invoke(token,status,step){
 const r=await fetch(origin+'/functions/v1/delete-account',{method:'POST',redirect:'error',
  headers:{apikey:ANON_KEY,Authorization:'Bearer '+token,'Content-Type':'application/json'},
  body:JSON.stringify({appVersion:'private-marker@example.invalid',userId:peer.id}),signal:AbortSignal.timeout(20000)});
 assert.equal(r.status,status,'delete HTTP '+r.status+', expected '+status);
 const result=await r.json();
 assert.ok(!JSON.stringify(result).includes(peer.id)&&!JSON.stringify(result).includes(account.id));
 if(status===200)assert.deepEqual(result,{ok:true});
 else if(step)assert.deepEqual(result,{ok:false,error:'deletion_failed',step});
 peerIntact();
}
if(!customer)await invoke(peer.token,401);
else {
 const session=actor=>JSON.parse(Buffer.from(actor.token.split('.')[1],'base64url')).session_id;
 for(const actor of [peer,account,other])assert.match(session(actor),/^[a-f0-9-]{36}$/);
 const guard='public.delete_account_for_session_v1(uuid,uuid,text,uuid)';
 assert.equal(sql(`select prosecdef from pg_proc where oid='${guard}'::regprocedure`),'f');
 assert.equal(sql("select has_schema_privilege('authenticated','account_closure','usage'),has_schema_privilege('anon','account_closure','usage')"),'f|f');
 const transient=await login(account.credentials);
 const {signoutFirst,cleanupDuringRetry}=await import('./customer-closure/session-race.mjs');
 await signoutFirst({sql,admin,account:account.id,session:session(transient)});
 assert.equal(state(account.id),intact);
 assert.equal(audits(),0);
 verifyPrivate(false);
 for(const role of ['anon','authenticated','service_role']){
  assert.equal(sql(`select has_function_privilege('${role}','${guard}','EXECUTE'),
    has_function_privilege('${role}','public.delete_account_data(uuid,text)','EXECUTE')`),role==='service_role'?'t|f':'f|f');
 }
 for(const role of ['anon','authenticated','service_role']){
  assert.equal(sql(`select has_function_privilege('${role}','public.release_closure_attempt_v1(uuid,uuid)','EXECUTE'),
    has_table_privilege('${role}','account_closure.in_flight','SELECT,INSERT,UPDATE,DELETE')`),role==='service_role'?'t|f':'f|f');
 }
 for(const role of ['anon','authenticated','service_role']){
  assert.equal(sql(`select has_function_privilege('${role}','account_closure.clean_expired()','EXECUTE')`),'f');
 }
 // Run each operator batch in the same temporary transaction. Keep a
 // live lease on the original test identity and compare all Auth rows.
 await cleanupDuringRetry({sql,account:account.id});
 const sweep=sql(`begin;
  create temp table retired as select gen_random_uuid() id from generate_series(1,103);
  insert into auth.users(id) select id from retired;
  insert into account_closure.in_flight select id,gen_random_uuid(),now()-interval '1 minute' from retired;
  insert into account_closure.in_flight values('${account.id}',gen_random_uuid(),now()+interval '1 hour');
  select account_closure.clean_expired();
  select account_closure.clean_expired();
  select account_closure.clean_expired();
  select count(*),bool_and(account_id='${account.id}') from account_closure.in_flight;
  select count(*) from auth.users join retired using(id);
  rollback;`);
 assert.deepEqual(sweep.split('\n'),['100','3','0','1|t','103']);
 assert.equal(state(account.id),intact);
 assert.equal(audits(),0);
 console.log('PASS private cleanup drained expired attempts in batches of 100 and 3, retained the active attempt and every Auth user');
 const check=(id,sid)=>sql(`begin; set local role service_role;
  select public.delete_account_for_session_v1('${id}','${sid}','unknown',gen_random_uuid()); rollback;`);
 assert.equal(check(account.id,session(peer)),'f');
 assert.equal(check(peer.id,session(account)),'f');
 assert.equal(check(account.id,crypto.randomUUID()),'f');
 sql(`update auth.sessions set not_after=now()-interval '1 second' where id='${session(other)}'`);
 assert.equal(check(account.id,session(other)),'f');
 sql(`update auth.sessions set not_after=null where id='${session(other)}'`);
 sql(`update auth.users set banned_until=now()+interval '1 hour' where id='${account.id}'`);
 assert.equal(check(account.id,session(other)),'f');
 sql(`update auth.users set banned_until=null where id='${account.id}'`);
 assert.equal(check(account.id,session(other)),'t');
 assert.equal(state(account.id),intact);
 verifyPrivate(false);
 console.log('PASS customer-only session RPC, no legacy service grant, cross-account, missing, expired and suspended checks');
}
ok(await other.c.auth.signOut({scope:'local'}),'sign out');
await invoke(other.token,401);
assert.equal(state(account.id),'1|1|1|1|2|1');
assert.equal(audits(),0);
console.log(customer?'PASS ended customer session rejected while the other login remained valid':'PASS unmarked caller and ended session rejected without deletion');
const second=await login(account.credentials);
const pending=async actor=>ok(await actor.c.rpc('my_account_removal_pending_v1'),'my pending removal');
const summary=(state,pending,active_attempt,expired_attempt,no_attempt)=>{
 const query=readFileSync(new URL('customer-closure/pending-summary.sql',import.meta.url),'utf8');
 assert.match(query,/begin read only;/);
 const output=JSON.parse(sql(query));
 assert.deepEqual(output,{state,pending,active_attempt,expired_attempt,no_attempt,inconsistent:0});
};
if(customer){
 summary('QUIET',0,0,0,0);
 assert.equal(await pending(account),false);
 assert.equal(await pending(peer),false);
 assert.ok((await client().rpc('my_account_removal_pending_v1')).error);
 assert.ok((await admin.rpc('my_account_removal_pending_v1')).error);
 assert.ok((await peer.c.rpc('my_account_removal_pending_v1',{account:account.id})).error);
 assert.equal(sql("select prosecdef from pg_proc where oid='public.my_account_removal_pending_v1()'::regprocedure"),'f');
}
const billingAllowed=async(actor,id)=>{
 const session=JSON.parse(Buffer.from(actor.token.split('.')[1],'base64url')).session_id;
 return ok(await admin.rpc('billing_check_active_session',{p_session:session,p_account:id}),'billing session');
};
if(customer)for(const actor of [account,second])assert.equal(await billingAllowed(actor,account.id),true);
assert.equal(state(account.id),intact);
// Create the household with signed-in client calls. Only the paid seat and
// voluntary review state are synthetic. The deletion endpoint remains unchanged.
assert.equal(sql('select '+expectedTriggers),'t');
const one=result=>Array.isArray(result)?result[0]:result;
const family=one(ok(await account.c.rpc('create_family_profile',{p_family_name:'Fixture'}),'create household'));
assert.match(family.id,/^[a-f0-9-]{36}$/);
const invite=one(ok(await account.c.rpc('create_family_invitation',{p_family_profile_id:family.id,p_expires_in_hours:24}),'invite'));
const joined=ok(await peer.c.rpc('accept_family_invitation',{p_code:invite.invite_code}),'join');
assert.equal(joined.status,'joined');
sql(`insert into public.family_members(family_profile_id,nickname) values('${family.id}','Synthetic');
 insert into public.family_walks(family_profile_id,topic,passage_reference) values('${family.id}','Shared','John 1');
 insert into billing_candidate.adult_review_requests(membership_id,account_id)
 select id,profile_id from public.family_account_memberships;
 insert into billing_candidate.family_seats(family_id,purchaser_id,recipient_id,purchaser_membership_id,recipient_membership_id,state,accepted_at)
 select a.family_profile_id,a.profile_id,b.profile_id,a.id,b.id,'accepted',now()
 from public.family_account_memberships a join public.family_account_memberships b using(family_profile_id)
 where a.role='OWNER' and b.role='ADULT';`);
async function verifyHousehold(transferred){
 const expected=transferred?peer.id:account.id;
 const f=ok(await peer.c.from('family_profiles').select('id,profile_id').eq('id',family.id),'read household');
 assert.ok(f.length===1&&f[0].profile_id===expected);
 for(const name of ['family_members','family_walks']){
  const rows=ok(await peer.c.from(name).select('id').eq('family_profile_id',family.id),'read shared items');
  assert.equal(rows.length,1);
 }
 const actual=sql(`select (select count(*) from public.family_account_memberships where role='OWNER' and profile_id='${expected}'),
  (select count(*) from public.family_account_memberships),
  (select count(*) from billing_candidate.family_seats),
  (select count(*) from billing_candidate.family_seats where state='accepted'),
  (select count(*) from billing_candidate.adult_review_requests),
  (select count(*) from billing_candidate.adult_review_requests where account_id='${peer.id}')`);
 assert.equal(actual,transferred?'1|1|0|0|1|1':'1|2|1|1|2|1');
}
// Normalized synthetic observation in this disposable database only.
const bind=holder=>sql(`begin;
 update billing_candidate.purchase_binding_config set enabled=true;
 set local role service_role;
 select public.billing_bind_purchase('91001','${holder}','91002',now(),now()-interval '1 second',
   'com.rfgforge.solapath.family.monthly',now()+interval '1 day');
 reset role;
 update billing_candidate.purchase_binding_config set enabled=false;
 commit;`);
assert.equal(bind(account.id),'stored');
const bindingIntact=()=>assert.equal(sql(`select
 (select count(*) from billing_candidate.lineages where account_id='${account.id}' and original_transaction_id='91001'),
 (select count(*) from billing_candidate.transaction_owners where transaction_id='91002' and original_transaction_id='91001'),
 (select count(*) from billing_candidate.observations where transaction_id='91002' and account_id='${account.id}'),
 (select count(*) from billing_candidate.lineages where account_id='${peer.id}'),
 public.billing_release_enabled()`),'1|1|1|0|f');
bindingIntact();
await verifyHousehold(false);
sql(`create function private.stop_audit() returns trigger language plpgsql as $$begin raise exception 'fixture';end$$;
 create trigger stop_audit before insert on public.account_deletion_audit for each row execute function private.stop_audit();`);
await invoke(account.token,500,'data');
assert.equal(state(account.id),intact);
assert.equal(audits(),0);
await verifyHousehold(false);
bindingIntact();
verifyPrivate(false);
console.log('PASS failed deletion leaves both accounts’ active and archived chats and Memory rows intact');
console.log('PASS late app-data error rolls back profiles, counters and legacy logs');
sql(`drop trigger stop_audit on public.account_deletion_audit;
 create table private.local_hold(id uuid references auth.users(id) on delete restrict);
 insert into private.local_hold values('${account.id}');`);
if(customer){
 const active=()=>sql('select count(*) from account_closure.in_flight');
 assert.equal(sql('select count(*) from account_closure.pending_auth'),'0');
 for(const role of ['anon','authenticated','service_role']){
  assert.equal(sql(`select has_table_privilege('${role}','account_closure.pending_auth','SELECT,INSERT,UPDATE,DELETE'),
   has_function_privilege('${role}','account_closure.check_new_profile()','EXECUTE')`),'f|f');
 }
 assert.equal(active(),'0');
 sql(`insert into account_closure.in_flight values('${account.id}',gen_random_uuid(),now()+interval '90 seconds');
      set role service_role; select public.release_closure_attempt_v1('${account.id}',gen_random_uuid());`);
 assert.equal(active(),'1');
 await invoke(second.token,409);
 assert.equal(audits(),0);
 assert.equal(state(account.id),intact);
 sql("update account_closure.in_flight set expires_at=now()-interval '1 second'");
 console.log('PASS conflicting attempt refused without data loss and incorrect release token ignored');
}
await invoke(account.token,500,'auth');
if(customer){
 summary('REVIEW',1,0,0,1);
 assert.equal(await pending(peer),false);
 const sid=JSON.parse(Buffer.from(second.token.split('.')[1],'base64url')).session_id;
 assert.match(sid,/^[a-f0-9-]{36}$/);
 sql(`update auth.sessions set not_after=now()-interval '1 minute' where id='${sid}'`);
 assert.ok((await second.c.rpc('my_account_removal_pending_v1')).error);
 sql(`update auth.sessions set not_after=null where id='${sid}'`);
 for(const actor of [account,second])assert.equal(await pending(actor),true);
 console.log('PASS self-only removal state, two sessions true, peer false, expired login, anonymous, service and foreign lookup denied');
 for(const actor of [account,second]){
  ok(await actor.c.auth.getUser(),'Auth still present');
  assert.equal(await billingAllowed(actor,account.id),false);
 }
 assert.equal(await billingAllowed(peer,peer.id),true);
 assert.equal(sql(`select count(*),bool_and(account_id='${account.id}') from account_closure.pending_auth`),'1|t');
 for(const actor of [account,second]){
  const result=await actor.c.from('profiles').insert({id:account.id,display_name:'Retry'});
  assert.ok(result.error);
  assert.ok(['PT409','42501'].includes(result.error.code),result.error.code);
  assert.equal(await billingAllowed(actor,account.id),false);
 }
 assert.equal(sql(`select count(*) from public.profiles where id='${account.id}'`),'0');
 console.log('PASS both signed-in sessions failed to recreate the deleted profile after lease release');
 console.log('PASS billing denied both real logins after Auth failure while the survivor remained eligible');
}
if(customer)assert.equal(sql('select count(*) from account_closure.in_flight'),'0');
assert.equal(state(account.id),'1|2|0|0|0|1');
assert.equal(audits(),1);
await verifyHousehold(true);
bindingIntact();
verifyPrivate(true);
console.log('PASS interrupted Auth cleanup already removed pending question, archived answer and enabled and disabled memories from the closed profile');
console.log('PASS Auth interruption leaves daily quota tied to the remaining Auth identity');
sql('drop table private.local_hold');
await invoke(second.token,200);
if(customer){
 summary('QUIET',0,0,0,0);
 assert.equal(await pending(peer),false);
 assert.ok((await second.c.rpc('my_account_removal_pending_v1')).error);
}
if(customer)assert.equal(sql('select count(*) from account_closure.pending_auth'),'0');
assert.equal(state(account.id),'0|0|0|0|0|0');
assert.equal(audits(),2);
await invoke(account.token,401);
await invoke(second.token,401);
assert.equal(audits(),2);
ok(await peer.c.auth.getUser(),'unrelated account still signed in');
assert.equal(sql('select public.billing_release_enabled()'),'f');
await verifyHousehold(true);
assert.equal(sql('select '+expectedTriggers),'t');
console.log('PASS interrupted owner deletion preserved shared data, removed seat and transferred once through retry');
console.log('PASS retry on second session, daily quota erased, both sessions ended, unrelated account preserved');

// A new account with the former email has a different Auth identity.
bindingIntact();
const recreated=ok(await admin.auth.admin.createUser({...account.credentials,email_confirm:true}),'new identity');
assert.notEqual(recreated.user.id,account.id);
if(customer){
 const fresh=await login(account.credentials);
 assert.equal(await billingAllowed(fresh,recreated.user.id),false);
 sql(`insert into public.profiles(id,display_name) values('${recreated.user.id}','New identity')`);
 assert.equal(await billingAllowed(fresh,recreated.user.id),true);
 console.log('PASS Auth cleanup cleared the pending id, same email with a new id permitted profile setup');
}
assert.equal(bind(peer.id),'ownership_conflict');
assert.equal(bind(recreated.user.id),'ownership_conflict');
assert.equal(sql(`select count(*) from billing_candidate.lineages where account_id='${recreated.user.id}'`),'0');
bindingIntact();
await verifyHousehold(true);
verifyPrivate(true);
assert.deepEqual(privateDigest(recreated.user.id).map(row=>row[0]),[0,0,0]);
console.log('PASS retry and return by email keep private records erased, preserve the successor records and retain one unlinked usage event and two limited audit entries');
console.log('PASS prior purchase remains linked after deletion, neither the successor nor a new identity with the old email can claim it');

if(customer){
 const {setupDuringRemoval}=await import('./customer-closure/session-race.mjs');
 const raceLogin=await login(account.credentials);
 const session=JSON.parse(Buffer.from(raceLogin.token.split('.')[1],'base64url')).session_id;
 await setupDuringRemoval({sql,account:recreated.user.id,session});
 summary('IN_PROGRESS',1,1,0,0);
 sql(`update account_closure.in_flight set expires_at=now()-interval '1 minute' where account_id='${recreated.user.id}'`);
 summary('REVIEW',1,0,1,0);
 assert.equal(sql('select account_closure.clean_expired()'),'1');
 summary('REVIEW',1,0,0,1);
 assert.equal(await pending(raceLogin),true);
 assert.equal(await pending(peer),false);
 console.log('PASS aggregate monitor quiet, active, expired, missing lease, retry and cleanup, pending status survived lease expiry');
 peerIntact();
 assert.equal(await billingAllowed(peer,peer.id),true);
 bindingIntact();
}

if(customer)await (await import('./customer-closure/concurrent-access.mjs')).concurrentAccess(sql);
