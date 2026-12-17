-- Append inside BEGIN with a fresh install, or run inside BEGIN on empty Staging V2.
-- No provider calls. The selector and synthetic rows must never leave this transaction.
do $check$
declare
  actor uuid; sid uuid; body jsonb; response jsonb;
  moment timestamptz:=statement_timestamp();
begin
  select f.account_id,s.id into strict actor,sid
    from billing_candidate.staging_sandbox_membership_fixture f join auth.sessions s on s.user_id=f.account_id
    where f.singleton and billing_candidate.check_active_session(f.account_id,s.id)
    order by s.created_at desc limit 1;
  if exists(select from billing_candidate.customer_sandbox_receipts)
    or exists(select from billing_candidate.customer_sandbox_window) then raise exception 'requires_empty_fixture'; end if;
  if exists(select from pg_roles r where r.rolname in ('anon','authenticated') and
   (has_function_privilege(r.oid,'public.billing_customer_sandbox(uuid,uuid,jsonb)','execute') or
    has_function_privilege(r.oid,'billing_candidate.customer_sandbox(uuid,uuid,jsonb)','execute') or
    has_table_privilege(r.oid,'billing_candidate.customer_sandbox_receipts','SELECT,INSERT,UPDATE,DELETE') or
    has_table_privilege(r.oid,'billing_candidate.customer_sandbox_window','SELECT,INSERT,UPDATE,DELETE')))
    then raise exception 'unexpected_grants'; end if;
  if not has_function_privilege('service_role','public.billing_customer_sandbox(uuid,uuid,jsonb)','execute')
    or not has_function_privilege('service_role','billing_candidate.customer_sandbox(uuid,uuid,jsonb)','execute')
    then raise exception 'missing_service_grant'; end if;
  response:=public.billing_customer_sandbox(actor,sid,null);
  if (response @> '{"status":"available","checkoutEnabled":false,"plan":"free"}') is not true then raise exception 'default_pause'; end if;
  if public.billing_customer_sandbox(actor,gen_random_uuid(),null)->>'status' is distinct from 'denied'
    or public.billing_customer_sandbox(gen_random_uuid(),sid,null)->>'status' is distinct from 'denied'
    then raise exception 'account_or_session_scope'; end if;
  insert into billing_candidate.customer_sandbox_window(opens_at,closes_at) values(moment-interval '1 second',moment+interval '1 minute');
  if public.billing_customer_sandbox(actor,sid,null)->>'checkoutEnabled' is distinct from 'true' then raise exception 'window_closed'; end if;
  body:=jsonb_build_object('environment','Sandbox','bundleId','com.rfgforge.solapath','account',actor,
    'original','990000000000000000000000000001','transaction','990000000000000000000000000002',
    'product','com.rfgforge.solapath.family.monthly','purchased',moment-interval '1 minute',
    'signed',moment,'expires',moment+interval '15 minutes','invalidated',false);
  response:=public.billing_customer_sandbox(actor,sid,body);
  if (response @> '{"status":"recorded","plan":"family"}') is not true or
    response->>'transactionId' is distinct from body->>'transaction' then raise exception 'claim'; end if;
  delete from billing_candidate.customer_sandbox_window where singleton;
  response:=public.billing_customer_sandbox(actor,sid,body);
  if (response @> '{"status":"already_recorded","plan":"family","checkoutEnabled":false}') is not true then raise exception 'restore_during_pause'; end if;
  if public.billing_customer_sandbox(actor,sid,body||'{"product":"com.rfgforge.solapath.plus.monthly"}')->>'status'
      is distinct from 'conflict' then raise exception 'conflicting_replay'; end if;
  perform public.billing_customer_sandbox(actor,sid,body||'{"invalidated":true}');
  if public.billing_customer_sandbox(actor,sid,body)->>'plan' is distinct from 'free' or
    (select count(*) from billing_candidate.customer_sandbox_receipts)<>1 then raise exception 'revocation'; end if;
end $check$;
select 'passed' as customer_sandbox_rehearsal, statement_timestamp() as checked_at;
rollback;
