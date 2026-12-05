# Hourly onboarding reminders: prepared, not enabled

Target project: tmdozaxdvammarxsxjai. Draft SQL: onboarding-reminder-hourly-schedule.sql.
No schedule, migration, secret, rollout change, or send was performed by this preparation.

## Design
Use pg_cron at minute zero every hour (`0 * * * *`). The private postgres-only wrapper
queues one HTTPS POST through pg_net to the existing sender. The job stores only
`SELECT private.enqueue_onboarding_reminder_tick();`, never a credential.
Create the job and mark it inactive in one atomic migration. Rollout remains disabled.
Missing/disabled rollout returns before reading Vault or queuing HTTP.
Missing, blank, or duplicate Vault entries fail closed with a sanitized error.
The fixed target prevents a configurable URL from redirecting the secret elsewhere.
HTTP timeout is 120 seconds, longer than the sender's 105-second processing budget.
A queued request ID or a successful cron run proves enqueue only, not Apple acceptance.

## Secure setup, separate from deployment
In this project's Vault UI, the owner must create the secret named
`onboarding_reminder_push_secret` using the EXACT existing Edge Function secret value
`ONBOARDING_REMINDER_PUSH_SECRET`. Do not paste it into chat, GitHub, migration SQL,
SQL-editor history, cron commands, screenshots, or logs. Edge secrets and Vault are
separate stores; the Edge secret cannot be retrieved after saving.
The same credential must be updated in both stores if rotated. Keep the job inactive
and rollout disabled during rotation. Do not copy APNs keys or the service-role key
into Vault for this schedule; the sender already keeps those server-side.

Vault encrypts storage, not all runtime memory: pg_net temporarily stores outgoing
headers in its private unlogged request queue. Before activation, inspect grants on
Vault, net.http_request_queue and related schemas; anon/authenticated must not be able
to read secrets or queue headers. Privileged database administrators can access these.
Never inspect queue rows or decrypted values in troubleshooting output.

## Existing behavior preserved
This draft changes no claim, authorization, result-recording, enrollment, or APNs code.
- Explicit consent, incomplete onboarding, and valid enabled device remain required.
- First reminder: at least 24 hours after enrollment.
- Follow-up: at least seven days after first accepted send, also respecting the
  current enrollment delay. No third reminder stage.
- Each send is authorized immediately beforehand, including completion/withdrawal,
  account allowlist in test_only mode, token version, lease, and quiet hours.
- Hours are 16:00 inclusive to 20:00 exclusive in each device's valid IANA timezone.
  Invalid/missing timezone means defer. The hourly job runs all day globally; the
  database filters each recipient locally. Delivery is on an eligible hourly pass,
  not necessarily exactly at 24 hours or seven days.
- Existing retry limits, ambiguity handling and duplicate protection are unchanged.
  At most one RECORDED accepted result per stage; an ambiguous transport outcome
  can still lead to a user-visible duplicate.
- Batch maximum remains 50; monitor backlog before widening rollout.
- The temporary Spanish quiet-hours override has been removed.
- Existing activity notifications, website, and mobile UI are unaffected.

## Verification performed during preparation
Read-only live checks:
- pg_cron 1.6.4, pg_net 0.20.4, supabase_vault 0.3.1 installed.
- Installed cron.schedule, cron.alter_job(active), net.http_post named signatures match.
- Rollout disabled; no onboarding cron jobs; wrapper absent.
- Dedicated Vault entry absent (existence only checked, no secret values read).
- Temporary override absent.
Source review confirms x-push-secret header, existing secret name, batch=50,
lease=120 seconds and 15-second safety margin.
Draft was reviewed against official Supabase scheduling, Vault and cron instructions.
NOT tested: applying this SQL, wrapper execution, actual cron dispatch, Vault-to-edge
credential equality, runtime queue ACLs, cron timing, or scheduled APNs delivery.
No full app build is needed for these draft documents.

## Staged activation checklist (NOT executed)
1. Confirm project reference again. Securely populate Vault as above.
2. Apply draft as one tracked atomic migration; verify job active=false, rollout disabled,
   wrapper ACLs, fixed URL, timeout and cron command. No other jobs should change.
3. Verify secret presence without revealing it and review Vault/net privileges.
4. Confirm no timing-backdated test account will unexpectedly receive a follow-up.
   Complete/withdraw test onboarding or explicitly keep it in a controlled test.
5. With explicit approval, use test_only rollout and an allowlist of consenting test
   accounts to validate the wrapper and first scheduled run. Start within normal
   quiet hours; do not restore the temporary override. Then return to disabled.
6. Inspect cron job run status AND correlated pg_net HTTP response status/aggregate
   response AND delivery ledger. Monitor 401/503, claim_failed, stopped_reason,
   recording_failures, unknown outcomes and backlog. Do not use SELECT * on request queues.
   Responses normally expire after six hours; check promptly.
7. Only after separate rollout approval: set intended production mode and activate
   this exact job. No production activation SQL is included in this preparation.

## Stop and rollback
First set rollout disabled, then deactivate only this job:
```sql
SELECT public.set_onboarding_reminder_rollout_mode('disabled');
SELECT cron.alter_job(
  job_id := (SELECT jobid FROM cron.job WHERE jobname='solapath-onboarding-reminder-hourly'),
  active := false
);
```
An already accepted APNs notification cannot be recalled; disabling blocks later
authorization, subject to the existing authorization-to-send race.
For full removal, after confirming this job is inactive, unschedule this job and drop
only private.enqueue_onboarding_reminder_tick(). Keep delivery history intact.
Do not disable pg_cron/pg_net or alter unrelated activity jobs.

## Official references
- https://supabase.com/docs/guides/functions/schedule-functions
- https://supabase.com/docs/guides/cron/quickstart
- https://supabase.com/docs/guides/database/vault
- https://supabase.com/docs/guides/database/extensions/pg_net
