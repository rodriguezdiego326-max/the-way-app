// Disposable local PostgreSQL only; no real user, Apple or provider calls.
import assert from 'node:assert/strict';
import {spawn,execFileSync} from 'node:child_process';
import {once} from 'node:events';
import {setTimeout as delay} from 'node:timers/promises';
import {readFileSync} from 'node:fs';

const {GITHUB_ACTIONS,RUNNER_ENVIRONMENT,GITHUB_RUN_ID,API_URL}=process.env;
assert.equal(GITHUB_ACTIONS,'true');
assert.equal(RUNNER_ENVIRONMENT,'github-hosted');
assert.match(GITHUB_RUN_ID||'',/^\d+$/);
assert.equal(API_URL,'http://127.0.0.1:54321');
const db='supabase_db_deletionlocal'+GITHUB_RUN_ID;
const args=['exec','-i',db,'psql','-X','-qAt','-v','ON_ERROR_STOP=1','-U','postgres','-d','postgres'];
const S='solapath_qual_circle_session';
const read=f=>readFileSync(new URL(f,import.meta.url),'utf8');
const sql=s=>execFileSync('docker',args,{input:s,encoding:'utf8',timeout:16000,stdio:['pipe','pipe','pipe']}).trim();
const uid=n=>"'00000000-0000-0000-0000-"+String(n).padStart(12,'0')+"'";
const code=k=>"'"+String(k).padStart(24,'0')+"'";
const join=(k,c=3)=>`set local solapath_test.uid=${uid(k*1000+c)};set local solapath_test.sid=${uid(k*1000+c+100)};select ${S}.accept_circle_invitation(${code(k)})->>'status';`;
const revoke=k=>`delete from ${S}.test_sessions where id=${uid(k*1000+103)};select 'revoked';`;
const close=k=>`do $$begin perform 1 from ${S}.test_users where id=${uid(k*1000+1)} for update;end$$;
update ${S}.circles set owner_profile_id=null where id=${uid(k*1000+200)};
delete from ${S}.circle_members where circle_id=${uid(k*1000+200)} and role='OWNER';
delete from ${S}.profiles where id=${uid(k*1000+1)};select 'closed';`;
const expire=k=>`update ${S}.test_sessions set not_after=clock_timestamp()-interval '1 second' where id=${uid(k*1000+103)};select 'expired';`;
function connection(){
 const client=spawn('docker',args,{timeout:18000,stdio:['pipe','pipe','pipe']});
 let out='',err='';
 client.stdout.on('data',s=>out+=s);client.stderr.on('data',s=>err+=s);
 const done=once(client,'close');
 return {client,done,out:()=>out.trim(),err:()=>err.slice(0,300)};
}
async function overlap(first,second,rollback=false,holdMs=0){
 const a=connection(),b=connection(),start="begin;set local statement_timeout='12s';set local lock_timeout='10s';set local idle_in_transaction_session_timeout='14s';";
 try{
  a.client.stdin.write(start+first+' select pg_backend_pid();\n');
  for(let i=0;i<120&&!a.out().includes('\n');i++)await delay(25);
  const [result,pid]=a.out().split('\n');
  assert.match(pid||'',/^\d+$/,a.err());
  b.client.stdin.end(start+second+' commit;\n');
  let blocked=false;
  for(let i=0;i<30&&!blocked;i++){
   await delay(35);
   blocked=sql(`select exists(select from pg_stat_activity where ${pid}=any(pg_blocking_pids(pid)))`)==='t';
  }
  assert.ok(blocked,'second connection never blocked; cannot credit this race');
  if(holdMs)await delay(holdMs);
  a.client.stdin.end(rollback?'rollback;\n':'commit;\n');
  assert.equal((await a.done)[0],0,a.err());assert.equal((await b.done)[0],0,b.err());
  return [result,b.out()];
 }finally{
  for(const {client} of [a,b])if(!client.stdin.writableEnded)client.stdin.end('rollback;\n');
  await Promise.all([a.done,b.done]);
 }
}
assert.equal(sql(`select to_regnamespace('${S}') is null`),'t');
let installed=false;
try{
 assert.equal(sql(read('./circle-session-race-setup.sql')),'8');installed=true;
 const cases=[
  [1,revoke(1),join(1),false,0,['revoked','invalid']],
  [2,revoke(2),join(2),true,0,['revoked','joined']],
  [3,join(3),revoke(3),false,0,['joined','revoked']],
  [4,`do $$begin perform 1 from ${S}.circle_invitations where invite_code=${code(4)} for update;end$$;select 'locked';`,join(4),false,4500,['locked','invalid']],
  [5,join(5),join(5,4),false,0,['joined','used']],
  [6,close(6),join(6),false,0,['closed','invalid']],
  [7,close(7),join(7),true,0,['closed','joined']],
  [8,expire(8),join(8),false,0,['expired','invalid']],
 ];
 for(const [k,a,b,rb,hold,expected] of cases){
  if(k===4)sql(`update ${S}.test_sessions set not_after=clock_timestamp()+interval '3 seconds' where id=${uid(4103)}`);
  assert.deepEqual(await overlap(a,b,rb,hold),expected,'case '+k);
  assert.equal(sql(`select count(*) from ${S}.circle_members where circle_id=${uid(k*1000+200)} and profile_id=${uid(k*1000+2)} and role='MEMBER'`),'1','survivor preserved');
  const accepted=[2,3,5,7].includes(k);
  assert.equal(sql(`select count(*) from ${S}.circle_invitations where invite_code=${code(k)} and accepted_at is not null`),accepted?'1':'0');
  assert.equal(sql(`select count(*) from ${S}.circle_members where circle_id=${uid(k*1000+200)} and profile_id in (${uid(k*1000+3)},${uid(k*1000+4)})`),accepted?'1':'0');
  console.log('PASS verified blocked Circle session race '+k);
 }
 assert.equal(sql(`with roles as(select unnest(array['anon','authenticated','service_role']) r)
 select (select count(*) from roles where has_schema_privilege(r,'${S}','USAGE')),
 (select count(*) from roles cross join pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='${S}' and has_function_privilege(r,p.oid,'EXECUTE')),
 (select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='${S}' and c.relkind='r' and c.relrowsecurity),
 (select count(*) from ${S}.circle_invitations where accepted_at is not null)`),'0|0|6|4');
 console.log('PASS private ACL, six RLS tables, four accepted and eight survivor memberships');
}finally{
 if(installed){sql(read('./circle-session-race-cleanup.sql'));assert.equal(sql(`select to_regnamespace('${S}') is null`),'t');console.log('PASS isolated namespace removed');}
}

// Re-run separately qualified SQL on the same disposable database, not on
// the hosted service; the complete statements begin/rollback internally.
for(const [relativePath,expected] of [
 ['../review-20261220/circle-guard/staging-temp-rehearsal.sql','46|1|1'],
 ['../review-20261220/history-archive/staging-temp-rehearsal.sql','40|40|[]'],
 ['../review-20261220/renewal-watch/staging-temp-rehearsal.sql','23|23|[]'],
]){
 const result=sql(read(relativePath)).split('\n').at(-1);
 assert.equal(result,expected,relativePath);
 console.log('PASS disposable SQL qualification '+relativePath+' '+expected);
}
