-- OFFLINE candidate extension. Apply only after the base ledger, notification
-- inbox, reconciliation commit and periodic refresh queue in isolated tests.
-- Configuration is administrator-controlled and disabled by default.
create table billing_candidate.grace_config(
 singleton boolean primary key check(singleton),
 enabled boolean not null default false,
 days integer not null check(days in (3,16,28)),
 paid_only boolean not null
);
insert into billing_candidate.grace_config values(true,false,3,true);
create table billing_candidate.grace_evidence(
 original_transaction_id text not null,
 observed_at timestamptz not null,
 renewal_signed_at timestamptz not null check(isfinite(renewal_signed_at)),
 grace_expires_at timestamptz not null check(isfinite(grace_expires_at)),
 paid_renewal boolean not null,
 primary key(original_transaction_id,observed_at),
 foreign key(original_transaction_id,observed_at)
 references billing_candidate.observations(original_transaction_id,observed_at),
 check(renewal_signed_at<=observed_at+interval '60 seconds'),
 check(grace_expires_at>observed_at)
);
alter table billing_candidate.grace_config enable row level security;
alter table billing_candidate.grace_evidence enable row level security;
revoke all on billing_candidate.grace_config,billing_candidate.grace_evidence from public,anon,authenticated,service_role;

-- Only callable by the definer of the lease-fenced wrappers below.
-- Store original paid expiry unchanged; separate signed grace evidence.
create function billing_candidate.record_grace_observation(
 p_original text,p_account uuid,p_transaction text,p_observed timestamptz,
 p_signed timestamptz,p_product text,p_expires timestamptz,
 p_renewal_signed timestamptz,p_grace_expires timestamptz,p_paid boolean
) returns text language plpgsql security invoker set search_path='' as $$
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
 -- A confirmed reversal can restore grace only when both verified signatures
 -- postdate the revocation. Never combine an old renewal with a new transaction.
 if p_signed is null or not billing_candidate.is_newer_than_revocation(
  p_original,p_transaction,least(p_signed,p_renewal_signed))
 then return 'rejected'; end if;
 select * into prior from billing_candidate.grace_evidence g where g.original_transaction_id=p_original
 order by g.renewal_signed_at desc,g.observed_at desc limit 1;
 if found and (p_renewal_signed<prior.renewal_signed_at or
 (p_renewal_signed=prior.renewal_signed_at and (p_grace_expires,p_paid) is distinct from (prior.grace_expires_at,prior.paid_renewal)))
 then return 'stale'; end if;
 r:=billing_candidate.record_observation(p_original,p_account,p_transaction,p_observed,p_signed,p_product,4,p_expires,false,'Production');
 if r<>'stored' then return r; end if;
 insert into billing_candidate.grace_evidence values(p_original,p_observed,p_renewal_signed,p_grace_expires,p_paid);
 return 'stored';
end; $$;
revoke all on function billing_candidate.record_grace_observation(text,uuid,text,timestamptz,timestamptz,text,timestamptz,timestamptz,timestamptz,boolean) from public,anon,authenticated,service_role;

-- Use the same evidence and policy for access and both refresh paths.
create or replace function billing_candidate.coverage_deadline(o billing_candidate.observations)
returns timestamptz language plpgsql stable security invoker set search_path='' as $$
declare deadline timestamptz;
begin
 if o.environment is distinct from 'Production' then return null; end if;
 if o.apple_status=1 and o.eligible then
  deadline:=o.expires_at;
 elsif o.apple_status=4 and not o.eligible then
  select g.grace_expires_at into deadline
  from billing_candidate.grace_evidence g
  join billing_candidate.grace_config c on c.singleton and c.enabled
  where g.original_transaction_id=o.original_transaction_id and g.observed_at=o.observed_at
    and g.grace_expires_at-o.expires_at<=make_interval(days=>c.days)
    and (not c.paid_only or g.paid_renewal);
 end if;
 return deadline;
end; $$;
revoke all on function billing_candidate.coverage_deadline(billing_candidate.observations)
 from public,anon,authenticated,service_role;

-- One evaluation for the latest observation in each lineage. Keep the
-- diagnostic vocabulary used by the refresh planner. The signed grace
-- deadline replaces paid expiry only for a matching, enabled proof.
create function billing_candidate.snapshot_state(o billing_candidate.observations)
returns text language plpgsql stable security invoker set search_path='' as $$
declare deadline timestamptz; at_time timestamptz:=statement_timestamp();
begin
 if o.environment is distinct from 'Production' then return 'verified_denial'; end if;
 if o.observed_at>at_time then return 'invalid_clock'; end if;
 deadline:=billing_candidate.coverage_deadline(o);
 if deadline is null then return 'verified_denial'; end if;
 if deadline<=at_time then return 'expired'; end if;
 if o.observed_at<=at_time-interval '15 minutes' then return 'stale_snapshot'; end if;
 if o.observed_at<=at_time-interval '5 minutes' then return 'refresh_due'; end if;
 return 'fresh';
end; $$;
revoke all on function billing_candidate.snapshot_state(billing_candidate.observations)
 from public,anon,authenticated,service_role;

create or replace function billing_candidate.purchaser_refresh_state(p_original text)
returns text language sql stable security definer set search_path='' as $$
 select coalesce((
  select billing_candidate.snapshot_state(o) from billing_candidate.observations o
  where o.original_transaction_id=p_original order by o.observed_at desc limit 1
 ),'unbound_or_missing')
