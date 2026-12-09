-- Candidate operator-only diagnostic. Read-only aggregate counts; no user,
-- receipt, transaction, token, or notification identifiers in output.
-- Do not grant API access or schedule until independently approved.
begin read only;
select jsonb_build_object(
 'billing_enabled',billing_candidate.release_enabled(),
 'notification_ready',(select count(*) from billing_candidate.notification_inbox i where i.environment='Production' and i.kind='reconcile' and i.state='queued' and i.available_at<=statement_timestamp() and not exists(select 1 from billing_candidate.notification_review r where r.notification_id=i.notification_id)),
 'notification_expired_leases',(select count(*) from billing_candidate.notification_inbox i where i.environment='Production' and i.state='leased' and i.lease_until<=statement_timestamp() and not exists(select 1 from billing_candidate.notification_review r where r.notification_id=i.notification_id)),
 'notification_quarantine',(select count(*) from billing_candidate.notification_review),
 'refresh_ready',(select count(*) from billing_candidate.refresh_jobs where state='queued' and available_at<=statement_timestamp()),
 'refresh_expired_leases',(select count(*) from billing_candidate.refresh_jobs where state='leased' and lease_until<=statement_timestamp()),
 'refresh_review',(select count(*) from billing_candidate.refresh_jobs where state='review'),
 'stale_active_lineages',(select count(*) from (select distinct on(original_transaction_id) eligible,apple_status,expires_at,observed_at from billing_candidate.observations order by original_transaction_id,observed_at desc) o where o.eligible and o.apple_status=1 and o.expires_at>statement_timestamp() and o.observed_at<=statement_timestamp()-interval '15 minutes')
) as health;
rollback;
