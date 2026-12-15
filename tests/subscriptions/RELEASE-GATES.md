# SOLAPATH subscription release gates — 2026-12-10

**Current work queue — December 15:** [Required subscription launch checks and post-launch backlog](SUBSCRIPTION-LAUNCH-CHECKLIST.md). The owner requested minimum launch requirements, reuse of qualified evidence and deferral of optional testing. The historical statuses below retain their original scope. No production or billing activation is authorized by the checklist.

**Current December 12 — four-area checkpoint:** [Reconciled status and next gates](RELEASE-FOUR-AREAS-2026-12-12.md) preserves Build 305's bounded v4 qualification and adds an offline billing-export candidate (12 categories / 46 fields). All 504 tests in the new offline manifest pass, the dependency audit has zero vulnerabilities, and Staging V2 leaked-password protection is enabled under the current plan. Apple TEST notification delivery is independently verified fixed; FB25926088 is investigation complete. FB25926960 remains Open and genuine purchase/restore is not qualified. A-03 expiration attribution, full A-17/retention, hosted restore and final release decisions remain BLOCKED. No signed build, billing activation or public submission occurred.

## Historical snapshots below

**Current December 12 — push export v4 staging qualification:** [Run #19 and independent server verification](A17-PUSH-STAGING-QUALIFICATION.md) pass at `0b1ed4e`: 26/26 genuine client checks across all 50 categories and 442 fields, including 1,005 registrations and deliveries for account A, account isolation, denied raw reads and revoked bearers. All 422 local tests and 126 workflow offline checks pass. The guarded staging installation preserved every existing application row; post-run verification found zero sessions/refresh tokens, exact fixture data, and disabled delivery/release controls. Build 296 remains v3. Native v4 integration, physical-device cache verification, retention and broader scope remain open; full A-17 and release readiness remain BLOCKED.

**December 12 — installed-v3 export coverage and retention:** The [coverage review](A17-COVERAGE-AND-RETENTION.md) accounts for 48 exported categories, 429 allowed top-level fields and one non-exported membership prerequisite. Fresh V2 catalog checks pass for those prerequisites, including restricted column grants. The source ledger still has 105 unexported relations requiring scope review, six non-relational stores and 15 open retention decisions. The correction passes 230 relevant tests; strict completeness deliberately fails while these requirements remain open. Prior Run 18, Build 296 functional device checks and 14 native simulator cache checks retain their limited scopes. Physical-iPhone cache inspection and full A-17 remain unverified; no production readiness is claimed.

## Earlier snapshots

**December 12 — current V2 extension and disabled operations:** [Verified work](evidence/RELEASE-PROGRESS-2026-12-12.md) installs the v3 schema plus 80 synthetic rows while preserving the original 1,072. Its 71-relation catalog, whole-row fingerprints and exact migration bytes pass independent verification. A-08/A-23/A-24 now have fresh, scoped V2 disabled-operation evidence. The expanded 288-check runner is prepared; **no new Actions run or signed build was started**. Offline validation: 1,165 Node and 17 Python tests pass. A-14 retains PASS for its defined scope. A-03, full A-17, StoreKit and production membership release remain BLOCKED. Installed Staging 285 targets the deleted original project and cannot qualify V2; original SOLAPATH 281 also predates the v3 candidate.


**Earlier December 12 snapshot — version 3 offline candidate (installation status superseded above):** The [personal-record and
export-device preparation](STAGING-EXPORT-PERSONAL-V3.md) adds 28 explicitly
projected categories (48 total), parent-ownership checks, a guarded schema package
and a separate memory-only export device entry. It has not been installed in
Staging V2, run with genuine sessions or signed for iPhone. Run 17 remains the
original version 1 result; all later expectations and approvals are separate.
Full A-17 and production membership release remain BLOCKED.

**A-17 shared-household/cache candidate — December 12, 2026:**
The [offline correction](evidence/A17-SHARED-CACHE-OFFLINE-2026-12-12.md) adds
version 2 collection of the four existing shared Family categories through the
requester's current OWNER/ADULT membership, with a final membership recheck.
The app now disposes of its temporary native export files and retries abandoned
files on launch/foreground; cleanup failure blocks another delivery and has
English/Spanish recovery text. This is local implementation and regression
evidence only, not a new hosted/device PASS. Run 17 remains the version 1 result.
The complete-account projection, protected-service retention decisions and
signed V2 iPhone qualification remain open. The existing recovery-build request
policy does not allow export reads and must not be used to claim device readiness.
No workflow, signed build, deployment, credential use or hosted cleanup occurred.

**A-17 bounded hosted client result — December 12, 2026:**
[Run 17](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/48948331547),
attempt 1 at `fb75fa9d950e9912d1c5eaff5f8e99be865f8978`, passed **122/122 genuine
client checks** and 205 workflow offline regressions. The
[independently verified evidence](evidence/A17-RUN17-QUALIFICATION-2026-12-12.md)
matches the original artifact digest and source, confirms all three users signed
in during execution, and finds zero remaining sessions or refresh-token rows.
All 1,072 synthetic application records and their security definitions are
unchanged; four release controls remain off. This supersedes the 0/122 preparation
snapshot below. Full A-17 remains BLOCKED by complete-account/shared-adult scope,
retention/cache and current V2 device evidence. A-03, full Stage A, Apple StoreKit
and production release remain BLOCKED; A-14 retains its scoped PASS. The single
run approval is consumed. Accounts, fixture rows and four A-17 secrets remain;
none was deleted and no repeat run is authorized.

**A-17 secure CI handoff — December 12, 2026:** the separately approved,
exact-commit manual runner is prepared and validated offline: **952/952 Node
tests and 11/11 Python tests passed**, typecheck and language contract passed,
and lint reported zero errors with seven existing warnings. The
[development record](evidence/A17-CI-HANDOFF-2026-12-12.md) and
[password handoff](STAGING-EXPORT-CI-SETUP.md) describe three individual password
secrets, a pinned private fixture binding, fresh independent preflight, bounded
ordinary-client requests and sanitized evidence. No workflow or genuine A-17
client request ran in that preparation milestone. Its **0/122 live checks** snapshot
is superseded by Run 17 above;
A-03, full Stage A, Apple StoreKit and production release remain BLOCKED.
A-14 retains its scoped PASS. The existing fixtures are preserved.

**A-17 fixture installation — December 11, 2026:** three confirmed, never-signed-in
disposable provider users are bound to 1,072 synthetic application records across
24 tables in Staging V2. The atomic seed and separate read-only verifier both
passed at source `751bc2af256af25f19b08e12f4ff637c218d258c`; post-inventory has zero
sessions, refresh-token rows, MFA factors, App Owners and adult eligibility rows.
All four release controls remain off. [Installation evidence](evidence/A17-FIXTURE-INSTALLATION-2026-12-11.md)
supersedes the earlier empty-inventory observations. No genuine client checks,
workflow, signed build or production operation ran. A-17, full Stage A and
production readiness remain BLOCKED; A-03 and A-14 status are unchanged.

**A-17 hosted fixture preparation — December 11, 2026:** the
[three-account fixture and ordinary-client runner](STAGING-EXPORT-HOSTED.md) are
implemented and tested offline, including 122 planned client cases and explicit
expectations for all 233 listed export fields. No users, hosted records, live
qualification, workflow or signed build were created. Genuine export/device
qualification and full-account privacy scope remain BLOCKED. See the
[offline evidence](evidence/A17-HOSTED-PREPARATION-2026-12-11.json).

**A-17 hosted schema milestone — December 11, 2026:** the
[reviewed 19-table package and nine supporting indexes](evidence/A17-SCHEMA-DEPLOYMENT-2026-12-11.md)
are installed in Staging V2. Independent metadata checks verify all 43 application
relations, empty new tables/account inventory, restricted grants/RLS, preserved
authority functions and four disabled release controls. The earlier sixteen-table
gap is closed. Genuine A/B/C exports, a signed V2 iPhone build, shared-adult and
complete-account scope remain unqualified. Full A-17 and production release stay
BLOCKED; A-03 and the scoped A-14 result below are unchanged. No Actions workflow
or production operation was started for this milestone.

The [original schema validation](evidence/A17-SCHEMA-VALIDATION-2026-12-11.json)
and [source/privacy inventory](evidence/A17-PRIVACY-INVENTORY-2026-12-11.json)
remain historical snapshots. Their offline-only deployment status and missing-
table counts are superseded by the installation record; their broader scope
and retention gaps remain open. The [staging/iPhone runbook](STAGING-EXPORT-RUNBOOK.md)
describes the next fixture and genuine-session requirements.

**Current Staging V2 update — December 11, 2026:**
[A-14 is qualified PASS](evidence/A14-CLOSURE-2026-12-11.md) for the defined
privileged-role/MFA scenario: Run 16's 30 original cases, independent inventory
and final disposable-resource cleanup are verified. At that A-14 cleanup
observation, both A-14 users and all 21 checked resource counts were zero and the
A-14 secret was absent. The new A-17 fixture inventory is recorded above. A-03 still awaits
Supabase's expiration-specific Edge diagnostic under SU-592932. Full current-V2 Stage A and
production release remain blocked. The older staging project and 7/37 total
below are historical and do not qualify the rebuilt environment.

The [December 11 offline security milestone](evidence/OFFLINE-SECURITY-2026-12-11.md)
closed an ambiguous-JSON receipt-verifier gap and passed 627 Node tests plus
11 Python configuration tests. Application and isolated-policy typechecks passed;
repository lint has zero errors and seven existing warnings. This local evidence
does not change the hosted A-03, full Stage A or Apple release gates above.

The subsequent [A-17 export correction](evidence/A17-EXPORT-OFFLINE-2026-12-11.md)
rejects incomplete reads, fixes ownership filters and protects cancelled/account-switched
exports. Its 66 new regressions are included in 693 passing Node tests; 11 Python
configuration tests, typecheck and the local web build also passed. This candidate
has not been deployed or installed, and full hosted A-17 remains unqualified.

**Status: locked internal Build 281; focused device recovery, bounded staging database qualification, the restored contained Build 220 security suite, and staging API version 2's six anonymous checks have passed. [Run 48501068830](evidence/STAGING-AUTH-RUN-48501068830/receipt.json) passed all 33 ordinary authentication checks, including MFA and current-session sign-out. Seven of the 37 hosted scenarios have passed, including the four [authenticated deletion checks](evidence/HOSTED-DELETION-2026-12-10.md). Public subscriptions remain locked.**

Work on codex/ios-subscription-release-integration prepares and validates the candidate. It does not activate production billing, premium enforcement, commercial content restrictions, a worker schedule, or an Apple production receiver URL. Both native checkout compile flags remain false. Preserve existing customer access while these gates remain open.

## December 11 evidence reconciliation — session/ban and Apple filing

[Run #168](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/48750230619) passed the bounded hosted A/B pairing and temporary-ban regression on staging project `ovtkhdsvbkvqjbkujrqw`. Independent correct/crossed session pairs returned `true,true,false,false` with two genuine Auth sessions; all four ban/unbanned-peer checks passed. [The reconciled staging receipt](evidence/STAGING-SESSION-BOUNDARIES-2026-12-11.md) records exact run/source, sanitized artifacts, fixed deadline, independent pairing, runner cleanup and database cleanup. A fresh database read at `2026-12-11T09:15:25.080163Z` found zero synthetic Auth users, identities, sessions, refresh tokens, MFA, admin, household, and storage fixtures; all three billing candidate controls and the billing release gate remained false. The user confirms removing the temporary GitHub secret, but the connected GitHub API cannot independently inspect secrets.

**Case-level A-03 progress is not a full scenario PASS.** The runner explicitly reports `fullA03Qualified=false`; the overall count remains **7 of 37** verified complete matrix rows, with 30 rows still open. Genuine expired-token/gateway behavior and real App Owner privileges require additional checks. This does not authorize positive Stage B or Apple Stage C tests or production activation.

**Apple update:** A December 10 Apple DTS reply acknowledged separate StoreKit report **FB25926960**, filed following the request to separate StoreKit errors from the notifications issue. The earlier StoreKit **FB25797217** and notifications **FB25926088** remain distinct existing reports. See [the dated filing addendum](APPLE-DIAGNOSTIC-STATUS-2026-12-09.md#december-11-filing-status-addendum-supersedes-the-two-report-inventory). Apple's acknowledgement does not establish error resolution or new signed purchase/notification receipts. The newer Feedback Assistant attachment inventory has not been independently inspected.

### December 11 A-03/A-14 guard-only follow-up

The latest [staging read-only guard test](staging-a03-a14-readonly-guards.sql) passed four bounded checks against deployed database functions: nonexistent session denied, synthetic AAL1/AAL2 metadata unable to grant App Owner privileges or bypass active-session protection, and source-verified self-approval/independent-check safeguards. The [evidence and outstanding genuine-Auth prerequisites](evidence/A03-A14-BOUNDARY-2026-12-11.md) distinguish simulated database claims from real Supabase-issued expired JWTs and MFA-authenticated App Owner/reviewer calls. **Full A-03 and A-14 remain NOT QUALIFIED; the hosted total remains 7/37.** No Auth user, privileged role, eligibility, billing activation or production change was created.

### December 11 genuine JWT expiry test path — prepared, not executed

The [staging expiry handoff](STAGING-EXPIRY-SETUP.md), [manual-only expiry workflow](../../.github/workflows/staging-expired-token.yml), and [fixed-endpoint credential guard source](../../scripts/run-staging-expired-token-ci.mjs) are prepared. The [first offline validation run](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/48756153254) passed all **six mocked guard tests**; the real Auth job was skipped. These tests cannot prove genuine token expiry and add no hosted matrix PASS. The live workflow requires a fresh confirmed synthetic staging user and a temporary GitHub Actions secret, entered through supported UI; neither currently exists. No AuthAdmin bypass, forged JWT, public privileged endpoint, or production TTL change was made. **Full A-03 and A-14 remain unqualified and the count remains 7/37.**

## Evidence and its scope

| Evidence | Verified scope | Limitation |
|---|---|---|
| Build 281 source 9f02905aa6150486e2f3b1a9fa34a1abca7763d6: [app/security run 48451338138](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/48451338138) and [entitlement run 48451338198](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/48451338198) succeeded | Exact-source app, offline-reader, Scripture, release-lock, build, and isolated security/policy checks | No hosted staging or genuine Apple transaction evidence. |
| [Codemagic run 6b1a05b93bf0ed57602021e7](https://codemagic.io/app/6a873baf8b77c8db0eea5054/build/6b1a05b93bf0ed57602021e7) succeeded for that source | Signed 0.3.1 (281), all 134 packaged Scripture assets, internal-only export, disabled checkout markers, push entitlement, successful upload; TestFlight internal availability confirmed | A locked signed build does not validate paid checkout or hosted release adapters. |
| Owner: “281 installed — 5A pass, 5B pass, 5C pass” | [Build 281 validation](BUILD-281-VALIDATION.md): offline cold start; both translations/navigation/text size and relaunch; explicit online return and the specified account-access/lock checks | Owner-reported focused retest. Do not relabel it as a new full 10/10 or transfer Build 280's checks 1–4 to 281. |
| Build 280: owner-reported checks 1–4 PASS, check 5 FAIL | [Historical validation](BUILD-280-VALIDATION.md); the offline profile gate failure led to the repair | Conditional older-mark/unresolved-notice branches remain unconfirmed. Build 280's source mapping remains unverified and its failure is preserved. |
| [Historical isolated database run 48310264308](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/48310264308) succeeded | Historical combined candidate SQL, synthetic recovery, and separate direct Library rights checks | Its full-history workflow does not establish outbound containment. It is not current staging or rights approval. |
| [Historical assembly preparation](evidence/STAGING-ASSEMBLY-VALIDATION-2026-12-09.md), source `8c0b1ce86f39f3e6b9df9f28ff7f1c3d65168fc4` | Host/SQL assembly and digest verification; exact-source CI typecheck for all three entrypoints | Offline preparation, not the later executed database artifact. |
| [Contained native run 48477523396](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/48477523396), source `e1ff87b8bf0c098def50e047714aec10c2a4b87e`, succeeded | Real minimal prerequisites plus candidate14; internal-network assertions, fixed local DB relay, transactional checks, synthetic ledger restore, RLS, and cleanup; artifact `16369047922` | Local SQL-only qualification with native Auth schema. No real Auth session, local HTTP Auth, or hosted provider backup qualification. |
| [Hosted database qualification](evidence/STAGING-BOOTSTRAP-QUALIFICATION-2026-12-09.md), target `ovtkhdsvbkvqjbkujrqw` | Migration `20261210052628` / `subscription_staging_qualification`; exact 122,933-byte body matched in migration history; 23 RLS-protected application tables; structural and rolled-back household/RLS checks PASS; three DB controls OFF | A bounded database prerequisite and permission result. No Edge Functions, service keys, real Auth/MFA, full deletion, direct Library, or Apple lifecycle qualification. |
| [Anonymous hosted REST evidence](evidence/STAGING-ANONYMOUS-HTTP-2026-12-09.json) | 14/14 denials PASS: 13 HTTP 401 / SQLSTATE 42501 responses; private schema HTTP 406 / PGRST106 | Anonymous read-only denial coverage only; no signed-in user, handler, or full Stage A scenario PASS. |
| [Contained Build 220 run 48485380309](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/48485380309), source `c8beb195c38464b12b4196a6eb024705959b9fff` | Security and app-validation jobs PASS; original patch/checks preserved; unpatched negative control, real owner/sermon RPC SQL fixtures, rollback, and isolated-resource cleanup PASS. [Receipt](evidence/BUILD220-CONTAINED-CI-2026-12-10.json). | Native SQL qualification with 17 real prerequisite tables. No real Auth/MFA, full church CRUD, direct-table sermon deletion, or hosted paid lifecycle qualification. |
| [Locked staging API version 1](evidence/STAGING-API-V1-DEPLOYMENT-2026-12-10.json) | Frozen dependency/type checks PASS; 12 returned deployed source files match their upload inputs; gateway JWT verification remains enabled. | Initial anonymous HTTP probe passed only 2/6. Hosted runtime rejects environment mutation before the handler starts; [failure preserved](evidence/STAGING-API-STARTUP-FAILURE-2026-12-10.json). Version 1 is not qualified. |
| [Locked staging API version 2](evidence/STAGING-API-V2-QUALIFICATION-2026-12-10.json), source `da7e93f8084199e36d91d8825720e94b2e89c579` | Exact-source [policy/package CI 48488246732](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/48488246732) and [Build 220 CI 48488246424](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/48488246424) PASS. All 12 returned files match deterministic assembly; gateway `verify_jwt=true`; six anonymous API checks PASS at `2026-12-10T06:41:47.171Z`. | Read-only revalidation of the [existing version 2 deployment](evidence/STAGING-API-V2-DEPLOYMENT-2026-12-10.json); no redeployment. The provider did not return two input-only files. No genuine Auth/session/MFA or complete Stage A row PASS. The preserved Family revoke exception means the API is not globally read-only. |
| [Fresh protected Auth preflight](evidence/STAGING-AUTH-PREFLIGHT-2026-12-10.json), completed `2026-12-10T06:44:02.662Z` | Seven security-email toggles OFF; no Auth Hooks; TOTP enabled; SMS disabled. Database Auth user/session/factor counts zero. | Historical preparation observation before user credential entry; superseded for user/secret presence by the manual attempt below. The settings observation remains separately timestamped. |
| [Manual Auth attempt 48494210958](evidence/STAGING-AUTH-RUN-48494210958/receipt.json), source `04b54a092a996cf46b4ab5d4940a3c726f1a1c87` | User-created confirmed ordinary fixture and encrypted secret presence verified. App/security jobs PASS. Auth job blocked before any Auth child; temporary private files removed. Fresh read: one Auth user, zero sessions/factors, zero app admins, three DB controls OFF. | All 33 planned Auth assertions were NOT RUN in that attempt; original report suppresses the exact configuration failure. The original fixture and secret remained pending qualification and cleanup at this point. |
| [Protected-input diagnostic 48495028395](evidence/STAGING-AUTH-RUN-48495028395/receipt.json), source `5b07e47fe23a0a4fa7afeeaef67501fc5b7a4cde` | Fixed code `strong_synthetic_password_required`; no Auth child started and private files were removed. The configured password must be a string of 20–256 characters. Fresh read: one user, zero sessions/factors/profiles/admins/households/memberships and three controls OFF. | The secret value was not read. This guard does not establish the password's exact length, a match or mismatch with the account, or a hosted Auth failure. Protected correction was required at this point; 0 of 33 planned assertions executed. |
| [First baseline](evidence/STAGING-AUTH-RUN-48497165971/receipt.json) | 22/23. Malformed bearer returned 401; the harness did not recognize this platform format. | A separate dummy-token probe reproduced the specific denial. Original failure preserved. |
| [One-time pre-MFA cleanup](evidence/STAGING-AUTH-RUN-48498969727/receipt.json) | Native global sign-out returned 204; independent inspection found zero sessions and factors. | No qualification assertions. Untrusted metadata remained. |
| [Ordinary rerun](evidence/STAGING-AUTH-RUN-48499168009/receipt.json) | Baseline 23/23 PASS including the malformed-token denial. App and isolated security jobs PASS. MFA enrollment returned 200 but no challenge or verification was observed. | One AAL1 session and one unverified factor remained. MFA failed to produce a report, sign-out did not run. The retry required a fresh account. |
| [Dashboard cleanup](evidence/STAGING-AUTH-CLEANUP-48499168009.json) | Both disposable users were deleted. The 07:58 UTC check found zero users, sessions and MFA factors. | The encrypted repository secret was retained for that retry. |
| [Run 48501068830](evidence/STAGING-AUTH-RUN-48501068830/receipt.json) | 23 baseline, 6 MFA and 4 sign-out checks passed. App validation and isolated security passed. | Ordinary user only. No active sessions or unrevoked refresh tokens remained. The test user, verified factor and encrypted test secret remained at inspection. |
| [Staging cleanup](evidence/STAGING-AUTH-CLEANUP-48501068830.json) | The 14:59 UTC check confirmed zero users, identities, MFA factors, challenges, sessions and unrevoked refresh tokens. | GitHub Actions no longer listed the staging secret. The other four repository secret names matched the original list. |
| December 10 [authenticated deletion evidence](evidence/HOSTED-DELETION-2026-12-10.md) | A-18 through A-21 passed with actual staging Auth, interrupted data and Auth steps, Family transfer and session rejection. The operator launcher and temporary holds were retired. | English iPhone recovery passed separately on Build 285. Spanish device checks, native links, media and shared-reference review, retention decision and hosted backup remain open. |
| December 10 [deletion and recovery evidence](evidence/DELETION-AND-RECOVERY-2026-12-10.md) | A-08, A-23 and A-24 passed on empty staging. Local checks covered an encrypted ledger restore and deletion recovery in English and Spanish. | Broader deletion coverage and provider restore remain open. The separate [Build 285 device run](evidence/STAGING-IOS-2026-12-10.md) passed English Tests 1–4. Spanish device recovery remains open. |

Build 281's source, signed package, internal availability, and owner-reported focused offline recovery remain complete within their stated scope. The [database qualification package](evidence/SOLAPATH_Staging_Database_Qualification_2026-12-09.zip) closes its bounded database/anonymous REST portions. The [original API/security milestone report](evidence/STAGING-API-AND-LEGACY-QUALIFICATION-2026-12-10.md) records the contained legacy suite, runtime repair, and initial six anonymous checks; the current receipt adds independent source/package revalidation and a later probe. Version 2 closes the observed staging API startup failure and its anonymous boundary passes. A-08, A-23 and A-24 passed within the disabled staging scope. The [authenticated deletion evidence](evidence/HOSTED-DELETION-2026-12-10.md) adds A-18 through A-21, bringing the total to seven of 37. Thirty scenarios remain open. The [ordinary Auth procedure](STAGING-AUTH-RUNBOOK.md) passed. Further session cases include ban and cross-account pairing. The deletion retry is outside signed Build 281 and passed English Tests 1–4 in staging Build 285. Keep both checkout flags off for the remaining Spanish device checks.

The initial read-only [connected environment inventory](RELEASE-INTEGRATION.md#connected-environment-inventory--december-9-2026) found one SOLAPATH-associated project and no development branches. The subsequent creation and bounded migration established the separate staging target `ovtkhdsvbkvqjbkujrqw`; the original project `tmdozaxdvammarxsxjai` remains excluded from synthetic lifecycle/recovery execution.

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

The [scenario packet](HOSTED-STAGING-QUALIFICATION.md) distinguishes the completed database and anonymous API subsets from the full all-controls-OFF hosted stage and blocked positive claims/Family/quota/Apple rows. The separate target remains at the quoted $10/month plus possible usage. The earlier `2026-12-10T06:45:04.937187Z` database read found zero Auth users/sessions/factors, profiles, app admins, and households; all 23 application tables have RLS, and billing, feature enforcement, and grace are false. The wider zero ledger/seat/usage/review fixture counts and absence of user triggers or application live-endpoint/HTTP/cron wiring remain observations from the [original bootstrap verification](evidence/STAGING-BOOTSTRAP-QUALIFICATION-2026-12-09.md), which the fresh read did not repeat. One staging-only API function is at version 2 with JWT verification enabled; its source comparison and six anonymous checks pass, while the historical version 1 startup failure remains documented. Notification and worker functions remain undeployed. The [Auth runbook](STAGING-AUTH-RUNBOOK.md) separates the initial configuration blocks from the first genuine baseline and its recovery requirements.

The source-locked prerequisite selection excludes the full history's outbound schedules/triggers. [Legacy run 48477523412](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/48477523412) nevertheless started that historical replay unintentionally on push and completed before it could be cancelled; automatic approval review blocked the attempted whole-run cancellation. It is **not containment evidence**, and its actual outbound attempts/delivery remain unverified. Historical hold `366fd26f7832f5ccf0d8a0321553d8ea07f2e013` stopped SQL execution; [run 48478089168](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/48478089168) verified that deliberate HELD failure and app-validation PASS. The new contained implementation at `c8beb195c38464b12b4196a6eb024705959b9fff` supersedes the hold and passed [run 48485380309](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/48485380309). It does not retroactively qualify the earlier replay. Full-history replay remains prohibited.

The hosted advisor scan reported no critical finding. Its 9 SECURITY DEFINER warnings were [reviewed as intentional privileged RPC boundaries](evidence/STAGING-PRIVILEGED-RPC-REVIEW-2026-12-09.md); no concrete authorization blocker was found for this bounded database scope, while the full real-session lifecycle remains unqualified. The findings remain recorded, alongside 5 RLS performance warnings and informational findings for 15 unindexed foreign keys, 17 RLS tables without policies, 2 unused indexes, and 1 Auth connection-count setting. This is not a zero-finding or full-application security signoff.

Approve purpose-specific retention, deletion/export behavior, and backup disposal for billing identifiers, deleted accounts, usage counters, eligibility review and queues before enabling collection or scheduling disposal. The [retention draft](BILLING-PRIVACY-RETENTION-DRAFT.md) remains a draft.

The selected lockfile reduces npm's audit from 26 findings to one development-only tar finding, with no production dependency findings. [Dependency evidence](DEPENDENCY-AUDIT.md) records the exact hashes and unresolved upstream constraint. Functional checks and the signed native package are verified for Build 281; the development-only finding remains documented and is not a zero-finding security signoff.

## 5. Apple evidence, signed build, and submission

Apple DTS **24014448** / Feedback **FB25797217** tracks reproduced StoreKit error 14 and unexpected cancellation. The [last directly inspected Apple receipts](APPLE-DIAGNOSTIC-STATUS-2026-12-09.md) confirm the StoreKit supplement, separate App Store Server Notifications report **FB25926088**, and a correction to the notification report's inherited occurrence value; both reports were Open at that inspection. A newer owner report says a report was submitted and email sent. Additional receipt identifiers and the current attachment inventory have not been independently reconciled, so the earlier upload inventory must not be treated as current or used to request duplicate filing. The exact failed request time remains unknown. Sandbox requestTestNotification error 4040007 remains a separate diagnosis; a shared cause is not established. No genuine purchase or matching signed notification receipt has been verified in this release record.

Build 281 completed **SOLAPATH — Locked Subscription Release Candidate (Internal Only)** with the verified source/build identity and package safeguards above. The owner-reported 5A/5B/5C passes close the targeted offline-recovery retest. Both native compile flags and signed checkout markers remain disabled. Hosted qualification and genuine Apple lifecycle evidence remain separate release gates.

The [staging iPhone report](evidence/STAGING-IOS-2026-12-10.md) records the local Build 283 export and **SOLAPATH Staging 0.3.1 (284)** in internal TestFlight. Apple completed processing, marked the build internal and showed active testing with only the owner invited. The invitation reached the owner’s inbox. The owner confirmed installation of Build 284. The first English sign-in succeeded but left a blank screen before setup. Apple processed the [Build 285 correction](evidence/STAGING-IOS-2026-12-10.md) and showed Testing for the single existing owner. The owner confirmed 285 installed and setup loaded. Staging verified a successful refresh of the same English session and a successful profile read. The final setup step cannot save in this restricted build. **English Tests 1–4 passed on Build 285**, including successful final deletion, the welcome screen after relaunch and the original app's retained sign-in. The expected interrupted attempt returned 500 and the final attempt returned 200. The test identity, sessions and profile were removed, and the two exact synthetic audit entries were cleaned. Spanish iPhone recovery and native link verification remain open.

After Apple resolution, genuine sandbox lifecycle testing requires a separately controlled sandbox candidate: purchase, cancellation/pending, trial eligibility, both intervals, durable acknowledgement before finish, recovery, same-account restore and cross-account denial, renewal, grace, expiry, refund and revocation. Never activate production purchase to bypass diagnosis.

Complete the [App Store draft](APP-STORE-SUBMISSION-DRAFT.md) with verified benefits, StoreKit pricing/disclosures, localized screenshots, protected reviewer credentials, privacy/terms, and supported territories only after these gates pass. Build 281 is internal TestFlight distribution; no public App Store submission or production payment activation is established by this milestone. Android and encoder development remain outside this milestone.
