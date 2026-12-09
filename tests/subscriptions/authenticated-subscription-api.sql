-- OFFLINE deployment candidate. Execute only after the private ledger and binding config.
-- The API bridge is invoker-only; no untrusted client receives a service role.
-- Production use requires separate release gate and real authenticated session.
create function billing_candidate.release_enabled()
returns boolean language sql stable security definer set search_path='' as $$
 select coalesce((select enabled from billing_candidate.purchase_binding_config where singleton),false)
$$;
revoke all on function billing_candidate.release_enabled() from public,anon,authenticated,service_role;
grant execute on function billing_candidate.release_enabled() to service_role;
create function public.billing_release_enabled()
returns boolean language sql stable security invoker set search_path='' as $$ select billing_candidate.release_enabled() $$;
create function public.billing_resolve_purchaser(p_account uuid)
returns text language sql stable security invoker set search_path='' as $$
 select case when billing_candidate.release_enabled() then billing_candidate.resolve_purchaser(p_account) else null end
$$;
create function public.billing_bind_purchase(p_original text,p_account uuid,p_transaction text,p_observed timestamptz,p_signed timestamptz,p_product text,p_expires timestamptz)
returns text language sql security invoker set search_path='' as $$
 select billing_candidate.bind_active_purchase(p_original,p_account,p_transaction,p_observed,p_signed,p_product,p_expires)
$$;
revoke all on function public.billing_release_enabled(),public.billing_resolve_purchaser(uuid),public.billing_bind_purchase(text,uuid,text,timestamptz,timestamptz,text,timestamptz) from public,anon,authenticated,service_role;
grant execute on function public.billing_release_enabled(),public.billing_resolve_purchaser(uuid),public.billing_bind_purchase(text,uuid,text,timestamptz,timestamptz,text,timestamptz) to service_role;
