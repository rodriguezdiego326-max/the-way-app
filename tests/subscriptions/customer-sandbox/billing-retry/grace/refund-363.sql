-- Staging V2. Pin the Build 363 renewal by both paid boundaries and its
-- verified ordinary renewal notice. No receipt submission or recovery call.
begin read only;
with anchor as (
 select r.* from billing_candidate.customer_sandbox_receipts r
 join billing_candidate.staging_sandbox_membership_fixture f using(account_id)
 where f.singleton and r.product_id='com.rfgforge.solapath.family.monthly'
   and r.purchased_at='2026-12-18 13:04:48Z' and r.expires_at='2026-12-18 13:34:48Z'
), facts as (
 select statement_timestamp() as checked_at,a.purchased_at,a.expires_at,a.invalidated,
   statement_timestamp()>=a.purchased_at and statement_timestamp()<a.expires_at as within_period,
   (select count(*) from anchor)=1 and not exists(select from billing_candidate.customer_sandbox_window)
    and billing_candidate.release_enabled() is false
    and (select enabled from billing_candidate.feature_enforcement_config where singleton) is false
    and (select enabled from billing_candidate.purchase_binding_config where singleton) is false
    and (select enabled from billing_candidate.grace_config where singleton) is false as isolated,
   (select count(*) from billing_candidate.customer_sandbox_receipts where account_id=a.account_id) as receipts,
   (select count(*) from billing_candidate.customer_sandbox_receipts where account_id=a.account_id
    and purchased_at>=a.purchased_at) as receipts_since_start,
   s.m->>'plan' as plan,s.m->>'status' as status,(s.m->>'checkoutEnabled')::boolean as checkout,
   (s.m->>'expiresAt')::timestamptz as plan_end,
   ev.*
 from anchor a
 left join lateral (
   select public.billing_customer_sandbox(a.account_id,u.id,null) as m
   from auth.sessions u where u.user_id=a.account_id and billing_candidate.check_active_session(a.account_id,u.id) is true
   order by u.created_at desc limit 1
 ) s on true
 cross join lateral (
   select count(*) filter(where i.transaction_id=a.transaction_id and i.notification_type='DID_RENEW'
     and d.phase is null and i.received_at<=a.recorded_at and i.kind='reconcile') as matched_renewals,
    count(*) filter(where i.transaction_id=a.transaction_id and i.kind='reconcile'
     and i.notification_type='REFUND') as refunds,
    min(i.signed_at) filter(where i.transaction_id=a.transaction_id and i.kind='reconcile'
     and i.notification_type='REFUND') as signed_refund,
    min(i.received_at) filter(where i.transaction_id=a.transaction_id and i.kind='reconcile'
     and i.notification_type='REFUND') as received_refund,
    count(*) filter(where i.transaction_id=a.transaction_id and i.notification_type='REVOKE') as revocations,
    count(*) filter(where (i.transaction_id=a.transaction_id and i.notification_type in
      ('REFUND_REVERSED','REFUND_DECLINED','EXPIRED','DID_FAIL_TO_RENEW','GRACE_PERIOD_EXPIRED'))
      or (i.transaction_id is distinct from a.transaction_id and i.received_at>=a.purchased_at
         and i.notification_type in ('DID_RENEW','SUBSCRIBED','EXPIRED','DID_FAIL_TO_RENEW','REVOKE'))) as conflicts
   from billing_candidate.notification_inbox i left join billing_candidate.sandbox_retry_evidence d
    using(environment,notification_id)
   where i.environment='Sandbox' and i.original_transaction_id=a.original_id
 ) ev
)
select *,case
 when not isolated or status is distinct from 'available' or checkout is distinct from false
   or receipts<>21 or receipts_since_start<>1 or matched_renewals<>1 or refunds>1 or conflicts>0
   then 'review'
 when not within_period then 'outside_original_period'
 when revocations>0 then 'separate_revoke'
 when refunds=1 and signed_refund>=purchased_at and signed_refund<expires_at
   and received_refund>=purchased_at and received_refund<expires_at and plan='free' and plan_end is null
   then 'refund_and_free_before_expiry'
 when refunds>0 then 'review_refund'
 when invalidated then 'device_invalidation_only'
 when plan='family' and plan_end=expires_at then 'active_no_refund_notice'
 else 'review' end as observation
from facts;
rollback;
