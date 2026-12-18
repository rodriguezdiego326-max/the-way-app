-- Private routine definitions from Staging V2, 2026-12-18. No application rows.
-- Input for the guarded rollback and offline tests only. Do not run directly.
CREATE OR REPLACE FUNCTION billing_candidate.enqueue_refresh_jobs(p_limit integer DEFAULT 50)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare n integer;
begin
 if p_limit is null or p_limit<1 or p_limit>100 then raise exception 'invalid_batch_size'; end if;
 with latest as (
  select distinct on (o.original_transaction_id) o.* from billing_candidate.observations o
  where o.environment='Production' order by o.original_transaction_id,o.observed_at desc
 ), due as (
  select o.original_transaction_id,
   case when o.eligible and o.apple_status=1 then least(o.observed_at+interval '5 minutes',o.expires_at)
        when o.apple_status=4 then o.observed_at+interval '5 minutes'
        when o.apple_status=3 then o.observed_at+interval '15 minutes'
        else o.observed_at+interval '24 hours' end as due_at
  from latest o where o.observed_at<=statement_timestamp()
  and not exists(select 1 from billing_candidate.refresh_jobs j where j.original_transaction_id=o.original_transaction_id)
 ), batch as (
  select d.original_transaction_id from due d where d.due_at<=statement_timestamp()
  order by d.due_at,d.original_transaction_id limit p_limit
 )
 insert into billing_candidate.refresh_jobs(original_transaction_id,state)
 select b.original_transaction_id,'queued' from batch b on conflict do nothing;
 get diagnostics n=row_count; return n;
end; $function$;

CREATE OR REPLACE FUNCTION billing_candidate.plan_purchaser_refresh(p_limit integer DEFAULT 50)
 RETURNS TABLE(original_transaction_id text, account_id uuid, refresh_reason text, due_at timestamp with time zone)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 if p_limit is null or p_limit<1 or p_limit>100 then
  raise exception 'invalid_refresh_batch_size';
 end if;
 return query
 with latest as (
  select distinct on (o.original_transaction_id) o.*
  from billing_candidate.observations o
  order by o.original_transaction_id,o.observed_at desc
 ), schedule as (
  select l.original_transaction_id,l.account_id,
   case
    when l.eligible and l.apple_status=1 and l.expires_at>l.observed_at
      then least(l.observed_at+interval '5 minutes',l.expires_at)
    when l.apple_status=4 then l.observed_at+interval '5 minutes'
    when l.apple_status=3 then l.observed_at+interval '15 minutes'
    else l.observed_at+interval '24 hours'
   end as deadline,
   case
    when l.eligible and l.apple_status=1 and l.expires_at<=statement_timestamp() then 'expiration_check'
    when l.eligible and l.apple_status=1 then 'active_refresh'
    when l.apple_status in (3,4) then 'billing_recovery_check'
    else 'inactive_recheck'
   end as reason
  from latest l where l.environment='Production' and l.observed_at<=statement_timestamp()
 )
 select s.original_transaction_id,s.account_id,s.reason,s.deadline
 from schedule s where s.deadline<=statement_timestamp()
 order by s.deadline,s.original_transaction_id limit p_limit;
end; $function$;

CREATE OR REPLACE FUNCTION billing_candidate.purchaser_refresh_state(p_original text)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select coalesce((
  select case
   when o.observed_at>statement_timestamp() then 'invalid_clock'
   when not o.eligible or o.apple_status<>1 then 'verified_denial'
   when o.expires_at<=statement_timestamp() then 'expired'
   when o.observed_at<=statement_timestamp()-interval '15 minutes' then 'stale_snapshot'
   when o.observed_at<=statement_timestamp()-interval '5 minutes' then 'refresh_due'
   else 'fresh'
  end
  from billing_candidate.observations o
  where o.original_transaction_id=p_original
  order by o.observed_at desc limit 1
 ),'unbound_or_missing');
$function$;

CREATE OR REPLACE FUNCTION billing_candidate.record_grace_observation(p_original text, p_account uuid, p_transaction text, p_observed timestamp with time zone, p_signed timestamp with time zone, p_product text, p_expires timestamp with time zone, p_renewal_signed timestamp with time zone, p_grace_expires timestamp with time zone, p_paid boolean)
 RETURNS text
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare cfg billing_candidate.grace_config%rowtype; prior billing_candidate.grace_evidence%rowtype; r text;
begin
 select * into cfg from billing_candidate.grace_config where singleton for share;
 if not found or not cfg.enabled or p_paid is null or (cfg.paid_only and not p_paid)
 or p_observed is null or p_expires is null or p_renewal_signed is null or p_grace_expires is null
 or not isfinite(p_renewal_signed) or not isfinite(p_grace_expires)
 or p_expires>p_observed or p_grace_expires<=p_observed or p_grace_expires<=clock_timestamp()
 or p_renewal_signed>p_observed+interval '60 seconds'
 or p_grace_expires-p_expires>make_interval(days=>cfg.days)
 then return 'rejected'; end if;
 -- Never bind a new owner from grace evidence.
 perform 1 from billing_candidate.lineages l where l.original_transaction_id=p_original and l.account_id=p_account for update;
 if not found then return 'rejected'; end if;
 if exists(select 1 from billing_candidate.observations o where o.original_transaction_id=p_original
 and o.transaction_id=p_transaction and o.apple_status=5) then return 'rejected'; end if;
 select * into prior from billing_candidate.grace_evidence g where g.original_transaction_id=p_original
 order by g.renewal_signed_at desc,g.observed_at desc limit 1;
 if found and (p_renewal_signed<prior.renewal_signed_at or
 (p_renewal_signed=prior.renewal_signed_at and (p_grace_expires,p_paid) is distinct from (prior.grace_expires_at,prior.paid_renewal)))
 then return 'stale'; end if;
 r:=billing_candidate.record_observation(p_original,p_account,p_transaction,p_observed,p_signed,p_product,4,p_expires,false,'Production');
 if r<>'stored' then return r; end if;
 insert into billing_candidate.grace_evidence values(p_original,p_observed,p_renewal_signed,p_grace_expires,p_paid);
 return 'stored';
