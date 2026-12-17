# SOLAPATH release closure runbook — 2026-12-09

**December 12 update:** use the [four-area checkpoint](RELEASE-FOUR-AREAS-2026-12-12.md) for current status. Build 305 completes the bounded v4 cache milestone; the new billing export is offline only. Apple TEST delivery is verified fixed, while StoreKit and A-03 remain open. The scoped tar 8.0.2 override passes actual CLI extraction tests and the fresh audit is clean. Statements below about unresolved tar, unverified Apple attachments and the current installed build are historical, not requests to repeat completed work.

Status: locked internal candidate. This runbook records required evidence; it does not authorize live migration, payment activation, external distribution, or expenditure. [RELEASE-GATES.md](RELEASE-GATES.md) is the current gate register.

**Current checkpoint:** source 9f02905aa6150486e2f3b1a9fa34a1abca7763d6 passed its app/security and subscription workflows, produced signed internal 0.3.1 (281), and passed packaged-asset checks. Apple made it available in TestFlight; the owner confirms installation and 5A/5B/5C PASS. See [BUILD-281-VALIDATION.md](BUILD-281-VALIDATION.md). The offline recovery milestone is closed. The build procedure below applies to future source changes; it is not a request to repeat the completed Build 281 workflow. Earlier Build 280 checks and conditional cases retain their recorded scope.

## 1. Close source integration

Record the final commit, dependency lock hash, Scripture inventory/provenance, and successful validation run URLs. Source 5098dc49fb198c676bf51958e4d148f6b2ef736a passed [app/security validation](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/48313418362) and [entitlement policy](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/48313418361); later changes need their own results.

Validate lint/typecheck, language and membership/customer-release behavior, converter regressions, provider identity and Scripture display, original-source comparison, pinned source assets, production build, and emitted assets. The corrected RV1909 corpus has 31,084 verses; use [SCRIPTURE-PROVENANCE.md](SCRIPTURE-PROVENANCE.md) for source comparisons and translation/heading qualifications. Unchanged hashes alone are not original-edition evidence.

Record the [dependency audit](DEPENDENCY-AUDIT.md) accurately: zero production findings in the selected lockfile and one unresolved development-only tar finding. Complete functional regression after the Vite/CLI changes. No unsupported override or zero-finding claim is appropriate.

## 2. Signed internal candidate — Build 281 completed

The client, bundled content, and dependency changes were incorporated in signed Build 281 and the focused offline recovery retest passed. Future changes to those inputs require new build evidence. The owner's earlier 10/10 device passes apply only to the earlier installed candidate; Build 280 tests 1–4 and Build 281 tests 5A–5C remain separate in [LATEST-LOCKED-DEVICE-VALIDATION.md](LATEST-LOCKED-DEVICE-VALIDATION.md).

Use the locked Codemagic workflow on codex/ios-subscription-release-integration after source validation succeeds. Verify both native checkout compile flags false, signed checkout markers not true, internal-only export, unique build number, expected marketing/bundle identity, and push entitlement. Require source, web-output, synchronized native, and IPA Scripture checks where configured; retain actual successful logs. A workflow definition is not evidence of execution.

Record commit, build number, signed artifact checksum, workflow run, and install result. On the new iPhone installation check offline WEB/RV1909 passages and chapter endings, heading presentation, book/chapter navigation, English/Spanish reader copy, membership disclosures and Apple management links, disabled checkout/restore, deletion/export access, Bible/Ask/Prayer behavior, and Family/Church privacy. Use dedicated synthetic accounts for destructive deletion tests in isolated staging, never the primary account.

## 3. Close product, rights, and privacy decisions

Prepare concrete final benefits and caps from implemented protected operations; preserve free and existing-data paths. Resolve independent Family eligibility review coverage without self-approval or added identity-document collection. Complete source/edition and route-specific rights records, including attribution, offline distribution and AI use. Approve the purpose-specific [retention draft](BILLING-PRIVACY-RETENTION-DRAFT.md) before any retention/purge job. A decision is not approved merely because its implementation exists.

## 4. Validate hosted staging and recovery

Use a separately identified nonproduction environment when available. Assemble the 14 modules per [RELEASE-INTEGRATION.md](RELEASE-INTEGRATION.md), generate a tracked migration using deployment tooling, and record its digest. The separate direct Library rights candidate requires explicit inclusion and its own configuration/clearance review; it is not silently part of the main assembly.

Replay schema and verify real Auth sessions, gateway checks, account revocation/deletion, household and entitlement lifecycle, quota concurrency/UTC rollover, grants/RLS, bounded queues/workers, retries, and production/sandbox separation. Validate backup restoration and account-deletion partial failure/retry with synthetic accounts. The successful [disposable local run](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/48310264308) supplies baseline evidence, but does not replace hosted lifecycle or recovery drills.

### Pausing new Apple purchases · December 17 candidate

