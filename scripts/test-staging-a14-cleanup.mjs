import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {buildBootstrap,sqlStatements} from './assemble-subscription-staging-bootstrap.mjs';
import {FIXTURES} from './run-staging-a14-ci.mjs';

const read=p=>readFileSync(new URL('../tests/subscriptions/'+p,import.meta.url),'utf8');
const cleanup=read('staging-a14-cleanup.sql'),prepare=read('staging-a14-prepare.sql');
const applicant='72000000-0000-4000-8000-000000000001';
const reviewer='72000000-0000-4000-8000-000000000002';
const extra='72000000-0000-4000-8000-000000000003';
const tables=['auth.users','auth.sessions','auth.refresh_tokens','auth.mfa_factors',
 'public.profiles','public.family_profiles','public.family_account_memberships',
 'public.family_members','public.family_walks','public.family_invitations','private.app_admins',
 'billing_candidate.adult_review_requests','billing_candidate.adult_review_audit',
 'billing_candidate.family_adult_eligibility','billing_candidate.family_seats',
 'billing_candidate.daily_usage','billing_candidate.purchase_binding_config',
 'billing_candidate.feature_enforcement_config','billing_candidate.grace_config',
 'billing_candidate.release_config','storage.objects'];

function reviewed(sql=cleanup,{commit=false,project='axlfbhiedcrefyffmfvs',age='0 minutes'}={}){
 const withContext=sql.replace('BEGIN;','BEGIN;\n'+
  "SET LOCAL solapath.a14_cleanup_project='"+project+"';\n"+
  "SET LOCAL solapath.a14_cleanup_approval='A14-RUN16-APP-FIXTURES-ONLY';\n"+
  "SELECT set_config('solapath.a14_cleanup_reviewed_at',(clock_timestamp()-interval '"+age+"')::text,true);\n");
 return commit?withContext.replace(/ROLLBACK;\s*$/,'COMMIT;'):withContext;
}

async function database(action){
 const db=new PGlite();
 try{
  await db.exec(`create schema auth;create schema private;create schema billing_candidate;create schema storage;
   create function auth.uid() returns uuid language sql stable as $$select null::uuid$$;
   create table auth.users(id uuid primary key,email text unique,email_confirmed_at timestamptz,
    deleted_at timestamptz,banned_until timestamptz,last_sign_in_at timestamptz);
   create table auth.sessions(id uuid primary key,user_id uuid references auth.users);
   create table auth.refresh_tokens(id integer primary key,revoked boolean);
   create table auth.mfa_factors(id uuid primary key,user_id uuid references auth.users,factor_type text,status text);
   create table storage.objects(id uuid primary key default gen_random_uuid(),owner uuid,owner_id text);
   create table billing_candidate.release_config(enabled boolean not null);
   insert into billing_candidate.release_config values(false);
   create function public.billing_release_enabled() returns boolean language sql stable as
    $$select enabled from billing_candidate.release_config$$;`);
  // Real reviewed application table/constraint definitions, not copies of cleanup logic.
  const foundation=sqlStatements(buildBootstrap().sql).map(s=>s.text)
   .filter(s=>/^create\s+table\b|^alter\s+table\b/i.test(s));
  await db.exec(foundation.join('\n'));
  await db.exec('alter table public.profiles add constraint profiles_id_auth_users_fkey foreign key(id) references auth.users(id) on delete cascade');
  const needed=new Set(['purchase_binding_config','grace_config','feature_enforcement_config',
   'family_adult_eligibility','family_seats','daily_usage','adult_review_requests','adult_review_audit']);
  for(const path of ['purchase-ownership-binding.sql','billing-grace-ledger.sql',
   'release-host/family-memberships.sql','release-host/usage-family-api.sql','release-host/feature-adult-review.sql']){
   for(const {text} of sqlStatements(read(path))){
    const match=text.match(/^create\s+table\s+billing_candidate\.([a-z_]+)/i);
    if(match&&needed.has(match[1])){await db.exec(text);needed.delete(match[1]);}
   }
  }
  assert.equal(needed.size,0,'source table missing');
  for(const path of ['purchase-ownership-binding.sql','billing-grace-ledger.sql','release-host/feature-adult-review.sql']){
   for(const {text} of sqlStatements(read(path))){
    if(/^insert\s+into\s+billing_candidate\.(purchase_binding_config|grace_config|feature_enforcement_config)\b/i.test(text))await db.exec(text);
   }
  }
  await db.query('insert into auth.users(id,email,email_confirmed_at) values($1,$2,now()),($3,$4,now())',
   [applicant,FIXTURES.applicant,reviewer,FIXTURES.reviewer]);
  await db.exec(prepare);
  await db.exec(`update auth.users set last_sign_in_at=clock_timestamp();
   insert into auth.mfa_factors select gen_random_uuid(),id,'totp','verified' from auth.users;
   insert into billing_candidate.adult_review_requests(membership_id,account_id)
    select id,profile_id from public.family_account_memberships;
   insert into auth.refresh_tokens values(1,true);`);
  await action(db);
 }finally{await db.close();}
}

