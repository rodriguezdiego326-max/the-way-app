import {assembleStorage} from './staging-ask-change.mjs';
import {disposableStorageTrial,preflight} from './staging-ask-storage.mjs';
import {citationFixture} from './ask-citation-fixture.mjs';
import {prepareLogs} from './ask-log-fixture.mjs';
import {assembleAllowance} from './staging-ask-allowance.mjs';
import {assembleRate} from "./staging-ask-rate.mjs";
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {sqlStatements} from '../../../scripts/assemble-subscription-staging-bootstrap.mjs';
import {assembleAsk} from './staging-ask-assembly.mjs';

// Each test reconstructs the disabled Staging baseline inside a disposable database.
export function checkStagingAsk({test,db,id,rpc}){
 const forward=assembleAsk('forward'),rollback=assembleAsk('rollback');
 const report=sqlStatements(readFileSync(new URL('ask-readiness.sql',import.meta.url),'utf8'))[2].text;
 const rows=async(sql,args=[])=>(await db.query(sql,args)).rows;
 const summary=()=>rows(report);
 const reject=async(sql,reason)=>{
  await db.exec('savepoint before_attempt');
  try{await assert.rejects(db.exec(sql),reason)}
  finally{await db.exec('rollback to before_attempt; release savepoint before_attempt')}
 };
 const inventory=async()=>{
  const data=[];
  for(const {relname} of await rows("select relname from pg_class where relnamespace='billing_candidate'::regnamespace and relkind='r' order by relname")){
   assert.match(relname,/^[a-z_]+$/);
   data.push([relname,await rows('select to_jsonb(r) as item from billing_candidate.'+relname+' r order by to_jsonb(r)::text')]);
  }
  return data;
 };
 const trial=(title,run)=>test('Staging Ask '+title,async()=>{
  await db.exec('begin');
  try{
   await db.exec(`
    update billing_candidate.purchase_binding_config set enabled=false;
    update billing_candidate.grace_config set enabled=false;
    update billing_candidate.feature_enforcement_config set enabled=false;
    create table billing_candidate.customer_sandbox_window(singleton boolean);
    create table billing_candidate.customer_sandbox_receipts(dummy text);
    insert into billing_candidate.customer_sandbox_receipts values ('untouched');
    create table billing_candidate.sandbox_family_grace(dummy text);
    create table billing_candidate.staging_family_apple_sandbox_events(dummy text);
    update billing_candidate.refresh_jobs set state='review',lease_token=null,lease_until=null;
    update billing_candidate.notification_inbox set state='completed',lease_token=null,lease_until=null where kind='reconcile';
    create table public.church_profiles(id uuid primary key);
    insert into auth.users(id) values ('${id(771)}'),('${id(772)}'),('${id(774)}');
    drop function public.billing_checkout_ask_limits();
    drop function billing_candidate.checkout_ask_limits();
    alter default privileges grant execute on functions to anon,authenticated,service_role;
    alter default privileges grant all on tables to anon,authenticated,service_role;
   `);
   const [,query,original]=forward.match(/if \((select encode[^\n]+)\) is distinct from '([a-f0-9]{64})'/);
   const [{fixture}]=await rows('select ('+query+') as fixture');
   assert.notEqual(original,fixture);
   await reject(forward,/unexpected staging fingerprint/);
   await reject(rollback,/unexpected staging fingerprint/);
   // Only the in-memory test copies get a different catalog fingerprint.
   const up=forward.replace(original,fixture),down=rollback.replace(original,fixture);
   const before=await summary();
   assert.equal(before.filter(r=>r.result==='missing').length,7);
   assert.equal(before.filter(r=>r.result==='review_service').length,2);
   await run({up,down,before,fixture,original});
  }finally{await db.exec('rollback')}
 });
 trial('optional balance installs and rolls back only against the expected locked Staging schema',async({up,original,fixture})=>{
  const sql=assembleAllowance('forward'),rollback=assembleAllowance('rollback');
  await reject(sql,/unexpected staging fingerprint/);
  await reject(rollback,/unexpected staging fingerprint/);
  const add=sql.replace(original,fixture),remove=rollback.replace(original,fixture);
  await reject(add,/expected 11 matched/);
  await db.exec(up);
  const data=await inventory();
  await reject(remove,/expected 2 matched/);
  await db.exec(add);
  assert.deepEqual(await inventory(),data);
  await reject(add,/expected 2 missing/);
  await db.exec('grant execute on function public.billing_session_ask_allowance(uuid,uuid,boolean) to authenticated');
  await reject(remove,/expected 2 matched/);
  await db.exec('revoke execute on function public.billing_session_ask_allowance(uuid,uuid,boolean) from authenticated');
  await db.exec('update billing_candidate.purchase_binding_config set enabled=true');
  await reject(remove,/controls or queues not idle/);
  await db.exec('update billing_candidate.purchase_binding_config set enabled=false');
  await db.exec(remove);
  assert.deepEqual(await inventory(),data);
  await db.exec(add);
  assert.deepEqual(await inventory(),data);
 });
 trial('aligns 11 routines and preserves all counters and receipts through rollback',async({up,down,before})=>{
  const data=await inventory();
  await reject(down,/unexpected Ask candidate/);
  await db.exec(up);
  assert.equal((await summary()).filter(r=>r.result==='matched').length,11);
  assert.deepEqual(await inventory(),data);
  await reject(up,/unexpected Ask baseline/);
  await db.exec(down);
  assert.deepEqual(await summary(),before);
  assert.deepEqual(await inventory(),data);
  await db.exec(up);
  assert.deepEqual((await summary()).filter(r=>r.result!=='matched'),[]);
 });
 trial('membership is self-only and inactive, translation and church grants never grant personal Ask',async({up})=>{
  const one=id(771),two=id(772),church=id(773);
  await db.exec(up);
  await db.query('insert into public.profiles(id) values($1),($2)',[one,two]);
  await db.query('insert into public.church_profiles values($1)',[church]);
  await db.query(`insert into private.complimentary_access(profile_id,church_id,scope,active,note) values
   ($1,null,'subscription',true,'fixture'),($2,null,'subscription',false,'fixture'),
   ($2,null,'translation',true,'fixture'),(null,$3,'full',true,'fixture')`,[one,two,church]);
  const preview=async user=>{
   await db.query("select set_config('request.jwt.claim.sub',$1,true)",[user]);
   return (await rpc('select public.get_my_membership_preview_status() p',[],'authenticated'))[0].p;
  };
  assert.deepEqual(await preview(one),{owner:false,subscription:true,translation:false});
  assert.deepEqual(await preview(two),{owner:false,subscription:false,translation:true});
  await db.query('update private.complimentary_access set active=false where profile_id=$1',[one]);
  assert.equal((await preview(one)).subscription,false);
  await reject("set local role anon; select public.get_my_membership_preview_status()",/permission denied/);
  await reject("set local role authenticated; select * from private.complimentary_access",/permission denied/);
  await reject("set local role authenticated; select public.resolve_complimentary_access(null,null,'subscription')",/permission denied/);
  await reject("set local role authenticated; select set_config('request.jwt.claim.sub','',true);select public.get_my_membership_preview_status()",/not_authenticated/);
 });
 trial('disabled reservation never writes and no service caller can pass old owner flags',async({up})=>{
  await db.exec(up);
  const data=await inventory();
  assert.equal((await rpc('select public.billing_checkout_ask_limits() caps'))[0].caps,null);
  assert.equal((await rpc('select public.billing_reserve_session_ask($1,$2,true,true) s',[id(771),id(772)]))[0].s,'disabled');
  for(const fn of ['public.billing_reserve_ask','billing_candidate.reserve_ask'])
   await reject('set local role service_role; select '+fn+'(null,true,true,true)',/permission denied/);
  for(const role of ['anon','authenticated']){
   await reject('set local role '+role+'; select public.billing_reserve_session_ask(null,null,true,true)',/permission denied/);
   await reject('set local role '+role+'; select public.billing_checkout_ask_limits()',/permission denied/);
  }
  assert.deepEqual(await inventory(),data);
 });
 trial('refuses changed grants, controls and startup during a Sandbox window',async({up,before})=>{
  for(const [sql,reason] of [
   ['update billing_candidate.grace_config set enabled=true',/controls or queues/],
   ['update billing_candidate.purchase_binding_config set enabled=true',/controls or queues/],
   ['insert into billing_candidate.customer_sandbox_window values(true)',/controls or queues/],
   ['grant execute on function public.billing_reserve_ask(uuid,boolean,boolean,boolean) to authenticated',/unexpected Ask baseline/],
   ['grant usage on schema private to anon',/unexpected preview authority/],
   ['create table private.complimentary_access(id uuid)',/grant table already present/]
  ]){
   await db.exec('savepoint scenario; '+sql);
   await reject(up,reason);
   await db.exec('rollback to scenario; release savepoint scenario');
   assert.deepEqual(await summary(),before);
  }
 });
 trial('atomic failure and rollback protect a changed or populated grant table',async({up,down,before})=>{
  await reject(up.replace('execute $ddl$create function billing_candidate.reserve_session_ask', "raise exception 'halt here'; execute $ddl$create function billing_candidate.reserve_session_ask"),/halt here/);
  assert.deepEqual(await summary(),before);
  await reject(up.replace("then return 'disabled'","then return 'unqualified'"),/unexpected Ask candidate/);
  await db.exec(up);
  await db.exec('savepoint changed; grant select on private.complimentary_access to service_role');
  await reject(down,/private and empty/);
  await db.exec('rollback to changed; release savepoint changed');
  await db.query('insert into public.profiles(id) values($1)',[id(774)]);
  await db.query("insert into private.complimentary_access(profile_id,scope,note) values ($1,'subscription','fixture')",[id(774)]);
  await reject(down,/private and empty/);
  assert.equal((await rows('select count(*) n from private.complimentary_access'))[0].n,1);
 });
 const reportRate=async()=>{
  const inventory=sqlStatements(readFileSync(new URL('ask-service-readiness.sql',import.meta.url),'utf8'))[2].text;
  return (await rows(inventory)).find(x=>x.relation==='rate_limit_buckets').result;
 };
 const rateTrial=(title,run)=>trial('request counter '+title,async({up,original,fixture})=>{
  const setup=assembleRate('forward'),revert=assembleRate('rollback');
  await reject(setup,/unexpected staging fingerprint/);
  const install=setup.replace(original,fixture),undo=revert.replace(original,fixture);
  await reject(install,/unexpected Ask functions/);
  await db.exec(up);
  await reject(install,/unexpected service authority/);
  await db.exec('alter role service_role bypassrls');
  assert.equal(await reportRate(),'missing');
  const originalRows=await inventory();
  await db.exec(install);
  assert.equal(await reportRate(),'catalog_match');
  await run({install,undo,fixture,original});
  assert.deepEqual(await inventory(),originalRows);
 });
 rateTrial('read-only preflight and five-relation rehearsal preserve billing, history and account controls',async({fixture,original})=>{
  const report=sqlStatements(preflight)[2].text;
  const evaluate=async()=> (await rows(report.replace(original,fixture)))[0];
  assert.equal((await rows(report))[0].staging_match,false);
  assert.equal((await evaluate()).prerequisites,false);
  // Only change the two positive matches in the disposable copy. Retain
  // the original project refusal and exercise the opt-in separately.
  const parts=disposableStorageTrial().split(original);
  assert.equal(parts.length,4);
  const install=parts[0]+original+parts.slice(1).join(fixture);
  await reject(install,/disposable database required/);
  await db.exec("set local solapath.fixture='disposable-ask-storage'");
  await reject(install,/unexpected Ask storage state/);
  await db.exec(assembleAllowance('forward').replace(original,fixture));
  await db.exec(`alter table public.profiles add column ai_processing_consent boolean,
    add column ai_processing_consent_version text,add column memory_enabled boolean;
    alter table public.profiles enable row level security;
    revoke select on public.profiles from public,service_role;
    grant select(id,ai_processing_consent,ai_processing_consent_version) on public.profiles to service_role;`);
  assert.equal((await evaluate()).prerequisites,false);
  await reject(install,/unexpected Ask storage state/);
  await db.exec('grant select(memory_enabled) on public.profiles to service_role');
  const baseline=await evaluate();
  assert.deepEqual(baseline,{staging_match:true,controls_idle:true,ask_match:true,readers_match:true,
   service_authority:true,prerequisites:true,missing:5,matched:0});
  for(const change of [
   'update billing_candidate.purchase_binding_config set enabled=true',
   'insert into billing_candidate.customer_sandbox_window values(true)',
   'alter role service_role nobypassrls',
   'create table public.audit_trail(dummy text)',
   'grant execute on function public.billing_session_ask_allowance(uuid,uuid,boolean) to authenticated'
  ])await reject(change+';'+install,/unexpected Ask storage state/);
  await db.exec('savepoint empty_storage;'+install);
  assert.deepEqual(await evaluate(),{...baseline,missing:0,matched:5});
  await reject(install,/unexpected Ask storage state/);
  const log="insert into public.ai_usage_log(provider,model) values('fixture','test')";
  const audit="insert into public.audit_trail(query_id) values('fixture')";
  for(const role of ['anon','authenticated']){
   for(const q of [log,audit,'select title from public.library_sources','select doctrine_tags from public.source_chunks',
    'select name from public.library_authors','select provider from public.ai_usage_log','select query_id from public.audit_trail'])
    await reject('set local role '+role+';'+q,/permission denied/);
  }
  await rpc(log);await rpc(audit);
  for(const q of ['select provider from public.ai_usage_log','select query_id from public.audit_trail',
   'insert into public.ai_usage_log(user_id,provider,model) values(null,\'fixture\',\'test\')',
   'update public.library_sources set verified=true','delete from public.source_chunks','select id from public.source_chunks'])
   await reject('set local role service_role;'+q,/permission denied/);
  const metadata='select source_id,doctrine_tags from public.source_chunks where verified';
  assert.deepEqual(await rpc(metadata),[]);
  await db.exec(`insert into public.library_authors values ('a','Test');
   insert into public.library_sources(id,title,source_type,authority_level,author_id,content_status,copyright_status,license_type)
   values('s','Test','test',1,'a','pending','pending','pending');
   insert into public.source_chunks(source_id,doctrine_tags) values ('s',array['test']);`);
  assert.deepEqual(await rpc(metadata),[]);
  assert.deepEqual(await rpc('select title from public.library_sources where verified and public_domain'),[]);
  assert.equal((await rows('select count(*)::int n from public.ai_usage_log where user_id is null and session_id is null'))[0].n,1);
  await db.exec('rollback to empty_storage;release savepoint empty_storage');
  assert.deepEqual(await evaluate(),baseline);
  // Test the separately guarded Staging migration on this isolated database.
  // Only this test substitutes its temporary database identity.
  const forward=assembleStorage('forward'),rollback=assembleStorage('rollback');
  await reject(forward,/unexpected staging fingerprint/);
  await reject(rollback,/unexpected staging fingerprint/);
  const apply=forward.replaceAll(original,fixture),undo=rollback.replaceAll(original,fixture);
  await reject("insert into billing_candidate.customer_sandbox_window values(true);"+apply,/controls or queues not idle/);
  await reject('create table public.ai_usage_log(id uuid);'+apply,/unexpected staging storage state/);
  await db.exec(apply);
  assert.deepEqual(await evaluate(),{...baseline,missing:0,matched:5});
  await reject(apply,/unexpected staging storage state/);
  await reject("comment on table public.source_chunks is 'other';"+undo,/ownership or shape/);
  await reject('alter table public.audit_trail add column extra text;'+undo,/ownership or shape/);
  await reject('grant select on public.ai_usage_log to authenticated;'+undo,/unexpected staging storage state/);
  await reject(log+';'+undo,/isolated and empty/);
  await reject(audit+';'+undo,/isolated and empty/);
  await reject("insert into public.library_authors values ('x','demo');"+undo,/isolated and empty/);
  assert.deepEqual(await rpc(metadata),[]);
  await db.exec(undo);
  assert.deepEqual(await evaluate(),baseline);
  await reject(undo,/unexpected staging storage state/);
 });
 rateTrial('limits citation reads to required metadata and detects unexpected access',async()=>{
  const report=sqlStatements(readFileSync(new URL('ask-service-readiness.sql',import.meta.url),'utf8'))[2].text;
  const check=async()=> (await rows(report)).filter(r=>r.component==='citations').map(r=>r.result);
  const ok=['catalog_match','catalog_match','catalog_match'];
  assert.deepEqual(await check(),['missing','missing','missing']);
  await db.exec(citationFixture);
  assert.deepEqual(await check(),ok);
  assert.equal((await rpc("select name from public.library_authors where id='local-author'"))[0].name,'Synthetic author');
  await reject('set local role service_role; select body from public.source_chunks',/permission denied/);
  for(const [sql,expected] of [
   ['grant select(body) on public.source_chunks to service_role','review_service'],
   ['grant select on public.source_chunks to authenticated','review_client_access'],
   ['grant update(name) on public.library_authors to service_role','review_service'],
   ['revoke select(license_type) on public.library_sources from service_role','review_service'],
   ['alter table public.source_chunks disable row level security','review_table_security']
  ]){
   await db.exec('savepoint changed_metadata;'+sql);
   assert.ok((await check()).includes(expected));
   await db.exec('rollback to changed_metadata; release savepoint changed_metadata');
  }
  assert.deepEqual(await check(),ok);
 });
 rateTrial('rehearses write-only service logs alongside the disabled billing controls and undoes both tables',async()=>{
  const report=sqlStatements(readFileSync(new URL('ask-service-readiness.sql',import.meta.url),'utf8'))[2].text;
  const logging=async()=> (await rows(report)).filter(r=>['usage','audit'].includes(r.component)).map(r=>r.result);
  const before=await rows(report);
  assert.deepEqual(await logging(),['missing','missing']);
  await db.exec('savepoint log_rehearsal');
  const statements=[];
  prepareLogs(s=>statements.push(s));
  for(const s of statements)await db.exec(s);
  assert.deepEqual(await logging(),['catalog_match','catalog_match']);
  for(const [table,insert] of [
   ['ai_usage_log',"insert into public.ai_usage_log(provider,model) values('fixture','local')"],
   ['audit_trail',"insert into public.audit_trail(query_id) values('synthetic')"]
  ]){
   for(const role of ['anon','authenticated']){
    await reject('set local role '+role+';'+insert,/permission denied/);
    await reject('set local role '+role+'; select * from public.'+table,/permission denied/);
   }
   await rpc(insert);
   await reject('set local role service_role;'+insert+' returning id',/permission denied/);
   for(const op of ['select * from ','delete from '])
    await reject('set local role service_role;'+op+'public.'+table,/permission denied/);
   assert.equal((await rows('select count(*)::int n from public.'+table))[0].n,1);
  }
  for(const key of ['user_id','session_id'])
   await reject("set local role service_role; insert into public.ai_usage_log(provider,model,"+key+") values('fixture','local',null)",/permission denied/);
  for(const [mutation,expected] of [
   ['grant select on public.audit_trail to authenticated','review_client_access'],
   ['grant insert(session_id) on public.ai_usage_log to service_role','review_service'],
   ['revoke insert(provider) on public.ai_usage_log from service_role','review_service'],
   ['alter table public.audit_trail disable row level security','review_table_security']
  ]){
   await db.exec('savepoint changed_log;'+mutation);
   assert.ok((await logging()).includes(expected));
   await db.exec('rollback to changed_log; release savepoint changed_log');
  }
  await db.exec('rollback to log_rehearsal; release savepoint log_rehearsal');
  assert.deepEqual(await rows(report),before);
 });
 rateTrial('restricts access and permits exact balance writes only for the service',async()=>{
  await db.query('insert into public.profiles(id) values($1)',[id(771)]);
  for(const r of ['anon','authenticated']){
   await reject('set local role '+r+';select tokens from public.rate_limit_buckets',/permission denied/);
   await reject('set local role '+r+';update public.rate_limit_buckets set tokens=20',/permission denied/);
  }
  const insert="insert into public.rate_limit_buckets(identifier,endpoint,tokens,last_refill_at) values($1,'intelligence',19,now()) returning tokens";
  assert.equal(Number((await rpc(insert,[id(771)]))[0].tokens),19);
  const update="update public.rate_limit_buckets set tokens=18.001234,last_refill_at=now() where identifier=$1 and endpoint='intelligence' and tokens=19 returning tokens";
  assert.equal(Number((await rpc(update,[id(771)]))[0].tokens),18.001234);
  assert.deepEqual(await rpc(update,[id(771)]),[]);
  for(const query of ['delete from public.rate_limit_buckets','update public.rate_limit_buckets set identifier=null','select profile_id from public.rate_limit_buckets'])
   await reject('set local role service_role;'+query,/permission denied/);
 });
 rateTrial('blocks duplicates, invalid values and rollback over real state',async({install,undo})=>{
  await reject(install,/already present/);
  await db.query('insert into public.profiles(id) values($1)',[id(771)]);
  const insert="insert into public.rate_limit_buckets(identifier,endpoint,tokens,last_refill_at) values('"+id(771)+"','intelligence',19,now())";
  await reject(insert.replace(id(771),id(772)),/foreign key/);
  await reject(insert.replace('intelligence','other'),/check constraint/);
  await reject(insert.replace(id(771),id(771).toUpperCase()),/check constraint/);
  await db.exec(insert);
  await reject(insert,/duplicate key/);
  for(const value of ['-1','21',"'NaN'"])
   await reject('update public.rate_limit_buckets set tokens='+value,/check constraint/);
  await reject(undo,/unexpected or populated/);
  await db.query('delete from public.profiles where id=$1',[id(771)]);
  assert.deepEqual(await rows('select * from public.rate_limit_buckets'),[]);
  await db.exec(undo);
  assert.equal(await reportRate(),'missing');
  await db.exec(install);
 });
 rateTrial('detects column grants, lost precision, duplicate risk and open checkout',async({undo})=>{
  for(const [change,expected] of [
   ['grant select(tokens) on public.rate_limit_buckets to authenticated','review_client_access'],
   ['grant update(identifier) on public.rate_limit_buckets to service_role','review_service'],
   ['alter table public.rate_limit_buckets alter column tokens type integer','review_bucket_precision'],
   ['alter table public.rate_limit_buckets drop constraint rate_limit_buckets_pkey','review_bucket_uniqueness'],
  ]){
   await db.exec('savepoint before_change;'+change);
   assert.equal(await reportRate(),expected);
   await reject(undo,/unexpected or populated/);
   await db.exec('rollback to before_change; release savepoint before_change');
  }
  await db.exec('insert into billing_candidate.customer_sandbox_window values(true)');
  await reject(undo,/controls or queues not idle/);
  await db.exec('delete from billing_candidate.customer_sandbox_window');
 });
}
