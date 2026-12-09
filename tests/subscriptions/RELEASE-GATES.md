# SOLAPATH subscription release gates — 2026-12-09

**Status: locked internal candidate. Public subscription release remains blocked.**

Work on codex/ios-subscription-release-integration prepares and validates the candidate. It does not activate production billing, premium enforcement, commercial content restrictions, a worker schedule, or an Apple production receiver URL. Both native checkout compile flags remain false. Preserve existing customer access while these gates remain open.

## Evidence and its scope

| Evidence | Verified scope | Limitation |
|---|---|---|
| Owner's latest locked installation: 10/10 physical-device checks PASS | Owner-reported behavior; see [device validation](LATEST-LOCKED-DEVICE-VALIDATION.md) | Exact signed build number and source commit are not independently confirmed. Results do not cover later changes. |
| Source 5098dc49fb198c676bf51958e4d148f6b2ef736a: [app/security run 48313418362](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/48313418362) and [entitlement run 48313418361](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/48313418361) succeeded | Baseline app checks, Scripture provider/status tests, source/emitted inventory, web build, and isolated security/policy checks | Not a signed native build, hosted staging, or real Apple evidence. |
| [Isolated database run 48310264308](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/48310264308) succeeded | Combined candidate SQL, synthetic recovery, and separate direct Library rights checks | Disposable local database; no live deployment or rights approval. |
| Current integration after that baseline | Scripture corrections and build/dependency safeguards prepared; [dependency audit](DEPENDENCY-AUDIT.md) records the selected lockfile | Final checks must identify the resulting commit and successful run URLs. Earlier passes do not validate later edits. |

**A new locked internal build is required after final integration validation**, because the reader, bundled Scripture, and build dependencies have changed. Do not reuse the owner's earlier 10/10 result for that new build or assign it an assumed build number.

## 1. Exact paid scope and resource authorization

The candidate server quota covers Ask and Today reflection generation through the-way-intelligence. Limits remain provisional: Free 5 attempts/day, Plus/Family and complimentary 50, Owner 200, per account and UTC day. Safety support bypasses the billing guard only; existing safety and rate controls still apply. Deep-study mode is denied to Free when enforcement is enabled; client-selected depth does not classify every advanced question.

Approve actual paid benefits, costs, caps, and downgrade behavior before activation. Today local walk recommendations, manual/saved reflections, REACH templates, basic prayer/evangelism resources, Bible reading, saved notes, export, deletion, and church permissions must not acquire a blanket billing restriction. REACH's direct Library retrieval is separate from server Ask. Do not advertise a standalone paid REACH or local recommendation capability without a distinct, tested protected operation and an approved plan promise.

Required hosted-session evidence includes free/plus/family/complimentary/owner behavior, revoked/deleted accounts, concurrent quota reservation, UTC rollover, outage handling, direct API bypass denial, and preservation of existing data.

## 2. Family sharing and independent eligibility

Candidate seat APIs bind to actual household membership, invitation acceptance, revocation, and membership incarnation. Restrictive policies for new child profiles and walks intersect with existing household permissions; they do not replace resource authorization or remove existing-record access.

The voluntary eligibility review UI/API is a technical workflow, not independent age assurance. Keep attestations empty until the evidence procedure, privacy treatment, and independent reviewer coverage are established. Do not infer eligibility from an OWNER/ADULT label or self-declaration. An App Owner applying for eligibility still needs a different authorized reviewer. No identity-document upload is introduced.

Verify hosted household/session lifecycles, unrelated household denial, leave/rejoin, expired eligibility, refund/expiry, MFA failure, self-approval denial, withdrawal, and preserved existing data before advertising the additional adult allocation.

## 3. Scripture and other content rights

The active Bible reader uses bundled **WEB and RV1909**, copied from src/data/bible into built assets and loaded by local providers. It does not depend on an external bible-fetch proxy for those translations. Unavailable translations must remain unavailable; no ESV, NASB, NBLA, KJV, or RVR60 rights or active reader support are established by this milestone.