async function snapshot(db){
 const result={};
 for(const table of tables)result[table]=(await db.query('select to_jsonb(t) as row from '+table+' t order by to_jsonb(t)::text')).rows;
 return result;
}
async function rejected(db,sql,pattern){
 const before=await snapshot(db);
 await assert.rejects(db.exec(sql),pattern);
 await db.exec('rollback');
 assert.deepEqual(await snapshot(db),before,'a rejected cleanup changed data');
}

test('cleanup source defaults to rollback and has no Auth/profile/credential deletion or external execution',()=>{
 assert.match(cleanup,/ROLLBACK;\s*$/);
 assert.doesNotMatch(cleanup,/\b(?:truncate|drop|copy|grant|revoke)\s|\b(?:http|net)\s*\.|\b(?:insert\s+into|update|delete\s+from)\s+(?:auth\.|public\.profiles\b|storage\.)/i);
 assert.equal((cleanup.match(/DELETE FROM /g)||[]).length,4);
});
test('missing explicit review context fails before cleanup',()=>database(db=>rejected(db,cleanup,/a14_cleanup_review_context_required/)));
test('wrong project context fails closed',()=>database(db=>rejected(db,reviewed(cleanup,{project:'unapproved-project'}),/a14_cleanup_review_context_required/)));
test('stale review context fails closed',()=>database(db=>rejected(db,reviewed(cleanup,{age:'16 minutes'}),/a14_cleanup_review_context_required/)));
test('future review context fails closed',()=>database(db=>rejected(db,reviewed(cleanup,{age:'-2 minutes'}),/a14_cleanup_review_context_required/)));
test('default preview reaches cleanup postconditions and rolls back every fixture',()=>database(async db=>{
 const before=await snapshot(db);const result=await db.exec(reviewed());
 const receipt=result.flatMap(r=>r.rows??[]).find(r=>r.result?.scope==='a14_application_fixture_cleanup_result')?.result;
 assert.deepEqual(receipt,{scope:'a14_application_fixture_cleanup_result',auth_users:2,profiles:2,mfa_factors:2,sessions:0,
  households:0,memberships:0,registry_rows:0,review_requests:0,accounts_deleted:false,credentials_deleted:false});
 assert.deepEqual(await snapshot(db),before);
}));
test('approved local commit removes only seven application rows, preserving Auth and profiles byte for byte',()=>database(async db=>{
 const before=await snapshot(db);await db.exec(reviewed(cleanup,{commit:true}));const after=await snapshot(db);
 const expected={...before,'billing_candidate.adult_review_requests':[],'private.app_admins':[],
  'public.family_account_memberships':[],'public.family_profiles':[]};
 assert.deepEqual(after,expected);
 await rejected(db,reviewed(cleanup,{commit:true}),/a14_cleanup_application_fixture_changed/);
}));

