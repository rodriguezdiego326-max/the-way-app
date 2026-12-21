// Runs only inside ask-rate-postgres.sh, after the SQL concurrency suite.
// Both Postgres and PostgREST bind to the new private socket directory.
// The handler uses actual REST requests for profiles, rate control and quota.
// Auth and provider responses stay synthetic. Log tables are disposable.
import assert from 'node:assert/strict';
import {test,before,after} from 'node:test';
import {spawn,execFileSync,execFile} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {statSync,existsSync,readFileSync} from 'node:fs';
import {setTimeout as delay} from 'node:timers/promises';
import {promisify} from 'node:util';
import {runInNewContext} from 'node:vm';
import {SignJWT} from 'jose';
import {bundleHandler} from './ask-session-checks.mjs';

const dir=process.env.SOLAPATH_DISPOSABLE_SOCKET;
assert.match(dir,/^\/tmp\/solapath-ask-[A-Za-z0-9]+$/);
assert.equal(statSync(dir).uid,process.getuid());
assert.equal(statSync(dir).mode&0o077,0);
const socket=dir+'/rest.sock';
assert.ok(!existsSync(socket));
const local={PATH:process.env.PATH,LC_ALL:'C'};
const sql=statement=>execFileSync('psql',['-X','-qAt','-h',dir,'-p','5432','-d','ask_fixture','-v','ON_ERROR_STOP=1','-c',statement],
 {env:local,encoding:'utf8',timeout:6000}).trim();
const secret=randomBytes(36).toString('hex');
const jwt=role=>new SignJWT({role}).setProtectedHeader({alg:'HS256'}).setExpirationTime('3m').sign(new TextEncoder().encode(secret));
const service=await jwt('service_role');
const user=crypto.randomUUID(),first=crypto.randomUUID(),second=crypto.randomUUID();
const env={SUPABASE_URL:'https://offline.invalid',SUPABASE_ANON_KEY:'fixture',
 SUPABASE_SERVICE_ROLE_KEY:service,SOLAPATH_PREMIUM_ENFORCEMENT_ENABLED:'true',
 SOLAPATH_COMMERCIAL_CONTENT_ENFORCEMENT_ENABLED:'true',AI_PROVIDER:'openai',OPENAI_API_KEY:'fixture',AI_RETRY_COUNT:'0'};
const source=(await bundleHandler()).outputFiles[0].text;
let server;

async function http(path,opts={}){
 assert.match(path,/^\/(?:profiles|rate_limit_buckets|ai_usage_log|audit_trail|rpc\/billing_(?:reserve_session_ask|check_active_session))(?:\?|$)/);
 const args=['--disable','--silent','--show-error','--max-time','4','--unix-socket',socket,
  '--globoff','--request',opts.method??'GET','--write-out','\n%{response_code}'];
 for(const [k,v] of Object.entries(opts.headers??{}))args.push('--header',k+': '+v);
 if(opts.body)args.push('--data-binary',opts.body);
 args.push('http://localhost'+path);
 let stdout;
 try{({stdout}=await promisify(execFile)('curl',args,{env:local,timeout:5000,signal:opts.signal}))}
 catch{throw Error('local HTTP transport failed')}
 const at=stdout.lastIndexOf('\n');
 const status=Number(stdout.slice(at+1));
 const body=stdout.slice(0,at);
 return new Response(body||null,{status});
}

