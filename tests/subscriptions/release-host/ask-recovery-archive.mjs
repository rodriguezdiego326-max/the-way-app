// GitHub-hosted Linux only. Source and recovery clusters contain invented
// records. Private sockets only. No hosted credentials or external archives.
import {execFileSync} from 'node:child_process';
import {mkdtempSync,rmSync,writeFileSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {legacy,change} from './ask-rate-legacy.mjs';
const env={PATH:process.env.PATH,LANG:'C.UTF-8',TZ:'UTC'};
assert.equal(process.env.RUNNER_ENVIRONMENT,'github-hosted');
assert.equal(process.env.GITHUB_ACTIONS,'true');
assert.notEqual(process.getuid(),0);
const bin=execFileSync('pg_config',['--bindir'],{env,encoding:'utf8'}).trim();
assert.match(bin,/^\/usr\/lib\/postgresql\/\d+\/bin$/);
const dir=mkdtempSync('/tmp/solapath-recovery-');
const file=join(dir,'pre-closure.dump');
const log=join(dir,'closures.json');
const invoke=(name,args,input)=>execFileSync(join(bin,name),args,{env,input,encoding:'utf8',timeout:30000,stdio:['pipe','pipe','pipe']}).trim();
const pg=(...args)=>invoke('pg_ctl',['-D',join(dir,'db'),...args]);
const socket=['-h',dir,'-U','postgres'];
const sql=(db,input)=>invoke('psql',[...socket,'-XqAt','-v','ON_ERROR_STOP=1','-d',db],input);
const state=`select jsonb_build_object(
 'profiles',(select jsonb_agg(id order by id) from public.profiles),
 'counters',(select jsonb_agg(to_jsonb(t) order by id) from public.rate_limit_buckets t),
 'chats',(select jsonb_agg(to_jsonb(t) order by id) from public.ask_messages t),
 'threads',(select jsonb_agg(to_jsonb(t) order by id) from public.ask_conversations t),
 'usage',(select jsonb_agg(to_jsonb(t) order by account_id) from public.daily_usage t),
 'seats',(select jsonb_agg(to_jsonb(t) order by purchaser_id) from public.seats t))`;
const read=db=>sql(db,state);
const active=()=>JSON.parse(sql('source',"select jsonb_agg(id order by id) from public.profiles"));
let running=false;
try {
 invoke('initdb',['-D',join(dir,'db'),'-U','postgres','--auth-local=trust','--auth-host=reject','--no-locale','-E','UTF8']);
 pg('-l',join(dir,'log'),'-o',"-k "+dir+" -c listen_addresses=''","-w","start");
 running=true;
 assert.equal(sql('postgres','show listen_addresses'),'');
 sql('postgres',`create role service_role bypassrls;create role authenticated;create role anon;
  create database source;create database recovery;`);
 sql('source',`
 create table public.profiles(id uuid primary key);
 insert into public.profiles select gen_random_uuid() from generate_series(1,5);
 create table public.ask_conversations(id uuid primary key,user_id uuid not null references public.profiles on delete cascade);
 create table public.ask_messages(id uuid primary key,user_id uuid not null references public.profiles on delete cascade,
 conversation_id uuid not null references public.ask_conversations(id) on delete cascade,body text);
 alter table public.ask_conversations enable row level security;
 alter table public.ask_messages enable row level security;
 insert into public.ask_conversations select gen_random_uuid(),id from public.profiles;
 insert into public.ask_messages select gen_random_uuid(),user_id,id,'synthetic' from public.ask_conversations;
 create table public.daily_usage(account_id uuid primary key references public.profiles on delete cascade,used int);
 insert into public.daily_usage select id,2 from public.profiles;
 create table public.seats(purchaser_id uuid primary key references public.profiles on delete cascade,
 recipient_id uuid references public.profiles on delete cascade);
 `+legacy+change+readFileSync(new URL('ask-ownership-change.sql',import.meta.url),'utf8'));
 const ids=active();
 assert.equal(ids.length,5);
 for(const id of ids)assert.match(id,/^[0-9a-f-]{36}$/);
 sql('source',`insert into public.seats values ('${ids[0]}','${ids[1]}'),('${ids[2]}','${ids[3]}');
 update public.rate_limit_buckets set tokens=7.123456 where identifier='${ids[2]}';`);
 const old=read('source');
 invoke('pg_dump',[...socket,'-Fc','-f',file,'source']);
 // First closure affects a purchaser. Second affects an unrelated user.
 const closed=[ids[0],ids[4]];
 for(const id of closed)sql('source',`delete from public.profiles where id='${id}'`);
 const latest=read('source');
 assert.notEqual(old,latest);
 writeFileSync(log,JSON.stringify(closed),{mode:0o600,flush:true});
 invoke('pg_restore',[...socket,'--exit-on-error','--single-transaction','-d','recovery',file]);
 assert.equal(read('recovery'),old);
 console.log('PASS local PostgreSQL archive retains six counters, six-decimal precision, chat ownership and synthetic seats');
 const replay=(excluded,interrupt=false)=>{
  assert.deepEqual(excluded,ids.filter(id=>!active().includes(id)),'missing or inconsistent closure record');
  const statements=excluded.map(id=>"delete from public.profiles where id='"+id+"';").join('\n');
  sql('recovery','begin;'+statements+(interrupt?'select 1/0;':'commit;'));
 };
 for(const invalid of [null,[],[ids[0]],[ids[2]],ids])assert.throws(()=>replay(invalid),/closure record/);
 const journal=JSON.parse(readFileSync(log,'utf8'));
 assert.throws(()=>replay(journal,true),/division by zero/);
 assert.equal(read('recovery'),old);
 for(let i=0;i<2;i++){
  replay(journal);
  assert.equal(read('recovery'),latest);
 }
 const final=JSON.parse(latest);
 assert.deepEqual(['profiles','counters','threads','chats','usage','seats'].map(k=>final[k].length),[3,4,3,3,3,1]);
 for(const id of closed)assert.ok(!latest.includes(id));
 assert.equal(final.counters.filter(x=>x.identifier==='anonymous'&&x.profile_id===null).length,1);
 assert.throws(()=>sql('recovery',"set role service_role; update public.rate_limit_buckets set tokens=2 where identifier='anonymous'"),/ask_rate_owned_write/);
 console.log('PASS missing and inconsistent journal refused, interrupted replay rolled back, two retries matched all surviving records and kept the anonymous row read-only');
}finally{
 if(running)pg('-m','fast','-w','stop');
 rmSync(dir,{recursive:true,force:true});
 console.log('Disposable cluster, backup and test journal removed');
}
