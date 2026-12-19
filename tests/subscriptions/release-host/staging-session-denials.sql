-- Staging only. No signed credentials, existing identity, user records or writes.
begin read only;
set local search_path=pg_catalog;
do $check$
begin
 if billing_candidate.release_enabled() is not false or exists(select from billing_candidate.customer_sandbox_window)
 or not exists(select from pg_policy where polrelid='public.profiles'::regclass
    and polname='staging_profile_active_session_v1' and not polpermissive)
 then raise exception 'expected paused Staging V2 with session restriction'; end if;
end;
$check$;
set local role authenticated;
do $check$
begin
 if auth.uid() is not null then raise exception 'no user expected'; end if;
 begin
  perform private.staging_export_actor();
  raise exception 'unexpected caller';
 exception when insufficient_privilege then
  if sqlerrm<>'active_session_required' then raise; end if;
 end;
 begin
  perform public.get_my_family_adult_review();
  raise exception 'unexpected Family result';
 exception when insufficient_privilege then
  if sqlerrm<>'active_session_required' then raise; end if;
 end;
end;
$check$;
select current_user='authenticated' as tested_app_role,auth.uid() is null as no_actor,
 not has_function_privilege(current_user,'public.billing_reserve_session_ask(uuid,uuid,boolean,boolean)','EXECUTE') as reserve_restricted,
 not has_function_privilege(current_user,'public.billing_list_family_seats(uuid)','EXECUTE') as seat_api_restricted,
 not has_function_privilege(current_user,'public.billing_session_ask_allowance(uuid,uuid,boolean)','EXECUTE') as usage_restricted;
rollback;
