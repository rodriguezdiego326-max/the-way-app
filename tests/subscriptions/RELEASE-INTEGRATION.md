# SOLAPATH subscription release integration — candidate, NOT activated
## Required baseline and safety
- Base: verified purchase-binding candidate bf61be0 (127 offline tests).
- Live sandbox TEST-only receiver and receipt store remain separate. Do not replace them.
- No production payments or feature enforcement activated. Do not merge or deploy this branch as a release until all gates below pass.
- No Apple API credentials in source. Hosted runtime reads protected server environment only.
## Build the hosted candidate
Run `node scripts/assemble-subscription-release-host.mjs <explicit temporary directory>`.
Typecheck the three entrypoints (index.ts, notifications.ts, worker.ts) with Deno. Deployments, if subsequently validated, require independent function configs: authenticated purchase status/claim, Apple JWS-authenticated webhook, and secret-authenticated worker. Do not use the worker secret in a browser or app. Both the server flag SOLAPATH_PRODUCTION_BILLING_ENABLED and database purchase_binding_config.enabled must remain false until release approval and end-to-end verification. Grace config separately defaults disabled.
## Database assembly order (candidate only, not migrations)
1. entitlement-storage.sql
2. notification-inbox.sql
3. reconciliation-commit.sql
4. entitlement-refresh-planning.sql
5. entitlement-refresh-queue.sql
6. billing-grace-ledger.sql
7. purchase-ownership-binding.sql
8. authenticated-subscription-api.sql
9. release-host/session.sql
10. release-host/family-memberships.sql (not family-seats.sql fixture)
11. release-host/notification-worker-controls.sql
12. release-host/production-worker-rpc.sql
13. release-host/usage-family-api.sql
14. release-host/feature-adult-review.sql
Use the existing integration test to verify combined schema. Generate tracked migrations using the actual deployment tooling, test in an isolated Supabase environment, check grants, RLS, service-only RPCs, live auth session revocation, and rollback procedure before production changes. Do not apply this candidate SQL blindly to the live project.
## Integration gates still required
- Apple DTS case 24014448 / Feedback FB25797217: independent StoreKit sample reproduces SKInternalErrorDomain:14 and unexpected userCancelled. Sandbox requestTestNotification 4040007 despite saved URL; do not infer shared root cause.
- Genuine Apple test notification delivery and matching private receipt.
- Hosted production adapter validation in an isolated environment, secure credential configuration, migration tracking, API quota/capacity and bounded scheduler verification, handling reviewed/quarantined jobs and retention/cleanup.
- Actual feature-specific resource authorization and quota enforcement in server routes, preserve free Bible/prayer/privacy rights and complimentary/owner/church scopes. Existing app access must not be changed while billing disabled.
- Family seat integration uses actual membership IDs; adult eligibility cannot be inferred from OWNER/ADULT role or client metadata. Candidate attestation workflow and authenticated invite/accept/revoke UI/API exist; real session and household lifecycle tests, independent eligibility verification procedure, and review coverage remain required. Second adult Personal Plus matches MembershipScreen advertised benefits; family-specific access is household-scoped.
- Native customer checkout, restoration, transaction update/finish flow and localized membership UI must be wired and validated with a gated internal build. Existing native bridge is sandbox-only. Finish only after durable server acknowledgement of exact presented verified transaction. Never enable production purchase to bypass StoreKit diagnosis.
- Confirm trial eligibility, current prices, refunds, cancellation, upgrades/downgrades, expiration, renewal, billing retry/grace and cross-account restoration with real sandbox transactions, then commercial licensing audit, privacy disclosures and App Review materials.
- Public release blocked until all of the above are verified; no public subscription charge or production endpoint registration.

## Hosted release configuration (candidate)
The purchase/status, notification and worker adapters share a fail-closed deployment gate. Production activation requires independently reviewed SOLAPATH_BILLING_RELEASE_APPROVED=true, SOLAPATH_PRODUCTION_BILLING_ENABLED=true, an exact matching canonical hosted Supabase project origin in SOLAPATH_BILLING_EXPECTED_PROJECT_URL, and database billing_release_enabled() returning true. Leave approval and billing flags false until release authorization; missing, mismatched or unavailable configuration must deny. Do not use a customer-supplied project URL, place credentials in manifests, or set the approval variable just to bypass a test. This guard does not replace separate staging, real Apple evidence, backup restoration or operational monitoring. Emergency disable must also clear the approval flag.
