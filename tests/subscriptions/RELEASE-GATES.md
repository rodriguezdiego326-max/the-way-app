# Subscription launch gates — Dec 8, 2026
**Do not publish or enable production billing until every gate is verified.**
The locked internal-only TestFlight workflow is prepared; it must not enable either checkout marker. Public purchase, notification, worker, premium enforcement, and commercial content settings remain OFF. No live migration, feature restrictions, payment, or production URL configuration has been performed as part of this checklist.

## 1–3: Feature access, usage and family
- Actual Ask service now calls the server-side quota guard before AI provider work when premium enforcement is enabled. Basic requests have provisional limits (Free 5/day; Plus/Family and complimentary 50/day; Owner 200/day); detected safety support bypasses the billing guard, not existing safety or rate limits. Counts are per UTC day, per account; attempts consume quota. Confirm costs and product policy before activation.
- Other premium paths need independent resource-level access mapping and integration tests; existing client-only permission checks are not sufficient.
- Family seat UI/API is prepared with verified actor identity, invitation acceptance and revocation, and membership incarnation validation. Adult attestation must be independently established; do not infer age from family role. Do not collect identity documents in this feature. Family entitlement does not replace actual family role or resource permissions.

## 4–5: Isolated deployment and security
- Validate combined schema against disposable local Supabase via subscription-release-isolated-db.yml. It uses a local-only connection, a transaction, RLS and privilege assertions, and rollback. Candidate SQL remains outside migrations until tracked migration generation and staging validation.
- Use the complete assembly order in RELEASE-INTEGRATION.md, appending release-host/usage-family-api.sql.
- Before deployment: approve privacy and retention rules for billing IDs, deleted users, usage counters and review queues; protect service credentials; apply separate server and database release gates; test gateway and auth behavior, production/sandbox isolation, retry rate limits, backup and rollback, quota concurrency and real family resource access. No live schedule or production key transfer yet.
- No production receiver URL in App Store Connect until real notification and purchase validation.

## 6–7: Internal release and real Apple tests
- Codemagic workflow: SOLAPATH — Locked Subscription Release Candidate (Internal Only); branch codex/ios-subscription-release-integration. Only run after latest app, backend and local database validation. Confirm both compile markers false, signed production/diagnostic plist keys not true, internal-only export and unique build number. Do not distribute externally.
- Verify on physical iPhone: English/Spanish membership preview, no checkout enabled, restore disabled, free Bible/prayer/data rights, family and church privacy, no new permissions or billing regressions. After Apple DTS resolution, use a separate explicitly sandbox-only checkout candidate; confirm cancellation/pending, trial, new purchase, exact durable acknowledgement and finish, restart recovery, restore same account and reject cross-account, renewal, grace, expiry, refund, revocation and both plan intervals.
- Apple DTS 24014448 / FB25797217: StoreKit 14 and unexpected cancellation reproduced; 4040007 for requestTestNotification despite configured sandbox URL. Genuine receipt and genuine purchase remain unverified. Do not enable production purchase to work around either.

## 8: Commercial content and review preparation
Read-only review of project metadata:
- Translation registry: KJV marked public domain and commercial permitted (verify regional/edition rights); ESV and NASB marked copyrighted, commercial use and offline storage not permitted.
- Library: 38 entries marked verified public domain; 5 verified entries have copyright pending review and no license type; 1 additional unverified entry pending. Metadata is not proof of actual rights.
- Live Bible-fetch function defaults to WEB through an external Bible API. Verify the complete translation routing, provider contract, actual text/edition, attribution, local cache/selected text, jurisdiction and all AI inputs. No assumption that metadata flags prove authorization.
- Crossway's published policy excludes commercial and AI use under standard API terms. A mobile API application invitation is not permission for commercial or AI use. Written rights clearance or exclusion is required. See https://api.esv.org/ and https://www.crossway.org/permissions/.
- Lockman publishes distinct quotation and limited dynamic AI-response permissions; full-text storage/distribution and commercial reader rights require specific review. See https://www.lockman.org/permission-to-quote-copyright-trademark-information/.
- Candidate commercial RAG gate only permits verified metadata classified as public domain, and bypasses old retrieval cache. It does NOT prove rights or cover all user-provided text, sermon recordings, other retrieval routes, model output or reader flows. Audit all of these before activation. Do not advertise unlicensed translations.
- App Review: first auto-renewable subscription submission requires a new app version and subscription group/items. Prepare localized subscription information and screenshots, demo and expired-subscription reviewer account, privacy/terms, verified pricing, renewal and trial disclosures. See https://developer.apple.com/help/app-store-connect/manage-submissions-to-app-review/submit-an-in-app-purchase and https://developer.apple.com/help/app-review/before-submitting-for-review/complete-review/. Do not submit until verified.

## 9: Public launch
Blocked until all technical, commercial rights, Apple and device gates pass. Keep existing customer access unchanged. No new paid infrastructure purchased. Android and encoder work remain paused.
