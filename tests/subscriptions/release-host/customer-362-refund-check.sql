-- Staging V2 only. Build 362, second window. No transaction IDs or signed data returned.
-- Capture the decision before natural expiry. A later read alone cannot prove early removal.
begin read only;
with fixture as (
 select account_id from billing_candidate.staging_sandbox_membership_fixture where singleton
), history as (
 select r.* from fixture join billing_candidate.customer_sandbox_receipts r using(account_id)
 where r.purchased_at >= timestamptz '2026-12-18 08:37:28.110203+00'
), target as (
 select * from history where product_id='com.rfgforge.solapath.family.monthly'
   and purchased_at=timestamptz '2026-12-18 08:38:37+00'
   and recorded_at<timestamptz '2026-12-18 08:38:57.255265+00'
   and expires_at=timestamptz '2026-12-18 09:08:37+00'
), events as (
 select i.notification_type,i.received_at,i.signed_at,i.kind,t.recorded_at,t.expires_at
 from target t join billing_candidate.notification_inbox i
 on i.transaction_id=t.transaction_id and i.original_transaction_id=t.original_id
 where i.environment='Sandbox'
), access_now as (
 select public.billing_customer_sandbox(f.account_id,s.id,null) as m
 from fixture f join auth.sessions s on s.user_id=f.account_id
 where billing_candidate.check_active_session(f.account_id,s.id) is true
 order by s.created_at desc limit 1
), checks(label,ok) as (values
 ('one_purchase',(select count(*)=1 from history) and (select count(*)=1 from target)),
 ('subscribed',(select count(*)=1 from events where notification_type='SUBSCRIBED')),
 ('matching_refund',(select count(*)=1 from events where notification_type='REFUND'
    and kind='reconcile' and signed_at>=recorded_at and received_at>=recorded_at and received_at<expires_at)),
 ('no_other_cause',not exists(select from events where notification_type in
    ('REVOKE','EXPIRED','REFUND_DECLINED','REFUND_REVERSED','DID_FAIL_TO_RENEW','GRACE_PERIOD_EXPIRED'))),
 ('before_expiry',(select statement_timestamp()<expires_at from target)),
 ('free_and_paused',(select m @> '{"status":"available","plan":"free","expiresAt":null,"checkoutEnabled":false}'::jsonb from access_now)
    and not exists(select from billing_candidate.customer_sandbox_window)),
 ('no_paid_binding',not exists(select from target t join billing_candidate.observations o on o.original_transaction_id=t.original_id)),
 ('controls_off',billing_candidate.release_enabled() is false
    and (select enabled from billing_candidate.purchase_binding_config where singleton) is false
    and (select enabled from billing_candidate.feature_enforcement_config where singleton) is false
    and (select enabled from billing_candidate.grace_config where singleton) is false)
)
select statement_timestamp() as checked_at, count(*) as checks, bool_and(ok is true) as passed,
 array_agg(label order by label) filter(where ok is not true) as failed from checks;
rollback;