import {prepareLogs,logTables} from './ask-log-fixture.mjs';
const inventory=readFileSync(new URL('ask-service-readiness.sql',import.meta.url),'utf8');
before(async()=>{
 assert.equal(sql("select current_database()='ask_fixture' and current_setting('listen_addresses')=''"),'t');
 prepareLogs(sql);
 sql(`create role ask_gateway login noinherit;
  grant anon,authenticated,service_role to ask_gateway;
  alter table public.profiles add column ai_processing_consent boolean,add column ai_processing_consent_version text,add column memory_enabled boolean default false;
  alter table public.profiles enable row level security;
  grant select(id,ai_processing_consent,ai_processing_consent_version,memory_enabled) on public.profiles to service_role;
  insert into auth.users(id) values ('${user}');
  insert into public.profiles values ('${user}',true,'2026-11-05-v1');
  insert into auth.sessions(id,user_id) values ('${first}','${user}'),('${second}','${user}');
  update billing_candidate.purchase_binding_config set enabled=true;
  update billing_candidate.usage_limits set daily_ask=2 where plan='free';`);
 server=spawn('postgrest',[],{env:{...local,
  PGRST_DB_URI:'postgresql://ask_gateway@/ask_fixture?host='+encodeURIComponent(dir)+'&port=5432',
  PGRST_DB_SCHEMAS:'public',PGRST_DB_ANON_ROLE:'anon',PGRST_DB_CONFIG:'false',
  PGRST_SERVER_UNIX_SOCKET:socket,PGRST_SERVER_UNIX_SOCKET_MODE:'600',
  PGRST_JWT_SECRET:secret,PGRST_LOG_LEVEL:'warn'},stdio:['ignore','ignore','inherit']});
 for(let i=0;i<80;i++){
  if(server.exitCode!==null)throw Error('local PostgREST stopped');
  if(existsSync(socket)){
   const r=await http('/profiles?select=id&limit=0',{headers:{Authorization:'Bearer '+service}}).catch(()=>null);
   if(r?.status===200)return;
  }
  await delay(100);
 }
 throw Error('private socket never became ready');
});
after(()=>{server?.kill('SIGTERM')});
const used=()=>Number(sql(`select coalesce(sum(used),0) from billing_candidate.daily_usage where account_id='${user}'`));
const reset=()=>sql(`delete from billing_candidate.daily_usage where account_id='${user}';
 delete from public.rate_limit_buckets where identifier='${user}';
 update billing_candidate.purchase_binding_config set enabled=true;
 update public.profiles set ai_processing_consent=true,memory_enabled=false where id='${user}';
 update auth.sessions set not_after=null where user_id='${user}';`);