end; $function$;

CREATE OR REPLACE FUNCTION billing_candidate.record_observation(p_original text, p_account uuid, p_transaction text, p_observed timestamp with time zone, p_signed timestamp with time zone, p_product text, p_status integer, p_expires timestamp with time zone, p_eligible boolean, p_environment text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_owner uuid;
  v_transaction_lineage text;
  v_latest billing_candidate.observations%rowtype;
begin
  if p_original is null or p_original !~ '^[0-9]{1,30}$'
    or p_transaction is null or p_transaction !~ '^[0-9]{1,30}$'
    or p_account is null or p_observed is null or p_signed is null or p_expires is null
    or not pg_catalog.isfinite(p_observed) or not pg_catalog.isfinite(p_signed) or not pg_catalog.isfinite(p_expires)
    or p_observed > pg_catalog.clock_timestamp() + interval '60 seconds'
    or p_signed > p_observed + interval '60 seconds'
    or p_environment is distinct from 'Production'
    or p_product is null or p_product not in (
      'com.rfgforge.solapath.plus.monthly', 'com.rfgforge.solapath.plus.annual',
      'com.rfgforge.solapath.family.monthly', 'com.rfgforge.solapath.family.annual')
    or p_status is null or p_status not between 1 and 5 or p_eligible is null
    or (p_eligible and (p_status <> 1 or p_expires <= p_observed))
  then return 'rejected'; end if;
  insert into billing_candidate.lineages values (p_original,p_account) on conflict do nothing;
  select account_id into v_owner from billing_candidate.lineages where original_transaction_id=p_original for update;
  if v_owner is distinct from p_account then return 'ownership_conflict'; end if;
  select * into v_latest from billing_candidate.observations
    where original_transaction_id=p_original order by observed_at desc limit 1;
  if found then
    if p_observed < v_latest.observed_at or p_signed < v_latest.signed_at then return 'stale'; end if;
    if p_observed = v_latest.observed_at then
      if (p_transaction,p_signed,p_product,p_status,p_expires,p_eligible,p_environment)
         is not distinct from (v_latest.transaction_id,v_latest.signed_at,v_latest.product_id,
         v_latest.apple_status,v_latest.expires_at,v_latest.eligible,v_latest.environment)
      then return 'already_stored'; else return 'snapshot_conflict'; end if;
    end if;
  end if;
  insert into billing_candidate.transaction_owners values (p_transaction,p_original) on conflict do nothing;
  select original_transaction_id into v_transaction_lineage from billing_candidate.transaction_owners
    where transaction_id=p_transaction;
  if v_transaction_lineage is distinct from p_original then
    -- A collision must not leave a newly claimed empty lineage behind.
    raise exception 'transaction_lineage_conflict' using errcode='23505';
  end if;
  insert into billing_candidate.observations values
    (p_original,p_account,p_transaction,p_observed,p_signed,p_product,p_status,p_expires,p_eligible,p_environment);
  return 'stored';
end;
$function$;

CREATE OR REPLACE FUNCTION billing_candidate.resolve_purchaser(p_account uuid)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 with newest as (
  select distinct on(o.original_transaction_id) o.* from billing_candidate.observations o
  where o.account_id=p_account order by o.original_transaction_id,o.observed_at desc
 ), valid as (
  select o.product_id from newest o
  left join billing_candidate.grace_evidence g using(original_transaction_id,observed_at)
  left join billing_candidate.grace_config c on c.singleton
  where o.environment='Production' and o.observed_at<=statement_timestamp()
   and o.observed_at>statement_timestamp()-interval '15 minutes'
   and ((o.eligible and o.apple_status=1 and o.expires_at>statement_timestamp())
    or (o.apple_status=4 and not o.eligible and c.enabled
      and g.grace_expires_at>statement_timestamp()
      and g.grace_expires_at-o.expires_at<=make_interval(days=>c.days)
      and (not c.paid_only or g.paid_renewal)))
 )
 select case when exists(select 1 from valid where product_id like 'com.rfgforge.solapath.family.%') then 'family'
 when exists(select 1 from valid where product_id like 'com.rfgforge.solapath.plus.%') then 'personal_plus'
 else 'free' end;
$function$;
