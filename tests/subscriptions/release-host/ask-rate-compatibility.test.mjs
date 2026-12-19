import {readFileSync} from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';

const query=readFileSync(new URL('./ask-rate-compatibility.sql',import.meta.url),'utf8');
const id='00000000-0000-4000-8000-000000000001';
test('Ask counter preflight rejects unknown owners without exposing or changing any row',async t=>{
 const db=new PGlite();
 t.after(()=>db.close());
 await db.exec(`create table public.profiles(id uuid primary key);
 create table public.rate_limit_buckets(identifier text,endpoint text,tokens numeric,last_refill_at timestamptz);
 insert into public.profiles values('${id}');`);
 const check=async(total,other,unresolved,invalid,repeated,compatible)=>{
  const rows=(await db.exec(query)).flatMap(x=>x.rows);
  assert.deepEqual(rows,[{total,other_endpoints:other,unresolved_owners:unresolved,
   invalid_states:invalid,repeated_rows:repeated,compatible_rows:compatible,all_rows_compatible:compatible===total}]);
 };
 await check(0,0,0,0,0,0);
 const add=(identifier,endpoint='intelligence',tokens=7,stamp='now')=>
  db.query('insert into public.rate_limit_buckets values ($1,$2,$3,$4)',[identifier,endpoint,tokens,stamp]);
 await add(id);
 await check(1,0,0,0,0,1);
 await add('legacy-marker');
 await check(2,0,1,0,0,1);
 await add(id.replace(/1$/,'2'));
 await add(null,null,null,null);
 await add(id,'another',21);
 await add(id,'intelligence',1,'infinity');
 const snapshot=()=>db.query('select * from public.rate_limit_buckets order by ctid');
 const before=await snapshot();
 await check(6,2,3,3,2,0);
 assert.deepEqual((await snapshot()).rows,before.rows);
});
