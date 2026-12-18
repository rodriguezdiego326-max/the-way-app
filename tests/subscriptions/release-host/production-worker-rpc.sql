-- OFFLINE release adapter. Service-only invoker bridges; no automatic activation.
create function public.billing_record_notification(p_id uuid,p_hash text,p_signed timestamptz,p_type text,p_kind text,p_original text,p_transaction text)
returns text language sql security invoker set search_path='' as $$
 select case when billing_candidate.release_enabled() then billing_candidate.record_notification('Production',p_id,p_hash,p_signed,p_type,p_kind,p_original,p_transaction) else 'unknown' end
$$;
create function public.billing_claim_notification()
returns table(notification_id uuid,original_transaction_id text,lease_token uuid,attempts integer)
language sql security invoker set search_path='' as $$ select * from billing_candidate.production_claim_notification() $$;
create function public.billing_fail_notification(p_id uuid,p_lease uuid,p_reason text)
returns boolean language sql security invoker set search_path='' as $$ select billing_candidate.production_fail_notification(p_id,p_lease,p_reason) $$;
create function public.billing_lookup_bound_owner(p_original text)
returns uuid language sql stable security invoker set search_path='' as $$ select billing_candidate.lookup_bound_owner(p_original) $$;
create function public.billing_enqueue_refresh()
returns integer language sql security invoker set search_path='' as $$ select case when billing_candidate.release_enabled() then billing_candidate.enqueue_refresh_jobs(50) else 0 end $$;
create function public.billing_claim_refresh()
returns table(original_transaction_id text,account_id uuid,lease_token uuid,attempts integer)
language plpgsql security invoker set search_path='' as $$ begin if not billing_candidate.release_enabled() then return; end if; return query select * from billing_candidate.claim_refresh_job(); end; $$;
create function public.billing_fail_refresh(p_original text,p_lease uuid,p_review boolean,p_retry_seconds integer)
returns boolean language sql security invoker set search_path='' as $$ select billing_candidate.fail_refresh_job(p_original,p_lease,p_review,p_retry_seconds) $$;
create function public.billing_commit_notification(p_id uuid,p_lease uuid,p_original text,p_account uuid,p_transaction text,p_observed timestamptz,p_signed timestamptz,p_product text,p_status integer,p_expires timestamptz,p_eligible boolean,p_renewal_signed timestamptz default null,p_grace_expires timestamptz default null,p_paid boolean default null)
returns text language plpgsql security invoker set search_path='' as $$
begin
 if not billing_candidate.release_enabled() then return 'retry'; end if;
 if p_renewal_signed is not null or p_grace_expires is not null or p_paid is not null then
  if p_status is distinct from 4 or p_eligible is distinct from false then return 'retry'; end if;
  return billing_candidate.commit_grace_reconciliation(p_id,p_lease,p_original,p_account,p_transaction,p_observed,p_signed,p_product,p_expires,p_renewal_signed,p_grace_expires,p_paid);
 end if;
 return billing_candidate.commit_reconciliation(p_id,p_lease,p_original,p_account,p_transaction,p_observed,p_signed,p_product,p_status,p_expires,p_eligible);
end; $$;
create function public.billing_commit_refresh(p_original text,p_lease uuid,p_account uuid,p_transaction text,p_observed timestamptz,p_signed timestamptz,p_product text,p_status integer,p_expires timestamptz,p_eligible boolean,p_renewal_signed timestamptz default null,p_grace_expires timestamptz default null,p_paid boolean default null)
returns text language plpgsql security invoker set search_path='' as $$
begin
 if not billing_candidate.release_enabled() then return 'retry'; end if;
 if p_renewal_signed is not null or p_grace_expires is not null or p_paid is not null then
  if p_status is distinct from 4 or p_eligible is distinct from false then return 'retry'; end if;
  return billing_candidate.commit_grace_refresh_job(p_original,p_lease,p_account,p_transaction,p_observed,p_signed,p_product,p_expires,p_renewal_signed,p_grace_expires,p_paid);
 end if;
 return billing_candidate.commit_refresh_job(p_original,p_lease,p_account,p_transaction,p_observed,p_signed,p_product,p_status,p_expires,p_eligible);
end; $$;
create function billing_candidate.read_grace_config()
returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('enabled',enabled,'days',days,'renewals',case when paid_only then 'paid_only' else 'all' end) from billing_candidate.grace_config where singleton
$$;
revoke all on function billing_candidate.read_grace_config() from public,anon,authenticated,service_role;
grant execute on function billing_candidate.read_grace_config() to service_role;
create function public.billing_grace_config()
returns jsonb language sql stable security invoker set search_path='' as $$ select billing_candidate.read_grace_config() $$;

revoke all on function public.billing_record_notification(uuid,text,timestamptz,text,text,text,text),public.billing_claim_notification(),public.billing_fail_notification(uuid,uuid,text),public.billing_lookup_bound_owner(text),public.billing_enqueue_refresh(),public.billing_claim_refresh(),public.billing_fail_refresh(text,uuid,boolean,integer),public.billing_commit_notification(uuid,uuid,text,uuid,text,timestamptz,timestamptz,text,integer,timestamptz,boolean,timestamptz,timestamptz,boolean),public.billing_commit_refresh(text,uuid,uuid,text,timestamptz,timestamptz,text,integer,timestamptz,boolean,timestamptz,timestamptz,boolean),public.billing_grace_config() from public,anon,authenticated,service_role;
grant execute on function public.billing_record_notification(uuid,text,timestamptz,text,text,text,text),public.billing_claim_notification(),public.billing_fail_notification(uuid,uuid,text),public.billing_lookup_bound_owner(text),public.billing_enqueue_refresh(),public.billing_claim_refresh(),public.billing_fail_refresh(text,uuid,boolean,integer),public.billing_commit_notification(uuid,uuid,text,uuid,text,timestamptz,timestamptz,text,integer,timestamptz,boolean,timestamptz,timestamptz,boolean),public.billing_commit_refresh(text,uuid,uuid,text,timestamptz,timestamptz,text,integer,timestamptz,boolean,timestamptz,timestamptz,boolean),public.billing_grace_config() to service_role;
