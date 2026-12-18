import {runInNewContext} from 'node:vm';
import {createRequire} from 'node:module';
import {execFileSync} from 'node:child_process';
// Exercise the release database and actual Ask handler offline. All identities,
// sessions, grants and service responses are synthetic. No live writes.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {build} from 'esbuild';
import {sqlStatements} from '../../../scripts/assemble-subscription-staging-bootstrap.mjs';

const read=path=>readFileSync(new URL(path,import.meta.url),'utf8');
const migration=name=>read('../../../supabase/migrations/'+name+'.sql');
function selected(source,prefixes){
 const statements=sqlStatements(source);
 return prefixes.map(prefix=>{
  const hits=statements.filter(s=>s.text.toLowerCase().startsWith(prefix));
  assert.equal(hits.length,1,prefix);
  return hits[0].text;
 }).join('\n');
}
const grants=selected(migration('20261127222022_translation_measurement_and_grants'),[
 'create table private.complimentary_access (','create unique index complimentary_profile_scope',
 'create unique index complimentary_church_scope','alter table private.complimentary_access enable',
 'create function public.resolve_complimentary_access(','revoke all on function public.resolve_complimentary_access(',
 'grant execute on function public.resolve_complimentary_access('
]);
const hardening=selected(migration('20261204051947_harden_owner_overrides_and_record_associations'),[
 'create or replace function private.is_app_owner()','create or replace function private.membership_preview_status()'
]);
const sessionSql='select public.billing_reserve_session_ask($1,$2,$3,$4) result';

export function checkAskSessions({test,db,id,rpc}){
 test('strict Ask handler type check includes both local gates and a minimal Deno runtime declaration',()=>{
  execFileSync(process.execPath,[createRequire(import.meta.url).resolve('typescript/bin/tsc'),
   '--noEmit','--target','es2022','--module','esnext','--moduleResolution','bundler',
   '--allowImportingTsExtensions','--strict','--skipLibCheck','--lib','es2022,dom',
   'tests/subscriptions/release-host/ask-runtime.d.ts','supabase/functions/the-way-intelligence/index.ts'
  ],{stdio:'inherit'});
 });
 const user=id(801),sid=id(802),other=id(803),otherSid=id(804),church=id(805);
 const reserve=async(aal2=true,advanced=true,session=sid)=>
  (await rpc(sessionSql,[user,session,aal2,advanced]))[0].result;
 const used=async()=>Number((await db.query('select coalesce(sum(used),0) n from billing_candidate.daily_usage where account_id=$1',[user])).rows[0].n);
 const role=()=>db.query("insert into private.app_admins(profile_id,role) values ($1,'APP_OWNER')",[user]);
 const scenario=(name,run)=>test(name,async()=>{
  await db.exec('begin');
  try{
   await db.exec('create table public.church_profiles(id uuid primary key);'+grants);
   await db.exec('revoke all on private.complimentary_access from public,anon,authenticated;');
   await db.exec(migration('20261201004905_membership_preview_status')+hardening);
   await db.exec(read('./ask-session.sql'));
   await db.exec('update billing_candidate.purchase_binding_config set enabled=true');
   await db.query('insert into auth.users(id) values ($1),($2)',[user,other]);
   await db.query('insert into public.profiles(id) values ($1),($2)',[user,other]);
   await db.query('insert into auth.sessions(id,user_id) values ($1,$2),($3,$4)',[sid,user,otherSid,other]);
   await run();
  }finally{await db.exec('rollback')}
 });
 scenario('Ask release allows only session-bound service requests and closes both legacy flag paths',async()=>{
  for(const caller of ['authenticated','anon','service_role']){
   for(const fn of ['billing_candidate.reserve_ask','public.billing_reserve_ask']){
    const result=await db.query("select has_function_privilege($1::name,$2::text,'execute') ok",[caller,fn+'(uuid,boolean,boolean,boolean)']);
    assert.equal(result.rows[0].ok,false);
   }
   for(const fn of ['billing_candidate.reserve_session_ask','public.billing_reserve_session_ask']){
    const result=await db.query("select has_function_privilege($1::name,$2::text,'execute') ok",[caller,fn+'(uuid,uuid,boolean,boolean)']);
    assert.equal(result.rows[0].ok,caller==='service_role');
   }
  }
  assert.equal(await reserve(false,false),'allowed');
  await db.exec('update billing_candidate.purchase_binding_config set enabled=false');
  assert.equal(await reserve(false,false),'disabled');
  assert.equal(await used(),1);
 });
 scenario('Ask separates discoverable owner role from MFA and respects an immediate owner downgrade',async()=>{
  await role();
  await db.query("select set_config('request.jwt.claim.sub',$1,true),set_config('request.jwt.claims',$2,true)",[user,JSON.stringify({aal:'aal1'})]);
  const preview=(await rpc('select public.get_my_membership_preview_status() p',[],'authenticated'))[0].p;
  assert.deepEqual(preview,{owner:true,subscription:false,translation:false});
  assert.equal(await reserve(false),'upgrade_required');
  assert.equal(await reserve(true),'allowed');
  await db.query('update private.app_admins set active=false where profile_id=$1',[user]);
  assert.equal(await reserve(true),'upgrade_required');
  await db.query("update private.app_admins set active=true,role='APP_ADMIN' where profile_id=$1",[user]);
  assert.equal(await reserve(true),'upgrade_required');
  assert.equal(await used(),1);
 });
 scenario('Ask resolves only active personal grants and retains the counter across revocation',async()=>{
  await db.query('insert into public.church_profiles values ($1)',[church]);
  await db.query(`insert into private.complimentary_access(profile_id,church_id,scope,note) values
   ($1,null,'translation','fixture'),($2,null,'full','fixture'),(null,$3,'subscription','fixture')`,[user,other,church]);
  assert.equal(await reserve(),'upgrade_required');
  await db.query("insert into private.complimentary_access(profile_id,scope,note) values ($1,'subscription','fixture')",[user]);
  assert.equal(await reserve(false),'allowed');
  await db.query("update private.complimentary_access set active=false where profile_id=$1",[user]);
  assert.equal(await reserve(false),'upgrade_required');
  await db.query("insert into private.complimentary_access(profile_id,scope,note) values ($1,'full','fixture')",[user]);
  assert.equal(await reserve(false),'allowed');
  assert.equal(await used(),2);
 });
 scenario('Ask rejects mismatched, expired, banned, deleted and ended sessions before counting',async()=>{
  await role();
  assert.equal(await reserve(true,true,otherSid),'unavailable');
  assert.equal(await reserve(null),'unavailable');
  await db.query("update auth.sessions set not_after=clock_timestamp()-interval '1 second' where id=$1",[sid]);
  assert.equal(await reserve(),'unavailable');
  await db.query('update auth.sessions set not_after=null where id=$1',[sid]);
  await db.query("update auth.users set banned_until=clock_timestamp()+interval '1 day' where id=$1",[user]);
  assert.equal(await reserve(),'unavailable');
  await db.query("update auth.users set banned_until=null,deleted_at=clock_timestamp() where id=$1",[user]);
  assert.equal(await reserve(),'unavailable');
  await db.query('update auth.users set deleted_at=null where id=$1',[user]);
  await db.query('delete from auth.sessions where id=$1',[sid]);
  assert.equal(await reserve(),'unavailable');
  assert.equal(await used(),0);
 });
 scenario('Ask handler reads only verified identity and MFA and stops rejected requests before AI',async()=>{
  await role();
  await exerciseHandler({user,other,sid,otherSid,rpc,used,db});
 });
}

