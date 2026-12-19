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
 await db.exec('revoke select(id) on public.rate_limit_buckets from service_role');
 assert.equal((await inspect()).rate_limit_buckets,'review_service');
 await db.exec('grant select(id) on public.rate_limit_buckets to service_role');
 assert.equal((await inspect()).rate_limit_buckets,'catalog_match');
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
  ['rate_limit_buckets','insert(id)'],['rate_limit_buckets','select(created_at)'],
  ['rate_limit_buckets','update(id)'],['rate_limit_buckets','select(profile_id)'],['rate_limit_buckets','references(created_at)']]){
   await db.exec('grant '+extra+' on public.'+table+' to service_role');
   assert.equal((await inspect())[table],'review_service',extra);
   await db.exec('revoke '+extra+' on public.'+table+' from service_role');
   assert.deepEqual(await inspect(),expected('catalog_match'));
 }
});

import {build} from 'esbuild';
import {runInNewContext} from 'node:vm';
const code=(await build({entryPoints:['src/lib/libraryEngine.ts'],bundle:true,write:false,
 platform:'neutral',format:'iife',globalName:'preview',plugins:[{name:'catalog',setup(b){
 b.onResolve({filter:/^(?:\.|@\/lib)\/supabase$/},()=>({path:'catalog',namespace:'local'}));
 b.onLoad({filter:/.*/,namespace:'local'},()=>({contents:'export const supabase=catalog'}));
}}]})).outputFiles[0].text;
const scripture={id:'a',title:'Unrelated title',source_type:'scripture',authority_level:1,verified:true,content_status:'verified'};
const historic={...scripture,id:'b',title:'Pastoral notes',source_type:'historic_theologian',authority_level:4,author_id:'y'};
const passage={id:'c',verified:true,source_id:'b'};
function preview({chunks=[],sources=[scripture,historic],fail='',parent=historic}={}){
 const calls=[];
 const catalog={from(table){
  calls.push(table);
  const respond=data=>table===fail?{error:{message:'private backend detail'}}:{data};
  const chain={select:()=>chain,eq:()=>chain,order:()=>chain,overlaps:()=>chain,textSearch:()=>chain,
   limit:async()=>respond(table==='library_sources'?sources:chunks),
   maybeSingle:async()=>respond(table==='library_authors'?{name:'John Calvin'}:parent)};
  return chain;
 }};
 const {searchLibraryPreview:search}=runInNewContext(code+'\npreview',{catalog});
 return {calls,search};
}
test('owner preview uses one lookup, never writes the query, and excludes unrelated verified records',async()=>{
 const {search,calls}=preview({chunks:[passage, {...passage,verified:false,id:'d',source_id:'a'}]});
 const {answer,retrieval}=await search('providence','all');
 assert.equal(answer.citations.length,1);
 assert.equal(answer.citations[0].source_id,'b');
 assert.equal(answer.confidence,'partially_supported');
 assert.equal(answer.scripture_first,null);
 assert.equal(retrieval.retrieved_sources.length,1);
 assert.equal(calls.filter(x=>x==='library_sources').length,1);
 assert.ok(calls.every(x=>['library_sources','source_chunks','library_authors'].includes(x)));
 assert.ok(!code.includes('retrieval_log'));
});
test('owner preview filters before generating confidence, sections and citations',async()=>{
 const {search}=preview({chunks:[passage]});
 const {answer,retrieval}=await search('providence','scripture');
 assert.equal(answer.citations.length,0);
 assert.equal(answer.historic_voices,null);
 assert.equal(retrieval.citations.length,0);
 assert.equal(answer.confidence,'source_unavailable');
});
test('no match stays empty while an exact verified title remains discoverable',async()=>{
 const {search}=preview();
 assert.equal((await search('inconexo','all')).answer.citations.length,0);
 assert.equal((await search('Pastoral notes','all')).answer.citations[0].source_id,'b');
 const hidden=preview({sources:[scripture],chunks:[passage],parent:{...historic,verified:false}});
 assert.equal((await hidden.search('providence','all')).answer.citations.length,0);
});
for(const fail of ['library_sources','source_chunks','library_authors']){
 test('blocked '+fail+' reports unavailable without exposing the query or provider details',async()=>{
  const {search}=preview({chunks:[passage],fail});
  await assert.rejects(search('providence','all'),e=>e.message==='library_unavailable');
 });
}

