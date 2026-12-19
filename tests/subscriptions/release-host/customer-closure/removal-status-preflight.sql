begin read only;
set local search_path=pg_catalog;
select has_schema_privilege('authenticated','private','USAGE') as can_resolve_private,
 to_regprocedure('private.solapath_removal_pending_v1()') is null as helper_name_free,
 to_regprocedure('public.my_account_removal_pending_v1()') is null as route_name_free,
 (select count(*) from pg_proc where pronamespace in ('private'::regnamespace,'public'::regnamespace)
  and proname in ('solapath_removal_pending_v1','my_account_removal_pending_v1')) as existing_overloads,
 to_regclass('account_closure.pending_auth') is null as marker_absent,
 to_regclass('account_closure.in_flight') is null as attempts_absent,
 (select count(*) from auth.sessions s left join auth.users u on u.id=s.user_id where u.id is null) as orphan_sessions,
 billing_candidate.release_enabled() as billing_enabled;
rollback;