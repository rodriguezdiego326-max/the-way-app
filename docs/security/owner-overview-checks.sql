-- Disposable fixture only. Roll back all test rows and changes.
begin;
update auth.users set created_at=now()-interval '1 day',last_sign_in_at=now()-interval '1 day' where id='10000000-0000-4000-8000-000000000001';
update auth.users set created_at=now()-interval '10 days',last_sign_in_at=now()-interval '10 days' where id='10000000-0000-4000-8000-000000000002';
update auth.users set created_at=now()-interval '40 days',last_sign_in_at=now()-interval '40 days' where id='10000000-0000-4000-8000-000000000003';
update public.profiles set onboarding_completed=false where id='10000000-0000-4000-8000-000000000002';
insert into auth.users(id,email,created_at,last_sign_in_at,deleted_at,is_anonymous) values
('71000000-0000-4000-8000-000000000001','fixture-missing@example.invalid',now(),null,null,false),
('71000000-0000-4000-8000-000000000002','fixture-deleted@example.invalid',now(),now(),now(),false),
('71000000-0000-4000-8000-000000000003','fixture-anon@example.invalid',now(),now(),null,true);
do $test$
declare f regprocedure:='public.app_owner_overview()'::regprocedure;
begin
 if has_function_privilege('anon',f,'execute') or has_function_privilege('service_role',f,'execute') or not has_function_privilege('authenticated',f,'execute') then raise exception 'overview ACL mismatch';end if;
end
$test$;
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000002","aal":"aal2","session_id":"20000000-0000-4000-8000-000000000002"}',true);
do $test$ begin
 begin perform public.app_owner_overview();raise exception 'member overview allowed';exception when insufficient_privilege then null;end;
end $test$;
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000001","aal":"aal1","session_id":"20000000-0000-4000-8000-000000000001"}',true);
do $test$ begin
 begin perform public.app_owner_overview();raise exception 'AAL1 overview allowed';exception when insufficient_privilege then null;end;
end $test$;
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000001","aal":"aal2","session_id":"20000000-0000-4000-8000-000000000001"}',true);
do $test$
declare r jsonb; expected jsonb:='{"registered_accounts":4,"profiles_created":3,"onboarding_completed":2,"onboarding_incomplete":2,"profiles_missing":1,"profiles_incomplete":1,"registrations_7d":2,"registrations_previous_7d":1,"registrations_30d":3,"recent_signins_7d":1,"recent_signins_30d":2,"scope":"app_owner","schema_version":1,"includes_admin_and_test_accounts":true,"activity_measure":"last_sign_in","new_telemetry_enabled":false}';
begin
 r:=public.app_owner_overview();
 if r-'as_of' is distinct from expected then raise exception 'overview fixture totals mismatch: %',r;end if;
 if r::text like '%example.invalid%' or r::text like '%10000000-0000%' then raise exception 'individual account data leaked';end if;
end $test$;
rollback;