async function ask(sid,{barrier,drop=false,advanced=false,afterReserve,afterGenerate,afterLog}={}){
 let handler,generated=0,attempts=0;
 const problems=[],requests=[];
 const bearer='mock.'+Buffer.from(JSON.stringify({sub:user,session_id:sid,aal:'aal1'})).toString('base64url')+'.fixture';
 const transport=async(target,opts={})=>{
  const url=new URL(target);
  if(target==='https://api.openai.com/v1/chat/completions'){
   generated++;
   afterGenerate?.();
   return Response.json({choices:[{message:{content:'{"answer_summary":"Local test answer."}'}}]});
  }
  if(url.origin!==env.SUPABASE_URL){problems.push('unexpected origin');throw Error('unexpected origin')}
  if(url.pathname==='/auth/v1/user')return Response.json({id:user});
  const route=url.pathname.replace(/^\/rest\/v1/,'');
  let response;
  try{
   response=await http(route+url.search,opts);
   const failed=response.ok?null:await response.clone().json().catch(()=>({}));
   requests.push([opts.method??'GET',route,response.status,failed?.code]);
   if(!response.ok&&!(barrier&&opts.method==='POST'&&response.status===409))problems.push(requests.at(-1));
   if(route==='/rate_limit_buckets'&&!opts.method&&barrier)await barrier();
  }catch(e){problems.push(e.message);throw e}
  if(route==='/rpc/billing_reserve_session_ask'){
   attempts++;
   afterReserve?.();
   if(drop)throw Error('lost reply');
  }
  if(route==='/audit_trail')afterLog?.();
  return response;
 };
 runInNewContext(source,{Deno:{env:{get:key=>env[key]},serve:fn=>{handler=fn}},fetch:transport,
  Request,Response,URL,TextEncoder,TextDecoder,crypto,atob,btoa,AbortController,setTimeout,clearTimeout});
 const r=await handler(new Request(env.SUPABASE_URL,{method:'POST',headers:{authorization:'Bearer '+bearer},
  body:JSON.stringify({question:'What is hope?',conversation_history:[],theological_depth:advanced?'deep_study':'simple'})}));
 assert.deepEqual(problems,[],JSON.stringify(requests));
 const body=await r.json();
 if(r.ok)assert.equal(body.answer_summary,'Local test answer.');
 return [r.status,body.error,attempts,generated];
}
const ok=[200,undefined,1,1],busy=[503,'rate_check_unavailable',0,0];
test('HTTP Ask creates, patches and reads the real bucket before daily exhaustion',async()=>{
 reset();
 assert.deepEqual(await ask(first),ok);
 assert.deepEqual(await ask(second),ok);
 assert.deepEqual(await ask(first),[429,'limit_reached',1,0]);
 assert.equal(used(),2);
});
test('HTTP Ask stops before paid generation on consent withdrawal, sign-out, restricted depth or disabled billing',async()=>{
 reset();
 sql(`update public.profiles set ai_processing_consent=false where id='${user}'`);
 assert.deepEqual(await ask(first),[403,'ai_consent_required',0,0]);
 assert.equal(sql(`select count(*) from public.rate_limit_buckets where identifier='${user}'`),'0');
 reset();
 sql(`update auth.sessions set not_after=now()-interval '1 minute' where id='${first}'`);
 assert.deepEqual(await ask(first),[503,'unavailable',0,0]);
 assert.deepEqual(await ask(second,{advanced:true}),[403,'upgrade_required',1,0]);
 sql('update billing_candidate.purchase_binding_config set enabled=false');
 assert.deepEqual(await ask(second),[503,'unavailable',1,0]);
 assert.equal(used(),0);
});
for(const field of ['ai_processing_consent','memory_enabled']){
 test('HTTP Ask honors a change to '+field+' after the daily reservation',async()=>{
  reset();
  sql(`update public.profiles set memory_enabled=true where id='${user}'`);
  const afterReserve=()=>sql(`update public.profiles set ${field}=false where id='${user}'`);
  assert.deepEqual(await ask(first,{afterReserve}),[403,'ask_settings_changed',1,0]);
  assert.equal(used(),1);
 });
}
test('HTTP Ask stops when the reserving session expires and keeps the other login active',async()=>{
 reset();
 const afterReserve=()=>sql(`update auth.sessions set not_after=now()-interval '1 second' where id='${first}'`);
 assert.deepEqual(await ask(first,{afterReserve}),[503,'ask_session_unavailable',1,0]);
 assert.equal(used(),1);
 assert.deepEqual(await ask(second),ok);
 assert.equal(used(),2);
});
for(const [phase,hook,metadata] of [['generation','afterGenerate',0],['metadata logging','afterLog',1]]){
 test('HTTP Ask rejects delivery after session expiry during '+phase,async()=>{
  reset();
  sql('truncate public.ai_usage_log,public.audit_trail');
  const expire=()=>sql(`update auth.sessions set not_after=now()-interval '1 second' where id='${first}'`);
  assert.deepEqual(await ask(first,{[hook]:expire}),[503,'ask_session_unavailable',1,1]);
  assert.equal(used(),1);
  assert.equal(sql('select count(*) from public.ai_usage_log'),String(metadata));
  assert.equal(sql('select count(*) from public.audit_trail'),String(metadata));
  assert.deepEqual(await ask(second),ok);
  assert.equal(used(),2);
 });
}
test('HTTP Ask lost post-commit reply consumes one attempt and never regenerates',async()=>{
 reset();
 assert.deepEqual(await ask(first,{drop:true}),[503,'unavailable',1,0]);
 assert.equal(used(),1);
 assert.deepEqual(await ask(second),ok);
 assert.equal(used(),2);
});
for(const existing of [false,true])test('HTTP Ask simultaneous '+(existing?'patches':'inserts')+' admit one generation',async()=>{
 reset();
 if(existing)sql(`insert into public.rate_limit_buckets(identifier,endpoint,tokens,last_refill_at)
  values ('${user}','intelligence',1,now()-interval '1 second')`);
 const gate=Promise.withResolvers();
 let n=0;
 const barrier=async()=>{if(++n===2)gate.resolve();await gate.promise};
 const timer=setTimeout(()=>gate.reject(Error('read barrier failed')),6000);
 try{
  const results=await Promise.all([ask(first,{barrier}),ask(second,{barrier})]);
  assert.equal(n,2);
  assert.deepEqual(results.sort((a,b)=>a[0]-b[0]),[ok,busy]);
  assert.equal(used(),1);
 }finally{clearTimeout(timer)}
});
test('HTTP clients cannot inspect or write counters or reserve directly',async()=>{
 reset();
 for(const role of ['anon','authenticated']){
  const headers={Authorization:'Bearer '+await jwt(role),'Content-Type':'application/json'};
  for(const [path,body] of [['/rate_limit_buckets?select=tokens'],['/rate_limit_buckets',
   {identifier:user,endpoint:'intelligence',tokens:19,last_refill_at:new Date().toISOString()}],
   ['/rpc/billing_check_active_session',{p_account:user,p_session:first}],
   ['/rpc/billing_reserve_session_ask',{p_account:user,p_session:first,p_advanced:false,p_aal2:false}]]){
   const r=await http(path,{headers,...(body?{method:'POST',body:JSON.stringify(body)}:{})});
   assert.ok([401,403,404].includes(r.status),role+' '+path+' '+r.status);
  }
 }
 assert.equal(used(),0);
 assert.equal(sql(`select count(*) from public.rate_limit_buckets where identifier='${user}'`),'0');
});

