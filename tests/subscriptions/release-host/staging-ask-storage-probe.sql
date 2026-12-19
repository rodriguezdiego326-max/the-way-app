-- Staging V2, existing five tables only. No real inputs or stored rows.
begin;
set local lock_timeout='2s';
set local search_path=pg_catalog;
do $probe$
begin
 if (select encode(sha256(convert_to(string_agg(c.relname||':'||c.oid::text,',' order by c.relname),'UTF8')),'hex') from pg_catalog.pg_class c where c.relnamespace='billing_candidate'::regnamespace and c.relname in ('customer_sandbox_receipts','sandbox_family_grace','customer_sandbox_window','staging_family_apple_sandbox_events','observations','grace_evidence','refresh_jobs') and c.relkind='r') is distinct from 'd0c74f284cba939f6550d704f41e6ebd78f8096ba4993b58a480188dd6e3f50b'
 or billing_candidate.release_enabled() is not false
 or exists(select from billing_candidate.customer_sandbox_window)
 or exists(select from public.ai_usage_log) or exists(select from public.audit_trail)
 or exists(select from public.library_sources) or exists(select from public.library_authors) or exists(select from public.source_chunks)
 then raise exception 'expected empty, paused Staging V2'; end if;
end;
$probe$;
set local role service_role;
insert into public.ai_usage_log(provider,model,success,input_tokens,output_tokens) values('fixture','rollback',true,0,0);
insert into public.audit_trail(query_id,provider,source_unavailable) values('rollback-probe','fixture',true);
select source_id,doctrine_tags from public.source_chunks where verified;
select id,title,author_id from public.library_sources where verified;
select id,name from public.library_authors;
reset role;
select (select count(*) from public.ai_usage_log where user_id is null and session_id is null and model='rollback') as writes,
 (select count(*) from public.audit_trail where query_id='rollback-probe') as audits,
 not exists(select from unnest(array['anon','authenticated']) r
  cross join unnest(array['public.ai_usage_log','public.audit_trail','public.source_chunks','public.library_sources','public.library_authors']) t
  where has_table_privilege(r,t,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
     or has_any_column_privilege(r,t,'SELECT,INSERT,UPDATE,REFERENCES')) as clients_blocked,
 not has_any_column_privilege('service_role','public.ai_usage_log','select')
 and not has_any_column_privilege('service_role','public.audit_trail','select') as service_log_reads_blocked;
rollback;