async function exerciseHandler({user,other,sid,otherSid,rpc,used,db}){
 const bundle=await build({
  entryPoints:['supabase/functions/the-way-intelligence/index.ts'],
  bundle:true,write:false,format:'iife',platform:'neutral',
  plugins:[{name:'deno-types',setup(ctx){
   ctx.onResolve({filter:/^jsr:@supabase\/functions-js\/edge-runtime\.d\.ts$/},()=>({path:'types',namespace:'local'}));
   ctx.onLoad({filter:/.*/,namespace:'local'},()=>({contents:''}));
  }}]
 });
 const env={SUPABASE_URL:'https://offline.invalid',SUPABASE_ANON_KEY:'fixture',SUPABASE_SERVICE_ROLE_KEY:'local-service',
  SOLAPATH_PREMIUM_ENFORCEMENT_ENABLED:'true',AI_PROVIDER:'development'};
 let handler,authenticated=true,consent=true;
 const reservations=[],unexpected=[],downstream=[];
 const transport=async(target,options={})=>{
  const {origin,pathname:path}=new URL(target);
  if(origin!==env.SUPABASE_URL){unexpected.push(origin);throw Error('external request')}
  if(path==='/auth/v1/user')return authenticated?Response.json({id:user}):new Response(null,{status:401});
  if(path==='/rest/v1/profiles')return Response.json([{ai_processing_consent:consent,ai_processing_consent_version:'2026-11-05-v1'}]);
  if(path==='/rest/v1/rate_limit_buckets')return Response.json([]);
  if(path==='/rest/v1/rpc/billing_reserve_session_ask'){
   const args=JSON.parse(options.body);
   reservations.push({args,credential:options.headers.Authorization});
   const {p_account,p_session,p_aal2,p_advanced}=args;
   return Response.json((await rpc(sessionSql,[p_account,p_session,p_aal2,p_advanced]))[0].result);
  }
  if(/^\/rest\/v1\/(retrieval_cache|library_sources|source_chunks|ai_usage_log|audit_trail)$/.test(path)){
   downstream.push(path);return Response.json([]);
  }
  unexpected.push(path);throw Error('unexpected fixture call');
 };
 runInNewContext(bundle.outputFiles[0].text,{
  Deno:{env:{get:key=>env[key]},serve:fn=>{handler=fn}},fetch:transport,
  Response,Request,URL,TextEncoder,TextDecoder,crypto,atob,btoa,setTimeout,clearTimeout
 });
 let last;
 const send=async(claims={},raw,extra={})=>{
  const payload={sub:user,session_id:sid,aal:'aal1',...claims};
  const token=raw??'local.'+Buffer.from(JSON.stringify(payload)).toString('base64url')+'.fixture';
  const response=await handler(new Request(env.SUPABASE_URL,{method:'POST',
   headers:{authorization:'Bearer '+token,'content-type':'application/json'},
   body:JSON.stringify({question:'What is hope?',theological_depth:'deep_study',conversation_history:[],
    owner:true,subscription:true,aal:'aal2',session_id:otherSid,account:other,...extra})}));
  last=await response.json();
  return [response.status,last.error];
 };
 authenticated=false;
 assert.equal((await send({aal:'aal2'}))[0],401);
 authenticated=true;consent=false;
 assert.deepEqual(await send({aal:'aal2'}),[403,'ai_consent_required']);
 consent=true;
 for(const claims of [{sub:other},{session_id:null},{session_id:'not-an-id'}])
  assert.deepEqual(await send(claims),[503,'unavailable']);
 assert.deepEqual(await send({},'malformed'),[503,'unavailable']);
 assert.equal(reservations.length,0);
 assert.deepEqual(await send({session_id:otherSid,aal:'aal2'}),[503,'unavailable']);
 assert.deepEqual(await send(),[403,'upgrade_required']);
 assert.deepEqual(reservations.at(-1),{credential:'Bearer local-service',args:{
  p_account:user,p_session:sid,p_aal2:false,p_advanced:true
 }});
 assert.deepEqual(await send({aal:'AAL2'}),[403,'upgrade_required']);
 assert.deepEqual(downstream,[]);assert.equal(await used(),0);
 await db.exec("update billing_candidate.usage_limits set daily_ask=1 where plan='owner'");
 assert.deepEqual(await send({aal:'aal2'}),[200,undefined]);
 assert.match(last.answer_summary,/Scripture/);
 assert.equal(await used(),1);
 assert.ok(downstream.includes('/rest/v1/ai_usage_log'));
 downstream.length=0;
 assert.deepEqual(await send({aal:'aal2'}),[429,'limit_reached']);
 await db.query('delete from auth.sessions where id=$1',[sid]);
 assert.deepEqual(await send({aal:'aal2'}),[503,'unavailable']);
 assert.equal(await used(),1);
 assert.deepEqual(downstream,[]);assert.deepEqual(unexpected,[]);

 // Development fallback remains available offline without an active billing service.
 env.SOLAPATH_PREMIUM_ENFORCEMENT_ENABLED='false';
 const before=reservations.length;
 const prior={topic:'Hope',scripture_references:[
   {canonical_book:'John',chapter:1,verse_start:5,verse_end:5,role:'primary'},
   {canonical_book:'1 Peter',chapter:1,verse_start:3,verse_end:4,role:'supporting'}
 ]};
 for(const response_language of ['English','Spanish']){
  const es=response_language==='Spanish';
  assert.deepEqual(await send({},undefined,{response_language}),[200,undefined]);
  assert.match(last.answer_summary,es?/La Escritura/:/Scripture/);
  const question=es?'¿Qué versículo mencionaste?':'Which verse did you mention?';
  assert.deepEqual(await send({},undefined,{response_language,question,last_assistant_context:prior}),[200,undefined]);
  assert.match(last.answer_summary,es?/mencioné fue Juan 1:5/:/John 1:5/);
  assert.match(last.answer_summary,es?/1 Pedro 1:3-4/:/1 Peter 1:3-4/);
  assert.equal(last.inline_references[0].canonical_book,'John');
  assert.equal(last.verification_state,'NO_EXTERNAL_SOURCES_REQUIRED');
  assert.equal(last.has_development_content,true);
  assert.deepEqual(await send({},undefined,{response_language,question,last_assistant_context:{scripture_references:[null]}}),[200,undefined]);
 }
 assert.equal(reservations.length,before);
 env.SOLAPATH_PREMIUM_ENFORCEMENT_ENABLED='true';
 assert.deepEqual(await send({},undefined,{question:'Which verse did you mention? I am in immediate danger.',last_assistant_context:prior}),[200,undefined]);
 assert.equal(last.human_support_recommended,true);
 assert.equal(reservations.length,before);assert.equal(await used(),1);
 assert.deepEqual(unexpected,[]);
}
