-- Inspect only the RPC catalog. Test table rights and signed-in users separately.
begin read only;
set local search_path=pg_catalog;
with observed as (
 select p.*,l.lanname,
  encode(sha256(convert_to(p.prosrc,'UTF8')),'hex') as body_hash,
  exists(select from aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
    where a.privilege_type='EXECUTE' and a.grantee<>p.proowner
      and (a.grantee<>'authenticated'::regrole or a.is_grantable)) as extra_access
 from pg_proc p join pg_namespace n on n.oid=p.pronamespace join pg_language l on l.oid=p.prolang
 where n.nspname='public' and p.proname='start_ask_chat_v1'
)
select case
 when not exists(select from observed) then 'missing'
 when (select count(*) from observed)<>1 then 'review_overloads'
 when exists(select from observed where pg_get_function_identity_arguments(oid)<>
  'p_account uuid, p_chat uuid, p_question text, p_intent text, p_language text'
  or prorettype<>'jsonb'::regtype or proretset or prokind<>'f' or provolatile<>'v'
  or lanname<>'plpgsql' or body_hash<>'579122d04bd46793263ad383599aabcfcfdd0aae7ff261e68b1587d6ad1d41c4') then 'review_definition'
 when exists(select from observed where prosecdef or proowner<>'postgres'::regrole or extra_access
  or proconfig is distinct from array['search_path=""']
  or has_function_privilege('anon',oid,'execute') or has_function_privilege('service_role',oid,'execute')
  or not has_function_privilege('authenticated',oid,'execute')) then 'review_permissions'
 else 'test_signed_in' end as result;
rollback;
