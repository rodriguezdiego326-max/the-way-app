# Owner reminder controls

Applied to tmdozaxdvammarxsxjai on 2026-12-03. Production rollout enabled with the existing hourly job active (0 * * * *). Existing consent, onboarding, timing, timezone and sender checks were not changed.

The owner request RPC gates every call through owner_portal_access (owner + aal2), serializes manual requests with an advisory transaction lock, provides caller UUID idempotency and a global five-minute manual cooldown. It invokes the existing Vault-backed enqueue wrapper. A separate owner RPC returns only sanitized aggregate results for the caller's request. The private audit table has RLS and no client/service-role grants.

## Verification actually run
- 37 isolated PGlite 0.3.14 assertions passed: owner/MFA stub gate order, production gate, idempotency, cooldown, scoped results, response validation, sanitization and ACLs. Gate and network transport are stubs. Single-session only, not a concurrency proof.
- Live catalogs: both functions SECURITY DEFINER with empty search path; authenticated EXECUTE only; anon and service_role denied. Table RLS enabled, authenticated SELECT denied.
- Rolled-back SQL role simulations: authenticated without identity received owner_required for both RPCs. No real owner JWT used.
- Existing wrapper manually tested before production activation: request 625, HTTP 200, ok true, dispatched, claimed 0, accepted 0. No notification sent by this probe.
- Production mode and hourly active job read back successfully. Zero manual owner requests inserted.

## Not yet verified
First automatic cron invocation; real owner+MFA REST round-trip from the new UI; simultaneous manual requests; device receipt from a production scheduled run. Prior device delivery is user-confirmed, not proof of these new paths.

Website implementation is in the separate Bolt website project, not this repository. Publishing is separate.

## Rollback
Pause rollout with the existing service-only set_onboarding_reminder_rollout_mode('disabled') RPC; this also stops owner requests and makes the existing wrapper return without enqueueing. Disable the hourly cron job separately if desired. Restore the prior website version to remove the new control. Preserve audit records; no destructive table rollback is necessary. Never expose Vault secrets or read queued headers during verification.