// Use the opt-in path without exposing any table adapter to the client.
const compiled=(await build({stdin:{contents:`
 export {searchLibraryPreview} from './src/lib/libraryEngine';
 export {getAiUsageStats,getUsageDetails} from './src/lib/serviceDiagnostics';
 `,resolveDir:process.cwd()},bundle:true,write:false,format:'iife',globalName:'pilot',platform:'neutral',
 define:{'import.meta.env':'{"VITE_SOLAPATH_OWNER_READS":"metadata-v1"}'},
 plugins:[{name:'read-only',setup(b){
 b.onResolve({filter:/^(?:\.|@\/lib)\/supabase$/},()=>({path:'api',namespace:'fixture'}));
 b.onLoad({filter:/.*/,namespace:'fixture'},()=>({contents:'export const supabase=api'}));
 }}]})).outputFiles[0].text;
const sample={n:2,known:2,failed:1,input:22,output:10,samples:1,latency:120,models:[{model:'test',n:2}]};
const entry={id:'1',title:'Verified fixture',kind:'scripture',level:1,author:null,section:null,tags:['soteriology_faith']};
function withIndex(payload,change=''){
 const calls=[];
 let account='first',token='initial';
 const api={
  auth:{getSession:async()=>({data:{session:{user:{id:account},access_token:token}}})},
  from(){calls.push('table');throw Error('no table access')},
  rpc(name,params){
   calls.push([name,JSON.stringify(params)]);
   return {abortSignal:async()=>{
    if(change==='switch')account='second';
    if(change==='refresh')token='new';
    return {data:payload,error:change==='denied'?{message:'private'}:null};
   }};
  }
 };
 return {app:runInNewContext(compiled+'\npilot',{api,AbortSignal}),calls};
}
test('pilot matches topic tags without sending the query, filter or account',async()=>{
 const {app,calls}=withIndex([entry]);
 const {answer}=await app.searchLibraryPreview('What is faith?','scripture');
 assert.equal(answer.citations.length,1);
 assert.equal(answer.citations[0].display_title,entry.title);
 assert.equal(answer.citations[0].source_link,null);
 assert.deepEqual(calls,[['solapath_owner_snapshot','{"p_view":"catalog"}']]);
});
test('pilot refuses oversized, repeated or unexpected metadata and never falls back to table access',async()=>{
 for(const payload of [[{...entry,text:'private'}],[entry,entry],[{...entry,level:0}],[{...entry,kind:'unknown'}],
  [{...entry,tags:['private note']}],Array.from({length:101},(_,i)=>({...entry,id:String(i)})),null]){
  const {app,calls}=withIndex(payload);
  await assert.rejects(app.searchLibraryPreview('faith','all'),/library_unavailable/);
  assert.equal(calls.length,1);assert.ok(!calls.includes('table'));
 }
});
for(const change of ['switch','refresh','denied']){
 test('pilot drops late catalog and usage results on '+change,async()=>{
  const {app,calls}=withIndex([entry],change);
  await assert.rejects(app.searchLibraryPreview('faith','all'),/owner_unavailable/);
  assert.equal(await withIndex(sample,change).app.getAiUsageStats(),null);
  assert.ok(!calls.includes('table'));
 });
}
test('pilot distinguishes unavailable metrics from empty data and excludes per-request activity',async()=>{
 for(const wrong of [null,{...sample,known:1},{...sample,n:501},{...sample,failed:3},{...sample,latency:-1},
  {...sample,input:-1},{...sample,user_id:'private'},{...sample,models:[{model:'test',n:1}]}]){
  assert.equal(await withIndex(wrong).app.getAiUsageStats(),null);
 }
 const empty=await withIndex({n:0,known:0,failed:0,input:null,output:null,latency:null,samples:0,models:[]}).app.getAiUsageStats();
 assert.equal(empty.totalRequests,0);assert.equal(empty.failureRate,null);
 const details=await withIndex(sample).app.getUsageDetails(AbortSignal.timeout(5000));
 assert.equal(details.failureRate,0.5);assert.equal(details.avgLatency,120);
 assert.equal(details.totalCost,null);assert.equal(details.recent.length,0);
 const signal=AbortSignal.abort();
 const {app,calls}=withIndex(sample);
 assert.equal(await app.getUsageDetails(signal),null);
 assert.equal(calls.length,0);
});

