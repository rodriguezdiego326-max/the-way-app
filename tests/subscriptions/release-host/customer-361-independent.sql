-- December 17, 2026 CT. Read-only independent comparison for the regular bundle.
-- Replace the three NULLs only with verified timing output in milliseconds.
-- No estimate of the subscription duration or the timestamp substitutes for proof.
begin read only;
with observed(signed_ms,start_ms,end_ms) as (values (null::bigint,null::bigint,null::bigint)),
timing as (
 select to_timestamp(signed_ms/1000.0) as signed_at,
   to_timestamp(start_ms/1000.0) as begins, to_timestamp(end_ms/1000.0) as ends
 from observed
), matches as (
 select i.*, t.begins,t.ends from billing_candidate.notification_inbox i
 join timing t on i.signed_at=t.signed_at
 where i.environment='Sandbox' and i.kind='reconcile' and i.notification_type='DID_RENEW'
), target as (
 select m.*,a.account_id,a.product_id from matches m
 join billing_candidate.customer_sandbox_receipts a
   on a.transaction_id=a.original_id and a.original_id=m.original_transaction_id
 join billing_candidate.staging_sandbox_membership_fixture f on f.singleton and f.account_id=a.account_id
 join auth.users u on u.id=f.account_id and u.raw_app_meta_data->>'solapath_fixture'='staging-family-expiry-v1'
 where a.product_id='com.rfgforge.solapath.family.monthly' and not a.invalidated
   and a.purchased_at=timestamptz '2026-12-18 01:19:51+00'
   and m.begins=timestamptz '2026-12-18 04:29:51+00'
   and m.ends>m.begins and m.ends<=m.begins+interval '30 minutes'
   and m.signed_at>=m.begins-interval '60 seconds' and m.signed_at<m.ends
   and m.received_at>=m.begins-interval '2 minutes' and m.received_at<m.begins+interval '2 minutes'
   and m.transaction_id<>m.original_transaction_id and (select count(*) from matches)=1
), checks as (
 select t.*,
   (select count(*) from billing_candidate.customer_sandbox_receipts r
    where r.original_id=t.original_transaction_id and r.account_id=t.account_id and r.product_id=t.product_id
      and r.expires_at=t.begins and not r.invalidated and r.recorded_at<=t.received_at) anchors,
   (select count(*) from billing_candidate.customer_sandbox_receipts r where r.transaction_id=t.transaction_id
     and r.account_id=t.account_id and r.product_id=t.product_id and r.original_id=t.original_transaction_id
     and r.purchased_at=t.begins and r.expires_at=t.ends and not r.invalidated) as exact_receipts,
   exists(select from billing_candidate.customer_sandbox_receipts r
     where (r.original_id=t.original_transaction_id or r.transaction_id=t.transaction_id)
       and (r.invalidated or r.account_id<>t.account_id or r.product_id<>t.product_id
         or r.original_id<>t.original_transaction_id
         or (r.transaction_id<>t.transaction_id and r.expires_at>t.begins)
         or (r.transaction_id=t.transaction_id and (r.purchased_at<>t.begins or r.expires_at<>t.ends)))) as conflict,
   exists(select from billing_candidate.notification_inbox i
     where i.environment='Sandbox' and i.original_transaction_id=t.original_transaction_id
       and i.notification_type in ('EXPIRED','REFUND','REVOKE','DID_FAIL_TO_RENEW','GRACE_PERIOD_EXPIRED')) as adverse
 from target t
), gates as (
 select billing_candidate.release_enabled() is false
    and (select enabled from billing_candidate.purchase_binding_config where singleton) is false
    and (select enabled from billing_candidate.feature_enforcement_config where singleton) is false
    and (select enabled from billing_candidate.grace_config where singleton) is false
    and not exists(select from billing_candidate.customer_sandbox_window) as locked
)
select statement_timestamp() as evaluated_utc, c.received_at as notice_utc,c.begins as start_utc,c.ends as end_utc,
 g.locked, c.anchors,c.exact_receipts,c.conflict,c.adverse,
 case when c.begins is null or not g.locked or c.anchors<>1 or c.conflict or c.adverse then 'blocked'
      when statement_timestamp()<c.begins then 'future'
      when statement_timestamp()>=c.ends then 'expired'
      when c.exact_receipts=1 then 'matched'
      when c.exact_receipts=0 then 'aligned_without_device_receipt'
      else 'blocked' end as observation_only
from gates g left join checks c on true;
rollback;
