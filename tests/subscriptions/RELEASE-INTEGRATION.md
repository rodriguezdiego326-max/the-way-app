# SOLAPATH subscription release integration — candidate, not activated

Updated 2026-12-09. Current evidence and remaining gates are in [RELEASE-GATES.md](RELEASE-GATES.md). The confirmed baseline at 5098dc49fb198c676bf51958e4d148f6b2ef736a does not certify later edits, a signed app, hosted staging, or genuine Apple transactions.

## Configuration boundaries

The existing sandbox TEST-only receiver and receipt store remain separate. Do not replace them with these production-adapter candidates. Production payments, premium enforcement, worker scheduling, grace, and commercial content cutover remain disabled. Both native production and internal checkout compile flags remain false in the locked candidate. Assembly/tests do not perform live migration, production URL registration, or public distribution.

Credentials belong in protected server configuration, never source, app manifests, output logs, or the browser. Purchase/status, notification, and worker entrypoints require distinct authenticated-user, Apple-signed-webhook, and worker-secret handling. The worker secret is not an app credential.

## Assemble and validate the host package

Run node scripts/assemble-subscription-release-host.mjs with an explicit temporary output directory and typecheck index.ts, notifications.ts, and worker.ts with Deno. Assembly writes an offline package and does not deploy it. Validate the exact emitted adapters, protected configuration, and gateway behavior in separately identified nonproduction staging before release deployment.

The adapters share a fail-closed release gate. Future production activation requires independently reviewed SOLAPATH_BILLING_RELEASE_APPROVED=true, SOLAPATH_PRODUCTION_BILLING_ENABLED=true, an exact canonical hosted origin match in SOLAPATH_BILLING_EXPECTED_PROJECT_URL, and database billing_release_enabled() returning true. Leave environment flags and database gate false while release gates remain open. Missing/mismatched/unavailable configuration denies access; never set approval merely to bypass a test.

## Assemble the database candidate

Run node scripts/assemble-subscription-release-db.mjs with an absolute temporary output directory outside the repository. It produces candidate.sql, a separate emergency-disable.sql, and a SHA-256 manifest. These are candidates, not tracked migrations or instructions to apply to a live database.

The main assembly has this exact order:

1. entitlement-storage.sql
2. notification-inbox.sql
3. reconciliation-commit.sql
4. entitlement-refresh-planning.sql
5. entitlement-refresh-queue.sql
6. billing-grace-ledger.sql
7. purchase-ownership-binding.sql
8. authenticated-subscription-api.sql
9. release-host/session.sql
10. release-host/family-memberships.sql (actual membership integration)
11. release-host/notification-worker-controls.sql
12. release-host/production-worker-rpc.sql
13. release-host/usage-family-api.sql
14. release-host/feature-adult-review.sql

The fixture family-seats.sql is not a substitute for the actual membership module. **release-host/direct-library-rights.sql is separate from this 14-module assembly.** The isolated workflow applies that rights candidate and direct-library-rights-checks.sql in a separate rolled-back transaction after recovery checks. Its default-OFF configuration and empty clearance register do not authorize content or deploy restrictions. Hosted inclusion requires an explicit migration/configuration and rights review.

The isolated workflow uses a disposable local Supabase destination, replayed project migrations, transactional candidate tests, synthetic ledger backup/restore, and cleanup. Passing results establish local behavior only. Before deployment, generate tracked migrations with actual tooling and validate hosted replay, RLS/grants, service-only RPCs, real session revocation, household/resource permissions, account deletion/cascades, quota concurrency, retention decisions, queue limits, monitoring, and recovery.

## Client and Scripture integration

The active reader loads bundled WEB/RV1909 through local providers. These sources are emitted into dist/bible and packaged into the native app; they are not supplied by the external Bible proxy discussed in older notes. Preserve unavailable-translation rejection and provider identity checks. See [SCRIPTURE-PROVENANCE.md](SCRIPTURE-PROVENANCE.md) for exact editions, full comparison evidence, normalization, headings, and rights qualifications.

The current candidate changes client behavior, Scripture assets, and dependencies. Complete final source/output checks, then create a new locked signed internal build and validate packaged assets and device behavior. The previous installation's owner-reported 10/10 passes do not validate this package. The [dependency audit](DEPENDENCY-AUDIT.md) records Vite/CLI changes and the unresolved development-only tar finding.

## Hosted and Apple gates still required

- Final paid scope/caps, independent Family eligibility/reviewer coverage, purpose-specific retention, and content-route clearance remain decisions requiring evidence; implementation does not approve them.
- Real hosted Auth/session and household tests must exercise resource permissions, complimentary/owner scopes, revocation, deletion retry/partial failure, and preserved free Bible/prayer/privacy/existing-data access.
- DTS 24014448 / FB25797217 tracks StoreKit error 14 and unexpected cancellation. The [Apple diagnostic status](APPLE-DIAGNOSTIC-STATUS-2026-12-09.md) confirms Linda's Dec 9 response at 21:13 UTC, the owner's sent reply at 21:21:33 UTC, and acknowledgment at 21:22:16 UTC. The explicitly authorized StoreKit supplement and separate App Store Server Notifications report FB25926088 are submitted and verified; diagnostic attachment uploads remain incomplete. A verified follow-up corrects the inherited notification occurrence value; the exact failed request time remains unknown. Sandbox notification error 4040007 remains separate; no shared root cause or resolution is established. The original standalone sample is preserved unchanged. This escalation makes no architecture or payment changes.
- Real sandbox purchase, notification receipt, trial/monthly/annual lifecycle, same-account restore/cross-account denial, renewal/grace/expiry/refund/revocation, and acknowledgement-before-finish require genuine evidence. Keep locked native flags false; a later sandbox checkout candidate must be separately controlled.
- Public submission and production activation remain blocked until source, hosted, Apple, rights, privacy, signed-build, device, and operational gates pass.

## Recovery scope

Emergency disable must clear server approval/billing flags, disable premium enforcement, stop scheduling, and run reviewed release-host/emergency-disable.sql through a trusted operator. It preserves ledger observations and does not cancel/refund Apple subscriptions or drop schema. It does not modify the separate Library rights configuration. Rehearse recovery in staging with synthetic records and verify legitimate access restoration before reactivation; local simulation alone is insufficient.
