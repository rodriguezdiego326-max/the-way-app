-- Read-only Ask release check. No grants, usage or identity rows are returned.
begin read only;
set local search_path=pg_catalog;
with expected(fn,args,returns_type,is_definer,app,service,body_hash) as (values
 ('billing_candidate.check_active_session','p_account uuid, p_session uuid','boolean',true,false,true,
  'd911d2d876ef04d1bb3f491d86c6e4d54f6f487ac36652f8853ef0e9cc731875'),
 ('billing_candidate.checkout_ask_limits','','jsonb',true,false,true,
  '23a8df13acd81d3ae56938e3f8ffda0c014eb518e6f32404967d371b3643b588'),
 ('billing_candidate.reserve_ask','p_account uuid, p_owner boolean, p_complimentary boolean, p_advanced boolean','text',true,false,false,
  '9a8438ef719f1ae7565c3bba6a5f3e94ab9837c7bc98b2f4a84b3d97fb05cb6d'),
 ('billing_candidate.reserve_session_ask','p_account uuid, p_session uuid, p_aal2 boolean, p_advanced boolean','text',true,false,true,
  '3336b00726b526d9d23e8dee9cc4458b194556c4b33e7988c8f91f0a73e87cb9'),
 ('private.membership_preview_status','','jsonb',true,true,false,
  '0ecc13f92f885770a0e0b6f88891b87cd3400dab718d8783ee2cd641cf0d9a8b'),
 ('public.billing_check_active_session','p_account uuid, p_session uuid','boolean',false,false,true,
  'b65e163db45ef0de5f508af53767c1d1329f9d1804e55c8d9f0510362c402f4d'),
 ('public.billing_checkout_ask_limits','','jsonb',false,false,true,
  '7bb3b718e129ce194a6cc70c9a0c31e64f03f86c61eff74372aba41ddd981e85'),
 ('public.billing_reserve_ask','p_account uuid, p_owner boolean, p_complimentary boolean, p_advanced boolean','text',false,false,false,
  'ef4d283501dcf28d9ee28caecda6a19c6085640bba275ee246d02c7408b342e4'),
 ('public.billing_reserve_session_ask','p_account uuid, p_session uuid, p_aal2 boolean, p_advanced boolean','text',false,false,true,
  '8515ff1b8df3998ff9a56ea0d053037fb9a75cc26d5301819926d5eaef229883'),
 ('public.get_my_membership_preview_status','','jsonb',false,true,false,
  '2d6f3a14da0accc82dac91942bc7fbf24de27d8a977ea383f348d8cfe592718d'),
 ('public.resolve_complimentary_access','p_profile_id uuid, p_church_id uuid, p_scope text','boolean',true,false,true,
  'bfe93f8435e44cc03ceb0df44a938345b72620abb077e06063b636f8d65adfee')
), observed as (
 select n.nspname||'.'||p.proname as fn,pg_get_function_identity_arguments(p.oid) as args,
  pg_get_function_result(p.oid) as returns_type,p.prosecdef as is_definer,
  has_function_privilege('anon',p.oid,'execute') as anonymous,
  has_function_privilege('authenticated',p.oid,'execute') as app,
  has_function_privilege('service_role',p.oid,'execute') as service,
  coalesce(p.proconfig @> array['search_path=""'],false) as empty_path,
  encode(sha256(convert_to(p.prosrc,'UTF8')),'hex') as body_hash
 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
 where n.nspname||'.'||p.proname in (select fn from expected)
)
select coalesce(e.fn,o.fn) as routine,case
 when e.fn is null then 'unexpected_signature'
 when o.fn is null then 'missing'
 when o.returns_type<>e.returns_type or o.is_definer<>e.is_definer or o.body_hash<>e.body_hash then 'review_definition'
 when o.anonymous or not o.empty_path or o.app<>e.app then 'review_permissions'
 when o.service<>e.service then 'review_service'
 else 'matched' end as result
from expected e full join observed o using(fn,args) order by 1,2;
rollback;
