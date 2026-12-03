# Owner reminder activity

Applied tracked migration owner_onboarding_reminder_activity to tmdozaxdvammarxsxjai on 2026-12-03. Source: owner-onboarding-reminder-activity.sql.

18 isolated PGlite checks pass (synthetic schema and stub gate); tests cover missing rollout/job/history, zero/current stage counts, latest matching cron run, sanitized unknown status, privileges, owner/MFA gate ordering and unchanged records.

Live catalog: SECURITY DEFINER, STABLE, empty search_path; authenticated EXECUTE only; anon, PUBLIC, service_role denied. Rolled-back SQL role/JWT-claim simulations: anon denied, authenticated without identity owner_required, actual owner identity with aal1 mfa_required, owner with aal2 returns current aggregates. These are simulations, not real authenticated REST tests.

Security advisor flags authenticated SECURITY DEFINER execution as expected; intentional owner+aal2 gate precedes every read. No new table grants. Remediation guidance: https://supabase.com/docs/guides/database/database-linter .

Semantics: cron success only means DB scheduling task success, not sender or Apple acceptance. Stage counts reflect current retained rows, include tests, are not per-run or all-time sends and may change on retries/deletion. APNs acceptance is not device delivery. Missing job/history is unknown/unavailable, not successful. No changes to sender, schedule, Vault, or recipient data.

Website integration and real owner-session verification tracked separately in Bolt. Rollback: remove panel then DROP FUNCTION public.owner_onboarding_reminder_activity(); no data rollback required.
