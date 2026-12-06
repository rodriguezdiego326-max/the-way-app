# Build 215 — Phase 1 audit candidate

Status: SQL source candidate only. Not a migration, not applied to production, not tested in staging.

The connected database was inspected read-only; the ten source tables, live owner MFA session helper, and existing uniqueness constraints were confirmed. No separate staging project was available in the project list. Do not run this candidate in production or generate Build 215 until staging behavioral tests pass.

Files: communication-audit-candidate.sql and communication-audit-checks.sql.

The event capture uses after-write triggers in the same transaction as existing campaign operations. It records new committed draft changes, plan reviews/preparation/cancellation, in-app review/arming/publication/withdrawal, push review/no-send rehearsal, and owner-only external/branded test status transitions. Repeated unchanged status writes are ignored. No historical backfill. No recipients, message content, tokens, device IDs, email addresses or hashes. Source owner attribution is separate from the auth context that performed a write. A provider accepted status is not confirmed delivery.

The private audit table has RLS, revoked table and sequence grants, and a mutation guard. A privileged database owner can still disable or drop the guard. The read RPC uses the existing live AAL2 App Owner check, supports bounded cursor pagination and filters by date, channel, event and actor UUID. It intentionally does not grant church administrators access or expose names/email addresses.

Known remaining gaps: failed/denied actions that roll back are not durably logged; owner-only private inbox/pilot receipt events and manual/global pause/resume are not yet integrated. Existing data is not backfilled. UI audit history integration, human-readable administrator selection, audit retention/privacy policy, security advisor run, behavioral and concurrency tests, emergency pause enforcement and full release pipeline remain outstanding. Candidate is kept outside migrations pending staging validation and migration generation; no build bump.