test('HTTP Ask rejects missing, reassigned and revoked sessions even with a cached Auth response',async()=>{
 reset();
 const other=crypto.randomUUID(),revoked=crypto.randomUUID();
 sql(`insert into auth.users(id) values ('${other}');
  insert into auth.sessions(id,user_id) values ('${revoked}','${other}')`);
 const unavailable=[503,'unavailable',0,0];
 assert.deepEqual(await ask(revoked),unavailable);
 sql(`update auth.sessions set user_id='${user}' where id='${revoked}'`);
 assert.deepEqual(await ask(revoked),ok);
 sql(`delete from auth.sessions where id='${revoked}'`);
 assert.deepEqual(await ask(revoked),unavailable);
 assert.equal(used(),1);
 assert.deepEqual(await ask(second),ok);
 assert.equal(used(),2);
});

test('HTTP Ask charges only the current UTC day even when yesterday is exhausted',async()=>{
 reset();
 const today="(clock_timestamp() at time zone 'UTC')::date";
 sql(`insert into billing_candidate.daily_usage values ('${user}',${today}-1,'ask',2)`);
 const history=()=>sql(`select day_utc-${today},used from billing_candidate.daily_usage
  where account_id='${user}' order by day_utc`);
 assert.deepEqual(await ask(first),ok);
 assert.equal(history(),'-1|2\n0|1');
 assert.deepEqual(await ask(second),ok);
 assert.deepEqual(await ask(first),[429,'limit_reached',1,0]);
 assert.equal(history(),'-1|2\n0|2');
});

