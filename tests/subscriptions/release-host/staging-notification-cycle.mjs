// Only generate SQL for the isolated Staging V2 database. These are invented
// production-tagged queue records, never Apple events. Do not enable release.
import {monitorSelect} from './staging-refresh-cycle.mjs';
import {pathToFileURL} from 'node:url';
export const rehearsal=`begin isolation level repeatable read;
set local search_path=pg_catalog;
set local statement_timeout='10s';
set local lock_timeout='1s';
do $test$
declare
 item uuid:=gen_random_uuid(); other uuid:=gen_random_uuid();
 ref text:=floor(10000000000000000000::numeric+random()::numeric*80000000000000000000)::text;
 stamp timestamptz:=statement_timestamp()-interval '1 second';
 hash text:=encode(sha256(convert_to(item::text,'UTF8')),'hex');
 job record; lost uuid; first_lease uuid; reading jsonb; report jsonb:='[]';
 expected text[]:=array['QUIET','NOTIFICATION_JOBS_READY','QUIET','NOTIFICATION_LEASE_EXPIRED','QUIET','NOTIFICATION_REVIEW_ADDED','QUIET'];
begin
 if (select encode(sha256(convert_to(string_agg(c.relname||':'||c.oid::text,',' order by c.relname),'UTF8')),'hex') from pg_class c where c.relnamespace='billing_candidate'::regnamespace and c.relname in ('customer_sandbox_receipts','sandbox_family_grace','customer_sandbox_window','staging_family_apple_sandbox_events','observations','grace_evidence','refresh_jobs') and c.relkind='r') is distinct from 'd0c74f284cba939f6550d704f41e6ebd78f8096ba4993b58a480188dd6e3f50b'
 then raise exception 'unexpected staging fingerprint'; end if;
 if not pg_try_advisory_xact_lock(724363,12018) or billing_candidate.release_enabled() is not false
 or exists(select from billing_candidate.customer_sandbox_window)
 or exists(select from billing_candidate.notification_inbox where notification_id in (item,other) or
  original_transaction_id=ref or (environment='Production' and state in ('queued','leased')))
 or exists(select from billing_candidate.notification_review where notification_id in (item,other))
 or exists(select from billing_candidate.lineages where original_transaction_id=ref)
 or exists(select from pg_trigger where not tgisinternal and tgrelid in
  ('billing_candidate.notification_inbox'::regclass,'billing_candidate.notification_review'::regclass))
 or (select count(*) from pg_proc where pronamespace='billing_candidate'::regnamespace and
  proname in ('record_notification','claim_notification','production_claim_notification','finish_notification','production_fail_notification')
  and not has_function_privilege('anon',oid,'execute') and not has_function_privilege('authenticated',oid,'execute')
  and has_function_privilege('service_role',oid,'execute'))<>5
 then raise exception 'busy or unreviewed';end if;
 begin
 for step in 1..7 loop
  if step=2 then
   if billing_candidate.record_notification('Production',item,hash,stamp,'DID_RENEW','reconcile',ref,ref) is distinct from 'stored'
    then raise exception 'store';end if;
   if billing_candidate.record_notification('Production',item,hash,stamp,'DID_RENEW','reconcile',ref,ref) is distinct from 'already_stored'
    then raise exception 'repeat';end if;
   if billing_candidate.record_notification('Production',item,hash,stamp,'REFUND','reconcile',ref,ref) is distinct from 'conflict'
    then raise exception 'conflict';end if;
   update billing_candidate.notification_inbox set available_at=stamp where notification_id=item and environment='Production';
   if exists(select from billing_candidate.production_claim_notification()) then raise exception 'closed coordinator';end if;
  elsif step=3 then
   select * into strict job from billing_candidate.claim_notification('Production');
   first_lease:=job.lease_token;
   if job.notification_id is distinct from item or job.attempts<>1 or first_lease is null then raise exception 'claim';end if;
   if billing_candidate.finish_notification('Production',item,first_lease,false) is not true then raise exception 'retry';end if;
   if exists(select from billing_candidate.claim_notification('Production')) or
    not exists(select from billing_candidate.notification_inbox where notification_id=item and state='queued' and available_at>=stamp+interval '60 seconds')
    then raise exception 'delay';end if;
  elsif step=4 then
   update billing_candidate.notification_inbox set available_at=stamp where notification_id=item and environment='Production';
   select * into strict job from billing_candidate.claim_notification('Production');
   lost:=job.lease_token;
   if job.notification_id is distinct from item or job.attempts<>2 or lost=first_lease then raise exception 'second lease';end if;
   update billing_candidate.notification_inbox set lease_until=stamp where notification_id=item and lease_token=lost;
  elsif step=5 then
   select * into strict job from billing_candidate.claim_notification('Production');
   if job.notification_id is distinct from item or job.attempts<>3 or lost=job.lease_token then raise exception 'reclaim';end if;
   if billing_candidate.finish_notification('Production',item,lost,true) is not false then raise exception 'stale';end if;
   if billing_candidate.finish_notification('Production',item,job.lease_token,true) is not true then raise exception 'complete';end if;
   if billing_candidate.record_notification('Production',item,hash,stamp,'DID_RENEW','reconcile',ref,ref) is distinct from 'already_stored'
    then raise exception 'repeat after completion';end if;
   if not exists(select from billing_candidate.notification_inbox where notification_id=item and state='completed' and attempts=3)
    then raise exception 'completion lost';end if;
  elsif step=6 then
   if billing_candidate.record_notification('Production',other,repeat('a',64),stamp,'DID_RENEW','reconcile',ref,ref) is distinct from 'stored'
    then raise exception 'review setup';end if;
   select * into strict job from billing_candidate.claim_notification('Production');
   if job.notification_id is distinct from other then raise exception 'review item';end if;
   if billing_candidate.production_fail_notification(other,job.lease_token,'unbound') is not true then raise exception 'review failure';end if;
   if not exists(select from billing_candidate.notification_review where notification_id=other and reason='unbound') then raise exception 'review missing';end if;
  elsif step=7 then
   raise exception using errcode='P7796',message='discard queue trial';
  end if;
  select staging_subscription_alert into strict reading from (
${monitorSelect}
  ) observed;
  if reading->'issue_codes' is distinct from (case when expected[step]='QUIET' then '[]'::jsonb else jsonb_build_array(expected[step]) end)
   then raise exception 'unexpected state %',step;end if;
  report:=report||jsonb_build_array(reading);
 end loop;
 exception when sqlstate 'P7796' then if sqlerrm<>'discard queue trial' then raise;end if;end;
 select staging_subscription_alert into strict reading from (
${monitorSelect}
 ) observed;
 if reading->>'state' is distinct from 'QUIET' or jsonb_array_length(report)<>6 then raise exception 'recovery';end if;
 report:=report||jsonb_build_array(reading);
 if exists(select from billing_candidate.notification_inbox where notification_id in (item,other))
 or exists(select from billing_candidate.notification_review where notification_id in (item,other))
 or billing_candidate.release_enabled() is not false then raise exception 'fixture cleanup';end if;
 perform set_config('solapath.queue_rehearsal',report::text,true);
end;
$test$;
select current_setting('solapath.queue_rehearsal')::jsonb as events;
rollback;
`;
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)process.stdout.write(rehearsal);
