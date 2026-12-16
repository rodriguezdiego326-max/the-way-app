-- The next window is scoped to the already-qualified synthetic account.
alter table billing_candidate.staging_sandbox_membership_fixture
  add column device_test_until timestamptz,
  add column device_started_at timestamptz,
  add column device_credentials_at timestamptz;

update billing_candidate.staging_sandbox_membership_fixture f
  set device_test_until=clock_timestamp()+interval '3 days'
  where f.singleton and exists (
    select 1 from auth.users u where u.id=f.account_id
      and u.email='family-expiry-sandbox@example.invalid'
      and u.raw_app_meta_data->>'solapath_fixture'='staging-family-expiry-v1'
  );

insert into public.profiles (id,display_name,onboarding_completed,guide_completed_at,app_language,memory_enabled)
select f.account_id,'Family Expiry Test',true,clock_timestamp(),'en',false
from billing_candidate.staging_sandbox_membership_fixture f
where f.device_test_until is not null
on conflict (id) do nothing;

create or replace function public.get_my_staging_sandbox_membership()
returns jsonb language sql stable security definer set search_path='' as $$
  select pg_catalog.jsonb_build_object(
    'plan', case when f.expires_at > statement_timestamp() then 'family' else 'free' end,
    'familyAccess', f.expires_at > statement_timestamp(),
    'expiresAt', f.expires_at, 'evaluatedAt', statement_timestamp(),
    'deviceTestAvailable', coalesce(f.device_test_until > statement_timestamp()
      and f.device_started_at is null and f.device_credentials_at is not null,false)
  )
  from billing_candidate.staging_sandbox_membership_fixture f
  where f.singleton and f.account_id=auth.uid() and f.expires_at is not null
    and billing_candidate.release_enabled() is false
    and (select enabled from billing_candidate.feature_enforcement_config where singleton) is false
$$;

create function public.start_my_staging_family_expiry_test()
returns boolean language plpgsql security definer set search_path='' as $$
declare moment timestamptz := pg_catalog.clock_timestamp();
begin
  update billing_candidate.staging_sandbox_membership_fixture f
    set device_started_at=moment,started_at=moment,expires_at=moment+interval '90 seconds'
    where f.singleton and f.account_id=auth.uid() and f.device_test_until>moment
      and f.device_credentials_at is not null and f.device_started_at is null
      and billing_candidate.release_enabled() is false
      and (select enabled from billing_candidate.feature_enforcement_config where singleton) is false;
  return found;
end;
$$;

create function public.billing_staging_family_device_candidate()
returns uuid language sql stable security definer set search_path='' as $$
  select f.account_id
  from billing_candidate.staging_sandbox_membership_fixture f
  join auth.users u on u.id=f.account_id
  where f.singleton and f.device_test_until>statement_timestamp() and f.device_credentials_at is null
    and f.device_started_at is null and u.email='family-expiry-sandbox@example.invalid'
    and u.role='authenticated' and u.raw_app_meta_data->>'solapath_fixture'='staging-family-expiry-v1'
    and billing_candidate.release_enabled() is false
    and (select enabled from billing_candidate.feature_enforcement_config where singleton) is false
$$;

create function public.billing_complete_staging_family_device_credentials(p_account uuid)
returns boolean language plpgsql security definer set search_path='' as $$
begin
  update billing_candidate.staging_sandbox_membership_fixture f
    set device_credentials_at=pg_catalog.clock_timestamp()
    where f.singleton and f.account_id=p_account
      and f.device_credentials_at is null
      and f.account_id=public.billing_staging_family_device_candidate();
  return found;
end;
$$;
revoke all on function public.start_my_staging_family_expiry_test() from public,anon,authenticated,service_role;
grant execute on function public.start_my_staging_family_expiry_test() to authenticated;
revoke all on function public.billing_staging_family_device_candidate() from public,anon,authenticated,service_role;
grant execute on function public.billing_staging_family_device_candidate() to service_role;
revoke all on function public.billing_complete_staging_family_device_credentials(uuid) from public,anon,authenticated,service_role;
grant execute on function public.billing_complete_staging_family_device_credentials(uuid) to service_role;
