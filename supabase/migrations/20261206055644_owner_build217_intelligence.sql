-- Build 217 combined candidate; explicit atomic schema transaction.
BEGIN;

-- Source: owner-overview-candidate.sql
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

-- Source: owner-insights-candidate.sql
-- Fixed coarse ranges including zero in the lowest cell. No per-user,
-- per-church, per-day, language or arbitrary cohort drilldown.
create function private.owner_analytics_band(n bigint)
returns text language sql immutable strict security invoker set search_path='' as $band$
 select case when n<5 then 'lt5' when n<10 then '5_9' when n<20 then '10_19'
 when n<50 then '20_49' when n<100 then '50_99' when n<250 then '100_249'
 when n<500 then '250_499' when n<1000 then '500_999' else '1000_plus' end
$band$;
revoke all on function private.owner_analytics_band(bigint) from public,anon,authenticated,service_role;

create function public.app_owner_insights()
returns jsonb language plpgsql stable security definer set search_path='' as $insights$
declare snapshot timestamptz:=now(); cutoff timestamptz:=now()-interval '30 days'; result jsonb; control jsonb;
begin
 perform private.communication_live_owner_session();
 control:=public.communication_global_status();
 if control->>'paused' is null or control->>'production_email_enabled' is distinct from 'false' or control->>'production_push_enabled' is distinct from 'false' then
  raise exception 'campaign_status_unavailable';
 end if;
 with retained as (
  select u.id from auth.users u
  where u.deleted_at is null and not coalesce(u.is_anonymous,false)
 ), bible as (
  select count(distinct h.user_id) as n from public.bible_reading_history h join retained r on r.id=h.user_id
  where h.updated_at>=cutoff and h.updated_at<=snapshot
 ), completed_walk as (
  select count(distinct w.user_id) as n from public.walks w join retained r on r.id=w.user_id
  where w.status='complete' and w.finished_at>=cutoff and w.finished_at<=snapshot
 ), study as (
  select count(distinct s.profile_id) as n from public.current_studies s join retained r on r.id=s.profile_id
  where s.created_at>=cutoff and s.created_at<=snapshot
 ), membership as (
  select count(distinct m.profile_id) as accounts,count(distinct m.church_id) as churches
  from public.church_memberships m join retained r on r.id=m.profile_id
  where m.membership_status in ('visitor','member')
 ), church_group as (
  select count(distinct m.profile_id) as accounts from public.church_group_memberships m join retained r on r.id=m.profile_id
  join public.church_groups g on g.id=m.group_id where m.status='joined'
 ), circle as (
  select count(distinct m.profile_id) as accounts from public.circle_members m join retained r on r.id=m.profile_id
  join public.circles c on c.id=m.circle_id
 ), study_publish as (
  select count(distinct s.church_id) as churches from public.church_studies s
  where s.status='published' and s.published_at>=cutoff and s.published_at<=snapshot
 ), welcome as (
  select count(*) filter(where status in ('pending','claimed','sending')) as outstanding,
  count(*) filter(where created_at>=cutoff and created_at<=snapshot and status='accepted') as accepted,
  count(*) filter(where created_at>=cutoff and created_at<=snapshot and status in ('failed','unknown')) as issues
  from private.welcome_email_jobs
 ), reminder as (
  select count(*) filter(where status in ('pending','claimed')) as outstanding,
  count(*) filter(where created_at>=cutoff and created_at<=snapshot and status='accepted') as accepted,
  count(*) filter(where created_at>=cutoff and created_at<=snapshot and status in ('failed','unknown')) as issues
  from private.onboarding_reminder_deliveries
 )
 select jsonb_build_object(
 'scope','app_owner','schema_version',1,'as_of',snapshot,'window_days',30,'window_from',cutoff,
 'includes_admin_and_test_accounts',true,'new_telemetry_enabled',false,'measurement','record_metadata','privacy','fixed_bands_v1',
 'engagement',jsonb_build_object('bible_accounts',private.owner_analytics_band(bible.n),'walk_accounts',private.owner_analytics_band(completed_walk.n),'study_accounts',private.owner_analytics_band(study.n)),
 'community',jsonb_build_object('church_accounts',private.owner_analytics_band(membership.accounts),'represented_churches',private.owner_analytics_band(membership.churches),'group_accounts',private.owner_analytics_band(church_group.accounts),'circle_accounts',private.owner_analytics_band(circle.accounts),'publishing_churches',private.owner_analytics_band(study_publish.churches)),
 'operations',jsonb_build_object('campaigns_paused',(control->>'paused')::boolean,'production_email_enabled',false,'production_push_enabled',false,
 'unresolved_test_guards',(select count(*) from private.communication_owner_test_guard),
 'welcome_outstanding',private.owner_analytics_band(welcome.outstanding),'welcome_accepted_30d',private.owner_analytics_band(welcome.accepted),'welcome_issues_30d',private.owner_analytics_band(welcome.issues),
 'reminder_outstanding',private.owner_analytics_band(reminder.outstanding),'reminder_accepted_30d',private.owner_analytics_band(reminder.accepted),'reminder_issues_30d',private.owner_analytics_band(reminder.issues),
 'service_uptime_measured',false,'provider_delivery_verified',false)
 ) into result from bible,completed_walk,study,membership,church_group,circle,study_publish,welcome,reminder;
 return result;
end
$insights$;
revoke all on function public.app_owner_insights() from public,anon,authenticated,service_role;
grant execute on function public.app_owner_insights() to authenticated;

COMMIT;
