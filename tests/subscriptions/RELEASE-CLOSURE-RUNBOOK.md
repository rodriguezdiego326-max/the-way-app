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

### Ask limits and checkout on December 18

**Candidate only.** Keep all activation flags unchanged. The draft [usage limits](release-host/usage-family-api.sql) and synthetic test values do not establish the offer. Approve the prices, actual benefits, costs and daily attempt counts together before setting any commercial configuration.

| Plan or path | Candidate behavior |
| --- | --- |
| Free | Standard questions can use the Free daily allowance. Deep study requires additional access. Reading, prayer and existing data remain independent of this purchase flow. |
| Personal Plus | Standard and deep study questions use one Personal Plus allowance per account. |
| Family purchaser | The purchaser uses the Family allowance. Monthly and yearly intervals have the same daily rule. |
| Eligible shared adult | An accepted eligible adult otherwise on Free uses a separate Personal Plus allowance. Confirm household eligibility before advertising shared access. |
| Owner and complimentary | The server resolves these separately. Their limits and personal usage stay out of the checkout response. |

The [Ask handler](../../supabase/functions/the-way-intelligence/index.ts) checks consent and short-term rate limits separately. The [subscription check](../../supabase/functions/the-way-intelligence/subscriptionGate.ts) bypasses daily reservation for safety support or disabled enforcement. When enforced, an accepted reservation consumes one attempt even if the answer fails. Changing plans preserves the counter for the same account and UTC day. The [client](../../src/lib/intelligenceService.ts) distinguishes daily exhaustion from a temporary rate limit, restricted deep study, missing consent and unavailable access. No automatic paid request is repeated.

**Before enabling any purchases**

1. Verify the exact Ask handler, its session check, membership preview, reservation logic and server enforcement on an isolated deployment. Confirm an ordinary request at the cap, the next denial, reset, change of plan, an eligible shared adult and a revoked seat. Confirm no reservation on the safety path. The checkout switch cannot prove that a separate service enforces the advertised allowance.
2. Require approved integer counts from 1 through 10,000 and exact agreement with the three database rows. The server-only setting `SOLAPATH_APPROVED_ASK_LIMITS` uses `v1:<free>:<personal_plus>:<family>` in that order. Leave it unset until reviews pass. Ensure an old client or a failed, stalled or incomplete lookup keeps checkout paused while membership and receipt recovery remain available.
3. Check all three plan cards in English and Spanish under both intervals on the matching candidate. Confirm the UTC reset and shared daily count across plan changes. If terms change before the Apple sheet, the user must review them again. Always reconcile an already initiated purchase.

