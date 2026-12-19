-- Staging comparison only. All rows stay on the server. Compare the complete
-- result before and after a reader-only migration in an idle window.
begin read only;
set local search_path=pg_catalog;
with checks as (
 select 'billing_candidate.adult_review_audit' as relation, count(*) as records,
  encode(sha256(convert_to(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r))::text,'[]'),'UTF8')),'hex') as fingerprint
 from billing_candidate.adult_review_audit r
 union all
 select 'billing_candidate.adult_review_requests' as relation, count(*) as records,
  encode(sha256(convert_to(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r))::text,'[]'),'UTF8')),'hex') as fingerprint
 from billing_candidate.adult_review_requests r
 union all
 select 'billing_candidate.customer_family_chain' as relation, count(*) as records,
  encode(sha256(convert_to(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r))::text,'[]'),'UTF8')),'hex') as fingerprint
 from billing_candidate.customer_family_chain r
 union all
 select 'billing_candidate.customer_renewal_probe' as relation, count(*) as records,
  encode(sha256(convert_to(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r))::text,'[]'),'UTF8')),'hex') as fingerprint
 from billing_candidate.customer_renewal_probe r
 union all
 select 'billing_candidate.customer_sandbox_receipts' as relation, count(*) as records,
  encode(sha256(convert_to(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r))::text,'[]'),'UTF8')),'hex') as fingerprint
 from billing_candidate.customer_sandbox_receipts r
 union all
 select 'billing_candidate.customer_sandbox_window' as relation, count(*) as records,
  encode(sha256(convert_to(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r))::text,'[]'),'UTF8')),'hex') as fingerprint
 from billing_candidate.customer_sandbox_window r
 union all
 select 'billing_candidate.daily_usage' as relation, count(*) as records,
  encode(sha256(convert_to(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r))::text,'[]'),'UTF8')),'hex') as fingerprint
 from billing_candidate.daily_usage r
 union all
 select 'billing_candidate.family_adult_eligibility' as relation, count(*) as records,
  encode(sha256(convert_to(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r))::text,'[]'),'UTF8')),'hex') as fingerprint
 from billing_candidate.family_adult_eligibility r
 union all
 select 'billing_candidate.family_seats' as relation, count(*) as records,
  encode(sha256(convert_to(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r))::text,'[]'),'UTF8')),'hex') as fingerprint
 from billing_candidate.family_seats r
 union all
 select 'billing_candidate.feature_enforcement_config' as relation, count(*) as records,
  encode(sha256(convert_to(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r))::text,'[]'),'UTF8')),'hex') as fingerprint
 from billing_candidate.feature_enforcement_config r
 union all
 select 'billing_candidate.grace_config' as relation, count(*) as records,
  encode(sha256(convert_to(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r))::text,'[]'),'UTF8')),'hex') as fingerprint
 from billing_candidate.grace_config r
 union all
 select 'billing_candidate.grace_evidence' as relation, count(*) as records,
  encode(sha256(convert_to(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r))::text,'[]'),'UTF8')),'hex') as fingerprint
 from billing_candidate.grace_evidence r
 union all
 select 'billing_candidate.lineages' as relation, count(*) as records,
  encode(sha256(convert_to(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r))::text,'[]'),'UTF8')),'hex') as fingerprint
 from billing_candidate.lineages r
 union all
 select 'billing_candidate.notification_inbox' as relation, count(*) as records,
  encode(sha256(convert_to(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r))::text,'[]'),'UTF8')),'hex') as fingerprint
 from billing_candidate.notification_inbox r
 union all
 select 'billing_candidate.notification_review' as relation, count(*) as records,
  encode(sha256(convert_to(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r))::text,'[]'),'UTF8')),'hex') as fingerprint
 from billing_candidate.notification_review r
 union all
 select 'billing_candidate.observations' as relation, count(*) as records,
  encode(sha256(convert_to(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r))::text,'[]'),'UTF8')),'hex') as fingerprint
 from billing_candidate.observations r
 union all
 select 'billing_candidate.purchase_binding_config' as relation, count(*) as records,
  encode(sha256(convert_to(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r))::text,'[]'),'UTF8')),'hex') as fingerprint
 from billing_candidate.purchase_binding_config r
 union all
 select 'billing_candidate.refresh_jobs' as relation, count(*) as records,
  encode(sha256(convert_to(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r))::text,'[]'),'UTF8')),'hex') as fingerprint
 from billing_candidate.refresh_jobs r
 union all
 select 'billing_candidate.sandbox_family_grace' as relation, count(*) as records,
  encode(sha256(convert_to(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r))::text,'[]'),'UTF8')),'hex') as fingerprint
 from billing_candidate.sandbox_family_grace r
 union all
 select 'billing_candidate.sandbox_reconciliation_batches' as relation, count(*) as records,
  encode(sha256(convert_to(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r))::text,'[]'),'UTF8')),'hex') as fingerprint
 from billing_candidate.sandbox_reconciliation_batches r
 union all
 select 'billing_candidate.sandbox_reconciliation_observations' as relation, count(*) as records,
  encode(sha256(convert_to(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r))::text,'[]'),'UTF8')),'hex') as fingerprint
 from billing_candidate.sandbox_reconciliation_observations r
 union all
 select 'billing_candidate.sandbox_recovery_proofs' as relation, count(*) as records,
  encode(sha256(convert_to(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r))::text,'[]'),'UTF8')),'hex') as fingerprint
 from billing_candidate.sandbox_recovery_proofs r
 union all
 select 'billing_candidate.sandbox_retry_evidence' as relation, count(*) as records,
  encode(sha256(convert_to(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r))::text,'[]'),'UTF8')),'hex') as fingerprint
 from billing_candidate.sandbox_retry_evidence r
 union all
 select 'billing_candidate.staging_family_apple_sandbox_events' as relation, count(*) as records,
  encode(sha256(convert_to(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r))::text,'[]'),'UTF8')),'hex') as fingerprint
 from billing_candidate.staging_family_apple_sandbox_events r
 union all
 select 'billing_candidate.staging_family_sandbox_claims' as relation, count(*) as records,
  encode(sha256(convert_to(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r))::text,'[]'),'UTF8')),'hex') as fingerprint
 from billing_candidate.staging_family_sandbox_claims r
 union all
 select 'billing_candidate.staging_sandbox_membership_fixture' as relation, count(*) as records,
  encode(sha256(convert_to(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r))::text,'[]'),'UTF8')),'hex') as fingerprint
 from billing_candidate.staging_sandbox_membership_fixture r
 union all
 select 'billing_candidate.transaction_owners' as relation, count(*) as records,
  encode(sha256(convert_to(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r))::text,'[]'),'UTF8')),'hex') as fingerprint
 from billing_candidate.transaction_owners r
 union all
 select 'billing_candidate.usage_limits' as relation, count(*) as records,
  encode(sha256(convert_to(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r))::text,'[]'),'UTF8')),'hex') as fingerprint
 from billing_candidate.usage_limits r
 union all
 select 'private.app_admins' as relation, count(*) as records,
  encode(sha256(convert_to(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r))::text,'[]'),'UTF8')),'hex') as fingerprint
 from private.app_admins r
 union all
 select 'private.complimentary_access' as relation, count(*) as records,
  encode(sha256(convert_to(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r))::text,'[]'),'UTF8')),'hex') as fingerprint
 from private.complimentary_access r
 union all
 select 'public.family_account_memberships' as relation, count(*) as records,
  encode(sha256(convert_to(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r))::text,'[]'),'UTF8')),'hex') as fingerprint
 from public.family_account_memberships r
 union all
 select 'public.family_invitations' as relation, count(*) as records,
  encode(sha256(convert_to(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r))::text,'[]'),'UTF8')),'hex') as fingerprint
 from public.family_invitations r
 union all
 select 'public.family_members' as relation, count(*) as records,
  encode(sha256(convert_to(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r))::text,'[]'),'UTF8')),'hex') as fingerprint
 from public.family_members r
 union all
 select 'public.family_prayers' as relation, count(*) as records,
  encode(sha256(convert_to(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r))::text,'[]'),'UTF8')),'hex') as fingerprint
 from public.family_prayers r
 union all
 select 'public.family_profiles' as relation, count(*) as records,
  encode(sha256(convert_to(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r))::text,'[]'),'UTF8')),'hex') as fingerprint
 from public.family_profiles r
 union all
 select 'public.family_walks' as relation, count(*) as records,
  encode(sha256(convert_to(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r))::text,'[]'),'UTF8')),'hex') as fingerprint
 from public.family_walks r
 union all
 select 'public.profiles' as relation, count(*) as records,
  encode(sha256(convert_to(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r))::text,'[]'),'UTF8')),'hex') as fingerprint
 from public.profiles r
 union all
 select 'public.rate_limit_buckets' as relation, count(*) as records,
  encode(sha256(convert_to(coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r))::text,'[]'),'UTF8')),'hex') as fingerprint
 from public.rate_limit_buckets r
)
select count(*) as relations,sum(records)::bigint as records,
 encode(sha256(convert_to(string_agg(relation||':'||records||':'||fingerprint,',' order by relation),'UTF8')),'hex') as fingerprint
from checks;
rollback;