$$;
revoke all on function billing_candidate.purchaser_refresh_state(text) from public,anon,authenticated,service_role;
grant execute on function billing_candidate.purchaser_refresh_state(text) to service_role;

create or replace function billing_candidate.resolve_purchaser(p_account uuid)
returns text language sql stable security definer set search_path='' as $$
 with newest as (
  select distinct on(o.original_transaction_id) o as snapshot from billing_candidate.observations o
  where o.account_id=p_account order by o.original_transaction_id,o.observed_at desc
 ), valid as (
  select (snapshot).product_id from newest
  where billing_candidate.snapshot_state(snapshot) in ('fresh','refresh_due')
 )
 select case when exists(select 1 from valid where product_id like 'com.rfgforge.solapath.family.%') then 'family'
 when exists(select 1 from valid where product_id like 'com.rfgforge.solapath.plus.%') then 'personal_plus'
 else 'free' end;
$$;

-- ISOLATED TEST CANDIDATE ONLY. Not a production migration.
-- Complete an existing production notification lease and write a verified
-- observation in one transaction. Never bind ownership through this path.
create function billing_candidate.commit_grace_reconciliation(
 p_id uuid,p_lease uuid,p_original text,p_account uuid,p_transaction text,
 p_observed timestamptz,p_signed timestamptz,p_product text,
 p_expires timestamptz,p_renewal_signed timestamptz,p_grace_expires timestamptz,p_paid boolean
) returns text language plpgsql security definer set search_path='' as $$
declare
 v_now timestamptz:=pg_catalog.clock_timestamp();
 v_result text;
begin
 if p_id is null or p_lease is null or p_original is null or p_account is null
 or p_observed is null or not pg_catalog.isfinite(p_observed)
 or p_observed>v_now or p_observed<v_now-interval '2 minutes'
 then return 'retry'; end if;
 perform 1 from billing_candidate.notification_inbox
 where environment='Production' and notification_id=p_id and kind='reconcile'
 and original_transaction_id=p_original and state='leased' and lease_token=p_lease and lease_until>v_now
 for update;
 if not found then return 'retry'; end if;
 perform 1 from billing_candidate.lineages where original_transaction_id=p_original
 and account_id=p_account for update;
 if not found then return 'retry'; end if;
 v_result:=billing_candidate.record_grace_observation(p_original,p_account,p_transaction,p_observed,
 p_signed,p_product,p_expires,p_renewal_signed,p_grace_expires,p_paid);
 if v_result<>'stored' then return 'retry'; end if;
 if not billing_candidate.finish_notification('Production',p_id,p_lease,true) then
   -- Roll back the ledger write rather than allow an expired lease to grant.
   raise exception 'reconciliation_lease_lost';
 end if;
 return 'committed';
end; $$;
revoke all on function billing_candidate.commit_grace_reconciliation(uuid,uuid,text,uuid,text,timestamptz,timestamptz,text,timestamptz,timestamptz,timestamptz,boolean) from public,anon,authenticated,service_role;
grant execute on function billing_candidate.commit_grace_reconciliation(uuid,uuid,text,uuid,text,timestamptz,timestamptz,text,timestamptz,timestamptz,timestamptz,boolean) to service_role;

create function billing_candidate.commit_grace_refresh_job(
 p_original text,p_lease uuid,p_account uuid,p_transaction text,p_observed timestamptz,
 p_signed timestamptz,p_product text,p_expires timestamptz,p_renewal_signed timestamptz,p_grace_expires timestamptz,p_paid boolean)
returns text language plpgsql security definer set search_path='' as $$
declare t timestamptz:=clock_timestamp(); r text;
begin
 if p_original is null or p_lease is null or p_account is null or p_observed is null
 or not pg_catalog.isfinite(p_observed) or p_observed>t or p_observed<t-interval '2 minutes' then return 'retry'; end if;
 perform 1 from billing_candidate.refresh_jobs j where j.original_transaction_id=p_original
 and j.state='leased' and j.lease_token=p_lease and j.lease_until>t for update;
 if not found then return 'retry'; end if;
 perform 1 from billing_candidate.lineages l where l.original_transaction_id=p_original and l.account_id=p_account for update;
 if not found then return 'retry'; end if;
 -- Do not allow an old exact replay to complete a job without refreshing.
 if exists(select 1 from billing_candidate.observations o where o.original_transaction_id=p_original and o.observed_at>=p_observed) then return 'retry'; end if;
 r:=billing_candidate.record_grace_observation(p_original,p_account,p_transaction,p_observed,p_signed,p_product,p_expires,p_renewal_signed,p_grace_expires,p_paid);
 if r<>'stored' then return 'retry'; end if;
 delete from billing_candidate.refresh_jobs j where j.original_transaction_id=p_original
 and j.state='leased' and j.lease_token=p_lease and j.lease_until>clock_timestamp();
 if not found then raise exception 'refresh_lease_lost'; end if;
 return 'committed';
end; $$;
revoke all on function billing_candidate.commit_grace_refresh_job(text,uuid,uuid,text,timestamptz,timestamptz,text,timestamptz,timestamptz,timestamptz,boolean) from public,anon,authenticated,service_role;
grant execute on function billing_candidate.commit_grace_refresh_job(text,uuid,uuid,text,timestamptz,timestamptz,text,timestamptz,timestamptz,timestamptz,boolean) to service_role;
