-- One disposable, ordinary account exercising the Staging membership UI.
create table billing_candidate.staging_sandbox_membership_fixture (
  singleton boolean primary key default true check (singleton),
  account_id uuid unique references auth.users(id) on delete set null,
  started_at timestamptz,
  expires_at timestamptz,
  operator_until timestamptz not null check (isfinite(operator_until)),
  check ((started_at is null and expires_at is null) or
    (started_at is not null and expires_at is not null and isfinite(started_at) and isfinite(expires_at) and expires_at > started_at))
);
alter table billing_candidate.staging_sandbox_membership_fixture enable row level security;
revoke all on billing_candidate.staging_sandbox_membership_fixture from public, anon, authenticated, service_role;
insert into billing_candidate.staging_sandbox_membership_fixture(operator_until)
values (pg_catalog.clock_timestamp() + interval '90 minutes');

create function public.billing_staging_sandbox_fixture_candidate()
returns jsonb language sql stable security definer set search_path='' as $$
  select pg_catalog.jsonb_build_object('accountId', u.id)
  from billing_candidate.staging_sandbox_membership_fixture f
  left join auth.users u on u.email='family-expiry-sandbox@example.invalid'
  where f.singleton and f.operator_until > statement_timestamp()
    and billing_candidate.release_enabled() is false
    and (select enabled from billing_candidate.feature_enforcement_config where singleton) is false
    and (u.id is null or (
      u.raw_app_meta_data->>'solapath_fixture'='staging-family-expiry-v1'
      and u.role='authenticated'
    ))
    and (f.account_id is null or f.account_id=u.id)
$$;

create function public.billing_arm_staging_sandbox_membership(p_account uuid)
returns timestamptz language plpgsql security definer set search_path='' as $$
declare
  permitted jsonb;
  moment timestamptz;
  expiry timestamptz;
begin
  perform 1 from billing_candidate.staging_sandbox_membership_fixture where singleton for update;
  permitted := public.billing_staging_sandbox_fixture_candidate();
  if permitted is null or p_account is null or (permitted->>'accountId')::uuid is distinct from p_account
  then raise exception 'staging_fixture_unavailable'; end if;
  moment := pg_catalog.clock_timestamp();
  expiry := moment + interval '50 seconds';
  update billing_candidate.staging_sandbox_membership_fixture
    set account_id=p_account, started_at=moment, expires_at=expiry where singleton;
  return expiry;
end;
$$;

create function public.get_my_staging_sandbox_membership()
returns jsonb language sql stable security definer set search_path='' as $$
  select pg_catalog.jsonb_build_object(
    'plan', case when f.expires_at > statement_timestamp() then 'family' else 'free' end,
    'familyAccess', f.expires_at > statement_timestamp(),
    'expiresAt', f.expires_at, 'evaluatedAt', statement_timestamp()
  )
  from billing_candidate.staging_sandbox_membership_fixture f
  where f.singleton and f.account_id=auth.uid() and f.expires_at is not null
    and billing_candidate.release_enabled() is false
    and (select enabled from billing_candidate.feature_enforcement_config where singleton) is false
$$;

revoke all on function public.billing_staging_sandbox_fixture_candidate() from public,anon,authenticated,service_role;
revoke all on function public.billing_arm_staging_sandbox_membership(uuid) from public,anon,authenticated,service_role;
revoke all on function public.get_my_staging_sandbox_membership() from public,anon,authenticated,service_role;
grant execute on function public.billing_staging_sandbox_fixture_candidate() to service_role;
grant execute on function public.billing_arm_staging_sandbox_membership(uuid) to service_role;
grant execute on function public.get_my_staging_sandbox_membership() to authenticated;
