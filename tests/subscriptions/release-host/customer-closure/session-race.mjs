// Prove a session removal that already holds the row wins against a
// concurrent data deletion. Two real database connections, disposable IDs.
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import assert from 'node:assert/strict';
import {setTimeout as delay} from 'node:timers/promises';

export async function signoutFirst({sql,admin,account,session}) {
 const {RUNNER_ENVIRONMENT,GITHUB_RUN_ID,API_URL}=process.env;
 assert.equal(RUNNER_ENVIRONMENT,'github-hosted');
 assert.match(GITHUB_RUN_ID,/^\d+$/);
 assert.equal(API_URL,'http://127.0.0.1:54321');
 for(const id of [account,session])assert.match(id,/^[a-f0-9-]{36}$/);
 const holder=spawn('docker',['exec','-i','supabase_db_deletionlocal'+GITHUB_RUN_ID,
  'psql','-X','-qAt','-v','ON_ERROR_STOP=1','-U','postgres','-d','postgres'],
  {timeout:12000,stdio:['pipe','pipe','ignore']});
 const exit=once(holder,'close');
 let pid='';
 holder.stdout.on('data',s=>{pid+=s});
 try{
  holder.stdin.write(`begin;set local idle_in_transaction_session_timeout='8s';
    delete from auth.sessions where id='${session}' and user_id='${account}' returning pg_backend_pid();\n`);
  for(let i=0;i<100&&!pid.includes('\n');i++)await delay(30);
  assert.match(pid.trim(),/^\d+$/);
  const pending=Promise.resolve(admin.rpc('delete_account_for_session_v1',{
    p_attempt:crypto.randomUUID(),p_user_id:account,p_session:session,p_app_version:'unknown'
  }));
  let waiting=false;
  for(let i=0;i<15&&!waiting;i++){
   await delay(40);
   waiting=sql(`select exists(select from pg_stat_activity where ${pid.trim()}=any(pg_blocking_pids(pid))
     and query like '%delete_account_for_session_v1%')`)==='t';
  }
  assert.equal(waiting,true,'must observe a blocked RPC before allowing sign-out to commit');
  holder.stdin.end('commit;\n');
  assert.equal((await exit)[0],0);
  const outcome=await pending;
  assert.equal(outcome.error?.code,undefined);
  assert.equal(outcome.data,false);
  assert.equal(sql(`select count(*) from auth.sessions where id='${session}'`),'0');
  console.log('PASS concurrent session removal won the lock and denied the waiting erasure without an audit');
 }finally{
  if(!holder.stdin.writableEnded)holder.stdin.end('rollback;\n');
  await exit;
 }
}

// Enforce the skip-locked boundary in a second database connection.
// The caller passes only a disposable identity, never a hosted connection.
export async function cleanupDuringRetry({sql,account}){
 const {RUNNER_ENVIRONMENT,GITHUB_RUN_ID,API_URL}=process.env;
 assert.equal(RUNNER_ENVIRONMENT,'github-hosted');
 assert.equal(API_URL,'http://127.0.0.1:54321');
 assert.match(GITHUB_RUN_ID,/^\d+$/);
 assert.match(account,/^[a-f0-9-]{36}$/);
 sql(`insert into account_closure.in_flight values('${account}',gen_random_uuid(),now()-interval '1 hour')`);
 const holder=spawn('docker',['exec','-i','supabase_db_deletionlocal'+GITHUB_RUN_ID,
  'psql','-X','-qAt','-v','ON_ERROR_STOP=1','-U','postgres','-d','postgres'],
  {timeout:12000,stdio:['pipe','pipe','ignore']});
 const exit=once(holder,'close');
 let ready='';
 holder.stdout.on('data',s=>{ready+=s});
 try{
  holder.stdin.write(`begin;set local idle_in_transaction_session_timeout='8s';
   update account_closure.in_flight set attempt=gen_random_uuid(),expires_at=now()+interval '1 hour'
   where account_id='${account}' returning 1;\n`);
  for(let i=0;i<100&&!ready.includes('\n');i++)await delay(30);
  assert.equal(ready.trim(),'1');
  const sweep=()=>sql("set lock_timeout='1s'; select account_closure.clean_expired()");
  assert.equal(sweep(),'0');
  holder.stdin.end('commit;\n');
  assert.equal((await exit)[0],0);
  assert.equal(sweep(),'0');
  assert.equal(sql(`select count(*) from account_closure.in_flight where account_id='${account}' and expires_at>now()`),'1');
  sql(`update account_closure.in_flight set expires_at=now()-interval '1 second' where account_id='${account}'`);
  assert.equal(sweep(),'1');
  console.log('PASS operator skipped locked attempt, preserved renewed lease and removed it after expiry');
 }finally{
  if(!holder.stdin.writableEnded)holder.stdin.end('rollback;\n');
  await exit;
 }
}

