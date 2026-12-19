-- Aggregate metadata only. Scans literal relation references in selected
-- routine bodies. Dynamic SQL and out-of-database callers need separate review.
begin read only;
set local search_path=pg_catalog;
set local statement_timeout='5s';
with targets as (
 select c.relname::text as target,c.oid as rid,c.relrowsecurity as rls
 from pg_class c where c.relnamespace='public'::regnamespace
 and c.relname in ('library_sources','source_chunks','library_authors','rate_limit_buckets','ai_usage_log','audit_trail')
), readers as (
 select t.target, n.nspname as ns,p.proname as routine,p.prosecdef as definer,
 has_function_privilege('authenticated',p.oid,'execute') or has_function_privilege('anon',p.oid,'execute') as callable
 from targets t cross join pg_proc p join pg_namespace n on n.oid=p.pronamespace
 where n.nspname in ('public','private','billing_candidate','account_closure','solapath_owner_read')
 and p.prokind in ('f','p') and p.prosrc ~* ('\m'||t.target||'\M')
), views as (
 select distinct t.target,cv.oid,cv.relname,
 has_table_privilege('authenticated',cv.oid,'select') or has_table_privilege('anon',cv.oid,'select') as readable
 from targets t join pg_depend d on d.refclassid='pg_class'::regclass and d.refobjid=t.rid
 join pg_rewrite rw on d.classid='pg_rewrite'::regclass and d.objid=rw.oid
 join pg_class cv on cv.oid=rw.ev_class and cv.relkind in ('v','m')
)
select target,rls,has_table_privilege('authenticated',rid,'select') as client_select,
 has_table_privilege('authenticated',rid,'insert,update,delete') as client_write,
 (select count(*) from pg_policy where polrelid=rid) as policies,
 (select count(*) from pg_trigger where tgrelid=rid and not tgisinternal) as user_triggers,
 (select count(*) from views v where v.target=t.target) as views,
 (select count(*) from views v where v.target=t.target and readable) as client_views,
 (select coalesce(jsonb_agg(jsonb_build_object('name',ns||'.'||routine,'definer',definer,'client',callable) order by ns,routine),'[]'::jsonb)
  from readers r where r.target=t.target) as routine_refs
from targets t order by target;
rollback;
