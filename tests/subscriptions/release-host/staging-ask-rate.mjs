// Staging V2 only. These helpers generate SQL locally, without opening a connection.
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {sqlStatements} from '../../../scripts/assemble-subscription-staging-bootstrap.mjs';
import {assembleAsk} from './staging-ask-assembly.mjs';

const report=name=>sqlStatements(readFileSync(new URL(name,import.meta.url),'utf8'))[2].text.replace(/;$/,'');
export const rateDDL=`
create table public.rate_limit_buckets (
 identifier text not null,
 endpoint text not null check(endpoint='intelligence'),
 tokens numeric(12,6) not null check(tokens between 0 and 20),
 last_refill_at timestamptz not null check(isfinite(last_refill_at)),
 profile_id uuid generated always as (identifier::uuid) stored references public.profiles(id) on delete cascade,
 check(identifier=(identifier::uuid)::text),
 primary key(identifier,endpoint)
);
create index ask_bucket_profile_cleanup on public.rate_limit_buckets(profile_id);
alter table public.rate_limit_buckets enable row level security;
revoke all on public.rate_limit_buckets from public,anon,authenticated,service_role;
grant select(identifier,endpoint,tokens,last_refill_at),insert(identifier,endpoint,tokens,last_refill_at),
 update(tokens,last_refill_at) on public.rate_limit_buckets to service_role;`;

export function assembleRate(direction){
 if(!['forward','rollback'].includes(direction))throw Error('expected forward or rollback');
 const forward=direction==='forward';
 // Reuse the exact ledger locks, closed switches and project identity checks.
 const base=assembleAsk('forward');
 const start=base.indexOf(' perform set_config(');
 const end=base.indexOf(' select count(*),count(*) filter',start);
 if(start<0||end<0||!base.slice(start,end).includes('controls or queues not idle'))throw Error('guard unavailable');
 const verify=`
 lock table public.rate_limit_buckets in access exclusive mode nowait;
 if (select result from (${report('ask-service-readiness.sql')}) r where relation='rate_limit_buckets')
      is distinct from 'catalog_match'
 or exists(select from pg_policy where polrelid='public.rate_limit_buckets'::regclass)
 or exists(select from pg_trigger where tgrelid='public.rate_limit_buckets'::regclass and not tgisinternal)
 or row_security_active('public.rate_limit_buckets'::regclass)
 or exists(select from public.rate_limit_buckets)
 or (select count(*) from pg_attribute where attrelid='public.rate_limit_buckets'::regclass and attnum>0 and not attisdropped)<>5
 or not exists(select from pg_constraint where conrelid='public.rate_limit_buckets'::regclass and contype='f'
     and confrelid='public.profiles'::regclass and confdeltype='c' and convalidated and conkey=array[5]::smallint[])
 or not exists(select from pg_attribute where attrelid='public.rate_limit_buckets'::regclass
     and attname='profile_id' and attnum=5 and attgenerated='s')
 then raise exception 'unexpected or populated request guard'; end if;`;
 const absent=`if to_regclass('public.rate_limit_buckets') is not null then raise exception 'request guard already present'; end if;`;
 return `-- Staging V2 only. No user, balance or billing changes.
do $rate$
declare total integer; bad integer;
 previous_path text:=current_setting('search_path'); previous_timeout text:=current_setting('lock_timeout');
begin
${base.slice(start,end)}
 select count(*),count(*) filter(where result is distinct from 'matched')
 into total,bad from (${report('ask-readiness.sql')}) r;
 if total<>11 or bad<>0 then raise exception 'unexpected Ask functions'; end if;
 if not exists(select from pg_roles where rolname='service_role' and rolbypassrls)
 then raise exception 'unexpected service authority'; end if;
 ${forward?absent:verify}
 ${forward?rateDDL:'drop table public.rate_limit_buckets restrict;'}
 ${forward?verify:absent}
 perform set_config('search_path',previous_path,true);
 perform set_config('lock_timeout',previous_timeout,true);
end;
$rate$;\n`;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)process.stdout.write(assembleRate(process.argv[2]));