// An in-progress profile insert can wait on a unique key held by the
// erasure. Verify the insert rechecks pending Auth after that wait.
export async function setupDuringRemoval({sql,account,session}){
 const {RUNNER_ENVIRONMENT,GITHUB_RUN_ID,API_URL}=process.env;
 assert.equal(RUNNER_ENVIRONMENT,'github-hosted');
 assert.match(GITHUB_RUN_ID,/^\d+$/);
 assert.equal(API_URL,'http://127.0.0.1:54321');
 for(const id of [account,session])assert.match(id,/^[a-f0-9-]{36}$/);
 function connection(){
  const proc=spawn('docker',['exec','-i','supabase_db_deletionlocal'+GITHUB_RUN_ID,
   'psql','-X','-qAt','-v','ON_ERROR_STOP=1','-U','postgres','-d','postgres'],
   {timeout:16000,stdio:['pipe','pipe','ignore']});
  const exit=once(proc,'close');
  let out='';
  proc.stdout.on('data',s=>{out+=s});
  return {proc,exit,value:()=>out.trim()};
 }
 const closer=connection(),setup=connection();
 try{
  closer.proc.stdin.write(`begin; set local idle_in_transaction_session_timeout='10s';
    select pg_backend_pid() where public.delete_account_for_session_v1(
     '${account}','${session}','unknown',gen_random_uuid());\n`);
  for(let i=0;i<100&&!closer.value();i++)await delay(35);
  assert.match(closer.value(),/^\d+$/);
  setup.proc.stdin.end(`set statement_timeout='8s';
   do $try$ begin
    insert into public.profiles(id,display_name) values('${account}','Concurrent setup');
    raise exception 'unexpected profile';
   exception when sqlstate 'PT409' then
    if sqlerrm<>'account closure pending' then raise; end if;
   end $try$;
   select 'stopped';\n`);
  let waiting=false;
  for(let i=0;i<20&&!waiting;i++){
   await delay(45);
   waiting=sql(`select exists(select from pg_stat_activity where ${closer.value()}=any(pg_blocking_pids(pid))
     and query like '%Concurrent setup%')`)==='t';
  }
  assert.ok(waiting,'observe the waiting profile insert before committing');
  closer.proc.stdin.end('commit;\n');
  assert.equal((await closer.exit)[0],0);
  assert.equal((await setup.exit)[0],0);
  assert.equal(setup.value(),'stopped');
  assert.equal(sql(`select exists(select from public.profiles where id='${account}'),
   exists(select from account_closure.pending_auth where account_id='${account}'),
   public.billing_check_active_session('${account}','${session}')`),'f|t|f');
  console.log('PASS observed setup waiting for profile erasure, then rejected it without reopening billing');
 }finally{
  for(const c of [closer,setup])if(!c.proc.stdin.writableEnded)c.proc.stdin.end('rollback;\n');
  await Promise.all([closer.exit,setup.exit]);
 }
}
