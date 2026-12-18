-- Optional feature. Run separately from the baseline Ask catalog check.
-- No account data, identifiers, counts or privilege changes.
begin read only;
set local search_path=pg_catalog;
with expected(fn,definer,lang,body_hash) as (values
 ('billing_candidate.session_ask_allowance',true,'plpgsql','cf52cd0f3dc62ae9e9a3df541ccd110c20946c04068a731e10f0aff285d8ce97'),
 ('public.billing_session_ask_allowance',false,'sql','a7eaf36bb1777b0d6b5dd78fe2113e4b8fdb7555db8df9f1098bf8c1f3a76b39')
), observed as (
 select n.nspname||'.'||p.proname as fn,p.oid,pg_get_function_identity_arguments(p.oid) as args,
  pg_get_function_result(p.oid) as result_type,p.prosecdef,p.provolatile,l.lanname,p.proconfig,
  p.proowner='postgres'::regrole as expected_owner,
  encode(sha256(convert_to(p.prosrc,'UTF8')),'hex') as body_hash,
  exists(select from aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
    where a.privilege_type='EXECUTE' and a.grantee<>p.proowner
      and (a.grantee<>'service_role'::regrole or a.is_grantable)) as extra_access
 from pg_proc p join pg_namespace n on n.oid=p.pronamespace join pg_language l on l.oid=p.prolang
 where n.nspname||'.'||p.proname in (select fn from expected)
)
select e.fn as routine,case
 when o.oid is null then 'missing'
 when o.args<>'p_account uuid, p_session uuid, p_aal2 boolean' then 'unexpected_signature'
 when o.result_type is distinct from 'jsonb' or o.provolatile<>'s' or o.lanname<>e.lang
  or o.prosecdef<>e.definer or o.body_hash<>e.body_hash then 'review_definition'
 when not o.expected_owner or o.proconfig is distinct from array['search_path=""'] or o.extra_access
  or has_function_privilege('anon',o.oid,'execute') or has_function_privilege('authenticated',o.oid,'execute')
  or not has_function_privilege('service_role',o.oid,'execute') then 'review_permissions'
 else 'matched' end as result
from expected e left join observed o using(fn) order by 1,2;
rollback;