const driftCases=[
 ['extra identity',`insert into auth.users(id,email,email_confirmed_at) values('${extra}','unrelated@example.invalid',now())`,'fixture_identity'],
 ['changed account identity',`update auth.users set email='unexpected@example.invalid' where id='${applicant}'`,'fixture_identity'],
 ['unconfirmed account',`update auth.users set email_confirmed_at=null where id='${applicant}'`,'fixture_identity'],
 ['banned account',`update auth.users set banned_until=now()+interval '1 day' where id='${applicant}'`,'fixture_identity'],
 ['active session',`insert into auth.sessions values('${extra}','${applicant}')`,'auth_state'],
 ['live refresh token','insert into auth.refresh_tokens values(2,false)','auth_state'],
 ['unknown refresh revocation','insert into auth.refresh_tokens values(2,null)','auth_state'],
 ['missing TOTP',`delete from auth.mfa_factors where user_id='${applicant}'`,'auth_state'],
 ['unverified TOTP',"update auth.mfa_factors set status='unverified'",'auth_state'],
 ['changed profile marker',"update public.profiles set display_name='retained data'",'application_fixture'],
 ['enabled memory','update public.profiles set memory_enabled=true','application_fixture'],
 ['changed household marker',"update public.family_profiles set family_name='retained data'",'application_fixture'],
 ['household study content',"update public.family_profiles set current_study='keep this study'",'application_fixture'],
 ['changed household owner',`update public.family_profiles set profile_id='${reviewer}' where profile_id='${applicant}'`,'application_fixture'],
 ['changed membership',"update public.family_account_memberships set role='ADULT'",'application_fixture'],
 ['changed reviewer role',"update private.app_admins set role='APP_ADMIN'",'application_fixture'],
 ['reviewed request',"update billing_candidate.adult_review_requests set state='approved',reviewed_at=now()",'review_state'],
 ['cross-account request',`update billing_candidate.adult_review_requests set account_id='${reviewer}' where account_id='${applicant}'`,'review_state'],
 ['family content',"insert into public.family_members(family_profile_id) select id from public.family_profiles limit 1",'unexpected_dependent_data'],
 ['family walk',"insert into public.family_walks(family_profile_id,topic,passage_reference) select id,'keep','keep' from public.family_profiles limit 1",'unexpected_dependent_data'],
 ['invitation',"insert into public.family_invitations(family_profile_id,invite_code) select id,repeat('x',32) from public.family_profiles limit 1",'unexpected_dependent_data'],
 ['audit evidence',"insert into billing_candidate.adult_review_audit(membership_id,account_id,action) select id,profile_id,'approved' from public.family_account_memberships limit 1",'unexpected_dependent_data'],
 ['eligibility evidence',"insert into billing_candidate.family_adult_eligibility(membership_id,account_id,expires_at) select id,profile_id,now()+interval '1 day' from public.family_account_memberships limit 1",'unexpected_dependent_data'],
 ['storage ownership',`insert into storage.objects(owner,owner_id) values('${applicant}','${applicant}')`,'unexpected_dependent_data'],
 ['unknown trigger',"create function public.cleanup_trigger() returns trigger language plpgsql as $$begin return old;end$$;create trigger extra before delete on public.family_profiles for each row execute function public.cleanup_trigger()",'unexpected_trigger_or_rule'],
 ['unknown rewrite rule',"create rule cleanup_rule as on delete to public.family_profiles do instead nothing",'unexpected_trigger_or_rule'],
 ['unknown cascade dependency','create table public.extra_dependency(id uuid references public.family_profiles(id) on delete cascade)','foreign_key_contract'],
 ['changed FK action','alter table public.family_profiles drop constraint family_profiles_profile_id_fkey;alter table public.family_profiles add constraint family_profiles_profile_id_fkey foreign key(profile_id) references public.profiles(id) on delete cascade','foreign_key_contract'],
 ['missing profile/Auth dependency','alter table public.profiles drop constraint profiles_id_auth_users_fkey','foreign_key_contract'],
];
for(const [label,mutation,reason] of driftCases){
 test('cleanup rejects '+label+' and preserves every existing row',()=>database(async db=>{
  await db.exec(mutation);await rejected(db,reviewed(cleanup,{commit:true}),new RegExp('a14_cleanup_'+reason));
 }));
}
for(const table of ['release_config','purchase_binding_config','feature_enforcement_config','grace_config']){
 test('cleanup rejects enabled '+table,()=>database(async db=>{
  await db.exec('update billing_candidate.'+table+' set enabled=true');
  await rejected(db,reviewed(cleanup,{commit:true}),/a14_cleanup_controls_not_disabled/);
 }));
}
test('late row-count failure rolls back earlier deletes atomically',()=>database(async db=>{
 const faulty=cleanup.replace("IF removed<>1 THEN RAISE EXCEPTION 'a14_cleanup_row_count_mismatch'",
  "IF removed<>0 THEN RAISE EXCEPTION 'a14_cleanup_row_count_mismatch'");
 assert.notEqual(faulty,cleanup);
 await rejected(db,reviewed(faulty,{commit:true}),/a14_cleanup_row_count_mismatch/);
}));
