-- Aggregate catalog data only. Compare the complete result with the fixture.
begin read only;
with expected(name) as (values ('export_my_communication_email_history_v1'),
 ('export_my_communication_preferences_v1'),
 ('export_my_former_household_invitations_v1'),
 ('export_my_community_records_v1'),
 ('export_my_billing_records_v1'),
 ('export_my_push_records_v1'))
select e.name,
  count(p.oid)::int as versions, min(md5(p.prosrc)) as body_md5,
min(p.prorettype::regtype::text) as result, min(p.proconfig::text) as settings, min(p.provolatile::text) as volatility,
 bool_or(has_function_privilege('anon',p.oid,'EXECUTE')) as anon,
 bool_or(has_function_privilege('authenticated',p.oid,'EXECUTE')) as authenticated,
 bool_or(has_function_privilege('service_role',p.oid,'EXECUTE')) as service,
 bool_or(p.prosecdef) as definer,
 bool_and(p.pronargs=0) as no_inputs
from expected e
left join pg_proc p on p.proname=e.name and p.pronamespace='public'::regnamespace
group by e.name order by e.name;
rollback;
