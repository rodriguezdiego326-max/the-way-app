// Synthetic counterpart of the regular schema. No user values from the service.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=name=>readFileSync(new URL(name,import.meta.url),'utf8');
export const change=read('ask-rate-preserve.sql');
export const legacy=`
 create table public.rate_limit_buckets(
   id uuid primary key default gen_random_uuid(),identifier text not null,endpoint text not null default 'intelligence',
   tokens numeric(10,2) default 20,last_refill_at timestamptz default now(),created_at timestamptz default now(),
   unique(identifier,endpoint));
 alter table public.rate_limit_buckets enable row level security;
 grant all on public.rate_limit_buckets to anon,authenticated,service_role;
 insert into public.rate_limit_buckets(identifier,tokens,last_refill_at)
 values('anonymous',3.25,now()-interval '40 days');
 insert into public.rate_limit_buckets(identifier,tokens) select id::text,11.52 from public.profiles;
`;
export const snapshot="select id,identifier,endpoint,tokens::numeric(10,2),last_refill_at,created_at from public.rate_limit_buckets order by id";
export function prepareCounters(sql){
 assert.equal(process.env.API_URL,'http://127.0.0.1:54321');
 assert.equal(process.env.SOLAPATH_CUSTOMER_CLOSURE,'1');
 sql('begin;'+legacy+'commit;');
 const before=sql(snapshot);
 assert.equal(before.split('\n').length,4);
 sql('begin;'+change+'rollback;');
 assert.equal(sql(snapshot),before);
 sql('begin;'+change+'commit;');
 assert.equal(sql(snapshot),before);
 const anonymous=()=>sql("select id,tokens,last_refill_at,created_at from public.rate_limit_buckets where identifier='anonymous' and profile_id is null");
 const held=anonymous();
 assert.ok(held);
 console.log('PASS exact counter rollback and data preservation with a legacy anonymous row');
 return survivor=>{
  assert.equal(anonymous(),held);
  assert.match(survivor,/^[a-f0-9-]{36}$/);
  assert.equal(sql(`select count(*), count(*) filter(where profile_id='${survivor}' and tokens=2) from public.rate_limit_buckets`),'2|1');
  console.log('PASS two account closures removed only their counters and preserved the anonymous and survivor records');
 };
}
