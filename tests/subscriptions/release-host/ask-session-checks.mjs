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

export async function installAskFixture(exec){
 await exec('create table public.church_profiles(id uuid primary key);'+grants);
 await exec('revoke all on private.complimentary_access from public,anon,authenticated;');
 await exec(migration('20261201004905_membership_preview_status')+hardening);
 await exec(read('./ask-session.sql'));
}

export function checkAskSessions({test,db,id,rpc}){
 test('strict Ask handler type check includes both local gates and a minimal Deno runtime declaration',()=>{
  execFileSync(process.execPath,[createRequire(import.meta.url).resolve('typescript/bin/tsc'),
   '--noEmit','--target','es2022','--module','esnext','--moduleResolution','bundler',
   '--allowImportingTsExtensions','--strict','--skipLibCheck','--lib','es2022,dom',
   'tests/subscriptions/release-host/ask-runtime.d.ts','supabase/functions/the-way-intelligence/index.ts',
   'supabase/functions/memory-retrieval/index.ts'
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
   await installAskFixture(sql=>db.exec(sql));
   await db.exec('update billing_candidate.purchase_binding_config set enabled=true');
   await db.query('insert into auth.users(id) values ($1),($2)',[user,other]);
   await db.query('insert into public.profiles(id) values ($1),($2)',[user,other]);
   await db.query('insert into auth.sessions(id,user_id) values ($1,$2),($3,$4)',[sid,user,otherSid,other]);
   await run();
  }finally{await db.exec('rollback')}
 });
 scenario('the read-only balance follows active sessions, UTC reset and private overrides',async()=>{
  await db.exec(read('./ask-allowance.sql'));
  for(const name of ['billing_candidate.session_ask_allowance','public.billing_session_ask_allowance']){
   for(const caller of ['anon','authenticated','service_role']){
    const r=await db.query("select has_function_privilege($1::name,$2::text,'execute') ok",[caller,name+'(uuid,uuid,boolean)']);
    assert.equal(r.rows[0].ok,caller==='service_role');
   }
  }
  const balance=async(session=sid,aal2=false)=>(await rpc('select public.billing_session_ask_allowance($1,$2,$3) p',[user,session,aal2]))[0].p;
  await db.exec("update billing_candidate.usage_limits set daily_ask=3 where plan='free'");
  assert.equal(await balance(otherSid),null);
  assert.equal((await balance()).remaining,3);
  assert.equal(await used(),0);
  assert.equal(await reserve(false,false),'allowed');
  assert.equal((await balance()).remaining,2);
  await db.query("update billing_candidate.daily_usage set day_utc=day_utc-1 where account_id=$1",[user]);
  assert.equal((await balance()).remaining,3);
  await role();
  assert.equal(await balance(sid,true),null);
  assert.equal((await balance()).remaining,3);
  await db.query("insert into private.complimentary_access(profile_id,scope,note) values ($1,'full','fixture')",[user]);
  assert.equal(await balance(),null);
  await db.query("update private.complimentary_access set active=false where profile_id=$1",[user]);
  await db.query("update auth.sessions set not_after=now()-interval '1 minute' where id=$1",[sid]);
  assert.equal(await balance(),null);
  assert.equal(await used(),1);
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
 scenario('Ask health is passive and failed generations cannot leak into history or telemetry',async()=>{
  await exerciseProvider(user);
 });
}

export async function bundleHandler(exposeFallback=false,extraPlugins=[]){
 const root='supabase/functions/the-way-intelligence';
 const entry=root+'/index.ts';
 return build({
  ...(exposeFallback?{stdin:{loader:'ts',resolveDir:process.cwd()+'/'+root,
   contents:readFileSync(entry,'utf8')+'\nglobalThis.fixtureFallback = devProvider;'}}:{entryPoints:[entry]}),
  bundle:true,write:false,format:'iife',platform:'neutral',
  plugins:[...extraPlugins,{name:'deno-types',setup(ctx){
   ctx.onResolve({filter:/^jsr:@supabase\/functions-js\/edge-runtime\.d\.ts$/},()=>({path:'types',namespace:'local'}));
   ctx.onLoad({filter:/.*/,namespace:'local'},()=>({contents:''}));
  }}]
 });
}

async function exerciseHandler({user,other,sid,otherSid,rpc,used,db}){
 const bundle=await bundleHandler();
 const env={SUPABASE_URL:'https://offline.invalid',SUPABASE_ANON_KEY:'fixture',SUPABASE_SERVICE_ROLE_KEY:'local-service',
  SOLAPATH_PREMIUM_ENFORCEMENT_ENABLED:'true',AI_PROVIDER:'development'};
 let handler,authenticated=true,consent=true;
 const reservations=[],unexpected=[],downstream=[];
 const transport=async(target,options={})=>{
  const {origin,pathname:path}=new URL(target);
  if(origin!==env.SUPABASE_URL){unexpected.push(origin);throw Error('external request')}
  if(path==='/auth/v1/user')return authenticated?Response.json({id:user}):new Response(null,{status:401});
  if(path==='/rest/v1/rpc/billing_check_active_session'){
   const v=JSON.parse(options.body);
   assert.equal(options.headers.Authorization,'Bearer local-service');
   return Response.json((await rpc('select public.billing_check_active_session($1,$2) result',[v.p_account,v.p_session]))[0].result);
  }
  if(path==='/rest/v1/profiles')return Response.json([{ai_processing_consent:consent,ai_processing_consent_version:'2026-11-05-v1'}]);
  if(path==='/rest/v1/rate_limit_buckets')return Response.json(options.method?[{tokens:19}]:[]);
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
  Response,Request,URL,TextEncoder,TextDecoder,crypto,atob,btoa,AbortController,setTimeout,clearTimeout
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
 assert.equal(last.automatic_reflection_retry_allowed,false);
 assert.equal(await used(),1);
 assert.ok(downstream.includes('/rest/v1/ai_usage_log'));
 downstream.length=0;
 assert.deepEqual(await send({aal:'aal2'}),[429,'limit_reached']);
 await db.query('delete from auth.sessions where id=$1',[sid]);
 assert.deepEqual(await send({aal:'aal2'}),[503,'unavailable']);
 assert.equal(await used(),1);
 assert.deepEqual(downstream,[]);assert.deepEqual(unexpected,[]);

 // Billing-disabled development and safety support still require an active
 // authenticated session, but do not reserve a daily use.
 env.SOLAPATH_PREMIUM_ENFORCEMENT_ENABLED='false';
 const before=reservations.length;
 assert.deepEqual(await send(),[503,'unavailable']);
 assert.deepEqual(await send({},undefined,{question:'I am in immediate danger.'}),[503,'unavailable']);
 assert.equal(reservations.length,before);
 await db.query('insert into auth.sessions(id,user_id) values($1,$2)',[sid,user]);
 const prior={topic:'Hope',scripture_references:[
   {canonical_book:'John',chapter:1,verse_start:5,verse_end:5,role:'primary'},
   {canonical_book:'1 Peter',chapter:1,verse_start:3,verse_end:4,role:'supporting'}
 ]};
 for(const response_language of ['English','Spanish']){
  const es=response_language==='Spanish';
  assert.deepEqual(await send({},undefined,{response_language}),[200,undefined]);
  assert.equal(last.automatic_reflection_retry_allowed,true);
  assert.match(last.answer_summary,es?/La Escritura/:/Scripture/);
  const question=es?'¿Qué versículo mencionaste?':'Which verse did you mention?';
  assert.deepEqual(await send({},undefined,{response_language,question,last_assistant_context:prior}),[200,undefined]);
  assert.equal(last.automatic_reflection_retry_allowed,true);
  assert.match(last.answer_summary,es?/mencioné fue Juan 1:5/:/John 1:5/);
  assert.match(last.answer_summary,es?/1 Pedro 1:3-4/:/1 Peter 1:3-4/);
  assert.equal(last.inline_references[0].canonical_book,'John');
  assert.equal(last.last_assistant_context.topic,'');
  assert.deepEqual(last.last_assistant_context.scripture_references,prior.scripture_references);
  assert.equal(last.verification_state,'NO_EXTERNAL_SOURCES_REQUIRED');
  assert.equal(last.has_development_content,true);
  assert.deepEqual(await send({},undefined,{response_language,question,last_assistant_context:{scripture_references:[null]}}),[200,undefined]);
 }
 assert.equal(reservations.length,before);
 env.SOLAPATH_PREMIUM_ENFORCEMENT_ENABLED='true';
 assert.deepEqual(await send({},undefined,{question:'Which verse did you mention? I am in immediate danger.',last_assistant_context:prior}),[200,undefined]);
 assert.equal(last.human_support_recommended,true);
 assert.equal(last.automatic_reflection_retry_allowed,false);
 assert.equal(reservations.length,before);assert.equal(await used(),1);
 assert.deepEqual(unexpected,[]);
}

async function exerciseProvider(user){
 const bundle=await bundleHandler(true);
 const env={SUPABASE_URL:'https://offline.invalid',SUPABASE_ANON_KEY:'fixture',SUPABASE_SERVICE_ROLE_KEY:'fixture',
  SOLAPATH_PREMIUM_ENFORCEMENT_ENABLED:'false',AI_PROVIDER:'openai',OPENAI_API_KEY:'fixture-only',AI_RETRY_COUNT:'0'};
 const marker='sensitive-fixture';
 const sid=crypto.randomUUID();
 const token='local.'+Buffer.from(JSON.stringify({sub:user,session_id:sid,aal:'aal1'})).toString('base64url')+'.fixture';
 const telemetry=[],unexpected=[],timers=new Set();
 let handler,reply,calls=0;
 let write=()=>new Response(null,{status:201});
 let rate=(_,options)=>Response.json(options.method?[{tokens:19}]:[]);
 const transport=async(target,options={})=>{
  if(target==='https://api.openai.com/v1/chat/completions'){calls++;return reply()}
  const {origin,pathname:path}=new URL(target);
  if(origin!==env.SUPABASE_URL){unexpected.push(origin);throw Error('external')}
  if(path==='/auth/v1/user')return Response.json({id:user});
  if(path==='/rest/v1/rpc/billing_check_active_session'){
   assert.deepEqual(JSON.parse(options.body),{p_account:user,p_session:sid});
   assert.equal(options.headers.Authorization,'Bearer fixture');
   return Response.json(true);
  }
  if(path==='/rest/v1/profiles')return Response.json([{ai_processing_consent:true,ai_processing_consent_version:'2026-11-05-v1'}]);
  if(path==='/rest/v1/rate_limit_buckets')return rate(target,options);
  if(/^\/rest\/v1\/(retrieval_cache|library_sources|source_chunks)$/.test(path))return Response.json([]);
  if(path==='/rest/v1/ai_usage_log'||path==='/rest/v1/audit_trail'){
   telemetry.push(JSON.parse(options.body));return write(path,options);
  }
  unexpected.push(path);throw Error('unexpected fixture call');
 };
 const record=(...args)=>telemetry.push(args.map(String));
 const context={Deno:{env:{get:k=>env[k]},serve:fn=>{handler=fn}},fetch:transport,
  Response,Request,URL,TextEncoder,TextDecoder,crypto,atob,btoa,AbortController,
  setTimeout:fn=>{timers.add(fn);return fn},clearTimeout:fn=>timers.delete(fn),
  console:{error:record,warn:record,log:record}};
 runInNewContext(bundle.outputFiles[0].text,context);
 for(const route of ['/health','/status']){
  const health=await handler(new Request(env.SUPABASE_URL+route));
  assert.equal(health.headers.get('Cache-Control'),'no-store');
  assert.deepEqual(await health.json(),{status:'ok',provider_check:'not_run'});
 }
 assert.equal(calls,0);
 const send=async(question="What is hope?")=>{
  telemetry.length=0;calls=0;
  const res=await handler(new Request(env.SUPABASE_URL,{method:'POST',
   headers:{authorization:'Bearer '+token,'content-type':'application/json'},
   body:JSON.stringify({question,conversation_history:[]})}));
  const body=await res.json();
  assert.equal(timers.size,0);assert.deepEqual(unexpected,[]);
  assert.equal(JSON.stringify([body,telemetry]).includes(marker),false);
  for(const row of telemetry){
   assert.equal(JSON.stringify(row).includes(user),false,'account id in optional Ask telemetry');
   assert.equal(Object.hasOwn(row,'session_id')||Object.hasOwn(row,'user_id'),false);
  }
  assert.equal('_provider_error' in body,false);
  return [res.status,body];
 };
 const answer=answer_summary=>Response.json({choices:[{message:{content:JSON.stringify({answer_summary})}}]});
 reply=()=>answer('A validated response.');
 const [status,accepted]=await send();
 assert.equal(status,200);assert.equal(accepted.provider,'openai');assert.equal(calls,1);
 assert.equal(accepted.validation_passed,true);
 for(const [result,code,retries] of [
  [()=>new Response(marker,{status:401}),'PROVIDER_AUTH_ERROR',1],
  [()=>new Response(marker,{status:403}),'PROVIDER_AUTH_ERROR',1],
  [()=>new Response(marker,{status:429}),'PROVIDER_RATE_LIMIT',1],
  [()=>new Response(marker,{status:500}),'PROVIDER_ERROR_500',0],
  [()=>{throw Error(marker)},'PROVIDER_FAILED',0],
  [()=>new Response(marker),'PROVIDER_FAILED',0],
  [()=>answer('God told you to '+marker),'PROVIDER_VALIDATION_FAILED',0],
 ]){
  reply=result;env.AI_RETRY_COUNT=String(retries);
  const [status,body]=await send();
  assert.equal(status,200);assert.equal(calls,1);
  assert.equal(body.provider,'development-fallback');assert.equal(body.validation_passed,true);
  assert.ok(telemetry.some(row=>row.success===false&&row.error_code===code),code);
 }
 const initialWrite=write;
 reply=()=>answer('Accepted answer.');
 for(const [problem,expected] of [[400,'rejected'],[403,'denied'],[503,'unavailable'],['offline','transport'],['stall','timeout']]){
  const recorded=[];
  write=(path,options)=>{
   recorded.push({path,options});
   if(problem==='offline')throw Error(marker);
   if(problem==='stall'){
    for(const timer of timers)timer();
    if(options.signal.aborted)throw Error(marker);
   }
   return new Response(marker,{status:problem});
  };
  const [status,body]=await send();
  assert.equal(status,200);assert.equal(body.answer_summary,'Accepted answer.');assert.equal(calls,1);
  assert.deepEqual(recorded.map(r=>r.path),['/rest/v1/ai_usage_log','/rest/v1/audit_trail']);
  for(const {path,options} of recorded){
   assert.equal(options.redirect,'error');
   assert.equal(options.headers.Prefer,'return=minimal');
   assert.equal(options.headers.Authorization,'Bearer fixture');
   assert.doesNotMatch(options.body,/What is hope|Accepted answer|fixture-only|Bearer/);
   const row=JSON.parse(options.body);
   if(path.endsWith('ai_usage_log')){
    assert.equal('session_id' in row,false);
    assert.equal('user_id' in row,false);
    assert.ok(Number.isInteger(row.input_tokens)&&row.input_tokens>0);
    assert.equal(row.output_tokens,Math.ceil('Accepted answer.'.length/4));
   }else assert.equal(row.query_id,body.query_id);
  }
  assert.deepEqual(telemetry.filter(Array.isArray),[
   ['ASK_RECORD_FAILED','ai_usage_log',expected],['ASK_RECORD_FAILED','audit_trail',expected]
  ]);
 }
 write=initialWrite;
 const initial=rate;
 const bucket={tokens:3,last_refill_at:new Date().toISOString()};
 env.SOLAPATH_PREMIUM_ENFORCEMENT_ENABLED='true';
 for(const fault of [
  ()=>new Response(marker,{status:503}),
  ()=>{throw Error(marker)},
  ()=>Response.json([null]),
  ()=>Response.json([bucket,bucket]),
  ()=>Response.json([{...bucket,tokens:null}]),
  ()=>Response.json([{...bucket,last_refill_at:'unknown'}]),
  ()=>Response.json([{...bucket,last_refill_at:new Date(Date.now()+60000).toISOString()}]),
  (_,o)=>Response.json(o.method?[{tokens:0}]:[bucket]),
  (_,o)=>Response.json(o.method?[{tokens:18}]:[]),
  (_,o)=>o.method?new Response(marker,{status:409}):Response.json([]),
  (_,o)=>o.method?new Response(marker,{status:500}):Response.json([bucket]),
  (_,o)=>Response.json(o.method?[]:[bucket]),
  (_,o)=>Response.json(o.method?[{tokens:99}]:[bucket]),
 ]){
  rate=fault;
  assert.deepEqual(await send(),[503,{error:'rate_check_unavailable'}]);
  assert.equal(calls,0);
  assert.deepEqual(telemetry,[]);
 }
 const [supportStatus,support]=await send('I am in immediate danger.');
 assert.equal(supportStatus,200);assert.equal(support.human_support_recommended,true);
 assert.equal(calls,0);
 rate=()=>Response.json([{tokens:0,last_refill_at:new Date().toISOString()}]);
 assert.equal((await send())[0],429);assert.equal(calls,0);
 env.SOLAPATH_PREMIUM_ENFORCEMENT_ENABLED='false';
 rate=()=>new Response(null,{status:503});
 assert.equal((await send())[0],503);assert.equal(calls,0);
 let request;
 rate=(target,options)=>{
  if(!options.method)return Response.json([bucket]);
  request={target,options};
  return Response.json([{tokens:JSON.parse(options.body).tokens}]);
 };
 reply=()=>answer('A validated response.');
 assert.equal((await send())[0],200);assert.equal(calls,1);
 assert.equal(request.options.method,'PATCH');
 const filter=new URL(request.target).searchParams;
 assert.equal(filter.get('tokens'),'eq.3');
 assert.equal(filter.get('last_refill_at'),'eq.'+bucket.last_refill_at);
 rate=initial;
 reply=()=>answer('God told you to '+marker);
 // Simulate an invalid local response and a broken fallback without touching the live handler.
 for(const fail of [async()=>({answer_summary:'God told you to '+marker,validation_passed:true}),async()=>{throw Error(marker)}]){
  context.fixtureFallback.generateStructured=fail;
  assert.deepEqual(await send(),[503,{error:'Intelligence unavailable'}]);
  assert.equal(calls,1);
  assert.equal(telemetry.filter(row=>row.success===false).length,2);
  assert.ok(!telemetry.some(row=>row.success===true));
 }
}
