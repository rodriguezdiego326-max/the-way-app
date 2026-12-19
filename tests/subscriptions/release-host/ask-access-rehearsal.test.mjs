// Disposable PostgreSQL only. Mirror column names and types, not hosted
// content, ownership, policy bodies, defaults or production configuration.
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {legacy,change,snapshot} from './ask-rate-legacy.mjs';
const read=path=>readFileSync(new URL(path,import.meta.url),'utf8');
const readiness=read('ask-service-readiness.sql');
const setup=`
 create role anon;create role authenticated;create role service_role bypassrls;
 create table public.profiles(id uuid primary key);
 insert into public.profiles select gen_random_uuid() from generate_series(1,5);
 create table public.ai_usage_log(
  id uuid primary key default gen_random_uuid(),
  user_id uuid,
  session_id text,
  provider text not null,
  model text not null,
  input_tokens integer,
  output_tokens integer,
  retrieval_operations integer,
  model_cost_usd numeric(10,6),
  request_latency_ms integer,
  success boolean,
  error_code text,
  created_at timestamp with time zone);
 create table public.audit_trail(
  id uuid primary key default gen_random_uuid(),
  query_id text not null,
  model_version text,
  retrieved_source_ids text[],
  validators_passed text[],
  validators_failed text[],
  response_version text,
  provider text,
  confidence_state text,
  source_unavailable boolean,
  warnings text[],
  created_at timestamp with time zone);
 create table public.library_authors(
  id uuid primary key default gen_random_uuid(),
  name text not null,
  birth_year integer,
  death_year integer,
  era text,
  theological_tradition text,
  biography_summary text,
  major_works text[],
  doctrine_specialties text[],
  public_domain_default boolean,
  source_permissions text,
  verified boolean,
  created_at timestamp with time zone,
  updated_at timestamp with time zone);
 create table public.library_sources(
  id uuid primary key default gen_random_uuid(),
  source_type text not null,
  authority_level integer not null,
  title text not null,
  author_id uuid,
  publisher text,
  publication_year integer,
  edition text,
  translator text,
  volume text,
  chapter text,
  section text,
  page_start integer,
  page_end integer,
  source_url text,
  canonical_url text,
  language text,
  copyright_status text,
  license_type text,
  license_notes text,
  public_domain boolean,
  verified boolean,
  verified_by text,
  verification_date date,
  theological_tradition text,
  content_status text,
  perspective_profile text,
  created_at timestamp with time zone,
  updated_at timestamp with time zone);
 create table public.source_chunks(
  id uuid primary key default gen_random_uuid(),
  source_id uuid not null,
  chunk_index integer not null,
  heading text,
  text text not null,
  scripture_references text[],
  doctrine_tags text[],
  theological_tags text[],
  historical_period text,
  token_count integer,
  citation_metadata jsonb,
  verified boolean,
  created_at timestamp with time zone);
`;
const other=['ai_usage_log','audit_trail','library_authors','library_sources','source_chunks'];
const tables=[...other,'rate_limit_buckets'];
const names=other.map(t=>'public.'+t).join(',');
const grants=`
 lock table ${names} in access exclusive mode nowait;
 revoke all on table ${names} from public,anon,authenticated,service_role;
 grant insert(provider,model,input_tokens,output_tokens,retrieval_operations,request_latency_ms,success,error_code)
  on public.ai_usage_log to service_role;
 grant insert(query_id,model_version,retrieved_source_ids,validators_passed,validators_failed,response_version,
  provider,confidence_state,source_unavailable,warnings) on public.audit_trail to service_role;
 grant select(id,name) on public.library_authors to service_role;
 grant select(id,title,source_type,authority_level,author_id,chapter,section,verified,content_status,
  public_domain,copyright_status,license_type) on public.library_sources to service_role;
 grant select(source_id,verified,doctrine_tags) on public.source_chunks to service_role;
`;
test('six regular Ask tables preserve data and policies with restricted service grants',async t=>{
 const db=new PGlite();t.after(()=>db.close());
 await db.exec(setup+legacy+'revoke all on public.rate_limit_buckets from anon;'+other.map(table=>`
  alter table public.${table} enable row level security;
  grant all on public.${table} to authenticated,service_role;
  create policy fixture_read on public.${table} for select to authenticated using(true);`).join('\n')+`
  insert into public.ai_usage_log(provider,model) values ('local','initial');
  insert into public.audit_trail(query_id) values ('initial');
  insert into public.library_authors(name) values ('author');
  insert into public.library_sources(title,source_type,authority_level) values ('fixture','test',1);
  insert into public.source_chunks(source_id,chunk_index,text) select id,1,'private fixture' from public.library_sources;
 `);
 const rows=async()=>Promise.all(tables.map(async table=>(await db.query(table==='rate_limit_buckets'?snapshot:
  'select * from public.'+table+' order by id')).rows));
 const before=await rows();
 const policy=async()=> (await db.query("select polname,polrelid,polcmd,polroles,polqual::text from pg_policy order by polrelid")).rows;
 const original=await policy();
 const inspect=async()=>Object.fromEntries((await db.exec(readiness)).flatMap(x=>x.rows)
  .filter(x=>tables.includes(x.relation)).map(x=>[x.relation,x.result]));
 const expected=status=>Object.fromEntries(tables.map(x=>[x,status]));
 assert.deepEqual(await inspect(),expected('review_client_access'));
 await db.exec('begin;'+change+grants+'rollback;');
 assert.deepEqual(await inspect(),expected('review_client_access'));
 assert.deepEqual(await rows(),before);
 await db.exec('begin;'+change+grants+'commit;');
 assert.deepEqual(await inspect(),expected('catalog_match'));
 assert.deepEqual(await rows(),before);
 assert.deepEqual(await policy(),original);
 for(const role of ['anon','authenticated']){
  await db.exec('set role '+role);
  for(const table of tables)await assert.rejects(db.exec('select * from public.'+table),/permission denied/);
  await db.exec('reset role');
 }
 await db.exec(`set role service_role;
  insert into public.ai_usage_log(provider,model,success) values ('local','new',true);
  insert into public.audit_trail(query_id,source_unavailable) values ('new',true);
  update public.rate_limit_buckets set tokens=7.123456 where identifier<>'anonymous';`);
 for(const [table,field] of [['library_authors','name'],['library_sources','title'],['source_chunks','source_id']])
  assert.equal((await db.query('select '+field+' from public.'+table)).rows.length,1);
 for(const statement of ['select text from public.source_chunks','select license_notes from public.library_sources',
  'select source_permissions from public.library_authors','select * from public.audit_trail','select * from public.ai_usage_log',
  "insert into public.ai_usage_log(provider,model,user_id) values('local','new',null)",
  'delete from public.rate_limit_buckets','select profile_id from public.rate_limit_buckets'])
  await assert.rejects(db.exec(statement),/permission denied/);
 await db.exec('reset role');
 for(const [table,extra] of [['source_chunks','select(text)'],['library_authors','select(era)'],
  ['library_sources','select(license_notes)'],['audit_trail','select(query_id)'],['ai_usage_log','insert(user_id)'],
  ['rate_limit_buckets','update(id)'],['rate_limit_buckets','select(profile_id)'],['rate_limit_buckets','references(created_at)']]){
   await db.exec('grant '+extra+' on public.'+table+' to service_role');
   assert.equal((await inspect())[table],'review_service',extra);
   await db.exec('revoke '+extra+' on public.'+table+' from service_role');
   assert.deepEqual(await inspect(),expected('catalog_match'));
 }
});
