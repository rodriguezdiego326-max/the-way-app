-- Read only. Does not identify external clients, dynamic SQL or remote jobs.
-- Compare the regular and Staging layouts separately. A zero would_round
-- count says nothing about the safety of a schema change under live writes.
begin read only;
set local search_path=pg_catalog;
set local statement_timeout='4s';
with target as (select 'public.rate_limit_buckets'::regclass as t)
select
 exists(select from pg_constraint where conrelid=t and contype='p' and pg_get_constraintdef(oid)='PRIMARY KEY (id)') as single_id_key,
 exists(select from pg_attribute where attrelid=t and attname='id' and atttypid='uuid'::regtype and attnotnull) as uuid_key,
 exists(select from pg_constraint where conrelid=t and pg_get_constraintdef(oid)='UNIQUE (identifier, endpoint)') as unique_account_endpoint,
 (select count(*) from pg_constraint where confrelid=t) as incoming_foreign_keys,
 (select count(*) from pg_proc where prokind='f' and prosrc ilike '%rate_limit_buckets%' and oid is distinct from to_regprocedure('public.delete_account_data(uuid,text)')) as other_routines,
 (select count(*) from pg_trigger where tgrelid=t and not tgisinternal) as user_triggers,
 (select count(*) from pg_rewrite w join pg_depend d on d.classid='pg_rewrite'::regclass and d.objid=w.oid where d.refobjid=t and d.refclassid='pg_class'::regclass) as rule_dependencies,
 exists(select from pg_attribute where attrelid=t and attname='tokens' and format_type(atttypid,atttypmod)='numeric(12,6)') as six_places,
 (select count(*) from public.rate_limit_buckets where tokens<>round(tokens,2)) as would_round
from target;
rollback;
