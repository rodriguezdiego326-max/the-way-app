-- Staging V2. Classify Sandbox reconciliation rows separately from production work.
-- Counts only. No worker claim, receipt consumption or entitlement changes.
begin read only;
with q as (
 select i.* from billing_candidate.notification_inbox i where i.environment='Sandbox' and i.state='queued' and i.kind='reconcile'
), j as (
 select q.*,r.transaction_id is not null as linked, d.phase,p.prior_transaction,g.deadline
 from q left join billing_candidate.customer_sandbox_receipts r on q.original_transaction_id=r.original_id and q.transaction_id=r.transaction_id and r.product_id='com.rfgforge.solapath.family.monthly' and r.account_id=(select account_id from billing_candidate.staging_sandbox_membership_fixture where singleton)
 left join billing_candidate.sandbox_retry_evidence d using(environment,notification_id)
 left join billing_candidate.sandbox_recovery_proofs p using(environment,notification_id)
 left join billing_candidate.sandbox_family_grace g using(environment,notification_id)
)
select notification_type,phase, count(*) as events,count(*) filter(where linked) as matched,
 count(*) filter(where attempts>0 or lease_token is not null) as touched,count(deadline) as deadlines, count(prior_transaction) as recovery_proofs
 from j group by notification_type,phase order by notification_type,phase;
rollback;
