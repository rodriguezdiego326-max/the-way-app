-- OFFLINE CANDIDATE ONLY. No live cron, Apple requests, or entitlement mutation.
-- One durable job per bound production lineage, with fenced leases and backoff.
create table billing_candidate.refresh_jobs (
 original_transaction_id text primary key references billing_candidate.lineages(original_transaction_id),
 state text not null check(state in ('queued','leased','review')),
 available_at timestamptz not null default clock_timestamp(),
 attempts integer not null default 0 check(attempts between 0 and 8),
 lease_token uuid,
 lease_until timestamptz,
 check ((state='leased' and lease_token is not null and lease_until is not null)
     or (state<>'leased' and lease_token is null and lease_until is null))
);
alter table billing_candidate.refresh_jobs enable row level security;
revoke all on billing_candidate.refresh_jobs from public,anon,authenticated,service_role;

-- Exclude existing jobs before limiting, so delayed jobs cannot starve new work.
create function billing_candidate.enqueue_refresh_jobs(p_limit integer default 50)
returns integer language plpgsql security definer set search_path='' as $$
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
end; $$;

-- A lost worker counts as an attempt. Expired exhausted leases enter review.
create function billing_candidate.claim_refresh_job()
returns table(original_transaction_id text,account_id uuid,lease_token uuid,attempts integer)
language plpgsql security definer set search_path='' as $$
declare t timestamptz:=clock_timestamp();
begin
 update billing_candidate.refresh_jobs j set state='review',lease_token=null,lease_until=null
 where j.state='leased' and j.lease_until<=t and j.attempts>=8;
 return query
 with candidate as (
  select j.original_transaction_id from billing_candidate.refresh_jobs j
  where j.attempts<8 and ((j.state='queued' and j.available_at<=t) or (j.state='leased' and j.lease_until<=t))
  order by j.available_at,j.original_transaction_id for update skip locked limit 1
 ), claimed as (
  update billing_candidate.refresh_jobs j set state='leased',attempts=j.attempts+1,
  lease_token=pg_catalog.gen_random_uuid(),lease_until=t+interval '5 minutes'
  from candidate c where j.original_transaction_id=c.original_transaction_id
  returning j.original_transaction_id,j.lease_token,j.attempts
 )
 select c.original_transaction_id,l.account_id,c.lease_token,c.attempts from claimed c
 join billing_candidate.lineages l using(original_transaction_id);
end; $$;

-- Failed attempts never change a paid observation. Respect bounded retry delay.
-- Only a future atomic verified commit may complete successful jobs.
create function billing_candidate.fail_refresh_job(p_original text,p_lease uuid,p_review boolean,p_retry_seconds integer default 0)
returns boolean language plpgsql security definer set search_path='' as $$
declare t timestamptz:=clock_timestamp();
begin
 if p_original is null or p_lease is null or p_review is null or p_retry_seconds is null or p_retry_seconds<0 or p_retry_seconds>86400 then return false; end if;
 update billing_candidate.refresh_jobs j set
 state=case when p_review or j.attempts>=8 then 'review' else 'queued' end,
 available_at=t+make_interval(secs=>greatest(p_retry_seconds,least(3600,30*(1<<j.attempts)))),
 lease_token=null,lease_until=null
 where j.original_transaction_id=p_original and j.state='leased' and j.lease_token=p_lease and j.lease_until>t;
 return found;
end; $$;

-- A worker cannot simply acknowledge success. Require a newly verified
-- observation and atomically write it under the same live lease.
create function billing_candidate.commit_refresh_job(
 p_original text,p_lease uuid,p_account uuid,p_transaction text,p_observed timestamptz,
 p_signed timestamptz,p_product text,p_status integer,p_expires timestamptz,p_eligible boolean)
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
 r:=billing_candidate.record_observation(p_original,p_account,p_transaction,p_observed,p_signed,p_product,p_status,p_expires,p_eligible,'Production');
 if r<>'stored' then return 'retry'; end if;
 delete from billing_candidate.refresh_jobs j where j.original_transaction_id=p_original
 and j.state='leased' and j.lease_token=p_lease and j.lease_until>clock_timestamp();
 if not found then raise exception 'refresh_lease_lost'; end if;
 return 'committed';
end; $$;
revoke all on function billing_candidate.enqueue_refresh_jobs(integer),billing_candidate.claim_refresh_job(),billing_candidate.fail_refresh_job(text,uuid,boolean,integer),billing_candidate.commit_refresh_job(text,uuid,uuid,text,timestamptz,timestamptz,text,integer,timestamptz,boolean) from public,anon,authenticated,service_role;
grant execute on function billing_candidate.enqueue_refresh_jobs(integer),billing_candidate.claim_refresh_job(),billing_candidate.fail_refresh_job(text,uuid,boolean,integer),billing_candidate.commit_refresh_job(text,uuid,uuid,text,timestamptz,timestamptz,text,integer,timestamptz,boolean) to service_role;
