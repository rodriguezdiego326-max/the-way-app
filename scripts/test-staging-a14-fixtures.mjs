import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {FIXTURES} from './run-staging-a14-ci.mjs';
const sql=readFileSync(new URL('../tests/subscriptions/staging-a14-prepare.sql',import.meta.url),'utf8');
const a='71000000-0000-4000-8000-000000000001',r='71000000-0000-4000-8000-000000000002';
async function database(action){
 const db=new PGlite();
 try{
  await db.exec([
   'create schema auth;create schema private;create schema billing_candidate;',
   'create table auth.users(id uuid primary key,email text unique,email_confirmed_at timestamptz,deleted_at timestamptz,banned_until timestamptz,last_sign_in_at timestamptz);',
   'create table auth.sessions(id uuid primary key);create table auth.refresh_tokens(id integer);create table auth.mfa_factors(id uuid primary key);',
   'create table public.profiles(id uuid primary key references auth.users,display_name text,memory_enabled boolean,ai_processing_consent boolean);',
   'create table public.family_profiles(id uuid primary key default gen_random_uuid(),profile_id uuid references public.profiles on delete restrict,family_name text,memory_enabled boolean);',
   "create table public.family_account_memberships(id uuid primary key default gen_random_uuid(),family_profile_id uuid references public.family_profiles on delete cascade,profile_id uuid unique references public.profiles,role text check(role in ('OWNER','ADULT')));",
   "create table private.app_admins(profile_id uuid primary key references public.profiles,role text check(role in ('APP_OWNER','APP_ADMIN')),active boolean);",
   'create table billing_candidate.adult_review_requests(id uuid);create table billing_candidate.adult_review_audit(id uuid);create table billing_candidate.family_adult_eligibility(id uuid);',
   'create table billing_candidate.release_config(enabled boolean);',
   'create function public.billing_release_enabled() returns boolean language sql stable as $$select enabled from billing_candidate.release_config$$;',
   'insert into billing_candidate.release_config values(false);',
  ].join('\n'));
  for(const name of ['purchase_binding_config','feature_enforcement_config','grace_config']){
   await db.exec('create table billing_candidate.'+name+'(singleton boolean primary key,enabled boolean);insert into billing_candidate.'+name+' values(true,false)');
  }
  await db.query('insert into auth.users(id,email,email_confirmed_at) values($1,$2,now()),($3,$4,now())',[a,FIXTURES.applicant,r,FIXTURES.reviewer]);
  await action(db);
 }finally{await db.close();}
}
const counts=async db=>(await db.query('select '+
 '(select count(*)::int from public.profiles) as profiles,'+
 '(select count(*)::int from public.family_profiles) as households,'+
 '(select count(*)::int from public.family_account_memberships) as memberships,'+
 '(select count(*)::int from private.app_admins) as admins')).rows[0];
test('operator fixture SQL creates exactly two owned memberships and one reviewer without editing Auth',()=>database(async db=>{
 const before=(await db.query('select * from auth.users order by id')).rows;
 await db.exec(sql);
 assert.deepEqual(await counts(db),{profiles:2,households:2,memberships:2,admins:1});
 assert.deepEqual((await db.query('select * from auth.users order by id')).rows,before);
 assert.deepEqual((await db.query('select profile_id,role,active from private.app_admins')).rows,[{profile_id:r,role:'APP_OWNER',active:true}]);
 assert.equal((await db.query('select count(*)::int n from public.profiles where memory_enabled or ai_processing_consent')).rows[0].n,0);
}));
test('operator fixture SQL refuses reruns without duplicating or changing prepared data',()=>database(async db=>{
 await db.exec(sql);const before=await counts(db);
 await assert.rejects(db.exec(sql),/existing_a14_state_requires_review/);await db.exec('rollback');
 assert.deepEqual(await counts(db),before);
}));
test('operator fixture SQL refuses unconfirmed, previously used, banned, deleted or unrelated accounts',async()=>{
 for(const mutation of [
  'update auth.users set email_confirmed_at=null',
  'update auth.users set last_sign_in_at=now()',
  "update auth.users set banned_until=now()+interval '1 day'",
  'update auth.users set deleted_at=now()',
  "update auth.users set email='unexpected@example.invalid' where id='"+a+"'",
  "insert into auth.users(id,email,email_confirmed_at) values('71000000-0000-4000-8000-000000000003','extra@example.invalid',now())",
 ]){
  await database(async db=>{
   await db.exec(mutation);const before=(await db.query('select * from auth.users order by id')).rows;
   await assert.rejects(db.exec(sql),/expected_two_fresh_confirmed_fixtures/);await db.exec('rollback');
   assert.deepEqual(await counts(db),{profiles:0,households:0,memberships:0,admins:0});
   assert.deepEqual((await db.query('select * from auth.users order by id')).rows,before);
  });
 }
});
test('operator fixture SQL blocks enabled controls, existing sessions and unknown user triggers',async()=>{
 for(const mutation of [
  'update billing_candidate.release_config set enabled=true',
  'update billing_candidate.purchase_binding_config set enabled=true',
  'update billing_candidate.feature_enforcement_config set enabled=true',
  'update billing_candidate.grace_config set enabled=true',
  "insert into auth.sessions values('71000000-0000-4000-8000-000000000004')",
  "create function public.fixture_trigger() returns trigger language plpgsql as $$begin return new;end$$;create trigger unexpected before insert on public.profiles for each row execute function public.fixture_trigger()",
 ]){
  await database(async db=>{
   await db.exec(mutation);await assert.rejects(db.exec(sql),/release_controls_not_disabled|existing_a14_state_requires_review|unexpected_fixture_trigger/);
   await db.exec('rollback');assert.deepEqual(await counts(db),{profiles:0,households:0,memberships:0,admins:0});
  });
 }
});
