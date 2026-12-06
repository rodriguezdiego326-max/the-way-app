-- Disposable SQL only. All synthetic test rows are rolled back.
begin;
do $test$ declare n integer; begin
 for n in 1..6 loop
  insert into auth.users(id,email,created_at,last_sign_in_at) values(('72000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,'fixture'||n||'@example.invalid',now(),now());
 end loop;
 insert into auth.users(id,email,created_at,deleted_at) values('72000000-0000-4000-8000-000000000099','deleted@example.invalid',now(),now());
 insert into auth.users(id,email,created_at,is_anonymous) values('72000000-0000-4000-8000-000000000098','anon@example.invalid',now(),true);
end $test$;
insert into public.bible_reading_history(user_id,updated_at) select id,now()-interval '1 day' from auth.users where id::text like '72000000-%';
insert into public.bible_reading_history(user_id,updated_at) values('72000000-0000-4000-8000-000000000001',now()),('10000000-0000-4000-8000-000000000001',now()-interval '31 days');
insert into public.walks(user_id,status,finished_at) select id,'complete',now() from auth.users where id::text like '72000000-%' and id not in ('72000000-0000-4000-8000-000000000005','72000000-0000-4000-8000-000000000006');
insert into public.walks(user_id,status,finished_at) values('72000000-0000-4000-8000-000000000005','open',now()),('72000000-0000-4000-8000-000000000006','complete',now()-interval '31 days');
insert into public.current_studies(profile_id,created_at) select id,now() from auth.users where id::text like '72000000-%';
insert into public.church_memberships(profile_id,church_id,membership_status) select id,'73000000-0000-4000-8000-000000000001','member' from auth.users where id::text like '72000000-%';
insert into public.church_groups(id,church_id) values('73000000-0000-4000-8000-000000000002','73000000-0000-4000-8000-000000000001');
insert into public.church_group_memberships(group_id,profile_id,status) select '73000000-0000-4000-8000-000000000002',id,'joined' from auth.users where id::text like '72000000-%';
insert into public.circles(id) values('73000000-0000-4000-8000-000000000003');
insert into public.circle_members(circle_id,profile_id) select '73000000-0000-4000-8000-000000000003',id from auth.users where id::text like '72000000-%';
insert into public.church_studies(church_id,status,published_at) values('73000000-0000-4000-8000-000000000001','published',now());
insert into private.welcome_email_jobs(user_id,status,created_at) select '72000000-0000-4000-8000-000000000001','accepted',now() from generate_series(1,5);
insert into private.welcome_email_jobs(user_id,status,created_at) values('72000000-0000-4000-8000-000000000001','unknown',now()),('72000000-0000-4000-8000-000000000001','accepted',now()-interval '31 days');
insert into private.onboarding_reminder_deliveries(user_id,status,created_at) select '72000000-0000-4000-8000-000000000001','pending',now()-interval '40 days' from generate_series(1,5);
do $test$ declare f regprocedure:='public.app_owner_insights()'::regprocedure; h regprocedure:='private.owner_analytics_band(bigint)'::regprocedure; r text; begin
 if has_function_privilege('anon',f,'execute') or has_function_privilege('service_role',f,'execute') or not has_function_privilege('authenticated',f,'execute') then raise exception 'insights ACL mismatch';end if;
 foreach r in array array['anon','authenticated','service_role'] loop
 if has_function_privilege(r,h,'execute') then raise exception 'band helper exposed';end if;
 end loop;
 if private.owner_analytics_band(0)<>'lt5' or private.owner_analytics_band(4)<>'lt5' or private.owner_analytics_band(5)<>'5_9' or private.owner_analytics_band(10)<>'10_19' or private.owner_analytics_band(1000)<>'1000_plus' then raise exception 'band boundary mismatch';end if;
end $test$;
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000002","aal":"aal2","session_id":"20000000-0000-4000-8000-000000000002"}',true);
do $test$ begin
 begin perform public.app_owner_insights();raise exception 'nonowner insights allowed';exception when insufficient_privilege then null;end;
end $test$;
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000001","aal":"aal1","session_id":"20000000-0000-4000-8000-000000000001"}',true);
do $test$ begin
 begin perform public.app_owner_insights();raise exception 'AAL1 insights allowed';exception when insufficient_privilege then null;end;
end $test$;
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000001","aal":"aal2","session_id":"20000000-0000-4000-8000-000000000001"}',true);
do $test$
declare r jsonb;
begin
 r:=public.app_owner_insights();
 if r->'engagement' is distinct from '{"bible_accounts":"5_9","walk_accounts":"lt5","study_accounts":"5_9"}'::jsonb then raise exception 'engagement band mismatch: %',r;end if;
 if r->'community' is distinct from '{"church_accounts":"5_9","represented_churches":"lt5","group_accounts":"5_9","circle_accounts":"5_9","publishing_churches":"lt5"}'::jsonb then raise exception 'community band mismatch: %',r;end if;
 if r->'operations'->>'campaigns_paused'<>'true' or r->'operations'->>'welcome_accepted_30d'<>'5_9' or r->'operations'->>'welcome_issues_30d'<>'lt5' or r->'operations'->>'reminder_outstanding'<>'5_9' or r->'operations'->>'production_email_enabled'<>'false' or r->'operations'->>'provider_delivery_verified'<>'false' or r->'operations'->>'service_uptime_measured'<>'false' then raise exception 'operations mismatch: %',r;end if;
 if r::text like '%72000000-%' or r::text like '%73000000-%' or r::text like '%example.invalid%' then raise exception 'identifier leaked';end if;
end $test$;
rollback;