test('a regular-shaped database can add session verification and owner preview together with all six restrictions',async t=>{
 const db=new PGlite();t.after(()=>db.close());
 const actor='10000000-0000-4000-8000-000000000001',sid='20000000-0000-4000-8000-000000000001';
 await db.exec(setup+legacy+other.map(table=>`
  alter table public.${table} enable row level security;
  grant all on public.${table} to authenticated,service_role;`).join('\n')+`
  create schema auth; create schema private;
  create table auth.users(id uuid primary key,banned_until timestamptz,deleted_at timestamptz);
  create table auth.sessions(id uuid primary key,user_id uuid,aal text,not_after timestamptz);
  create table private.app_admins(profile_id uuid primary key,role text,active boolean);
  create function auth.jwt() returns jsonb language sql stable as $$select current_setting('request.jwt.claims')::jsonb$$;
  create function auth.uid() returns uuid language sql stable as $$select (auth.jwt()->>'sub')::uuid$$;
  insert into auth.users(id) values('${actor}');
  insert into auth.sessions values('${sid}','${actor}','aal2',null);
  insert into private.app_admins values('${actor}','APP_OWNER',true);
  insert into public.library_authors(name) values('Fixture author');
  insert into public.library_sources(title,source_type,authority_level,author_id,verified,content_status)
    select 'Fixture title','scripture',1,id,true,'verified' from public.library_authors;
  insert into public.source_chunks(source_id,chunk_index,text,verified,doctrine_tags)
    select id,1,'restricted passage',true,array['faith'] from public.library_sources;
  insert into public.ai_usage_log(provider,model,success,created_at,user_id) values('openai','fixture',true,now(),'${actor}');
  set request.jwt.claims='{"sub":"${actor}","session_id":"${sid}","aal":"aal2","role":"authenticated"}';
 `);
 const migration=`
  create schema billing_candidate;
  revoke all on schema billing_candidate from public,anon,authenticated,service_role;
  grant usage on schema billing_candidate to service_role;
 `+read('session.sql')+'\n'+read('owner-read-candidate.sql')+'\n'+change+'\n'+grants;
 const one=async q=>(await db.query(q)).rows[0];
 const baseline=await db.query(snapshot);
 const absent=async()=>assert.deepEqual(await one(`select to_regnamespace('billing_candidate') is null as empty,
   to_regprocedure('public.solapath_owner_snapshot(text)') is null as absent,
   has_table_privilege('authenticated','public.source_chunks','select') as original`),{empty:true,absent:true,original:true});
 await absent();
 await db.exec('begin;'+migration+'rollback;');
 await absent();
 assert.deepEqual((await db.query(snapshot)).rows,baseline.rows);
 await db.exec('begin;'+migration+'commit;');
 assert.deepEqual((await db.query(snapshot)).rows,baseline.rows);
 await db.exec('set role service_role');
 const active=async()=> (await one(`select public.billing_check_active_session('${actor}','${sid}') as ok`)).ok;
 assert.equal(await active(),true);
 await assert.rejects(db.query("select public.solapath_owner_snapshot('usage')"),/permission denied/);
 await db.exec('reset role;set role authenticated');
 for(const name of tables)await assert.rejects(db.query('select * from public.'+name),/permission denied/);
 await assert.rejects(active(),/permission denied/);
 const snapshotView=async view=>(await one("select public.solapath_owner_snapshot('"+view+"') as value")).value;
 const result=await snapshotView('catalog');
 assert.equal(result.length,1);
 assert.deepEqual(result[0],{id:result[0].id,title:'Fixture title',author:'Fixture author',kind:'scripture',section:null,level:1,tags:['faith']});
 assert.match(result[0].id,/^[0-9a-f-]{36}$/);
 assert.equal(await snapshotView('sources'),1);
 for(const view of ['openai','usage']){
  const counts=await snapshotView(view);
  assert.equal(counts.n,1);
  assert.equal(JSON.stringify(counts).includes(actor),false);
 }
 for(const [field,value] of [['banned_until',"now()+interval '1 hour'"],['deleted_at','now()']]){
  await db.exec('reset role;update auth.users set '+field+'='+value+'; set role service_role');
  assert.equal(await active(),false);
  await db.exec('reset role;set role authenticated');
  await assert.rejects(snapshotView('catalog'),/owner access unavailable/);
  await db.exec('reset role;update auth.users set '+field+'=null');
 }
 await db.exec('delete from auth.sessions;set role authenticated');
 await assert.rejects(snapshotView('usage'),/owner access unavailable/);
});
