-- Staging V2. Count only metadata and totals, without returning account data.
begin read only;
set local search_path=pg_catalog;
set local statement_timeout='6s';
with expected(name) as (select unnest(array['account_deletion_audit','accountability_relationships','church_admin_claims','church_memberships','circle_check_ins','circle_invitations','circle_members','encouragements','group_discussions','prayer_acknowledgements','shared_prayers','shared_reflections','shared_scripture_studies','theological_concern_reports','church_groups','church_live_translation_settings'])),
inventory as (
 select e.name,c.oid,c.relrowsecurity, c.relowner='postgres'::regrole as owned,
 obj_description(c.oid,'pg_class')='SOLAPATH Staging V2 closure storage v1' as marked,
 exists(select from unnest(array['anon','authenticated','service_role']) r
 where has_table_privilege(r,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRIGGER,TRUNCATE,REFERENCES')
 or has_any_column_privilege(r,c.oid,'SELECT,INSERT,UPDATE,REFERENCES')) as accessible
 from expected e left join pg_class c on c.relnamespace='public'::regnamespace and c.relkind='r' and c.relname=e.name
)
select count(oid) as installed,
 count(*) filter(where owned and marked and relrowsecurity and not accessible) as restricted,
 (select count(*) from pg_policy where polrelid in (select oid from inventory)) as policies,
 (select count(*) from pg_constraint where conrelid in (select oid from inventory) and not convalidated) as unvalidated,
 (select count(*) from unnest(array['anon','authenticated','service_role']) r where
  has_sequence_privilege(r,to_regclass('public.account_deletion_audit_id_seq'),'SELECT,UPDATE,USAGE')) as sequence_grants,
 to_regprocedure('public.delete_account_data(uuid,text)') is not null as data_rpc,
 to_regprocedure('public.delete_account_for_session_v1(uuid,uuid,text,uuid)') is not null as session_rpc,
 billing_candidate.release_enabled() as billing_enabled
from inventory;
rollback;
