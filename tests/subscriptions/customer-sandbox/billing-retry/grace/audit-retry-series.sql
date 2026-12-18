-- Read-only audit for the regular Build 362 Sandbox series starting at the first recovery.
-- Check counts against the observed periods. Do not use this to infer device behavior.
begin read only;
with period as (
select r.* from billing_candidate.customer_sandbox_receipts r join billing_candidate.staging_sandbox_membership_fixture f using(account_id)
where f.singleton and r.purchased_at >= timestamptz '2026-12-18 10:03:07+00'
), paid as (
select r.*,q.expires_at as previous_end, q.transaction_id as prior, p.prior_transaction, n.received_at,
(p.purchased_at=r.purchased_at and p.expires_at=r.expires_at and p.signed_at=r.signed_at) as matched
from period r
left join billing_candidate.notification_inbox n on n.environment='Sandbox' and n.transaction_id=r.transaction_id and n.original_transaction_id=r.original_id and n.notification_type='DID_RENEW' and n.kind='reconcile'
left join billing_candidate.sandbox_recovery_proofs p using(environment,notification_id)
left join period q on q.transaction_id=p.prior_transaction and q.account_id=r.account_id and q.original_id=r.original_id and q.product_id=r.product_id)
select statement_timestamp() as checked_at,count(*) as periods,count(distinct transaction_id) as distinct_periods,count(distinct original_id) as series,count(*) filter(where matched) as matching_signed,
count(*) filter(where prior is not null and previous_end<=purchased_at and matched) as verified_successors,
count(*) filter(where expires_at>statement_timestamp() and not invalidated) as currently_active,
bool_and(product_id='com.rfgforge.solapath.family.monthly' and not invalidated) as valid_family,
count(*) filter(where exists(select from billing_candidate.observations o where o.original_transaction_id=paid.original_id)) as enforcement_observations,
max(expires_at) as current_end
from paid;
rollback;
