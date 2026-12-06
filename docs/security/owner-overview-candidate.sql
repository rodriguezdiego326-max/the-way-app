-- Build 217 phase 1/2 candidate; isolated CI only. No new telemetry.
begin;
-- Fixed all-account scope, fixed rolling UTC-duration windows, no caller
-- supplied filters or identifiers. Only metadata is read. Counts include
-- administrators and test accounts because no comprehensive test registry
-- exists. Deleted and anonymous accounts excluded.
create function public.app_owner_overview()
returns jsonb language plpgsql stable security definer set search_path='' as $overview$
declare result jsonb; as_of timestamptz:=now();
begin
 perform private.communication_live_owner_session();
 with accounts as (
  select u.created_at,u.last_sign_in_at,p.id is not null as has_profile,coalesce(p.onboarding_completed,false) as completed
  from auth.users u left join public.profiles p on p.id=u.id
  where u.deleted_at is null and not coalesce(u.is_anonymous,false)
 ), totals as (
  select count(*) as registered_accounts,
   count(*) filter(where has_profile) as profiles_created,
   count(*) filter(where completed) as onboarding_completed,
   count(*) filter(where not completed) as onboarding_incomplete,
   count(*) filter(where not has_profile) as profiles_missing,
   count(*) filter(where has_profile and not completed) as profiles_incomplete,
   count(*) filter(where created_at>=as_of-interval '7 days' and created_at<=as_of) as registrations_7d,
   count(*) filter(where created_at>=as_of-interval '14 days' and created_at<as_of-interval '7 days') as registrations_previous_7d,
   count(*) filter(where created_at>=as_of-interval '30 days' and created_at<=as_of) as registrations_30d,
   count(*) filter(where last_sign_in_at>=as_of-interval '7 days' and last_sign_in_at<=as_of) as recent_signins_7d,
   count(*) filter(where last_sign_in_at>=as_of-interval '30 days' and last_sign_in_at<=as_of) as recent_signins_30d
  from accounts
 )
 select jsonb_build_object('scope','app_owner','schema_version',1,'as_of',as_of,'includes_admin_and_test_accounts',true,
  'activity_measure','last_sign_in','new_telemetry_enabled',false)||to_jsonb(t) into result from totals t;
 return result;
end
$overview$;
revoke all on function public.app_owner_overview() from public,anon,authenticated,service_role;
grant execute on function public.app_owner_overview() to authenticated;
commit;
