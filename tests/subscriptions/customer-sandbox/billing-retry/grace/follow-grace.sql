-- Staging V2, read only. Compare prior_expiry with the pinned paid end.
-- Report the most recent affected receipt, including negative evidence.
-- No session validation, proof consumption or inference about the phone.
begin read only;
with failure as (
 select r.account_id,r.original_id,r.transaction_id,r.product_id,r.purchased_at,r.expires_at,
   r.invalidated,f.signed_at,f.received_at,g.deadline,
   (select count(*) from billing_candidate.notification_inbox u
     where u.environment='Sandbox' and u.kind='reconcile' and u.notification_type='DID_FAIL_TO_RENEW'
       and u.transaction_id=r.transaction_id and u.original_transaction_id=r.original_id) as failures,
   (select count(*)=1 from billing_candidate.staging_sandbox_membership_fixture where singleton)
     and not exists(select from billing_candidate.customer_sandbox_window)
     and billing_candidate.release_enabled() is false
     and (select enabled from billing_candidate.feature_enforcement_config where singleton) is false
     and (select enabled from billing_candidate.purchase_binding_config where singleton) is false
     and (select enabled from billing_candidate.grace_config where singleton) is false
     and not exists(select from billing_candidate.customer_sandbox_receipts s
       where s.original_id=r.original_id and s.account_id<>r.account_id) as isolated
 from billing_candidate.customer_sandbox_receipts r
 join billing_candidate.staging_sandbox_membership_fixture a using(account_id)
 join billing_candidate.notification_inbox f on f.transaction_id=r.transaction_id
    and f.original_transaction_id=r.original_id
 join billing_candidate.sandbox_retry_evidence d using(environment,notification_id)
 join billing_candidate.sandbox_family_grace g using(environment,notification_id)
 where g.transaction_id=r.transaction_id and a.singleton and f.environment='Sandbox' and f.notification_type='DID_FAIL_TO_RENEW'
   and d.phase='grace' and f.kind='reconcile'
   and r.product_id='com.rfgforge.solapath.family.monthly'
 order by r.purchased_at desc,f.signed_at desc,f.notification_id desc limit 1
), matched as (
 select f.received_at as failure_seen,f.purchased_at as prior_purchase,f.expires_at as prior_expiry,f.deadline as grace_end,
   -- An early or future-dated end cannot confirm an automatic deadline
   -- transition, even if we first inspect the phone after that deadline.
   exists(select from billing_candidate.notification_inbox x
     where x.environment='Sandbox' and x.kind='reconcile'
       and x.original_transaction_id=f.original_id and x.transaction_id=f.transaction_id
       and x.notification_type in ('EXPIRED','GRACE_PERIOD_EXPIRED')
       and (x.signed_at is null or x.signed_at<f.deadline or x.signed_at>statement_timestamp())
   ) as conflicting_end,
   f.isolated,f.failures,n.received_at as recovery_seen,n.signed_at as recovery_signed,
   n.signed_at<f.deadline and not exists(
     select from billing_candidate.notification_inbox x where x.environment='Sandbox'
       and x.original_transaction_id=f.original_id and x.transaction_id=f.transaction_id
       and x.notification_type in ('GRACE_PERIOD_EXPIRED','EXPIRED') and x.signed_at<=n.signed_at
   ) as within_grace,
   not f.invalidated and not coalesce(r.invalidated,false) and not exists(
     select from billing_candidate.notification_inbox x where x.environment='Sandbox'
       and x.original_transaction_id=f.original_id
       and x.transaction_id in (f.transaction_id,n.transaction_id)
       and x.notification_type in ('REFUND','REFUND_REVERSED','REVOKE')) as clean,
   exists(select from billing_candidate.notification_inbox x where x.environment='Sandbox'
       and x.original_transaction_id=f.original_id and x.transaction_id=n.transaction_id
       and x.notification_type in ('EXPIRED','GRACE_PERIOD_EXPIRED','DID_FAIL_TO_RENEW')) as successor_ended,
   exists(select from billing_candidate.customer_sandbox_receipts s
     where s.account_id=f.account_id and s.transaction_id<>f.transaction_id
       and s.transaction_id is distinct from r.transaction_id and s.purchased_at>=f.purchased_at) as other_period,
   -- Even without a replacement receipt the authenticated reader can
   -- deny the successor after another event on the same subscription.
   exists(select from billing_candidate.notification_inbox x
     where x.environment='Sandbox' and x.original_transaction_id=f.original_id
       and x.transaction_id is distinct from r.transaction_id and x.signed_at>=r.purchased_at
       and x.notification_type in ('SUBSCRIBED','EXPIRED','REVOKE')) as series_conflict,
   p.purchased_at,p.expires_at,p.signed_at,r.recorded_at,
   (r.recorded_at is not null and r.expires_at>statement_timestamp()
      and r.purchased_at between f.expires_at and statement_timestamp()) as in_period,
   (r.purchased_at=p.purchased_at and r.expires_at=p.expires_at and r.signed_at=p.signed_at) as times_match
 from failure f left join (
   select i.* from billing_candidate.notification_inbox i join billing_candidate.sandbox_retry_evidence e
     using(environment,notification_id)
   where i.environment='Sandbox' and i.kind='reconcile' and i.notification_type='DID_RENEW' and e.phase='recovery'
 ) n on n.original_transaction_id=f.original_id and n.transaction_id<>f.transaction_id and n.signed_at>=f.signed_at
 left join billing_candidate.sandbox_recovery_proofs p
   on p.environment=n.environment and p.notification_id=n.notification_id and p.prior_transaction=f.transaction_id
 left join billing_candidate.customer_sandbox_receipts r on r.account_id=f.account_id and r.original_id=f.original_id
   and r.transaction_id=n.transaction_id and r.product_id=f.product_id
), checked as (
 select *,count(*) over ()>1 or failures<>1 as ambiguous from matched
), evaluated as (
 select *,isolated and clean and not ambiguous and not successor_ended
   and not other_period and not series_conflict and in_period as active_receipt
 from checked
)
select *,case
 when not isolated then 'stop_controls_or_scope'
 when ambiguous then 'ambiguous'
 when not clean then 'stop_adverse_event'
 when successor_ended then 'stop_successor_ended'
 when other_period then 'superseded_or_ambiguous'
 when series_conflict then 'review_series_conflict'
 when recovery_seen is null then 'awaiting_recovery'
 when active_receipt and times_match and within_grace then 'verified_successor_during_grace'
 when active_receipt and times_match then 'verified_successor_after_grace'
 when active_receipt then 'other_receipt_check_device_claim'
 when purchased_at is null then 'notice_only'
 when expires_at<=statement_timestamp() then 'proof_expired'
 when recorded_at is not null then 'inactive_receipt'
 else 'proof_awaiting_authenticated_status' end as observation
from evaluated;
rollback;
