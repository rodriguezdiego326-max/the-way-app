-- Short-lived access to exactly one operator-approved Sandbox batch.
create function public.billing_sandbox_reconciliation_target(p_hash text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select pg_catalog.jsonb_build_object(
    'expiryId', b.expiry_notification_id, 'original', b.original_transaction_id,
    'transaction', i.transaction_id, 'product', b.product_id
  )
  from billing_candidate.sandbox_reconciliation_batches b
  join billing_candidate.notification_inbox i
    on i.environment = 'Sandbox' and i.notification_id = b.expiry_notification_id
      and i.payload_hash = b.expiry_payload_hash and i.notification_type = 'EXPIRED'
      and i.original_transaction_id = b.original_transaction_id
  where b.expiry_payload_hash = p_hash and public.billing_sandbox_reconciliation_authorized(p_hash);
$$;
revoke all on function public.billing_sandbox_reconciliation_target(text)
  from public, anon, authenticated, service_role;
grant execute on function public.billing_sandbox_reconciliation_target(text) to service_role;