[Initial checkout run](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50384479215) passed 983 checks. [Combined run](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50384812359) verified [candidate d716f5a](https://github.com/rodriguezdiego326-max/the-way-app/commit/d716f5a1ff54704bf8a3c8fab22d54a9011430e2) with 988 passing checks, full app type checking, language checks and offline packaging. All 134 Bible and 67 cross-reference JSON files matched the source. These checks used offline fixtures and did not exercise a paid AI request, Apple checkout or a new iPhone binary.

### Ask session and owner access on December 18

The [Ask handler](../../supabase/functions/the-way-intelligence/index.ts) first validates the caller with Auth. The [subscription check](../../supabase/functions/the-way-intelligence/subscriptionGate.ts) uses that same bearer to bind the account to its session and read the authentication level. The new [reservation procedure](release-host/ask-session.sql) checks the current session and personal grants in the same database call as the counter. The owner allowance requires both a current active owner role and MFA. An owner signed in without MFA keeps ordinary plan access. The membership preview remains a display feature and has no authority to grant Ask usage.

**Deployment order for a separately authorized isolated rehearsal**

1. Verify the grant table, active personal grant resolver, administrative role source and hardened self-only preview against the application migrations. The [offline fixture](release-host/ask-session-checks.mjs) selects the relevant SQL statements from those migrations. Do not copy its synthetic users or fixtures to a hosted project.
2. Confirm the existing session check and the release schema, including the [counter and plan-limit functions](release-host/usage-family-api.sql). On an existing database, review only the missing changes. Replaying the table creation or provisional seeds could interrupt service.
3. With checkout and enforcement still disabled, qualify the handler and [session reservation SQL](release-host/ask-session.sql) together. The SQL closes service access to both older flag-based functions. Applying the older grants again would reopen those paths. A rollback must preserve usage history, existing plan access and receipt recovery.
4. Verify the endpoint source and server configuration independently. Test real authentication, MFA downgrade, sign-out, grant revocation, the daily limit and an eligible Family adult on isolated accounts. A database permission check alone cannot verify these behaviors.

**Read-only permission check**

The query checks named function signatures, execution privileges, definer mode and empty search paths. It reads no customer records and makes no reservation. Review any missing function or unexpected access before a hosted rehearsal.

```sql
begin read only;
with expected(signature, access_mode, definer) as (values
 ('public.billing_check_active_session(uuid,uuid)','service',false),
 ('billing_candidate.check_active_session(uuid,uuid)','service',true),
 ('public.billing_reserve_session_ask(uuid,uuid,boolean,boolean)','service',false),
 ('billing_candidate.reserve_session_ask(uuid,uuid,boolean,boolean)','service',true),
 ('public.billing_checkout_ask_limits()','service',false),
 ('billing_candidate.checkout_ask_limits()','service',true),
 ('public.resolve_complimentary_access(uuid,uuid,text)','service',true),
 ('public.billing_reserve_ask(uuid,boolean,boolean,boolean)','internal',false),
 ('billing_candidate.reserve_ask(uuid,boolean,boolean,boolean)','internal',true),
 ('public.get_my_membership_preview_status()','self',false),
 ('private.membership_preview_status()','self',true)
), actual as (
 select e.*,p.oid,p.prosecdef,p.proconfig,
  has_function_privilege('anon',p.oid,'execute') as anonymous,
  has_function_privilege('authenticated',p.oid,'execute') as signed_in,
  has_function_privilege('service_role',p.oid,'execute') as service
 from expected e left join pg_catalog.pg_proc p on p.oid=to_regprocedure(e.signature)
)
select signature,case
 when oid is null then 'missing'
 when anonymous or signed_in is distinct from (access_mode='self')
   or service is distinct from (access_mode='service') then 'check_grants'
 when prosecdef is distinct from definer or not coalesce(proconfig @> array['search_path=""'],false)
   then 'check_definition'
 else 'matched' end as result
from actual order by signature;
rollback;
```

| Environment | Evidence |
| --- | --- |
| Isolated candidate database | All 11 signatures matched. The check identified a deliberately restored legacy grant in a disposable database. |
| Staging V2 at 14:58 Central | Both session functions matched. Both legacy reservation functions still permit the service role. The new reservation pair, checkout-limit pair, preview pair and personal grant resolver are absent. The personal grants table and Ask endpoint are also absent. Billing remained disabled. |

[Candidate 0509f2e](https://github.com/rodriguezdiego326-max/the-way-app/commit/0509f2e8146057b062fde6e3145a0d0cbb7578c7) passed [994 automated checks](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50386911801). The local transport exercised the real Ask request handler with synthetic Auth responses, an isolated PostgreSQL database and the development answer provider. English and Spanish fallback and prior-verse responses completed. A conversation reference alone cannot certify a source. The strict server type check uses minimal runtime declarations. Live Deno, hosted Auth and actual provider behavior remain unverified.

### Staging V2 ledger alignment on December 18

**Installed and verified at 15:14 Central.** The earlier comparison below is the pre-update baseline. The [qualified update](https://github.com/rodriguezdiego326-max/the-way-app/commit/eed5cd6c2a4a7052a469e37ce6c407e8544efa6a) replaced six private routines and added four internal helpers on SOLAPATH Staging V2. It preserved the existing billing, grace and feature controls in their disabled state. It did not deploy the Ask service, change any public endpoint or modify the Apple Sandbox receiver.

| Check | Result |
| --- | --- |
| [Candidate tests](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50389392093) | 1,000 automated checks passed with no skips. The isolated rehearsal applied the update, restored the prior definitions and applied it again. |
| Migration history | Version `20261218211351` contains one 24,204-byte statement. Its SHA-256 matched the tested forward script. |
| [Installed ledger](release-host/ledger-readiness.sql) | 16 of 16 definitions and permission checks matched. No extra signatures. |
| [Hosted timing checks](release-host/ledger-timing.sql) | All 10 synthetic records returned the expected access state and refresh time. No rows were inserted. |
| Stored evidence | Counts and ordered row hashes were identical across all 28 billing tables and all 1,173 rows before and after the migration. The follow-up at 15:16 Central matched again. |
| Operations | No open checkout window, active worker lease, new alert or overdue unbound period. Six notification reviews and three refresh reviews were preserved. |
| Sandbox | The [receiver check](customer-sandbox/billing-retry/grace/verify.sql) confirmed restricted routines, private storage, 21 receipts, two recovery proofs and no signed grace record. |

The offline rehearsal included seven synthetic cases covering payment, active grace, refresh due, stale proof, elapsed deadline, retry and revocation. It verified that an old signed payment cannot reverse a newer revocation. The hosted checks used constructed records with grace disabled. A positive Apple grace result still requires a fresh signed period and the matching device observation.

**Reproduction and recovery**

At source `eed5cd6c2a4a7052a469e37ce6c407e8544efa6a`, the [offline generator](release-host/staging-ledger-assembly.mjs) emits a single SQL block to standard output. It never opens a database connection. Use the pinned source for review and retain the recorded checksums.

```sh
node tests/subscriptions/release-host/staging-ledger-assembly.mjs forward | sha256sum
node tests/subscriptions/release-host/staging-ledger-assembly.mjs rollback | sha256sum
```

| Direction | SHA-256 |
| --- | --- |
| Forward | `2a66a5082e249c3b700cb4f865d147a2ebe0b6222cb6b0cc97dd7d18ad68a24e` |
| Rollback | `9421217adfcc3464f8630fea2534a9f0ad19f1f02536deb8d715eb8d05355660` |

Both directions check the Staging catalog fingerprint, closed controls, worker activity and expected function set before making changes. An unexpected signature, grant, missing dependency or failed post-check aborts the transaction. If recovery becomes necessary, compare the current source and row evidence first. Restore only the six prior definitions and remove the four helpers through the guarded rollback. Its restricted drops fail if another object depends on a helper. Never replay the standalone baseline file. Recheck the original six differences, four absent helpers, unchanged billing rows, disabled controls and receiver isolation after rollback. No hosted rollback was performed.

### Billing ledger comparison on December 18

The following comparison preceded the [verified Staging update](#staging-v2-ledger-alignment-on-december-18). Run the [read-only ledger check](release-host/ledger-readiness.sql) separately from the Ask permission check. It inspects the database catalog. It does not call a billing function or read receipts. Require 16 distinct matched rows and no extra signatures for this candidate. The check pins function bodies and argument lists and inspects the definer setting, empty search path and access for the three application roles. A changed hash requires source review. A hash difference alone cannot establish changed behavior.

| Staging V2 result | Functions |
| --- | --- |
| 6 matched | `check_active_session`, `commit_grace_reconciliation`, `commit_grace_refresh_job`, `commit_refresh_job`, `release_enabled`, `resolve_shared_family` |
| 6 different bodies | `enqueue_refresh_jobs`, `plan_purchaser_refresh`, `purchaser_refresh_state`, `record_grace_observation`, `record_observation`, `resolve_purchaser` |
| 4 absent | `coverage_deadline`, `is_newer_than_revocation`, `refresh_due_at`, `snapshot_state` |

The read-only Staging check covers the production-style billing ledger installed on the test project. The owner-only Build 363 Sandbox receiver uses a separate path. Its evidence is tracked in the [device test procedure](customer-sandbox/billing-retry/grace/README.md#physical-check).

**Offline comparison of the two plan and refresh functions**

Six synthetic Family Monthly cases used the same observation and optional grace rows for each pair of functions. The legacy plan and refresh functions were copied from Staging into a disposable database. Only that database had grace enabled for this comparison. All six plan results agreed, but the legacy refresh function labeled every grace observation as a denial.

| Case | Both plans | Earlier refresh state | Candidate refresh state |
| --- | --- | --- | --- |
| Paid, observed 1 minute ago | Family | fresh | fresh |
| Active grace, observed 1 minute ago | Family | verified_denial | fresh |
| Active grace, observed 7 minutes ago | Family | verified_denial | refresh_due |
| Active grace, observed 16 minutes ago | Free | verified_denial | stale_snapshot |
| Grace deadline passed 1 minute ago | Free | verified_denial | expired |
| Billing retry without grace | Free | verified_denial | verified_denial |

Treat the legacy refresh result as insufficient evidence for a customer downgrade. The subsequent Staging update reconciled the [observation checks](entitlement-storage.sql), [grace logic](billing-grace-ledger.sql), [refresh planner](entitlement-refresh-planning.sql) and [queue](entitlement-refresh-queue.sql) as a set. Recheck the target environment and confirm behavior with isolated accounts before any wider release. Keep the original refund and revocation evidence. The comparison neither alters the database nor proves live Apple grace.

The [automated run](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50387583915) for [candidate 2922c38](https://github.com/rodriguezdiego326-max/the-way-app/commit/2922c38f3b8dfd9c2c7beccc1b23b3e9eaf350e2) passed 996 checks. Its tests cover the matching database and deliberately altered functions, missing helpers, permission changes and extra signatures. The six-case comparison above was a separate offline diagnostic.

### Pausing new Apple purchases · December 17 candidate

This candidate separates starting a purchase from verifying existing access. The customer deployment is unchanged. The native production build flag remains false. Existing release approval, project identity, session, ledger and entitlement checks still apply. Do not turn on any release gate for this exercise.

| State | Membership behavior |
| --- | --- |
| Any required release gate closed | Production purchases and Restore remain disabled. |
| Release prerequisites satisfied, `SOLAPATH_NEW_PURCHASES_ENABLED` missing or anything except literal `true` | Keep the verified plan and Restore available. Disable both purchase buttons for both intervals. |
| Switch enabled with missing approval, incomplete or stale limits, or no client support for the terms | Keep access and Restore available. Pause checkout. |
| All release prerequisites satisfied, purchases enabled and approved daily limits displayed | Recheck the server, identity and displayed terms before and after reading unfinished transactions. |

For an authorized checkout pause on a compatible deployment, set only the new-purchase switch to false on the subscription API. Leave the main billing gates, worker schedules, signed notification processing, feature enforcement, grace settings and content permissions unchanged. Recheck status across running instances. A switch change does not close an already presented Apple sheet, cancel auto-renewal, or prevent an outside purchase. A purchase can also pass its final check just before a pause propagates. Keep validating signed receipts and finish only after a matching durable acknowledgment. Preserve the ledger and queued work.

**Compatibility requirement.** The prior client treated checkoutEnabled=false as an unavailable membership service. Qualify a matching client and server together before relying on this control. A previous server that returns true unconditionally cannot enforce the pause. Confirm this behavior on a separately authorized nonproduction candidate before release.

1. Check an active subscription, a Free account and a Family recipient before the pause. Save aggregate evidence only.
2. Pause, then refresh and try both plan intervals. Confirm no new sheet opens. Check same-account Restore, plan visibility, Family access, sign-out and a different account. Check that expiry and revocation still take effect and that signed renewals remain current.
3. Compare account ownership, existing records, notification and refresh queues, and unresolved transactions. Investigate discrepancies before resuming. Resume only after confirming prerequisites and the intended environment. Never use this control to reopen a fully disabled release.

The December 17 offline run passed 142 tests in 18 files using the network guard and local PGlite. Focused TypeScript checks passed for the Membership screen and assembled server modules. [Host test](checkout-pause.test.mjs) uses stubbed provider calls. [Client tests](../../scripts/test-customer-apple-release.mjs) cover a stale screen, in-flight purchase, account change and recovery. [UI tests](../../scripts/test-membership-ui.mjs) cover both languages. [API tests](authenticated-subscription-api.test.mjs) compare ledger contents across a pause and resume. This evidence excludes a hosted switch change, device test and actual StoreKit transaction.

#### Isolated Staging rehearsal on December 17, 2026

**Passed in the hosted test function.** The matching client and assembled API from [2c63cd4](https://github.com/rodriguezdiego326-max/the-way-app/commit/2c63cd41466124e363dbe92952f6c461dca424ba) ran together on Staging V2. The [rehearsal builder](release-host/checkout-rehearsal.mjs) substitutes in-memory Auth, RPC, Apple verification and native adapters. It changes the purchase flag only inside that request. The deployed application, its environment variables and the existing Staging API were untouched.

| Check | Observed result |
| --- | --- |
| Hosted membership history | [Read-only query](release-host/checkout-continuity.sql) returned Family, Free, Family, Free, Family and Family across active, expired, pre-refund, refunded, repurchased and renewed states. All three other Staging accounts were excluded at every checkpoint. Only the six plan labels went into the rehearsal. |
| Hosted candidate | 26 checks passed. All four product attempts stopped before the simulated purchase call. The owner retained plan visibility, the simulated recipient could still list the seat and the unrelated account could not restore the purchase. Sign-out and an inactive session denied access. |
| Recovery | Two matching acknowledgments preceded two simulated finishes. An ambiguous storage response left the transaction unfinished until retry. Reopening the purchase switch could not override a closed database gate. |
| Continuity | At 06:53:53, 06:54:55 and 06:55:44 CST, all seven row sets matched by count and SHA-256. These included 6 claims, 32 events, 1 membership fixture, 3 observations, 14 inbox entries, 6 reviews and 3 refresh jobs. Release, binding, feature enforcement and grace stayed off. |
| Cleanup | The first request exceeded the 25-second client timeout. A retry returned HTTP 200 with the exact expected report. The temporary JWT-protected function was removed. All nine original function IDs, versions, verification settings, timestamps and bundle hashes matched the preflight inventory. |

The temporary module was restricted to Staging V2 with a 15-minute deadline and a random challenge. The deployed source matched SHA-256 `97918e8d7374a67c85595ab2be93d2440438f0711b9b8fe92cb44a534c0de152`. A fresh assembly uses a new challenge and deadline. For a local replay, run `node --import ./tests/subscriptions/offline-network-guard.mjs --test tests/subscriptions/checkout-rehearsal.test.mjs`. The full focused run passed 144 tests, plus both TypeScript checks.

**Still open.** Qualify the matched customer candidate against an isolated Sandbox service. Verify actual switch propagation, persisted access and Family authorization through the real account and ledger paths before the physical StoreKit test. This exercise did not validate Apple signatures, call Apple, test device delivery or switch a running application between states.

### Emergency shutdown

For an authorized emergency drill, disable SOLAPATH_PREMIUM_ENFORCEMENT_ENABLED, stop worker scheduling, clear SOLAPATH_BILLING_RELEASE_APPROVED and SOLAPATH_PRODUCTION_BILLING_ENABLED, then execute reviewed release-host/emergency-disable.sql as a trusted operator. Verify database switches OFF and observations unchanged. That script covers billing/feature/grace controls; it does not alter the separate Library rights switch. Do not bypass content rights as a billing rollback. Preserve records, avoid schema-drop rollback, and do not cancel/refund Apple subscriptions through this drill. Restore legitimate paid access through a verified recovery procedure before reactivation.

## 5. Obtain genuine Apple lifecycle evidence

Track DTS 24014448 / FB25797217 and the previously verified notification report FB25926088 using the [December 9 diagnostic status](APPLE-DIAGNOSTIC-STATUS-2026-12-09.md). That document records the last directly inspected receipts and earlier file-selection failures. The owner subsequently reported that a report was submitted and an email sent after further Apple correspondence; that newer report's identifier and attachment receipt have not been independently reconciled in this checkpoint. Verify the current receipts before considering any further upload or filing, and do not send a duplicate reply or report. The verified notification follow-up identifies the inherited occurrence value as form-preparation time; the actual failed request time remains unknown. Preserve the original standalone ZIP unchanged and use a dated external addendum for later compile/device observations. Keep the two failure diagnoses separate and mark missing historical request evidence explicitly.

Correspondence, unsigned compilation, and synthetic transactions do not prove StoreKit recovery. Once resolved, use a separately controlled sandbox candidate to verify signed notification receipt and real purchase, pending/cancel, trial eligibility, monthly/annual products, durable acknowledgement before finish, restart recovery, same-account restore/cross-account rejection, renewal, expiry, grace, refund, and revocation. Keep private receipts, credentials, and signed diagnostic material out of the repository. Both native checkout compile flags remain false; this escalation preparation makes no architecture or payment changes.

## 6. Prepare a release decision

Only after earlier gates have evidence, complete [APP-STORE-SUBMISSION-DRAFT.md](APP-STORE-SUBMISSION-DRAFT.md) with verified scope, current StoreKit disclosures/pricing, functioning-build screenshots, secure reviewer access, privacy/terms, territories, and support details. Record the release decision, monitoring, and recovery readiness separately from this development work. No production URL registration, public submission, or billing activation is implied by an internal pass. Android and encoder work remain paused.
