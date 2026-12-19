import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
import {legacy,change,snapshot} from './ask-rate-legacy.mjs';

test('five counters and a legacy sentinel survive transition and rollback, writes stay owner-bound',async t=>{
 const db=new PGlite();
 t.after(()=>db.close());
 await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;
 create table public.profiles(id uuid primary key);
 insert into public.profiles select gen_random_uuid() from generate_series(1,5);`+legacy);
 const rows=async()=>JSON.stringify((await db.query(snapshot)).rows);
 const inspect=readFileSync(new URL('ask-rate-preserve-readiness.sql',import.meta.url),'utf8');
 const summary=async()=> (await db.exec(inspect)).flatMap(x=>x.rows);
 assert.deepEqual(await summary(),[{total:6,linked:5,preserve_unlinked:1,review_required:0,compatible_data_only:true}]);
 const initial=await rows();
 assert.equal(JSON.parse(initial).length,6);
 for(const edit of [
  "update public.rate_limit_buckets set identifier='unknown' where identifier='anonymous'",
  "update public.rate_limit_buckets set identifier=gen_random_uuid()::text where identifier='anonymous'",
  "update public.rate_limit_buckets set last_refill_at=now() where identifier='anonymous'",
  "update public.rate_limit_buckets set tokens=null",
  "update public.rate_limit_buckets set endpoint='different'",
  "update public.rate_limit_buckets set tokens=21"
 ]){
  await db.exec('begin;'+edit);
  const report=await db.query(inspect.slice(inspect.indexOf('with rows'),inspect.indexOf('rollback;')));
  assert.equal(report.rows[0].compatible_data_only,false);
  assert.ok(report.rows[0].review_required>0);
  await assert.rejects(db.exec(change),/review rate records/);
  await db.exec('rollback');
  assert.equal(await rows(),initial);
 }
 await db.exec('begin;'+change);
 assert.equal(await rows(),initial);
 await db.exec('rollback');
 assert.equal(await rows(),initial);
 await db.exec(change);
 assert.equal(await rows(),initial);
 await assert.rejects(db.exec(change),/review rate table/);
 const count=async()=>Number((await db.query('select count(*) as n from public.rate_limit_buckets')).rows[0].n);
 for(const role of ['anon','authenticated']){
  await db.exec('set role '+role);
  await assert.rejects(db.query('select tokens from public.rate_limit_buckets'),/permission denied/);
  await db.exec('reset role');
 }
 const id=JSON.parse(initial).find(x=>x.identifier!=='anonymous').identifier;
 await db.exec('set role service_role');
 await assert.rejects(db.exec("update public.rate_limit_buckets set tokens=1 where identifier='anonymous'"),/ask_rate_owned_write/);
 await assert.rejects(db.exec("insert into public.rate_limit_buckets(identifier) values(gen_random_uuid()::text)"),/ask_rate_profile/);
 await assert.rejects(db.exec("delete from public.rate_limit_buckets"),/permission denied/);
 await db.query('update public.rate_limit_buckets set tokens=7.123456 where identifier=$1',[id]);
 assert.equal(Number((await db.query('select tokens from public.rate_limit_buckets where identifier=$1',[id])).rows[0].tokens),7.123456);
 await db.exec('reset role');
 await db.query('delete from public.profiles where id=$1',[id]);
 assert.equal(await count(),5);
 assert.equal(Number((await db.query("select tokens from public.rate_limit_buckets where profile_id is null and identifier='anonymous'")).rows[0].tokens),3.25);
 await db.exec("delete from public.rate_limit_buckets where identifier='anonymous'; set role service_role");
 await assert.rejects(db.exec("insert into public.rate_limit_buckets(identifier) values('anonymous')"),/ask_rate_owned_write/);
});

test('a write pause after fractional refills keeps exact balances and still permits account cleanup',async t=>{
 const db=new PGlite();
 t.after(()=>db.close());
 await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;
 create table public.profiles(id uuid primary key);
 insert into public.profiles select gen_random_uuid() from generate_series(1,5);`+legacy+change);
 // Use the stored precision here. The pre-migration snapshot casts to two places.
 const read=async()=> (await db.query(`select id,identifier,profile_id,endpoint,tokens::text as balance,
  last_refill_at::text,created_at::text from public.rate_limit_buckets order by id`)).rows;
 const [first,second,closed]=(await read()).filter(r=>r.profile_id);
 const service=async query=>{
  await db.exec('set role service_role');
  try{return await query()}finally{await db.exec('reset role')}
 };
 const write=(id,balance)=>service(()=>db.query('update public.rate_limit_buckets set tokens=$1 where identifier=$2 returning tokens',[balance,id]));
 await write(first.identifier,'0.999999');
 await write(second.identifier,'7.123456');
 const exact=await read();
 assert.equal(exact.find(r=>r.id===first.id).balance,'0.999999');
 assert.equal((await db.query('select count(*)::int as n from public.rate_limit_buckets where tokens<>round(tokens,2)')).rows[0].n,2);
 // Never narrow the column or resurrect permissive historical grants.
 // Only this in-memory database can run the interruption exercise.
 const pause='revoke insert(identifier,endpoint,tokens,last_refill_at),update(tokens,last_refill_at) on public.rate_limit_buckets from service_role;';
 const resume='grant insert(identifier,endpoint,tokens,last_refill_at),update(tokens,last_refill_at) on public.rate_limit_buckets to service_role;';
 const blocked=async()=>{
  await assert.rejects(write(first.identifier,'1'),/permission denied/);
  await assert.rejects(service(()=>db.exec('insert into public.rate_limit_buckets(identifier) values(gen_random_uuid()::text)')),/permission denied/);
 };
 await db.exec('begin;'+pause+pause+'commit;');
 await blocked();
 assert.deepEqual(await read(),exact);
 await db.exec('begin;'+resume+'rollback;');
 await blocked();
 assert.deepEqual(await read(),exact);
 await db.query('delete from public.profiles where id=$1',[closed.profile_id]);
 const survivors=exact.filter(r=>r.id!==closed.id);
 assert.deepEqual(await read(),survivors);
 await db.exec('begin;'+resume+resume+'commit;');
 assert.deepEqual(await read(),survivors);
 await assert.rejects(write('anonymous','1'),/ask_rate_owned_write/);
 await assert.rejects(service(()=>db.exec('delete from public.rate_limit_buckets')),/permission denied/);
 for(const role of ['anon','authenticated']){
  const grants=await db.query("select has_any_column_privilege($1::name,'public.rate_limit_buckets','SELECT,INSERT,UPDATE') as access",[role]);
  assert.equal(grants.rows[0].access,false);
 }
 assert.equal((await write(second.identifier,'6.123456')).rows.length,1);
 const result=await read();
 assert.deepEqual(result,survivors.map(r=>r.id===second.id?{...r,balance:'6.123456'}:r));
});
