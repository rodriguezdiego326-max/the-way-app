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
