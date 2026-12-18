-- Read-only. Build 363 regular app, dedicated Staging V2 fixture.
-- Identify the anchor by the two recorded timestamps, never by latest row.
-- Do not call recovery, submit a proof or alter a tester setting.
begin read only;
with anchor as (
 select r.* from billing_candidate.customer_sandbox_receipts r
 join billing_candidate.staging_sandbox_membership_fixture f using(account_id)
 where f.singleton and r.product_id='com.rfgforge.solapath.family.monthly'
  and r.purchased_at=timestamptz '2026-12-18 12:34:48Z'
  and r.expires_at=timestamptz '2026-12-18 13:04:48Z' and not r.invalidated
), events as (
 select i.notification_type,i.transaction_id,i.received_at,i.signed_at,d.phase,g.deadline,
   i.transaction_id=a.transaction_id as on_anchor,
   r.purchased_at,r.expires_at,r.recorded_at,r.invalidated,
   r.purchased_at=a.expires_at as contiguous,
   r.recorded_at>=r.purchased_at and r.recorded_at<r.expires_at as recorded_in_period
 from anchor a join billing_candidate.notification_inbox i on i.original_transaction_id=a.original_id
 left join billing_candidate.sandbox_retry_evidence d using(environment,notification_id)
 left join billing_candidate.sandbox_family_grace g using(environment,notification_id)
 left join billing_candidate.customer_sandbox_receipts r on r.transaction_id=i.transaction_id
   and r.original_id=a.original_id and r.account_id=a.account_id and r.product_id=a.product_id
 where i.environment='Sandbox' and i.kind='reconcile'
   and i.received_at>=a.expires_at-interval '3 minutes'
   and i.received_at<a.expires_at+interval '27 minutes'
), snapshot as (
 select statement_timestamp() as checked_at,a.expires_at as paid_end,
   (select count(*) from anchor)=1 and not exists(select from billing_candidate.customer_sandbox_window)
    and billing_candidate.release_enabled() is false
    and (select enabled from billing_candidate.feature_enforcement_config where singleton) is false
    and (select enabled from billing_candidate.purchase_binding_config where singleton) is false
    and (select enabled from billing_candidate.grace_config where singleton) is false as isolated,
   (select count(*) from billing_candidate.customer_sandbox_receipts where account_id=a.account_id) as total,
   (select count(*) from billing_candidate.customer_sandbox_receipts where account_id=a.account_id
      and not invalidated and purchased_at<=statement_timestamp() and expires_at>statement_timestamp()) as active,
   (select count(*) from events) as notices
 from anchor a
)
select s.*,e.notification_type,e.phase,e.signed_at,e.received_at,e.on_anchor,e.deadline,
 e.purchased_at,e.expires_at,e.recorded_at,e.invalidated,e.contiguous,e.recorded_in_period,
 case
   when not s.isolated or s.active>1 or s.notices>1 then 'review'
   when s.checked_at<s.paid_end then 'before_paid_end'
   when s.notices=0 then 'no_notice'
   when e.notification_type='EXPIRED' and e.on_anchor then 'expiry_notice'
   when e.notification_type='DID_FAIL_TO_RENEW' and e.on_anchor then 'check_retry_or_grace'
   when e.notification_type='DID_RENEW' and e.phase is null and not e.on_anchor then
     case when e.recorded_at is null then 'pending_receipt'
       when e.contiguous and e.recorded_in_period and not e.invalidated and e.expires_at>s.checked_at
         and s.active=1 and s.total=21 then 'matched_active_renewal'
       else 'review' end
   else 'review' end as observation
from snapshot s left join events e on true order by e.received_at;
rollback;
