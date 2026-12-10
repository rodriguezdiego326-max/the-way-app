# SOLAPATH subscription release gates — 2026-12-09

**Status: locked internal Build 281. The owner reports the focused offline-recovery retest passed. Public subscription release remains blocked.**

Work on codex/ios-subscription-release-integration prepares and validates the candidate. It does not activate production billing, premium enforcement, commercial content restrictions, a worker schedule, or an Apple production receiver URL. Both native checkout compile flags remain false. Preserve existing customer access while these gates remain open.

## Evidence and its scope

| Evidence | Verified scope | Limitation |
|---|---|---|
| Build 281 source 9f02905aa6150486e2f3b1a9fa34a1abca7763d6: [app/security run 48451338138](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/48451338138) and [entitlement run 48451338198](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/48451338198) succeeded | Exact-source app, offline-reader, Scripture, release-lock, build, and isolated security/policy checks | No hosted staging or genuine Apple transaction evidence. |
| [Codemagic run 6b1a05b93bf0ed57602021e7](https://codemagic.io/app/6a873baf8b77c8db0eea5054/build/6b1a05b93bf0ed57602021e7) succeeded for that source | Signed 0.3.1 (281), all 134 packaged Scripture assets, internal-only export, disabled checkout markers, push entitlement, successful upload; TestFlight internal availability confirmed | A locked signed build does not validate paid checkout or hosted release adapters. |
| Owner: “281 installed — 5A pass, 5B pass, 5C pass” | [Build 281 validation](BUILD-281-VALIDATION.md): offline cold start; both translations/navigation/text size and relaunch; explicit online return and the specified account-access/lock checks | Owner-reported focused retest. Do not relabel it as a new full 10/10 or transfer Build 280's checks 1–4 to 281. |
| Build 280: owner-reported checks 1–4 PASS, check 5 FAIL | [Historical validation](BUILD-280-VALIDATION.md); the offline profile gate failure led to the repair | Conditional older-mark/unresolved-notice branches remain unconfirmed. Build 280's source mapping remains unverified and its failure is preserved. |
| [Isolated database run 48310264308](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/48310264308) succeeded | Combined candidate SQL, synthetic recovery, and separate direct Library rights checks | Disposable local database; no live deployment or rights approval. |
| [Hosted staging packet](HOSTED-STAGING-QUALIFICATION.md) and [assembly evidence](evidence/STAGING-ASSEMBLY-VALIDATION-2026-12-09.md), source `8c0b1ce86f39f3e6b9df9f28ff7f1c3d65168fc4` | Host/SQL assembly and digest verification; exact-source CI typecheck for all three entrypoints; 24 initial and 13 blocked later scenarios | No SQL, deployed function, hosted scenario, or genuine purchase. Safe prerequisite bootstrap remains unresolved. |
| [Separate staging environment](evidence/STAGING-ENVIRONMENT-2026-12-09.json), ref `ovtkhdsvbkvqjbkujrqw` | `solapath-subscription-staging` created in SOLAPATH, `ca-central-1`, ACTIVE_HEALTHY; empty requested application-schema, function, and migration inventories | Environment creation is not hosted qualification. Project quote is $10/month plus possible usage; explicit application configuration and bootstrap remain pending. |

The source, signed-package, internal-availability, focused offline-recovery, [hosted-staging packet preparation](RELEASE-INTEGRATION.md#next-milestone-hosted-staging-qualification-preparation), and separate empty-project creation milestones now have evidence. Next is the safe prerequisite bootstrap with a contained dry-run, followed by protected staging configuration and the bounded first hosted stage. No hosted scenario has run. Production release controls remain disabled; this preparation does not require another app build.

The initial read-only [connected environment inventory](RELEASE-INTEGRATION.md#connected-environment-inventory--december-9-2026) found one SOLAPATH-associated project and no development branches. The subsequent creation flow established the separate target `ovtkhdsvbkvqjbkujrqw`; the original project `tmdozaxdvammarxsxjai` remains excluded from synthetic lifecycle/recovery execution.

## 1. Exact paid scope and resource authorization

The candidate server quota covers Ask and Today reflection generation through the-way-intelligence. Limits remain provisional: Free 5 attempts/day, Plus/Family and complimentary 50, Owner 200, per account and UTC day. Safety support bypasses the billing guard only; existing safety and rate controls still apply. Deep-study mode is denied to Free when enforcement is enabled; client-selected depth does not classify every advanced question.

The [November 28 launch specification](../../docs/subscription-launch.md) records owner-approved base pricing and plan scope. Remaining work is to reconcile those promises with implemented protected operations and resolve actual usage caps, costs, and downgrade behavior before activation. Today local walk recommendations, manual/saved reflections, REACH templates, basic prayer/evangelism resources, Bible reading, saved notes, export, deletion, and church permissions must not acquire a blanket billing restriction. REACH's direct Library retrieval is separate from server Ask. Do not advertise a standalone paid REACH or local recommendation capability without a distinct, tested protected operation and an approved plan promise.

Required hosted-session evidence includes free/plus/family/complimentary/owner behavior, revoked/deleted accounts, concurrent quota reservation, UTC rollover, outage handling, direct API bypass denial, and preservation of existing data.

## 2. Family sharing and independent eligibility

Candidate seat APIs bind to actual household membership, invitation acceptance, revocation, and membership incarnation. Restrictive policies for new child profiles and walks intersect with existing household permissions; they do not replace resource authorization or remove existing-record access.

The voluntary eligibility review UI/API is a technical workflow, not independent age assurance. Keep attestations empty until the evidence procedure, privacy treatment, and independent reviewer coverage are established. Do not infer eligibility from an OWNER/ADULT label or self-declaration. An App Owner applying for eligibility still needs a different authorized reviewer. No identity-document upload is introduced.

Verify hosted household/session lifecycles, unrelated household denial, leave/rejoin, expired eligibility, refund/expiry, MFA failure, self-approval denial, withdrawal, and preserved existing data before advertising the additional adult allocation.

## 3. Scripture and other content rights

The active Bible reader uses bundled **WEB and RV1909**, copied from src/data/bible into built assets and loaded by local providers. It does not depend on an external bible-fetch proxy for those translations. Unavailable translations must remain unavailable; no ESV, NASB, NBLA, KJV, or RVR60 rights or active reader support are established by this milestone.

The corrected RV1909 inventory contains 66 books, 1,189 chapters, and 31,084 verses. The independent WEB/RV1909 source-edition comparisons are complete, with source identities, formatting/heading decisions, hashes, and edition qualifications in [Scripture provenance](SCRIPTURE-PROVENANCE.md). Build 281's signed-package checks verified the reviewed assets. This closes that reader's source-comparison work; it does not approve commercial rights for other resources or routes.

Server Ask's candidate commercial gate requires explicit source clearance and bypasses the old retrieval cache. Direct libraryEngine reads use a separate restrictive-policy candidate in release-host/direct-library-rights.sql; its default is OFF and its checks passed in an isolated transaction. That module remains separate from the main SQL assembly. Neither tests nor public-domain metadata approve actual sources. Keep commercial allowlists empty until clearance covers exact content, edition, territory, distribution/cache, attribution, AI use, and expiry where applicable.

User-provided text, sermon recordings, model output, other retrieval routes, and copied passages still require their own rights assessment. A Crossway invitation to apply and a submitted Lockman request are not completed grants. Check the existing request evidence and publishers' current [Crossway](https://www.crossway.org/permissions/) and [Lockman](https://www.lockman.org/permission-to-quote-copyright-trademark-information/) terms before deciding supported scope.

## 4. Hosted staging, privacy, recovery, and dependencies

Use [release integration](RELEASE-INTEGRATION.md) for the 14-module candidate order and separate Library policy. Candidate SQL remains outside tracked live migrations. Hosted staging must verify actual Auth/gateway behavior, session revocation, grants/RLS, service-only RPCs, production/sandbox isolation, bounded workers, retries, monitoring, backup restoration, and complete account deletion including retry/partial failure.

The [prepared package](evidence/SOLAPATH_Staging_Qualification_Package_2026-12-09.zip) and [scenario packet](HOSTED-STAGING-QUALIFICATION.md) distinguish the unchanged host's useful all-controls-OFF checks from blocked positive claims/Family/quota and genuine Apple lifecycle tests. The fresh target is now created at the quoted $10/month plus possible usage. Full migration replay contains live-target outbound schedules/triggers, including in the existing local CI workflow. Do not rerun that workflow or apply the full history to staging before a reviewed prerequisite allowlist or effective egress isolation addresses that risk. Historical local passes do not establish isolation from outbound integrations. Hosted SQL additionally requires a safe bootstrap and disposable dry-run; project creation alone authorizes no migration replay.

Approve purpose-specific retention, deletion/export behavior, and backup disposal for billing identifiers, deleted accounts, usage counters, eligibility review and queues before enabling collection or scheduling disposal. The [retention draft](BILLING-PRIVACY-RETENTION-DRAFT.md) remains a draft.

The selected lockfile reduces npm's audit from 26 findings to one development-only tar finding, with no production dependency findings. [Dependency evidence](DEPENDENCY-AUDIT.md) records the exact hashes and unresolved upstream constraint. Functional checks and the signed native package are verified for Build 281; the development-only finding remains documented and is not a zero-finding security signoff.

## 5. Apple evidence, signed build, and submission

Apple DTS **24014448** / Feedback **FB25797217** tracks reproduced StoreKit error 14 and unexpected cancellation. The [last directly inspected Apple receipts](APPLE-DIAGNOSTIC-STATUS-2026-12-09.md) confirm the StoreKit supplement, separate App Store Server Notifications report **FB25926088**, and a correction to the notification report's inherited occurrence value; both reports were Open at that inspection. A newer owner report says a report was submitted and email sent. Additional receipt identifiers and the current attachment inventory have not been independently reconciled, so the earlier upload inventory must not be treated as current or used to request duplicate filing. The exact failed request time remains unknown. Sandbox requestTestNotification error 4040007 remains a separate diagnosis; a shared cause is not established. No genuine purchase or matching signed notification receipt has been verified in this release record.

Build 281 completed **SOLAPATH — Locked Subscription Release Candidate (Internal Only)** with the verified source/build identity and package safeguards above. The owner-reported 5A/5B/5C passes close the targeted offline-recovery retest. Both native compile flags and signed checkout markers remain disabled. Hosted qualification and genuine Apple lifecycle evidence remain separate release gates.

After Apple resolution, genuine sandbox lifecycle testing requires a separately controlled sandbox candidate: purchase, cancellation/pending, trial eligibility, both intervals, durable acknowledgement before finish, recovery, same-account restore and cross-account denial, renewal, grace, expiry, refund and revocation. Never activate production purchase to bypass diagnosis.

Complete the [App Store draft](APP-STORE-SUBMISSION-DRAFT.md) with verified benefits, StoreKit pricing/disclosures, localized screenshots, protected reviewer credentials, privacy/terms, and supported territories only after these gates pass. Build 281 is internal TestFlight distribution; no public App Store submission or production payment activation is established by this milestone. Android and encoder development remain outside this milestone.
