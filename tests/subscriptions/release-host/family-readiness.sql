-- Read-only Family review and seat check. No grants, usage or identity rows are returned.
begin read only;
set local search_path=pg_catalog;
with expected(fn,args,returns_type,is_definer,app,service,body_hash) as (values
 ('billing_candidate.accept_family_seat','p_actor uuid, p_invitation uuid','boolean',true,false,true,
  '34a2f70a2798d708b593f8acde579ddfd262c1833a24f4f94d06cea28e7f1755'),
 ('billing_candidate.invite_family_seat','p_actor uuid, p_family uuid, p_recipient uuid','uuid',true,false,true,
  '27b148e1097f76d8e5ae11b58a0f8478f1ab05ffd55f9cca99f829daffbe44dd'),
 ('billing_candidate.list_my_family_seats','p_actor uuid','TABLE(invitation_id uuid, family_id uuid, purchaser_id uuid, recipient_id uuid, state text, expires_at timestamp with time zone)',true,false,true,
  '37d30aad87301e863346be6273920c73c3881bb34f05a67367f82f692a0a7ea3'),
 ('billing_candidate.resolve_shared_family','p_account uuid','uuid',true,false,true,
  '2f20fd709a9d38ed955afa4b0e59bc7e1e14f9cdabccca045cbce6d7f950290c'),
 ('billing_candidate.retire_membership_seats','','trigger',true,false,false,
  'd43e793202ee0a072a50f36ce5fbb0e9791ce6df2aa1f3c6eec02af6c4cff27f'),
 ('billing_candidate.revoke_family_seat','p_actor uuid, p_invitation uuid','boolean',true,false,true,
  '5fe81836007ad82d987a9b199cbe7c23403dd2673aa927af2be58f0046e42cc7'),
 ('private.billing_can_create_family_content','p_family uuid','boolean',true,true,false,
  '29de2eb9efcf54f3bad9b3b0c757c23f191f9c5cbe0b5e4705aaa563e53ce31c'),
 ('private.billing_my_adult_review','','jsonb',true,true,false,
  'baec9844c49fa5e8888fd9e473338c6b7fa3bf5c5561d16179a0cebcdbf97393'),
 ('private.billing_pending_adult_reviews','','TABLE(membership_id uuid, account_id uuid, requested_at timestamp with time zone)',true,true,false,
  '15a8909f176c0bfdf89531196d25fc6c083ee5ff625490d58b927d347accad8b'),
 ('private.billing_request_adult_review','p_membership uuid','boolean',true,true,false,
  '7d396e9b71d25fdc6b9f0a15c78b36a9c628c3993559fb814100764a945e5694'),
 ('private.billing_require_active_actor','','uuid',true,false,false,
  '3458722adf1aa954699b3dd37ea2c3ee04421ef6aa033523eae9e9060312e020'),
 ('private.billing_review_adult','p_membership uuid, p_decision text, p_independent_check boolean','boolean',true,true,false,
  '08f1febe2f87e3698a814897915b53ca07eb52ba247890ce9367831edcf83df9'),
 ('private.billing_withdraw_adult_review','p_membership uuid','boolean',true,true,false,
  '3be6b4e5554286b42773de9dbdd4afdfb8df96939e068a55a3222ead17abf215'),
 ('public.billing_accept_family_seat','p_actor uuid, p_invitation uuid','boolean',false,false,true,
  'b47ba33514055293bd563fce24c077318b1a39eef4d01d6196a2be2a2c30d81a'),
 ('public.billing_invite_family_seat','p_actor uuid, p_family uuid, p_recipient uuid','uuid',false,false,true,
  '797e152d6bffed7d5476cbd99d9551b9c384d1534255ee271d9ed869f3981e17'),
 ('public.billing_list_family_seats','p_actor uuid','TABLE(invitation_id uuid, family_id uuid, purchaser_id uuid, recipient_id uuid, state text, expires_at timestamp with time zone)',false,false,true,
  '73c248461f9a12ac11c8dc9870d212843dc12d8a53aa46c67b34d62070c74cff'),
 ('public.billing_revoke_family_seat','p_actor uuid, p_invitation uuid','boolean',false,false,true,
  'bf741a183aaefde05ee8e151dd15892b0180f9a5a28ee48c65ebdcfbd360a19d'),
 ('public.get_my_family_adult_review','','jsonb',false,true,false,
  '807883e5029c1ddf0faf8939bfc5efe6d804bbb2900292a348383e36487d1fc7'),
 ('public.list_pending_family_adult_reviews','','TABLE(membership_id uuid, account_id uuid, requested_at timestamp with time zone)',false,true,false,
  'e30e757af0339e4dff1365a41ccd132f155b6521bc58bde3e111d0fd494db85b'),
 ('public.request_family_adult_review','p_membership uuid','boolean',false,true,false,
  '9cfeb337f7781316205fdf688fa08f5370d300dd083a9ada4b6b0549137225e8'),
 ('public.review_family_adult_eligibility','p_membership uuid, p_decision text, p_independent_check boolean','boolean',false,true,false,
  '4f47aac7130c00ca9a16f2bed642cb0402c15f5af000dd158e80cc44e48a0473'),
 ('public.withdraw_family_adult_review','p_membership uuid','boolean',false,true,false,
  '6e50108171bea33891aed3593c5d8c091768551bbed515c5d5cc299a08a49795')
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
