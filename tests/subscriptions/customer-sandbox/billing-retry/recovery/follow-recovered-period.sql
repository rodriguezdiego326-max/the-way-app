-- Staging V2. Follow the first verified recovery period from Build 362.
-- No checkout required. Exclude the earlier recovery from subsequent event totals.
-- Use the existing read-only lookup so this check cannot consume a pending proof.
begin read only;
with baseline as (
 select statement_timestamp() as checked_at,timestamptz '2026-12-18 10:03:07+00' as cutoff
), fixture as (
 select account_id from billing_candidate.staging_sandbox_membership_fixture where singleton
), history as (
 select r.* from billing_candidate.customer_sandbox_receipts r join fixture using(account_id)
), periods as (
 select r.* from history r,baseline b where r.purchased_at>=b.cutoff and r.recorded_at>=b.cutoff
), first_period as (
 select * from periods order by purchased_at,recorded_at limit 1
), events as (
 select i.notification_type as event,i.received_at,i.signed_at,i.transaction_id,d.phase
 from billing_candidate.notification_inbox i join first_period p on i.original_transaction_id=p.original_id
 left join billing_candidate.sandbox_retry_evidence d using(environment,notification_id)
 where i.environment='Sandbox' and i.kind='reconcile' and i.received_at>=p.purchased_at-interval '60 seconds'
), failures as (
 select e.* from events e join first_period p using(transaction_id)
 where e.event='DID_FAIL_TO_RENEW' and e.received_at>=p.recorded_at
), recovery as (
 select r.purchased_at,r.recorded_at,r.expires_at,e.received_at
 from periods r join first_period p using(original_id,product_id)
 join events e on e.transaction_id=r.transaction_id
 where r.transaction_id<>p.transaction_id and not r.invalidated and r.purchased_at>=p.expires_at
 and e.event='DID_RENEW' and e.phase='recovery'
 and exists(select from failures f where f.signed_at<=e.signed_at and f.received_at<=e.received_at)
), access_now as (
 select public.billing_customer_sandbox(f.account_id,s.id,null) as m
 from fixture f join auth.sessions s on s.user_id=f.account_id
 where billing_candidate.check_active_session(f.account_id,s.id) is true
 order by s.created_at desc limit 1
), facts as (
 select b.checked_at, a.m->>'plan' as plan,
   (a.m @> '{"status":"available","checkoutEnabled":false}'::jsonb and not exists(select from billing_candidate.customer_sandbox_window)) is true as paused,
   billing_candidate.release_enabled() is false
   and (select enabled from billing_candidate.purchase_binding_config where singleton) is false
   and (select enabled from billing_candidate.feature_enforcement_config where singleton) is false
   and (select enabled from billing_candidate.grace_config where singleton) is false
   and not exists(select from periods x join billing_candidate.observations o on o.original_transaction_id=x.original_id) as isolated,
   (select count(*) from history) as receipts,(select count(*) from periods) as new_periods,
   (select count(*) from history where expires_at>b.checked_at and not invalidated) as unexpired,
   p.purchased_at,p.expires_at,(a.m->>'expiresAt')::timestamptz as displayed_end,
   p.product_id='com.rfgforge.solapath.family.monthly' and not p.invalidated
    and (select count(*) from events e where e.event='DID_RENEW' and e.phase='recovery' and e.transaction_id=p.transaction_id)=1
    and not exists(select from events e where e.event in ('REFUND','REVOKE','EXPIRED','REFUND_REVERSED','GRACE_PERIOD_EXPIRED')
        and e.signed_at>=p.purchased_at) as clean_start,
   (select count(*) from failures) as failures,(select min(phase) from failures) as failure_phase,
   (select min(received_at) from failures) as failure_at,
   (select count(*) from events where phase='recovery' and transaction_id<>p.transaction_id) as recovery_notices,
   (select count(*) from events where event='DID_RENEW' and phase is null and transaction_id<>p.transaction_id) as ordinary_renewals,
   (select count(*) from recovery) as recovered_periods,
   (select min(expires_at) from recovery) as recovered_end
 from baseline b left join access_now a on true left join first_period p on true
)
select *,case
 when not paused or not isolated then 'stop_controls'
 when receipts<>14+new_periods or purchased_at is distinct from timestamptz '2026-12-18 10:03:07Z'
    or expires_at is distinct from timestamptz '2026-12-18 10:33:07Z' then 'stop_baseline'
 when clean_start is not true or failures>1 or new_periods>2 then 'inconclusive'
 when failure_phase='grace' then 'stop_grace_requires_verified_deadline'
 when ordinary_renewals>0 then 'ordinary_renewal_observed'
 when failures=1 and failure_phase is null then 'inconclusive'
 when failures=0 and new_periods=1 and plan='family' and displayed_end=expires_at and expires_at>checked_at then 'initial_family'
 when failure_phase='retry' and new_periods=1 and checked_at>=expires_at and plan='free'
    and unexpired=0 and displayed_end is null and recovery_notices=0 then 'retry_free'
 when failure_phase='retry' and new_periods=2 and recovery_notices=1 and recovered_periods=1
    and unexpired=1 and recovered_end>checked_at and plan='family' and displayed_end=recovered_end then 'recovered_family'
 else 'waiting_or_inconclusive' end as observation
from facts;
rollback;
