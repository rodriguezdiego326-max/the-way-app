-- OFFLINE CANDIDATE. No production migration, scheduler, API calls or access grants.
-- Select existing bound lineages for refresh BEFORE the existing 15-minute
-- freshness window expires. Expiration and verified denials stay fail-closed.
-- A future leased scheduler must handle concurrency, retry/backoff and quotas.
create function billing_candidate.plan_purchaser_refresh(p_limit integer default 50)
returns table(original_transaction_id text, account_id uuid, refresh_reason text, due_at timestamptz)
language plpgsql stable security definer set search_path='' as $$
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
end; $$;
revoke all on function billing_candidate.plan_purchaser_refresh(integer) from public,anon,authenticated,service_role;
grant execute on function billing_candidate.plan_purchaser_refresh(integer) to service_role;

-- Distinguish an unavailable or expired snapshot from a known denial for
-- server diagnostics only. This function does not grant access or replace
-- the authoritative resolver. Outages never extend the existing deadline.
create function billing_candidate.purchaser_refresh_state(p_original text)
returns text language sql stable security definer set search_path='' as $$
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
$$;
revoke all on function billing_candidate.purchaser_refresh_state(text) from public,anon,authenticated,service_role;
grant execute on function billing_candidate.purchaser_refresh_state(text) to service_role;
