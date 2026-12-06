# Build 215 deployment gate and recovery runbook

Status: PREPARATION ONLY. Do not deploy or generate a signed release from this document alone.

## Baseline and evidence
- Build 214 device-verified baseline: 20c4ec41b3d5543b97a08f889e19d0645f0e7005.
- Release candidate source: 4814f4c62867c3ce2fe4da0459755b355fb978c3.
- main was 0cc90f7a5a1aa27afd044228f0900e86360fe743 at comparison: candidate ahead 25, behind 0. Recheck before promotion; do not force push.
- Isolated database, application and two-session races passed in Actions run 47603467387. On the newer candidate the database/concurrency job passed in 47604700776; app job still running at authoring. Real local Supabase Auth run 47604700812 still running.
- Previous live read-only preflight matched 15/15 targeted RPC definitions, 20/20 private communication tables RLS-enabled, zero direct client/service-role table grants, zero unresolved attempts. Recheck immediately before deployment. Existing security advisor warnings need documented review; no assertion of a clean advisor report.

## Go/no-go criteria
1. Both latest source validation jobs and real Supabase JWT/MFA tests succeed. A failure or unavailable check is NO-GO.
2. Review audit retention, privacy, and missing coverage (rolled-back requests, legacy private inbox/pilot events); do not advertise a comprehensive audit or exactly-once delivery. The existing candidate has no automated resolution of unknown owner-test outcomes. Retain their lock. No external production sender.
3. Verify backups/PITR availability and a tested recovery path; do not assume a plan includes PITR. Confirm no active administrative worker/reservation/claim before changing production. Do not pause welcome, reminder, security or other transactional systems.
4. Capture current database function bodies, ACLs, migration ledger, role gate configuration, edge function versions and controls as a restricted recovery record. Do not put live secrets, user records, provider tokens or mailing address in GitHub.
5. Generate a tracked migration with the supported Supabase CLI migration command in an isolated checkout. Combine the three tested candidates in order (audit, pause, duplicate guard) into one transactional migration with exactly one explicit BEGIN/COMMIT boundary in the SQL. CLI run 47606484126 demonstrated that the runner alone does not supply the required transaction. Verify the schema and migration ledger separately; do not blindly replay after a ledger mismatch. Do not apply three independently committing SQL documents to production. Review diff and rerun the actual combined migration in isolated Supabase, with the fingerprint checks retained. The candidate SQL files remain under docs and are not deployable migrations yet.
6. Confirm migration list matches before promotion, including previously deployed Build 213 and 214 migrations. Never repair or rewrite migration history blindly. Verify all affected function identities, grants and preconditions; fail closed on drift.
7. Prepare a forward-only rollback strategy below. Obtain explicit release approval for the production operation and its initial globally paused state. No need to configure a residential mailing address.

## Deployment order (after approval)
1. Quiesce administrative communications and confirm no in-flight owner-test claims; leave transactional communications operating. Repeat the preflight and security advisor review.
2. Apply one reviewed migration through tracked migration tooling. Do not run test fixtures or synthetic writes on production. Validate the committed objects, triggers, RLS and RPC ACLs read-only, verify global pause true and legacy controls disabled, and compare unaffected transactional paths.
3. Deploy only changed communication-owner-test and communication-branded-owner edge functions (review config and existing verification policy). Preserve mailing-address requirement, provider credentials, owner authorization and consent; do not invoke sending endpoints. Verify no production bulk send feature or schedule added.
4. Use authenticated App Owner on a physical device to confirm pause status/audit read access, non-owner denial and no-send behavior. Actual provider test not required for this safety-only release. Do not resume global controls automatically.
5. Update CURRENT_PROJECT_VERSION and Codemagic EXPECTED_BUILD_NUMBER to 215 together, verify 0.3.1 marketing version, build/lint/typecheck/native sync and source consistency. Use a specific verified branch/commit for Codemagic. Confirm the signed artifact and TestFlight build numbers. Keep the previous device-verified build available.
6. Run physical iPhone regression for audit filters/pagination, pause/resume confirmation and fresh review, no-send push rehearsal, consent revocation, localization, existing app screens, and transactional notifications. Use only private controlled test data; preserve production external locks. Leave controls paused after testing unless separately approved.
7. Merge/promote only the verified source and migration history, with no branch rewriting; reconfirm production configuration.

## Recovery / stop conditions
- If the combined migration fails before commit, verify none of its objects or changes persisted and legacy controls remain disabled. Do not continue to edge deployment or build.
- If a post-commit smoke test fails, stop administrative activity, invoke the owner global pause if available and confirm its state. If the RPC is unavailable, a trusted database operator must verify and disable legacy administrative controls directly, without enabling or touching unrelated notification systems. Do not rely on hiding UI buttons.
- Do not drop audit records, clear unknown guards, restore stale authorizations or automatically retry ambiguous sends. Reconcile in-flight attempts from authoritative history; provider acceptance is not delivery. A previously claimed provider call cannot be recalled reliably.
- App rollback: return to the prior verified app only if its legacy administrative actions remain server-blocked. The new server pause must remain in force; older UI may not show it. Roll back edge function code only after confirming existing database guard compatibility; if uncertain keep administrative tests disabled.
- Prefer a reviewed forward fix preserving audit/guard records to reversing the migration. Any schema reversal needs a separately tested recovery migration and explicit approval. No destructive rollback SQL included here.
- Do not use a full database restore as a casual rollback: it may lose unrelated user data. Restore only under the backup/recovery plan with explicit authorization.

## Release constraints
No production email/push marketing, no home address, no automatic resend, no unverified audit claims. The app build number remains 214 until the go/no-go checks and release preparation are complete.