test('HTTP Ask Family invitation, acceptance and revocation take effect across two sessions without charging the buyer',async()=>{
 reset();
 const buyer=crypto.randomUUID(),family=crypto.randomUUID(),owner=crypto.randomUUID(),adult=crypto.randomUUID();
 const rpc=expression=>sql('set role service_role;select '+expression);
 sql(`update billing_candidate.usage_limits set daily_ask=3 where plan='personal_plus';
  insert into auth.users(id) values ('${buyer}');
  insert into public.profiles(id) values ('${buyer}');
  insert into public.family_account_memberships values
   ('${owner}','${family}','${buyer}','OWNER'),('${adult}','${family}','${user}','ADULT');
  insert into billing_candidate.family_adult_eligibility(membership_id,account_id,expires_at)
   values ('${owner}','${buyer}',now()+interval '1 day'),('${adult}','${user}',now()+interval '1 day')`);
 assert.equal(rpc(`public.billing_bind_purchase('9301','${buyer}','9401',now(),now()-interval '1 second',
  'com.rfgforge.solapath.family.monthly',now()+interval '1 day')`),'stored');
 const seat=rpc(`public.billing_invite_family_seat('${buyer}','${family}','${user}')`);
 assert.match(seat,/^[a-f0-9-]{36}$/);
 const deep={advanced:true},restricted=[403,'upgrade_required',1,0];
 assert.deepEqual(await ask(first,deep),restricted);
 assert.deepEqual(await ask(second),ok);
 assert.equal(rpc(`public.billing_accept_family_seat('${user}','${seat}')`),'t');
 assert.deepEqual(await ask(first,deep),ok);
 assert.deepEqual(await ask(second,deep),ok);
 assert.deepEqual(await ask(first),[429,'limit_reached',1,0]);
 assert.equal(rpc(`public.billing_revoke_family_seat('${buyer}','${seat}')`),'t');
 assert.deepEqual(await ask(second,deep),restricted);
 assert.deepEqual(await ask(first,deep),restricted);
 assert.deepEqual(await ask(first),[429,'limit_reached',1,0]);
 assert.equal(used(),3);
 assert.equal(sql(`select count(*) from billing_candidate.daily_usage where account_id='${buyer}'`),'0');
});

test('HTTP Ask writes minimal operational records without account, session, question or answer content',async()=>{
 reset();
 sql('truncate public.ai_usage_log,public.audit_trail');
 assert.deepEqual(await ask(first),ok);
 assert.equal(used(),1);
 for(const name of Object.keys(logTables)){
  assert.equal(sql('select count(*) from public.'+name),'1');
  const raw=sql('select to_jsonb(t) from public.'+name+' t');
  for(const value of [user,first,second,'What is hope?','Local test answer.',service,'Bearer ']){
   assert.equal(raw.includes(value),false,'unexpected private field in '+name);
  }
  const row=JSON.parse(raw);
  assert.equal(row.provider,'openai');
  if(name==='ai_usage_log'){
   assert.equal(row.session_id,null);
   assert.equal(row.user_id,null);
   assert.equal(row.success,true);
   assert.ok(row.input_tokens>0&&row.output_tokens>0);
  }else assert.match(row.query_id,/^[a-f0-9-]{36}$/);
 }
 assert.deepEqual(await ask(second,{advanced:true}),[403,'upgrade_required',1,0]);
 for(const name of Object.keys(logTables))assert.equal(sql('select count(*) from public.'+name),'1');
});

test('HTTP clients cannot read or forge Ask records and the service cannot read or insert identity fields',async()=>{
 for(const role of ['anon','authenticated','service_role']){
  const headers={Authorization:'Bearer '+await jwt(role),'Content-Type':'application/json',Prefer:'return=minimal'};
  for(const name of Object.keys(logTables)){
   const r=await http('/'+name+'?select=provider',{headers});
   assert.ok([401,403,404].includes(r.status),role+' read '+name);
   if(role==='service_role'&&name==='audit_trail')continue;
   const row=name==='audit_trail'?{query_id:crypto.randomUUID()}:{provider:'fixture',model:'fixture'};
   for(const extra of role==='service_role'?[{session_id:user},{user_id:user}]:[{}]){
    const w=await http('/'+name,{headers,method:'POST',body:JSON.stringify({...row,...extra})});
    assert.ok([401,403,404].includes(w.status),role+' insert '+name);
   }
  }
 }
});

test('Ask readiness detects extra log grants and missing required insert columns',()=>{
 const check=(name,state)=>assert.ok(sql(inventory).split('\n').some(line=>line.endsWith('|'+name+'|'+state)),name+' '+state);
 for(const name of Object.keys(logTables)){
  check(name,'catalog_match');
  sql(`grant select(provider) on public.${name} to authenticated`);
  check(name,'review_client_access');
  sql(`revoke select(provider) on public.${name} from authenticated;
       grant insert(created_at) on public.${name} to service_role`);
  check(name,'review_service');
  sql(`revoke insert(created_at,provider) on public.${name} from service_role`);
  check(name,'review_service');
  sql(`grant insert(provider) on public.${name} to service_role`);
  check(name,'catalog_match');
 }
});
