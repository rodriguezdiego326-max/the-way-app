-- Staging V2 only. Public functions executable by the signed-in role.
-- The last two Sandbox helpers are deliberately excluded from release scope.
begin read only;
with expected(routine,definition) as (values
 ('accept_family_invitation','94fa81ae38d8e726b0114b78c5ab52afad86780a6f288dc13169cbc4c4f9faeb'),
 ('create_family_invitation','a21a2d9d4fb5b170b30fb132a9ff79236ee71fee2e7241fbc8bd54c57d1f2ee7'),
 ('create_family_profile','247b5e02d4ae7854b7a89d7c5c7a64fa3a75328e0450c5a739212c8726dc4de5'),
 ('export_my_billing_records_v1','058e0a202beef841d7ba2d3e377b545991fc1412bf39eb3c3a67e2a78b4c1d41'),
 ('export_my_push_records_v1','fade7a98696c5af6e25a1269b4fcf9b0e7c3ddb1e7fc24f89601ea7f434db36a'),
 ('get_app_admin_role','810998860c4e5d1d054da83dfd80430d4694a4b19d99c9e017986cbc31f68a1b'),
 ('get_family_account_summaries','38d5b9de5f96559b432b8e67be584b571aebc611c2b03b819db849eed3241ebe'),
 ('leave_family','a78f14be4782ecbb4f9d5eecec3945ba7a3c5189ccf70850bf2ae6692d3cbb5e'),
 ('preview_family_invitation','56e732c27219f553ca450544c55f0c2cc706d745f2de187f38bbee382f1f1751'),
 ('remove_family_adult','94d59015260177168966cf34448e518729bea6faf62ed77637c76434a7032a18'),
 ('revoke_family_invitation','461e6b65671889191ffdce774e031f0ecba2b7f8ec9c7581056829eec64433c4'),
 ('get_my_staging_sandbox_membership','aecf2a62d113cbf18cf314cf1389a402e31456824ce53a0255c02fadfa4340e9'),
 ('start_my_staging_family_expiry_test','7bba324875f00ef23e77f5114d3a6686c9d2ceacc25a80a727b9c1b2b9ea5e6f')
), observed as (
 select p.proname::text as routine,encode(sha256(convert_to(pg_get_functiondef(p.oid),'UTF8')),'hex') as definition,
  has_function_privilege('anon',p.oid,'execute') as anonymous,
  p.proconfig=array['search_path=""'] as empty_path, p.proowner='postgres'::regrole as owner_ok
 from pg_proc p where p.pronamespace='public'::regnamespace and p.prosecdef
 and has_function_privilege('authenticated',p.oid,'execute')
)
select coalesce(e.routine,o.routine) as routine,case
 when e.routine is null then 'unexpected'
 when o.routine is null then 'missing'
 when o.definition<>e.definition then 'review_source'
 when o.anonymous or o.empty_path is not true or o.owner_ok is not true then 'review_access'
 else 'matched' end as result
from expected e full join observed o using(routine) order by 1,2;
rollback;
