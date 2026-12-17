-- Read only, Staging V2. Validate the December 16 customer-bundle batch.
-- No payloads, account identifiers or transaction identifiers leave the database.
begin read only;
with history as (
 select b.expiry_payload_hash,b.expiry_notification_id,b.original_transaction_id,
        b.notification_ids,b.product_id,o.transaction_id,o.expires_at,o.observed_at,
        o.completed_events,o.eligible,o.entitlement_status,o.apple_status
 from billing_candidate.sandbox_reconciliation_batches b
 join billing_candidate.sandbox_reconciliation_observations o
   using(expiry_payload_hash,original_transaction_id,product_id)
 where o.environment='Sandbox' and b.product_id='com.rfgforge.solapath.family.monthly'
   and o.expires_at='2026-12-16 18:51:43Z'
), events as (
 select i.*,i.transaction_id=h.transaction_id as last_period,
        i.notification_id=h.expiry_notification_id and i.payload_hash=h.expiry_payload_hash
          and i.signed_at>=h.expires_at and i.received_at<=h.observed_at as terminal
 from history h join billing_candidate.notification_inbox i
   on i.notification_id=any(h.notification_ids) and i.original_transaction_id=h.original_transaction_id
 where i.environment='Sandbox'
), checks(label,ok) as (values
 ('reconciled_expiry',(select count(*)=1 and bool_and(apple_status=2 and eligible is false
   and entitlement_status='expired' and expires_at<=observed_at and completed_events=6
   and cardinality(notification_ids)=6) from history)),
 ('ordered_events',(select array_agg(notification_type::text order by signed_at)=array[
   'SUBSCRIBED','DID_RENEW','DID_RENEW','DID_RENEW','DID_CHANGE_RENEWAL_STATUS','EXPIRED'] from events)),
 ('completed_once',(select count(distinct notification_id)=6 and count(distinct payload_hash)=6
   and bool_and((state='completed' and kind='reconcile' and attempts=1
       and lease_token is null and lease_until is null) is true) from events)),
 ('four_periods',(select count(distinct transaction_id)=4 and
   count(*) filter(where last_period and notification_type='DID_RENEW')=1
   and count(*) filter(where last_period and notification_type='DID_CHANGE_RENEWAL_STATUS')=1
   and count(*) filter(where last_period and notification_type='EXPIRED' and terminal)=1 from events)),
 ('batch_closed',(select count(*)=1 and bool_and(public.billing_sandbox_reconciliation_authorized(expiry_payload_hash) is false
   and public.billing_sandbox_reconciliation_target(expiry_payload_hash) is null) from history)),
 ('separate_staging_bundle',not exists(select from history h join billing_candidate.staging_family_sandbox_claims c
   using(original_transaction_id)) and not exists(select from history h join billing_candidate.staging_family_apple_sandbox_events e
   using(original_transaction_id))),
 ('no_paid_binding',not exists(select from history h join billing_candidate.observations o
   using(original_transaction_id))),
 ('operator_only',(select count(*)=3 and bool_and(not has_function_privilege('authenticated',oid,'execute')
   and not has_function_privilege('anon',oid,'execute')) from pg_proc where pronamespace='public'::regnamespace
   and proname in ('billing_record_sandbox_lifecycle','billing_sandbox_reconciliation_target','billing_commit_sandbox_expiry'))),
 ('disabled',billing_candidate.release_enabled() is false
   and (select enabled from billing_candidate.purchase_binding_config where singleton) is false
   and (select enabled from billing_candidate.feature_enforcement_config where singleton) is false)
)
select statement_timestamp() as checked_at, count(*) as checks,
 bool_and(ok is true) as passed, array_agg(label order by label) filter(where ok is not true) as failed
from checks;
rollback;
