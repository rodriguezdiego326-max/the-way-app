-- Emergency disable candidate. Run only through the authenticated deployment
-- operator after turning OFF server feature enforcement and stopping workers.
-- No deletes, entitlement data changes, subscription cancellations, or refunds.
begin;
update billing_candidate.feature_enforcement_config set enabled=false where singleton;
update billing_candidate.grace_config set enabled=false where singleton;
update billing_candidate.purchase_binding_config set enabled=false where singleton;
do $$
begin
 if billing_candidate.release_enabled()
 or exists(select 1 from billing_candidate.feature_enforcement_config where enabled)
 or exists(select 1 from billing_candidate.grace_config where enabled)
 then raise exception 'release_disable_failed'; end if;
end; $$;
commit;
