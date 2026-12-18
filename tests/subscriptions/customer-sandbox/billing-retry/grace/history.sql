-- Staging V2 only. Inspect the regular app's Family Monthly fixture, not the
-- separate Staging catalog. Do not call the recovery RPC or write a receipt.
-- Output is aggregate. A matched event is not a device or a production pass.
begin read only;
with owner as (
 select account_id from billing_candidate.staging_sandbox_membership_fixture where singleton
), history as (
 select r.* from billing_candidate.customer_sandbox_receipts r join owner using(account_id)
 where r.product_id='com.rfgforge.solapath.family.monthly'
), signals as (
 select i.notification_type,i.transaction_id,i.original_transaction_id,i.received_at,
  d.phase,g.deadline,p.prior_transaction,p.purchased_at,p.expires_at,p.signed_at
 from billing_candidate.notification_inbox i
 left join billing_candidate.sandbox_retry_evidence d using(environment,notification_id)
 left join billing_candidate.sandbox_family_grace g using(environment,notification_id)
 left join billing_candidate.sandbox_recovery_proofs p using(environment,notification_id)
 where i.environment='Sandbox' and i.kind='reconcile'
 and exists(select from history h where h.original_id=i.original_transaction_id)
), matched as (
 select s.*,r.recorded_at,r.invalidated,r.transaction_id is not null as paired,
  r.recorded_at>=r.expires_at as late,
  -- Staging V2 migration 20261218102348 installed recovery proof storage.
  -- Use server receipt time. A backdated Apple signature cannot move a new notice into history.
  s.received_at<timestamptz '2026-12-18 10:23:48+00' as before_tracking,
  s.notification_type='DID_RENEW' and s.phase='recovery' as recovery_notice,
  r.purchased_at=s.purchased_at and r.signed_at=s.signed_at and r.expires_at=s.expires_at
   and exists(select from history prev join signals failed
     on failed.original_transaction_id=prev.original_id and failed.transaction_id=prev.transaction_id
     where prev.transaction_id=s.prior_transaction and prev.original_id=r.original_id
       and prev.transaction_id<>r.transaction_id and prev.expires_at<=r.purchased_at
       and failed.notification_type='DID_FAIL_TO_RENEW' and failed.phase in ('retry','grace')
       and failed.received_at<=s.received_at) as successor
 from signals s left join history r on r.original_id=s.original_transaction_id and r.transaction_id=s.transaction_id
), periods as (
 select transaction_id,count(*) as n
 from matched where notification_type in ('SUBSCRIBED','DID_RENEW') and paired group by transaction_id
), totals as (
 select statement_timestamp() as checked_at,
  (select count(*) from history) as receipts,
  (select count(distinct original_id) from history) as series,
  (select count(*) from periods where n=1) as uniquely_matched_receipts,
  (select count(*) from periods where n>1) as ambiguous_periods,
  count(*) filter(where not paired and notification_type in ('SUBSCRIBED','DID_RENEW')) as notices_awaiting_receipt,
  count(*) filter(where paired and notification_type='SUBSCRIBED') as purchases,
  count(*) filter(where paired and notification_type='DID_RENEW' and phase is null) as regular_renewals,
  count(*) filter(where paired and notification_type='DID_RENEW' and phase is null and late) as recorded_after_expiry,
  count(*) filter(where paired and notification_type='EXPIRED') as expirations,
  -- The signed refund can deny access before a device reports revocation.
  -- Count distinct periods independently of the existing event count below.
  count(distinct transaction_id) filter(where paired and notification_type='REFUND') as periods_with_refund,
  count(distinct transaction_id) filter(where paired and notification_type='REFUND' and not invalidated)
    as refunded_without_invalidation,
  count(*) filter(where paired and notification_type='REFUND' and invalidated) as refunds_invalidated,
  count(*) filter(where paired and notification_type='DID_FAIL_TO_RENEW' and phase='retry') as retries,
  count(*) filter(where paired and recovery_notice) as recoveries,
  count(*) filter(where recovery_notice and successor) as proof_matches,
  count(*) filter(where recovery_notice and paired and prior_transaction is null
    and before_tracking) as recoveries_before_tracking,
  count(*) filter(where recovery_notice and not paired and prior_transaction is not null)
    as recovery_proofs_pending,
  count(*) filter(where recovery_notice and prior_transaction is null and before_tracking is not true)
    as recovery_proofs_missing,
  count(*) filter(where prior_transaction is not null and
    (recovery_notice is not true or (paired and successor is not true))) as recovery_proofs_inconsistent,
  count(*) filter(where paired and phase='grace') as grace_notices,
  count(*) filter(where paired and phase='grace' and deadline is not null) as grace_deadlines,
  count(*) filter(where paired and notification_type='GRACE_PERIOD_EXPIRED') as grace_expirations,
  (select max(expires_at) from history) as last_paid_end,
  -- These are clock and ledger observations only. Read the authenticated
  -- membership status separately to establish the displayed plan.
  (select count(*) from history r where not r.invalidated and r.purchased_at<=statement_timestamp()
    and r.expires_at>statement_timestamp() and exists(select from signals s
      where s.original_transaction_id=r.original_id and s.transaction_id=r.transaction_id
        and s.notification_type='REFUND')) as unexpired_with_refund,
  (select count(*) from history where not invalidated and purchased_at<=statement_timestamp()
    and expires_at>statement_timestamp()) as unexpired_receipts,
  (select count(*)=1 from owner) and not exists(select from billing_candidate.customer_sandbox_window)
   and billing_candidate.release_enabled() is false
   and (select enabled from billing_candidate.purchase_binding_config where singleton) is false
   and (select enabled from billing_candidate.grace_config where singleton) is false
   and (select enabled from billing_candidate.feature_enforcement_config where singleton) is false
   and not exists(select from billing_candidate.customer_sandbox_receipts other
    where exists(select from history h where h.original_id=other.original_id
     and (h.account_id<>other.account_id or h.product_id<>other.product_id))) as isolated
 from matched
)
select *,case
 when isolated is not true then 'stop_controls_or_scope'
 when receipts=0 then 'no_matching_receipts'
 when series<>1 or ambiguous_periods>0 or unexpired_receipts>1 then 'review_history'
 when grace_notices<>grace_deadlines then 'review_grace_proof'
 when recovery_proofs_missing>0 or recovery_proofs_inconsistent>0 then 'review_recovery_proof'
 when notices_awaiting_receipt>0 then 'awaiting_receipt'
 when receipts<>uniquely_matched_receipts then 'missing_notice'
 else 'paired_history' end as pairing
from totals;
rollback;
