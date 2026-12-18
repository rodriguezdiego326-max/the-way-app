-- Read only. Does not submit or consume any signed proof. No user or transaction identifiers returned.
begin read only;
with latest as (
 select r.* from billing_candidate.customer_sandbox_receipts r
 join billing_candidate.staging_sandbox_membership_fixture f using(account_id)
 where f.singleton order by purchased_at desc,signed_at desc,transaction_id desc limit 1
), events as (
 select i.notification_type,i.signed_at,i.received_at,d.phase,g.deadline,g.renewal_signed
 from billing_candidate.notification_inbox i join latest r
 on i.original_transaction_id=r.original_id and i.transaction_id=r.transaction_id
 left join billing_candidate.sandbox_retry_evidence d using(environment,notification_id)
 left join billing_candidate.sandbox_family_grace g using(environment,notification_id)
 where i.environment='Sandbox' and i.kind='reconcile'
), facts as (
 select statement_timestamp() as checked_at,r.purchased_at,r.expires_at as paid_end,r.invalidated,
 r.product_id='com.rfgforge.solapath.family.monthly' as family_product,
 billing_candidate.family_grace_deadline(r.account_id) as effective_deadline,
 -- A paid baseline needs a unique receipt. Never choose a tie by ID.
 exists(select from billing_candidate.customer_sandbox_receipts other
   where other.account_id=r.account_id and other.transaction_id<>r.transaction_id
     and (other.purchased_at=r.purchased_at or
       (not other.invalidated and other.expires_at>statement_timestamp()))) as competing_receipt,
 -- Match the authenticated Family reader. An early DID_RENEW alone
 -- does not end an existing paid period or establish the next one.
 exists(select from billing_candidate.notification_inbox x
   where x.environment='Sandbox' and x.original_transaction_id=r.original_id
     and x.transaction_id is distinct from r.transaction_id and x.signed_at>=r.purchased_at
     and x.notification_type in ('SUBSCRIBED','EXPIRED','REVOKE')) as series_conflict,
 exists(select from events where notification_type in ('REFUND','REFUND_REVERSED','REVOKE')) as adverse_event,
 exists(select from events where notification_type='EXPIRED') as expired_event,
 exists(select from events where notification_type='DID_FAIL_TO_RENEW'
   and coalesce(phase,'') not in ('grace','retry')) as unclassified_failure,
 (select count(*) from events where phase='grace') as grace_events,
 (select count(*) from events where phase='retry') as retry_events,
 (select min(deadline) from events) as signed_deadline,
 (select min(renewal_signed) from events) as renewal_signed,
 (select max(received_at) from events where notification_type='GRACE_PERIOD_EXPIRED') as expiry_event,
 (select count(*) from billing_candidate.customer_sandbox_receipts) as receipts,
 ((select count(*)=1 from billing_candidate.staging_sandbox_membership_fixture where singleton)
   and not exists(select from billing_candidate.customer_sandbox_receipts other
     where other.original_id=r.original_id and other.account_id<>r.account_id)
   and not exists(select from billing_candidate.customer_sandbox_window)
   and billing_candidate.release_enabled() is false
   and (select enabled from billing_candidate.feature_enforcement_config where singleton) is false
   and (select enabled from billing_candidate.grace_config where singleton) is false
   and (select enabled from billing_candidate.purchase_binding_config where singleton) is false) as isolated
 from latest r
)
select *,case
 when not isolated or not family_product or invalidated then 'stop_controls_or_product'
 when adverse_event then 'stop_refund_or_revocation'
 when unclassified_failure then 'review_unclassified_failure'
 when checked_at<purchased_at then 'stop_future_period'
 when competing_receipt then 'ambiguous'
 when series_conflict and checked_at<paid_end then 'review_series_conflict'
 when checked_at<paid_end and (expired_event or expiry_event is not null or grace_events>0 or retry_events>0)
   then 'review_early_event'
 when grace_events>1 or (retry_events>0 and grace_events>0) then 'ambiguous'
 when grace_events=1 and signed_deadline is null then 'grace_unverified'
 when checked_at<paid_end then 'before_paid_end'
 when effective_deadline>checked_at and effective_deadline=signed_deadline then 'signed_grace_active'
 when expiry_event is not null then 'grace_expiry_event'
 when signed_deadline<=checked_at then 'deadline_elapsed'
 when retry_events=1 then 'retry_without_grace'
 else 'unconfirmed' end as observation from facts;
rollback;
