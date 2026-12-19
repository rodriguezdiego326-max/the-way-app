-- Staging V2 compatibility read. Keep account data, identifiers and policy bodies private.
begin read only;
set local statement_timeout='4s';
set local search_path=pg_catalog;
select
 to_regclass('account_closure.pending_auth') is not null as has_pending_marker,
 to_regprocedure('public.delete_account_for_session_v1(uuid,uuid,text,uuid)') is not null as has_closure_entry,
 (select relrowsecurity from pg_class where oid='public.profiles'::regclass) as profile_rls,
 has_table_privilege('authenticated','public.profiles','INSERT') as client_insert,
 has_any_column_privilege('authenticated','public.profiles','INSERT') as any_client_insert,
 (select count(*) from pg_policy where polrelid='public.profiles'::regclass and polcmd in ('*','a')) as insert_policy_count,
 (select count(*) from pg_trigger where tgrelid='public.profiles'::regclass and not tgisinternal) as profile_trigger_count,
 (select count(*) from pg_trigger where tgrelid='auth.users'::regclass and not tgisinternal) as auth_trigger_count,
 (select count(*) from auth.users u where u.deleted_at is null and not exists(select from public.profiles p where p.id=u.id)) as logins_without_profiles,
 (select count(*) from public.profiles p where not exists(select from auth.users u where p.id=u.id)) as unmatched_profiles,
 (select count(*) from auth.sessions s where not exists(select from public.profiles p where p.id=s.user_id)) as sessions_without_profiles,
 billing_candidate.release_enabled() as billing_enabled;
rollback;
