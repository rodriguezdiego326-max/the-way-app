-- Staging owner, read only. This cannot consume an outstanding recovery proof.
-- Latest verified grace failure for the fixture. Match prior_expiry to the pinned paid end.
-- Track a successor even after observe.sql moves to the next paid period.
-- Device display and status request evidence must be verified separately.
begin read only;
with failure as (
 select r.account_id,r.original_id,r.transaction_id,r.expires_at,f.signed_at,f.received_at,g.deadline
 from billing_candidate.customer_sandbox_receipts r
 join billing_candidate.staging_sandbox_membership_fixture a using(account_id)
 join billing_candidate.notification_inbox f on f.transaction_id=r.transaction_id
    and f.original_transaction_id=r.original_id
 join billing_candidate.sandbox_retry_evidence d using(environment,notification_id)
 join billing_candidate.sandbox_family_grace g using(environment,notification_id)
 where g.transaction_id=r.transaction_id and a.singleton and f.environment='Sandbox' and f.notification_type='DID_FAIL_TO_RENEW'
   and d.phase='grace' and f.kind='reconcile' and not r.invalidated
   and r.product_id='com.rfgforge.solapath.family.monthly'
 order by f.signed_at desc limit 1
), matched as (
 select f.received_at as failure_seen,f.expires_at as prior_expiry,f.deadline as grace_end,
   n.received_at as recovery_seen,n.signed_at as recovery_signed,
   n.signed_at<f.deadline and not exists(
     select from billing_candidate.notification_inbox x where x.environment='Sandbox'
       and x.original_transaction_id=f.original_id and x.transaction_id=f.transaction_id
       and x.notification_type in ('GRACE_PERIOD_EXPIRED','EXPIRED') and x.signed_at<=n.signed_at
   ) as within_grace,
   not exists(select from billing_candidate.notification_inbox x
     where x.environment='Sandbox' and x.original_transaction_id=f.original_id
       and x.transaction_id in (f.transaction_id,n.transaction_id)
       and x.notification_type in ('REFUND','REFUND_REVERSED','REVOKE')) as clean,p.purchased_at,p.expires_at,p.signed_at,r.recorded_at,
   (r.recorded_at is not null and not r.invalidated and r.expires_at>statement_timestamp()
      and r.purchased_at>=f.expires_at) as active_receipt,
   (r.purchased_at=p.purchased_at and r.expires_at=p.expires_at and r.signed_at=p.signed_at) as times_match
 from failure f left join (
   select i.* from billing_candidate.notification_inbox i join billing_candidate.sandbox_retry_evidence e
     using(environment,notification_id)
   where i.environment='Sandbox' and i.kind='reconcile' and i.notification_type='DID_RENEW' and e.phase='recovery'
 ) n on n.original_transaction_id=f.original_id and n.transaction_id<>f.transaction_id and n.signed_at>=f.signed_at
 left join billing_candidate.sandbox_recovery_proofs p
   on p.environment=n.environment and p.notification_id=n.notification_id and p.prior_transaction=f.transaction_id
 left join billing_candidate.customer_sandbox_receipts r on r.account_id=f.account_id and r.original_id=f.original_id
   and r.transaction_id=n.transaction_id and r.product_id='com.rfgforge.solapath.family.monthly'
)
select *,case when count(*) over ()>1 then 'ambiguous'
 when not clean then 'stop_adverse_event'
 when recovery_seen is null then 'awaiting_recovery'
 when active_receipt and times_match and within_grace then 'verified_successor_during_grace'
 when active_receipt and times_match then 'verified_successor_after_grace'
 when active_receipt then 'other_receipt_check_device_claim'
 when purchased_at is null then 'notice_only'
 when expires_at<=statement_timestamp() then 'proof_expired'
 when recorded_at is not null then 'inactive_receipt'
 else 'proof_awaiting_authenticated_status' end as observation
from matched;
rollback;
