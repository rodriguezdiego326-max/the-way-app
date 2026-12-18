-- Read-only comparison for the candidate billing ledger. Run separately from
-- the Build 363 Sandbox receiver checks. No customer or receipt rows are read.
-- Pin the approved body and signature together. Review deliberate source changes
-- before updating these values. Whitespace changes also require comparison.
begin read only;
set local search_path=pg_catalog;
with expected(fn, args, body_hash, is_definer, service_access) as (values
 ('check_active_session', 'p_account uuid, p_session uuid',
  'd911d2d876ef04d1bb3f491d86c6e4d54f6f487ac36652f8853ef0e9cc731875', true, true),
 ('commit_grace_reconciliation', 'p_id uuid, p_lease uuid, p_original text, p_account uuid, p_transaction text, p_observed timestamp with time zone, p_signed timestamp with time zone, p_product text, p_expires timestamp with time zone, p_renewal_signed timestamp with time zone, p_grace_expires timestamp with time zone, p_paid boolean',
  '819debdfea84378534fc6d465b087bf9afbc30007398e09b11b59d28e9363339', true, true),
 ('commit_grace_refresh_job', 'p_original text, p_lease uuid, p_account uuid, p_transaction text, p_observed timestamp with time zone, p_signed timestamp with time zone, p_product text, p_expires timestamp with time zone, p_renewal_signed timestamp with time zone, p_grace_expires timestamp with time zone, p_paid boolean',
  '2c8316ebf780c1e69990d73c18b2e2cbef097a3d7aaef6960ed3ad1046299d31', true, true),
 ('commit_refresh_job', 'p_original text, p_lease uuid, p_account uuid, p_transaction text, p_observed timestamp with time zone, p_signed timestamp with time zone, p_product text, p_status integer, p_expires timestamp with time zone, p_eligible boolean',
  '28cf8e3b42f095a7fc65175910cf2bd44adaf561e9a395fa9f1e3558c1380223', true, true),
 ('coverage_deadline', 'o billing_candidate.observations',
  '434e656d9e1b645b4859ed6ffacdbfa746b584f1bade50417788a88888057324', false, false),
 ('enqueue_refresh_jobs', 'p_limit integer',
  '4e73289690e87bc7007e12c00ba3251d7b2879631c95cb49bd3cc90df21cb37a', true, true),
 ('is_newer_than_revocation', 'p_original text, p_transaction text, p_signed timestamp with time zone',
  '07b7556c75b27b5c71802b86126a28ae915b41e1a067e4c59ad8d881c3af4b68', false, false),
 ('plan_purchaser_refresh', 'p_limit integer',
  '915df3d7133ee628b716ed555c930ca92bf0ce81fb3c00f0a85035e0904ca05b', true, true),
 ('purchaser_refresh_state', 'p_original text',
  '15b854d88faa065198df25e535b080f4c822ee5de9bf6b1f3206464b37965832', true, true),
 ('record_grace_observation', 'p_original text, p_account uuid, p_transaction text, p_observed timestamp with time zone, p_signed timestamp with time zone, p_product text, p_expires timestamp with time zone, p_renewal_signed timestamp with time zone, p_grace_expires timestamp with time zone, p_paid boolean',
  '184a26dc4474e7a6dedbfa90702f0233d33095694d422d6c496e3a810d795f1b', false, false),
 ('record_observation', 'p_original text, p_account uuid, p_transaction text, p_observed timestamp with time zone, p_signed timestamp with time zone, p_product text, p_status integer, p_expires timestamp with time zone, p_eligible boolean, p_environment text',
  '2a89c0f58823f65f0c4a55b4a7c1610bac8caaac06b67da1def9e8de9d63b68b', true, true),
 ('refresh_due_at', 'o billing_candidate.observations',
  'b4c9dea7837f4701977a52135601fc45ac0828d8f8a08a70d88f0e0cf537da42', false, false),
 ('release_enabled', '',
  'f639f5a16179ca865ee190876ac15962f27a9cf14b0fc41ee84d2624f6baf4e1', true, true),
 ('resolve_purchaser', 'p_account uuid',
  '280fc15279609a1dab1d7925210695b7755a324bdb37fb3bdee54630737c993c', true, true),
 ('resolve_shared_family', 'p_account uuid',
  '2f20fd709a9d38ed955afa4b0e59bc7e1e14f9cdabccca045cbce6d7f950290c', true, true),
 ('snapshot_state', 'o billing_candidate.observations',
  '19d6f598b65344bd6e46bbbd99e800141780c69a664f1a5f936e75a33c184b24', false, false)
), observed as (
 select p.proname::text as fn,pg_get_function_identity_arguments(p.oid) as args,
   encode(sha256(convert_to(p.prosrc,'UTF8')),'hex') as body_hash,
   p.prosecdef as is_definer,coalesce(p.proconfig @> array['search_path=""'],false) as empty_path,
   has_function_privilege('anon',p.oid,'execute') as anonymous_access,
   has_function_privilege('authenticated',p.oid,'execute') as user_access,
   has_function_privilege('service_role',p.oid,'execute') as service_access
 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
 where n.nspname='billing_candidate' and p.proname in (select fn from expected)
)
select coalesce(e.fn,o.fn) as routine,
 case when e.fn is null then 'unexpected_signature'
      when o.fn is null then 'missing'
      when o.is_definer is distinct from e.is_definer or not o.empty_path
        or o.anonymous_access or o.user_access or o.service_access is distinct from e.service_access
        then 'review_permissions'
      when o.body_hash is distinct from e.body_hash then 'review_body'
      else 'matched' end as result
from expected e full join observed o using(fn,args)
order by 1,2;
rollback;
