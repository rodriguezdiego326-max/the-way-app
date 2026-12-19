-- Read-only owner snapshot inventory. No row data, identifiers, JWTs or query text.
-- A passing catalog result alone never establishes authorization.
begin read only;
set local search_path=pg_catalog;
set local statement_timeout='4s';
with required(nsp,rel,fields) as (values
 ('private','app_admins','profile_id active role'),
 ('auth','sessions','id user_id aal not_after'),
 ('auth','users','id banned_until deleted_at'),
 ('public','ai_usage_log','id provider created_at success model request_latency_ms input_tokens output_tokens'),
 ('public','library_sources','id title author_id source_type authority_level chapter section verified content_status'),
 ('public','source_chunks','source_id verified doctrine_tags'),
 ('public','library_authors','id name')
), missing as (
 select r.rel from required r
 where exists(select from unnest(string_to_array(fields,' ')) f where not exists(
 select from pg_attribute a join pg_class c on c.oid=a.attrelid join pg_namespace n on n.oid=c.relnamespace
 where n.nspname=r.nsp and c.relname=r.rel and c.relkind in ('r','p')
 and a.attnum>0 and not a.attisdropped and a.attname=f))
), client_access as (
 select distinct c.relname from pg_class c cross join unnest(array['anon','authenticated']) role_name
 where c.relnamespace='public'::regnamespace and c.relname in
 ('rate_limit_buckets','ai_usage_log','audit_trail','library_authors','library_sources','source_chunks')
 and (not c.relrowsecurity or has_table_privilege(role_name,c.oid,'SELECT,INSERT,UPDATE,DELETE,REFERENCES,TRUNCATE,TRIGGER')
 or has_any_column_privilege(role_name,c.oid,'SELECT,INSERT,UPDATE,REFERENCES'))
)
select (select count(*)::int from missing) as missing_relations_or_fields,
 (select count(*)::int from client_access) as client_access_review,
 to_regprocedure('billing_candidate.check_active_session(uuid,uuid)') is not null as session_check,
 to_regnamespace('solapath_owner_read') is not null as owner_schema,
 to_regprocedure('public.solapath_owner_snapshot(text)') is not null as owner_rpc;
rollback;
