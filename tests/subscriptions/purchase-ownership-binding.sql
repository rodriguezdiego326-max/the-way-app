-- OFFLINE candidate only. Add after entitlement-storage.sql in isolated tests.
-- The server must authenticate the session, verify both Apple signatures
-- and fetch current authoritative status before invoking this trusted RPC.
create table billing_candidate.purchase_binding_config(
 singleton boolean primary key check(singleton),
 enabled boolean not null default false
);
insert into billing_candidate.purchase_binding_config values(true,false);
alter table billing_candidate.purchase_binding_config enable row level security;
revoke all on billing_candidate.purchase_binding_config from public,anon,authenticated,service_role;
create function billing_candidate.bind_active_purchase(
 p_original text,p_account uuid,p_transaction text,p_observed timestamptz,
 p_signed timestamptz,p_product text,p_expires timestamptz
) returns text language plpgsql security definer set search_path='' as $$
declare allowed boolean; t timestamptz:=clock_timestamp();
begin
 select enabled into allowed from billing_candidate.purchase_binding_config where singleton for share;
 if allowed is distinct from true or p_observed is null or not isfinite(p_observed)
 or p_observed>t or p_observed<t-interval '2 minutes'
 or p_expires is null or not isfinite(p_expires) or p_expires<=t then return 'rejected'; end if;
 -- Base ledger serializes lineage ownership and transaction ownership.
 -- Only active production observations can be written via this entry point.
 return billing_candidate.record_observation(p_original,p_account,p_transaction,p_observed,
 p_signed,p_product,1,p_expires,true,'Production');
end; $$;
revoke all on function billing_candidate.bind_active_purchase(text,uuid,text,timestamptz,timestamptz,text,timestamptz) from public,anon,authenticated,service_role;
grant execute on function billing_candidate.bind_active_purchase(text,uuid,text,timestamptz,timestamptz,text,timestamptz) to service_role;
