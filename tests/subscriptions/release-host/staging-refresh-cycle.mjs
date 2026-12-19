// Generate a Staging V2 transaction. Never run as a scheduled monitoring query.
// All existing work items must be in review. Only the synthetic item can be claimed.
// Inspect the SQL before use. Pass the five returned events to checkCycle afterwards.
import {readBillingAlert} from './read-billing-alert.mjs';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
const read=name=>readFileSync(new URL(name,import.meta.url),'utf8');
const monitor=read('staging-subscription-alert.sql');
assert.equal(createHash('sha256').update(monitor).digest('hex'),
  '2f544377cdfb5505694d50d56c929512331ae9e32d26f0bdf0e6c91ba7c02c28','review changed alert SQL before running');
export function checkCycle(events) {
  assert.ok(Array.isArray(events) && events.length===5, 'five monitor readings required');
  const expected = [[],['REFRESH_JOBS_READY'],[],['REFRESH_LEASE_EXPIRED'],[]];
  return events.map((event,i)=>{
    const result=readBillingAlert({structuredContent:[{staging_subscription_alert:event}]});
    assert.deepEqual(result.issue_codes,expected[i]);
    assert.equal(result.checked_at,events[0].checked_at);
    assert.equal(result.staging_status,'MATCHED');
    assert.equal(result.staging_plan,events[0].staging_plan);
    assert.deepEqual(result.queue_counts,{...events[0].queue_counts,
      refresh_ready:Number(i===1),refresh_expired_leases:Number(i===3)});
    return result.issue_codes[0] ?? result.state;
  });
}
const check=monitor.replace(/--[^\n]*/g,'').trim().split(';').map(v=>v.trim());
assert.deepEqual([check.length,check[0],check[2],check[3]],[4,'begin read only','rollback','']);
assert.match(check[1],/^with clock as/i);
assert.doesNotMatch(check[1],/\b(insert|update|delete|alter|drop|execute|perform|create)\b/i);
export const monitorSelect=check[1];
export const trial=`begin isolation level repeatable read;
set local search_path=pg_catalog;
set local statement_timeout='10s';
set local lock_timeout='1s';
do $exercise$
declare
 account uuid:=gen_random_uuid();
 original text:=floor(10000000000000000000::numeric+random()::numeric*80000000000000000000)::text;
 now_at timestamptz:=statement_timestamp();
 first_token uuid; second_token uuid; job record; alert jsonb; report jsonb:='[]';
 expected text[]:=array['QUIET','REFRESH_JOBS_READY','QUIET','REFRESH_LEASE_EXPIRED','QUIET'];
begin
 if (select encode(sha256(convert_to(string_agg(c.relname||':'||c.oid::text,',' order by c.relname),'UTF8')),'hex') from pg_catalog.pg_class c where c.relnamespace='billing_candidate'::regnamespace and c.relname in ('customer_sandbox_receipts','sandbox_family_grace','customer_sandbox_window','staging_family_apple_sandbox_events','observations','grace_evidence','refresh_jobs') and c.relkind='r') is distinct from 'd0c74f284cba939f6550d704f41e6ebd78f8096ba4993b58a480188dd6e3f50b'
 then raise exception 'unexpected staging fingerprint'; end if;
 if not pg_try_advisory_xact_lock(724363,12018) or billing_candidate.release_enabled() is not false
  or exists(select from billing_candidate.customer_sandbox_window)
  or exists(select from billing_candidate.refresh_jobs where state<>'review' or lease_token is not null)
  or exists(select from billing_candidate.lineages where original_transaction_id=original or account_id=account)
  or exists(select from billing_candidate.transaction_owners where transaction_id=original)
  or exists(select from pg_trigger where not tgisinternal and tgrelid in ('billing_candidate.lineages'::regclass,
   'billing_candidate.refresh_jobs'::regclass,'billing_candidate.transaction_owners'::regclass,'billing_candidate.observations'::regclass))
 then raise exception 'busy or different state'; end if;
 if (select count(*) from pg_proc where pronamespace='billing_candidate'::regnamespace
  and proname in ('claim_refresh_job','fail_refresh_job','commit_refresh_job')
  and not has_function_privilege('anon',oid,'execute')
  and not has_function_privilege('authenticated',oid,'execute')
  and has_function_privilege('service_role',oid,'execute'))<>3
 then raise exception 'worker permissions';end if;
 begin
  for step in 1..5 loop
   if step=2 then
    insert into billing_candidate.lineages values (original,account);
    insert into billing_candidate.refresh_jobs(original_transaction_id,state,available_at,attempts)
      values(original,'queued',now_at-interval '1 second',0);
   elsif step=3 then
    select * into strict job from billing_candidate.claim_refresh_job();
    first_token:=job.lease_token;
    if job.original_transaction_id is distinct from original or job.account_id is distinct from account or job.attempts<>1
     or first_token is null then raise exception 'first claim'; end if;
    if billing_candidate.fail_refresh_job(original,first_token,false,60) is not true
     then raise exception 'record failure'; end if;
    if not exists(select from billing_candidate.refresh_jobs where original_transaction_id=original and state='queued'
       and attempts=1 and lease_token is null and available_at>=now_at+interval '60 seconds')
    then raise exception 'worker retry backoff'; end if;
    if exists(select from billing_candidate.claim_refresh_job()) then raise exception 'early claim'; end if;
   elsif step=4 then
    update billing_candidate.refresh_jobs set available_at=now_at-interval '1 second' where original_transaction_id=original;
    select * into strict job from billing_candidate.claim_refresh_job();
    second_token:=job.lease_token;
    if second_token is null or second_token=first_token or job.attempts<>2 then raise exception 'retry lease';end if;
    update billing_candidate.refresh_jobs set lease_until=now_at-interval '1 second'
      where original_transaction_id=original and lease_token=second_token;
   elsif step=5 then
    select * into strict job from billing_candidate.claim_refresh_job();
    if job.attempts<>3 or job.original_transaction_id is distinct from original or job.lease_token=second_token
     or billing_candidate.fail_refresh_job(original,second_token,true,0) is not false then raise exception 'stale lease';end if;
    if billing_candidate.commit_refresh_job(original,job.lease_token,account,original,now_at,now_at-interval '2 seconds',
      'com.rfgforge.solapath.family.monthly',2,now_at-interval '1 second',false) is distinct from 'committed'
     then raise exception 'unexpected final decision'; end if;
    if exists(select from billing_candidate.refresh_jobs where original_transaction_id=original)
     or billing_candidate.resolve_purchaser(account) is distinct from 'free'
    then raise exception 'recovery';end if;
   end if;
   select staging_subscription_alert into strict alert from (
${check[1]}
   ) as observed;
   if alert->>'state' is distinct from (case when expected[step]='QUIET' then 'QUIET' else 'ALERT' end)
    or alert->'issue_codes' is distinct from (case when expected[step]='QUIET' then '[]'::jsonb else jsonb_build_array(expected[step]) end)
    then raise exception 'unexpected state at %',step;end if;
   report:=report||jsonb_build_array(alert);
  end loop;
  raise exception using errcode='P7197',message='discard synthetic refresh';
 exception when sqlstate 'P7197' then
  if sqlerrm<>'discard synthetic refresh' then raise;end if;
 end;
 if exists(select from billing_candidate.lineages where original_transaction_id=original)
 or exists(select from billing_candidate.refresh_jobs where original_transaction_id=original)
 or exists(select from billing_candidate.observations where original_transaction_id=original)
 or exists(select from billing_candidate.transaction_owners where transaction_id=original)
 or billing_candidate.release_enabled() is not false then raise exception 'restore'; end if;
 perform set_config('solapath.refresh_cycle',report::text,true);
end;
$exercise$;
select current_setting('solapath.refresh_cycle')::jsonb as events;
rollback;
`;
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)process.stdout.write(trial);