The corrected RV1909 inventory contains 66 books, 1,189 chapters, and 31,084 verses. Source identities, comparison results, formatting/heading decisions, hashes, and edition qualifications belong in [Scripture provenance](SCRIPTURE-PROVENANCE.md). Complete and review that evidence before signoff; matching a repository inventory is not source-edition verification or a commercial license.

Server Ask's candidate commercial gate requires explicit source clearance and bypasses the old retrieval cache. Direct libraryEngine reads use a separate restrictive-policy candidate in release-host/direct-library-rights.sql; its default is OFF and its checks passed in an isolated transaction. That module remains separate from the main SQL assembly. Neither tests nor public-domain metadata approve actual sources. Keep commercial allowlists empty until clearance covers exact content, edition, territory, distribution/cache, attribution, AI use, and expiry where applicable.

User-provided text, sermon recordings, model output, other retrieval routes, and copied passages still require their own rights assessment. A Crossway invitation to apply and a submitted Lockman request are not completed grants. Check the existing request evidence and publishers' current [Crossway](https://www.crossway.org/permissions/) and [Lockman](https://www.lockman.org/permission-to-quote-copyright-trademark-information/) terms before deciding supported scope.

## 4. Hosted staging, privacy, recovery, and dependencies

Use [release integration](RELEASE-INTEGRATION.md) for the 14-module candidate order and separate Library policy. Candidate SQL remains outside tracked live migrations. Hosted staging must verify actual Auth/gateway behavior, session revocation, grants/RLS, service-only RPCs, production/sandbox isolation, bounded workers, retries, monitoring, backup restoration, and complete account deletion including retry/partial failure.

Approve purpose-specific retention, deletion/export behavior, and backup disposal for billing identifiers, deleted accounts, usage counters, eligibility review and queues before enabling collection or scheduling disposal. The [retention draft](BILLING-PRIVACY-RETENTION-DRAFT.md) remains a draft.

The selected lockfile reduces npm's audit from 26 findings to one development-only tar finding, with no production dependency findings. [Dependency evidence](DEPENDENCY-AUDIT.md) records the exact hashes and unresolved upstream constraint. This is not a zero-finding security signoff. Functional validation and the next signed native build remain required.

## 5. Apple evidence, signed build, and submission

Apple DTS **24014448** / Feedback **FB25797217** tracks reproduced StoreKit error 14 and unexpected cancellation. Linda's Dec 9 response at 21:13 UTC, the owner's sent reply at 21:21:33 UTC, and acknowledgment at 21:22:16 UTC are confirmed. The [Apple diagnostic status](APPLE-DIAGNOSTIC-STATUS-2026-12-09.md) preserves the original standalone sample and records the explicitly authorized, verified StoreKit supplement and separate App Store Server Notifications report **FB25926088**. Both issues remain Open. Diagnostic attachment uploads remain incomplete. The notification report's inherited occurrence value was corrected in a verified follow-up; the exact failed request time remains unknown. Sandbox requestTestNotification error 4040007 is a separate diagnosis; a shared cause is not established. Filing does not resolve either failure. No genuine purchase or matching signed notification receipt has been verified in this release record.

After final integration checks, use **SOLAPATH — Locked Subscription Release Candidate (Internal Only)** on the release branch. Require both native compile flags false, signed production/diagnostic plist markers not true, internal-only export, a unique build number, and validated Scripture in the actual packaged candidate. Capture signed source/build identity and repeat relevant device checks.

After Apple resolution, genuine sandbox lifecycle testing requires a separately controlled sandbox candidate: purchase, cancellation/pending, trial eligibility, both intervals, durable acknowledgement before finish, recovery, same-account restore and cross-account denial, renewal, grace, expiry, refund and revocation. Never activate production purchase to bypass diagnosis.

Complete the [App Store draft](APP-STORE-SUBMISSION-DRAFT.md) with verified benefits, StoreKit pricing/disclosures, localized screenshots, protected reviewer credentials, privacy/terms, and supported territories only after these gates pass. No public submission, production activation, or external distribution has been performed. Android and encoder development remain outside this milestone.
