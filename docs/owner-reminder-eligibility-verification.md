# Reminder eligibility endpoint verification

2026-12-03. Target: tmdozaxdvammarxsxjai.

Applied tracked migration `owner_onboarding_reminder_eligibility`. Public owner/MFA-gated STABLE SECURITY DEFINER function, empty search path, EXECUTE only authenticated (apart from database owner). No sender, schedule, consent, device, enrollment, or table-permission changes.

## Independently executed
- 34 isolated PGlite checks pass, synthetic fixtures only. Run `node scripts/test-owner-reminder-eligibility.mjs` with @electric-sql/pglite installed. Covers all 18 classifications, both timing gates, fail-closed modes, retry/lease/device/timezone rules, multi-device eligibility, role denial, gate denial, count sum and no creation of stage rows.
- Live catalog: STABLE, SECURITY DEFINER, empty search path; anon/service_role denied EXECUTE, authenticated granted.
- Live rolled-back SQL role simulations: anon permission denied; authenticated with no identity owner_required; owner aal1 mfa_required; owner aal2 successful.
- Snapshot from successful simulated owner call: total30 completed11 not_enrolled18 waiting_followup1, all other categories0. Not hardcoded and may change.

These SQL role simulations are not real authenticated REST tests. Website preview verification is reported separately. No notifications were sent by these checks. The report is a snapshot assigning one primary reason per account including tests; ready neither reserves a claim nor guarantees delivery. Scheduling status is reported separately.
