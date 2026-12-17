-- Staging V2 only. Read the public RPC as the synthetic owner, then as an
-- unrelated synthetic subject, in one rolled-back transaction. This emulates
-- PostgREST's local subject context and does not test JWT or refresh exchange.
begin read only;
do $$
begin
  if not exists (
    select from billing_candidate.staging_sandbox_membership_fixture f
    join auth.users u on u.id=f.account_id
    where f.singleton and u.raw_app_meta_data->>'solapath_fixture'='staging-family-expiry-v1'
      and u.deleted_at is null and f.account_id='38bd8279-0a13-462b-9563-45d5c830ea5d'
      and exists(select from auth.sessions s where s.user_id=f.account_id
        and public.billing_check_active_session(f.account_id,s.id))
  ) or billing_candidate.release_enabled() is distinct from false
    or exists(select from auth.users where id='71000000-0000-4000-8000-000000000099')
    or has_function_privilege('anon','public.get_my_staging_sandbox_membership()','execute')
  then raise exception 'staging_contract_precondition'; end if;
end $$;
set local role authenticated;
set local request.jwt.claim.sub = '38bd8279-0a13-462b-9563-45d5c830ea5d';
with decision as materialized (select public.get_my_staging_sandbox_membership() as result)
select jsonb_build_object('plan',result->'plan','familyAccess',result->'familyAccess',
    'evaluatedAt',result->'evaluatedAt','expiresAt',result->'expiresAt',
    'verifiedApplePurchase',result->'verifiedApplePurchase',
    'renewalCheckUntil',result->'renewalCheckUntil') as membership from decision;
set local request.jwt.claim.sub = '71000000-0000-4000-8000-000000000099';
do $$
begin
  if auth.uid() is distinct from '71000000-0000-4000-8000-000000000099'::uuid
     or public.get_my_staging_sandbox_membership() is not null
  then raise exception 'unexpected_cross_account_membership'; end if;
end $$;
rollback;