This candidate separates starting a purchase from verifying existing access. It has not been deployed. The native production lock stays off. Existing release approval, project identity, session, ledger and entitlement checks still apply. Do not turn on any release gate for this exercise.

| State | Membership behavior |
| --- | --- |
| Any required release gate closed | Production purchases and Restore remain disabled. |
| Release prerequisites satisfied, `SOLAPATH_NEW_PURCHASES_ENABLED` missing or anything except literal `true` | Keep the verified plan and Restore available. Disable both purchase buttons for both intervals. |
| Release prerequisites satisfied and the new-purchase switch explicitly enabled | The app rechecks server status and account identity before opening StoreKit. |

For an authorized checkout pause on a compatible deployment, set only the new-purchase switch to false on the subscription API. Leave the main billing gates, worker schedules, signed notification processing, feature enforcement, grace settings and content permissions unchanged. Recheck status across running instances. A switch change does not close an already presented Apple sheet, cancel auto-renewal, or prevent an outside purchase. A purchase can also pass its final check just before a pause propagates. Keep validating signed receipts and finish only after a matching durable acknowledgment. Preserve the ledger and queued work.

**Compatibility requirement.** The prior client treated checkoutEnabled=false as an unavailable membership service. Qualify a matching client and server together before relying on this control. A previous server that returns true unconditionally cannot enforce the pause. Confirm this behavior on a separately authorized nonproduction candidate before release.

1. Check an active subscription, a Free account and a Family recipient before the pause. Save aggregate evidence only.
2. Pause, then refresh and try both plan intervals. Confirm no new sheet opens. Check same-account Restore, plan visibility, Family access, sign-out and a different account. Check that expiry and revocation still take effect and that signed renewals remain current.
3. Compare account ownership, existing records, notification and refresh queues, and unresolved transactions. Investigate discrepancies before resuming. Resume only after confirming prerequisites and the intended environment. Never use this control to reopen a fully disabled release.

The December 17 offline run passed 142 tests in 18 files using the network guard and local PGlite. Focused TypeScript checks passed for the Membership screen and assembled server modules. [Host test](checkout-pause.test.mjs) uses stubbed provider calls. [Client tests](../../scripts/test-customer-apple-release.mjs) cover a stale screen, in-flight purchase, account change and recovery. [UI tests](../../scripts/test-membership-ui.mjs) cover both languages. [API tests](authenticated-subscription-api.test.mjs) compare ledger contents across a pause and resume. This evidence excludes a hosted switch change, device test and actual StoreKit transaction.

### Emergency shutdown

For an authorized emergency drill, disable SOLAPATH_PREMIUM_ENFORCEMENT_ENABLED, stop worker scheduling, clear SOLAPATH_BILLING_RELEASE_APPROVED and SOLAPATH_PRODUCTION_BILLING_ENABLED, then execute reviewed release-host/emergency-disable.sql as a trusted operator. Verify database switches OFF and observations unchanged. That script covers billing/feature/grace controls; it does not alter the separate Library rights switch. Do not bypass content rights as a billing rollback. Preserve records, avoid schema-drop rollback, and do not cancel/refund Apple subscriptions through this drill. Restore legitimate paid access through a verified recovery procedure before reactivation.

## 5. Obtain genuine Apple lifecycle evidence

Track DTS 24014448 / FB25797217 and the previously verified notification report FB25926088 using the [December 9 diagnostic status](APPLE-DIAGNOSTIC-STATUS-2026-12-09.md). That document records the last directly inspected receipts and earlier file-selection failures. The owner subsequently reported that a report was submitted and an email sent after further Apple correspondence; that newer report's identifier and attachment receipt have not been independently reconciled in this checkpoint. Verify the current receipts before considering any further upload or filing, and do not send a duplicate reply or report. The verified notification follow-up identifies the inherited occurrence value as form-preparation time; the actual failed request time remains unknown. Preserve the original standalone ZIP unchanged and use a dated external addendum for later compile/device observations. Keep the two failure diagnoses separate and mark missing historical request evidence explicitly.

Correspondence, unsigned compilation, and synthetic transactions do not prove StoreKit recovery. Once resolved, use a separately controlled sandbox candidate to verify signed notification receipt and real purchase, pending/cancel, trial eligibility, monthly/annual products, durable acknowledgement before finish, restart recovery, same-account restore/cross-account rejection, renewal, expiry, grace, refund, and revocation. Keep private receipts, credentials, and signed diagnostic material out of the repository. Both native checkout compile flags remain false; this escalation preparation makes no architecture or payment changes.

## 6. Prepare a release decision

Only after earlier gates have evidence, complete [APP-STORE-SUBMISSION-DRAFT.md](APP-STORE-SUBMISSION-DRAFT.md) with verified scope, current StoreKit disclosures/pricing, functioning-build screenshots, secure reviewer access, privacy/terms, territories, and support details. Record the release decision, monitoring, and recovery readiness separately from this development work. No production URL registration, public submission, or billing activation is implied by an internal pass. Android and encoder work remain paused.
