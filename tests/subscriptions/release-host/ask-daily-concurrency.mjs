// Two signed-in sessions for one synthetic account. The short-term check is
// intentionally successful here so both requests reach the real daily RPC.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {test} from 'node:test';
import {setTimeout as delay} from 'node:timers/promises';
import {runInNewContext} from 'node:vm';

export function checkDailyAllowance({query,source,env,user,session,psql,options}){
 const second=crypto.randomUUID();
 const today="(clock_timestamp() at time zone 'UTC')::date";
 const usage='billing_candidate.daily_usage';
 const read=()=>query(`reset role; select json_build_array(day_utc-${today},used) item from ${usage}
  where account_id='${user}' order by day_utc`);
 async function checkRemaining(expected,sessions=[session,second]){
  for(const sid of sessions){
   const [row]=await query(`reset role; set role service_role;
    select public.billing_session_ask_allowance('${user}','${sid}',false) item`);
   assert.equal(row?.remaining,expected);
  }
  await query('reset role');
 }
 async function setup(cap,used=0){
  await query(`reset role;
   update billing_candidate.purchase_binding_config set enabled=true;
   update billing_candidate.usage_limits set daily_ask=${cap} where plan='free';
   insert into auth.sessions(id,user_id) values ('${session}','${user}'),('${second}','${user}')
   on conflict(id) do update set not_after=null;
   delete from ${usage} where account_id='${user}';
   insert into ${usage} values ('${user}',${today}-1,'ask',${cap});
   ${used?`insert into ${usage} values ('${user}',${today},'ask',${used});`:''}`);
 }

 async function send(sid,{reserve=query,drop=false,advanced=false}={}){
  let handler,generated=0,reservations=0;
  const errors=[];
  const token='mock.'+Buffer.from(JSON.stringify({sub:user,session_id:sid,aal:'aal1'})).toString('base64url')+'.fixture';
  const transport=async(target,opts={})=>{
   const {origin,pathname}=new URL(target);
   if(target==='https://api.openai.com/v1/chat/completions'){
    generated++;
    return Response.json({choices:[{message:{content:'{"answer_summary":"Fixture answer."}'}}]});
   }
   if(origin===env.SUPABASE_URL){
    if(pathname==='/auth/v1/user')return Response.json({id:user});
    if(pathname==='/rest/v1/profiles')return Response.json([{ai_processing_consent:true,ai_processing_consent_version:'2026-11-05-v1'}]);
    if(pathname==='/rest/v1/rate_limit_buckets')return Response.json(opts.method?[{tokens:19}]:[]);
    if(pathname==='/rest/v1/rpc/billing_check_active_session'){
     assert.deepEqual(JSON.parse(opts.body),{p_account:user,p_session:sid});
     return Response.json(true);
    }
    if(pathname==='/rest/v1/rpc/billing_reserve_session_ask'){
     reservations++;
     let result;
     try{
      assert.equal(opts.headers.Authorization,'Bearer local-only');
      assert.deepEqual(JSON.parse(opts.body),{p_account:user,p_session:sid,p_aal2:false,p_advanced:advanced});
      [result]=await reserve(`set role service_role;
       select to_jsonb(public.billing_reserve_session_ask('${user}','${sid}',false,${advanced})) item;`);
     }catch(e){errors.push(e);throw e}
     if(drop)throw Error('lost reservation acknowledgement');
     return Response.json(result);
    }
    if(/^\/rest\/v1\/(retrieval_cache|library_sources|source_chunks|ai_usage_log|audit_trail)$/.test(pathname))return Response.json([]);
   }
   errors.push(pathname);throw Error('unexpected transport');
  };
  runInNewContext(source,{Deno:{env:{get:k=>env[k]},serve:fn=>{handler=fn}},fetch:transport,
   Response,Request,URL,TextEncoder,TextDecoder,crypto,atob,btoa,AbortController,setTimeout,clearTimeout});
  const response=await handler(new Request(env.SUPABASE_URL,{method:'POST',headers:{authorization:'Bearer '+token},
   body:JSON.stringify({question:'What is hope?',theological_depth:advanced?'deep_study':'standard',conversation_history:[]})}));
  const body=await response.json();
  assert.deepEqual(errors,[]);
  assert.equal(reservations,1);
  if(response.ok)assert.equal(body.answer_summary,'Fixture answer.');
  return [response.status,body.error,generated];
 }
 const ok=[200,undefined,1],limited=[429,'limit_reached',0],unavailable=[503,'unavailable',0];

 // PGlite serializes SQL. With native PostgreSQL hold the first reservation
 // open until pg_blocking_pids proves the other session is waiting for it.
 async function contend(rollback=false){
  if(!psql)return Promise.all([send(session),send(second)]);
  const client=spawn('psql',psql,options);
  const lines=createInterface({input:client.stdout})[Symbol.asyncIterator]();
  const next=async()=>{const row=await lines.next();assert.equal(row.done,false);return JSON.parse(row.value)};
  let other;
  try{
   const first=await send(session,{reserve:async sql=>{
    client.stdin.write('begin;\nselect pg_backend_pid();\n'+sql+'\n');
    const pid=await next();
    assert.ok(Number.isInteger(pid));
    assert.equal(await next(),'allowed');
    other=send(second);
    other.catch(()=>{}); // Joined below, including on timeout.
    const deadline=Date.now()+6000;
    while(true){
     const [blocked]=await query(`select to_jsonb(exists(select from pg_stat_activity
      where datname=current_database() and ${pid}=any(pg_blocking_pids(pid)))) item`);
     if(blocked)break;
     assert.ok(Date.now()<deadline,'second session did not block on first reservation');
     await delay(20);
    }
    client.stdin.write((rollback?'rollback':'commit')+';\nselect to_jsonb(true);\n');
    assert.equal(await next(),true);
    return [rollback?'unavailable':'allowed'];
   }});
   return [first,await other];
  }finally{
   client.stdin.end();
   await other?.catch(()=>{});
  }
 }
 for(const [label,cap,used] of [['first UTC question',1,0],['last daily question',5,4]]){
  test('Ask two sessions competing for the '+label+' allow exactly one generation',async()=>{
   await setup(cap,used);
   await checkRemaining(1);
   const results=await contend();
   await checkRemaining(0);
   assert.deepEqual(results.sort((a,b)=>a[0]-b[0]),[ok,limited]);
   assert.deepEqual(await read(),[[-1,cap],[0,cap]]);
  });
 }
 if(psql)test('Ask a rolled-back reservation releases the last question to the waiting session',async()=>{
  await setup(5,4);
  assert.deepEqual(await contend(true),[unavailable,ok]);
  await checkRemaining(0);
  assert.deepEqual(await read(),[[-1,5],[0,5]]);
 });
 test('Ask a lost reservation reply cannot retry, generate or spend twice across devices',async()=>{
  await setup(5,4);
  assert.deepEqual(await send(session,{drop:true}),unavailable);
  assert.deepEqual(await send(second),limited);
  await checkRemaining(0);
  assert.deepEqual(await read(),[[-1,5],[0,5]]);
 });
 test('Ask an expired session and an ineligible deep question leave the last attempt available',async()=>{
  await setup(5,4);
  await query(`update auth.sessions set not_after=clock_timestamp()-interval '1 minute' where id='${session}'`);
  assert.deepEqual(await send(session),unavailable);
  assert.deepEqual(await send(second,{advanced:true}),[403,'upgrade_required',0]);
  assert.deepEqual(await read(),[[-1,5],[0,4]]);
  await checkRemaining(1,[second]);
  assert.deepEqual(await send(second),ok);
  await checkRemaining(0,[second]);
  assert.deepEqual(await read(),[[-1,5],[0,5]]);
 });
 test('Ask a shared adult spends a separate allowance and loses deep study immediately on seat revocation',async()=>{
  await setup(1,1);
  const buyer=crypto.randomUUID(),family=crypto.randomUUID(),m1=crypto.randomUUID(),m2=crypto.randomUUID();
  const rpc=async expression=>query(`set role service_role; select to_jsonb(${expression}) item`);
  await query(`update billing_candidate.usage_limits set daily_ask=2 where plan='personal_plus';
   insert into auth.users(id) values ('${buyer}');
   insert into public.profiles(id) values ('${buyer}');
   insert into public.family_account_memberships values
    ('${m1}','${family}','${buyer}','OWNER'),('${m2}','${family}','${user}','ADULT');
   insert into billing_candidate.family_adult_eligibility(membership_id,account_id,expires_at)
    values ('${m1}','${buyer}',now()+interval '1 day'),('${m2}','${user}',now()+interval '1 day')`);
  assert.deepEqual(await rpc(`public.billing_bind_purchase('9101','${buyer}','9201',now(),now()-interval '1 second',
   'com.rfgforge.solapath.family.monthly',now()+interval '1 day')`),['stored']);
  const [seat]=await rpc(`public.billing_invite_family_seat('${buyer}','${family}','${user}')`);
  assert.match(seat,/^[a-f0-9-]{36}$/);
  assert.deepEqual(await send(session),limited);
  assert.deepEqual(await rpc(`public.billing_accept_family_seat('${user}','${seat}')`),[true]);
  await checkRemaining(1);
  assert.deepEqual(await send(second,{advanced:true}),ok);
  await checkRemaining(0);
  assert.deepEqual(await send(session),limited);
  assert.deepEqual(await rpc(`public.billing_revoke_family_seat('${buyer}','${seat}')`),[true]);
  assert.deepEqual(await send(second,{advanced:true}),[403,'upgrade_required',0]);
  assert.deepEqual(await send(session),limited);
  await checkRemaining(0);
  assert.deepEqual(await read(),[[-1,1],[0,2]]);
  assert.deepEqual(await query(`select to_jsonb(used) item from ${usage} where account_id='${buyer}'`),[]);
 });
}
