# SOLAPATH release closure runbook — 2026-12-09

**December 19, 2026 · 07:47 Central — regular Build 363.** The original Sandbox opt-in window elapsed. The phone and service agreed on Free with checkout paused. The subsequent App Store Connect overview confirms paid-to-paid renewals in Sandbox only. No saved duration was visible. Use [the updated procedure](customer-sandbox/billing-retry/grace/README.md#physical-check) from December 20 at 07:46 Central or later. This scheduling margin allows 24 hours from receipt of the saved overview. Recheck any more recent setting change before using a paid baseline. No elapsed time authorizes checkout.

The standalone and combined read-only reports returned `wait_for_window` with 21 paired receipts, none current, and no signed deadline. The separate Staging monitor was quiet. Family (22), ledger (16) and export (6) definitions matched. Nine Memory sources qualified for signed-in testing. The Staging export fixture still lacks six writes and the chat-start function. Keep its read-only controls in place.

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

### December 19 invitation, Memory and plan checks

The [four isolated jobs](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50455406629) tested Ask and checkout, account deletion, private downloads and storage recovery. The [hosted exercise](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50455665631) then passed 14 checks. It repeats parts of the earlier ten-check run.

* The two disposable accounts created a household and exchanged a code through the actual Staging invitation APIs. No code was sent outside the test. Only the owner could revoke the first invitation. A replacement let the second account join exactly once. The original code, a used code and a retry after removal all failed. Joining created no paid access. Review requests, withdrawal and removal were checked separately.
* The temporary handler ran [the candidate retrieval code](../../supabase/functions/memory-retrieval/index.ts) with the user's session. The [test observer](release-host/continuity-memory.ts) required all seven account-scoped reads to succeed in both languages for a consenting, empty account. An unrelated profile with Memory off made no personal reads. Withdrawal alone and opting out alone each stopped all seven. No answers, provider calls or commercial citations were tested. The temporary function ended with only a gateway-protected HTTP 410 response.
* The [Staging transaction](release-host/staging-household-trial.sql) used generated account and session rows and normalized synthetic observations. No real StoreKit proofs or independent reviewer decisions were involved. Ten assertions passed. Two sequential sessions could spend the final Free request only once. A prior day did not reduce today's limit. Sandbox input was refused. A repeat purchase observation was recognized and a different account could not claim it. The purchaser had 50 available requests. A pending seat conferred no access. After synthetic eligibility and acceptance, the adult had 45 left after five uses. One advanced request and a separate annual Personal Plus purchase left 44 after seat removal. Expiry returned the purchaser to Free. Concurrent last-use coverage is separate, in the isolated Ask job.
* The same transaction ran only the 45-table subset from the pinned deletion body. It interrupted the first attempt, retried it and repeated cleanup. Private chat, Memory, request limits and linked usage events were removed for the simulated owner. The successor kept their records, plan and usage. The audit write and 13 other absent direct relations were excluded. The full Auth and customer deletion endpoint remain unqualified on Staging.
* The purchase-binding flag was exercised inside an aborting subtransaction only. An outer rollback provided a second boundary. Follow-up readback found checkout disabled and no fixture users. The account, invitation, membership, seat, usage and session counts matched the starting values. The [comparison](release-host/staging-reader-continuity.sql) matched all 2,212 records across 38 relations. Never run the statements individually or against another project.

[Regular candidate checks](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50456422449) cover the bilingual offer update at [4ecd7a6](https://github.com/rodriguezdiego326-max/the-way-app/commit/4ecd7a695be96934a227c9b85792f69aafa44ec5). Membership distinguishes the household invitation from sharing paid access. The [U.S. catalog comparison](APP-STORE-SUBMISSION-DRAFT.md#december-19-us-price-and-benefits-review) records approved targets separately from Apple evidence. No signed app, commercial offer or public listing was changed.

Run the 31 focused offline checks with Node 24 from the repository root in Bash.

```bash
node --test tests/subscriptions/release-host/{continuity-memory,staging-household-trial,us-launch-catalog,store-review-checks,interrupted-ask-help,subscription-help-fragment}.test.mjs
```

### December 19 hosted consent, Family review and exports

[Isolated sign-ins](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50451550495) preceded the [first Staging V2 run](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50451906543). Two synthetic accounts with English and Spanish profile preferences used three sessions. A consent and Memory change on one login appeared on the second login. Both settings returned to off. The other profile stayed separate. Each user received their own bounded version 1 download. Requests for the other account failed in both directions. After local sign-out, the signed-out client could no longer export and the second login still worked. Administrative removal of the first fixture stopped its other download while the surviving user could still export.

The [isolated household run](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50452201522) used the same exercise with a temporary household. The test directly seeded two memberships for its own generated accounts. No invitation or independent adult review was issued. The owner could neither request nor withdraw on behalf of the second adult. The adult's repeated request stayed pending. Neither ordinary account could use the review action. Withdrawal persisted, immediate resubmission was refused, the adult could not remove the owner, and the owner could remove the adult. The removed membership could no longer request a review. Both profiles still exported separately.

The [second hosted run](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50452457751) passed all ten checks, including the household exercise. The three active sessions matched their own accounts only. Each had an ordinary membership preview with no complimentary access. The service returned no allowance with release disabled. The ordinary accounts had no direct permission to read the service balance. The service recognized that only the signed-out session had ended. No question went to a provider, no quota was consumed and no paid entitlement was issued.

Independent readback after cleanup matched the original account, session, profile, household, membership, request, seat and daily usage row counts. No disposable login remained. The read-only [comparison of 38 relations](release-host/staging-reader-continuity.sql) matched the original 2,212 rows and fingerprint. The temporary test endpoint was replaced with an HTTP 410 handler with gateway authentication enabled. The billing watch was quiet. The alert delivery path still needs a recipient and an actual delivery test.

For reproducibility, [the exercise](release-host/continuity-exercise.ts) runs in the disposable export job with `SOLAPATH_CONTINUITY_TEST=1`. The hosted extension adds the live session and closed allowance checks. The [bundle generator](release-host/continuity-packet.mjs) binds the authenticated job to its exact workflow, commit, branch, run and short deadline. It wraps the app's standard version 1 export with an injected user client and no push transport. The job receives only outcome codes. The two hosted runs overlap. Do not add their totals together.

Remaining work includes approved limits and sources, a hosted answer and counters under enabled test conditions, reviewer decisions, a real invitation and paid access, and the customer deletion route. Administrative cleanup does not exercise account deletion from the app. The [private screenshot check](APP-STORE-SUBMISSION-DRAFT.md#check-private-review-captures) passed seven offline tests. Another 14 local draft, recovery and help checks passed. Signed captures, visual review, live prices, policy decisions and submission are pending.

### December 18 hosted changes and regular app comparison

**Current release position at 23:50 Central.** Keep purchases paused. Staging V2 and the regular service have different capabilities. Production was inspected read-only. The next signed-in qualification needs an environment with all relevant services and a disposable account set separate from the Apple grace tester. Keep the existing Staging export rows read-only.

| Check | Staging V2 | Regular backend |
| --- | --- | --- |
| Ask, Memory retrieval and account deletion endpoints | Absent | Listed as active, versions 84, 34 and 25 respectively. Confirm actual candidate behavior separately. |
| Candidate ledger | Present. All 22 Family and 16 ledger routines matched. | Candidate schema absent. Three of the five missing relationships come from daily usage and the two Family seat accounts. |
| Ask storage | All five required relations matched, no rows. The noncommercial cache remains absent. | Six log, source or rate checks require grant review. Grants alone do not establish what data is readable under row security. |
| Profile consent and Memory preference | Both now qualify for sign-in testing. | The two checks require session review. |
| Chat history | Paired owner key present. Six chat and Memory writes unavailable. | Current rows passed the owner pairing check. The combined owner key is absent. Neither project has the candidate chat-start function. |
| Request counter | Profile link and six decimal places | Two decimal places and no profile link. Confirm precision and cleanup before enabling candidate enforcement. |
| Deletion routine | Absent. 45 of 59 direct tables, one of three related, 54 of 72 field types and all 16 selected links matched. | 59 direct, three related, 72 field types and 11 selected links matched. The stored routine matches the pinned source with leading spaces removed on 20 lines. The original exact-hash check remains strict. |

Use `node tests/subscriptions/release-host/regular-service-comparison.mjs` on the checked-out source to print the [read-only comparison](release-host/regular-service-comparison.mjs). Run the query separately on each destination. Keep only aggregate results. The [ownership report](release-host/ask-ownership-preflight.sql) checks for existing mismatches without returning any messages. Resolve any inconsistency before adding constraints. The [candidate change](release-host/ask-ownership-change.sql) does not edit rows or grant access. It has not been deployed.

**Staging V2 changes**

1. Migration `20261219054431` added two logs and three empty citation metadata tables. The [guarded generator](release-host/staging-ask-change.mjs) accepts `forward` or `rollback`. It checks the Staging identity, closed switches, idle queues, dependencies, table state and access. Rollback requires all five tables to remain empty and isolated. The [transactional probe](release-host/staging-ask-storage-probe.sql) wrote one synthetic entry in each log as the service role, checked client restrictions, and rolled back. A separate read found all five empty. No sources were licensed or loaded.
2. Migration `20261219054531` added a restrictive active-session condition to the four existing profile owner policies. No new profile privileges were granted. The [session generator](release-host/staging-profile-session.mjs) prints either direction. Removing this restriction reopens the prior session review and requires a separate decision. The [read-only probe](release-host/staging-session-denials.sql) confirmed that a role without an actor was refused by profile and Family checks. The authenticated role lacked direct execution access to the balance, reservation and seat-list functions.
3. The [continuity comparison](release-host/staging-reader-continuity.sql) matched 38 relations and 2,212 rows before and after both changes. Six export readers matched. Monitoring was quiet with billing disabled. The five service-only tables intentionally have row security and no client policies. The advisor recorded five additional informational findings for that configuration. The warning counts did not increase. Existing warnings remain open.
4. The [billing watch drill](release-host/staging-watch-recovery.mjs) generated 12 read-only cases on Staging using synthetic query inputs, including expired leases, queued work, review, recovery and Sandbox separation. All matched. No worker was started, alert delivered or real queue item changed. Test actual delivery with an approved destination before relying on it.

**Verification.** [All five jobs](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50450069758) passed, including 2,028 regular checks, separate signed-in Ask, ordinary export, combined closure and file recovery. [The profile job](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50450343330) also passed, including reinstall after rollback, an ended login and a second active session. The provider and Apple responses were simulated. The [privacy worksheet](APP-PRIVACY-REVIEW.md#december-18-hosted-comparison) records file inventory and restore results.

The [ownership change rehearsal](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50450872497) used an isolated three-account copy. An inconsistent row stopped installation. After restoring the consistent data, the new relationship rejected a mismatched owner and a second installation. Deleting one conversation kept both peers’ messages. A full rollback restored the prior constraints. The regular database was inspected only. The [review checklist](APP-STORE-SUBMISSION-DRAFT.md#december-18-product-reconciliation) was checked separately against all four IDs and both languages. No App Store setting changed.

### December 18 household deletion and active downloads

**Verification.** [Source 8e04cb33](https://github.com/rodriguezdiego326-max/the-way-app/commit/8e04cb332db4831fdc1d49b8e19abfff0f0ada88) passed [all four jobs](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50449111036). The regular job passed 1,246 app and service checks plus 782 data checks, with no failures or skips. Separate jobs covered signed-in Ask, ordinary export and combined closure. The latter matched 72 field types and 16 foreign keys after setup and detected four intentionally wrong expectations. All three disposable stacks were removed. The store and AI provider were simulated. These checks overlap earlier runs.

**Earlier rehearsal.** The Staging V2 comparison below used read-only access. The [combined test](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50448895621) starts from the export schema with three synthetic accounts and two households. It adds the current Ask rate guard and reproduces the same missing table list seen on Staging. This is a disposable copy of the fixture design. No hosted data was copied.

1. Compare the service with `node tests/subscriptions/release-host/staging-release-snapshot.mjs`. Run the generated SQL in a read-only session on Staging V2. At 23:30 Central, all 22 Family, 16 ledger and six export routines matched. The nine Memory sources and three read paths qualified for signed-in checks. Six writes were unavailable. Consent and Memory changes need active-session review. The chat-start routine, five Ask tables and the Ask, Memory retrieval and account deletion endpoints were absent.
2. Generate [the table inventory](release-host/deletion-catalog.mjs) and [the field and relationship inventory](release-host/deletion-links.mjs) separately with Node. Run each generated read-only report. Compare the results below before deciding which service needs work. Do not replay an empty-database installer on this project.
3. On a disposable GitHub-hosted Ubuntu runner with the locked dependencies and Supabase CLI 2.84.2, run `SOLAPATH_COMBINED_TEST=1 bash tests/subscriptions/release-host/ask-local-auth.sh export`. Use a separate job for the ordinary export scenario without the flag. Confirm removal of both temporary stacks. These tests do not install a hosted service.
4. Before a hosted rehearsal, reconcile session checks, field permissions, approved content, retention and the endpoint versions on the intended service. Use separate test households there. Keep the grace tester out of deletion and restore exercises.

| Check | Staging V2, December 18 | What requires review |
| --- | --- | --- |
| Tables and routine | 44 of 59 direct and one of three related tables. Deletion routine absent. | Determine which missing modules belong in the planned service. |
| Routine fields | 52 types matched. All 20 remaining fields belong to the 15 absent direct tables. | Treat a missing field on a present table separately from a missing table. Recheck assignment rules, indexes, grants and triggers. |
| Selected foreign keys | 16 of 16 matched, including the message-to-conversation ownership pair. | The household references its owner with a restriction. Transfer or remove that household before removing the profile. Review unlisted links separately. |
| Operations | Staging billing disabled and quiet, three prior refresh reviews and six prior quarantines. Regular Build 363 had 21 paired receipts, zero unexpired periods and no signed grace deadline. | A quiet Staging monitor cannot verify the regular app. Preserve the refunded period as historical evidence only. |

**What the isolated run demonstrated.** Rolling back the schema changes restored the original inventory. An unmarked caller could not delete data. An injected audit failure preserved the owner’s export and accepted seat. A successful retry removed 1,005 memories, the owner’s chat, daily usage and rate bucket. The two synthetic log entries without account keys remained. Test provider retention separately.

When ownership changed during an adult’s download, the app discarded the result. A fresh request returned shared prayers, walks and members alongside the adult’s own private records. The purchaser’s seat ended. Closing the other household’s only adult account interrupted that owner’s download and removed the household. The survivor could still export their own records. See the [privacy worksheet](APP-PRIVACY-REVIEW.md#closing-a-family-household) and [reviewer checks](APP-STORE-SUBMISSION-DRAFT.md#internal-review-on-the-signed-build).

### December 18 interrupted answers and account deletion

[App revision](https://github.com/rodriguezdiego326-max/the-way-app/commit/f6b2a173f2f476f1724e1f17d4503340335782e4) · [Regular app, Ask and export results](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50446996052) · [Account deletion results](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50447158448)

The unsigned job passed 1,246 app and service checks and 775 data checks, 2,021 total, with no failures or skips. Both download configurations matched their 218-file manifests. The additional sign-in tests used temporary Supabase stacks with simulated purchases and an offline AI response. They did not call Apple or a paid provider. The installed Build 363 did not change.

#### If a reply disappears

The [client](../../src/lib/intelligenceService.ts) waits up to two minutes for the generation request and its response body, after the earlier session and context reads. This is a client waiting limit. The server may still finish. Failure to confirm a reply now warns that an attempt may have counted. The client does not resend it. Known plan, session, permission and daily-limit errors still have separate messages. English and Spanish tests simulated a lost connection before headers, a stalled body, a normal reply and a late reply after the deadline.

The [Family test](release-host/question-across-plans.mjs) used real local sign-ins, the client, chat storage, Memory retrieval, Ask and the billing API. The shared adult had four requests left. The test discarded a successful Spanish answer after the server recorded the use. A second login found one saved question, no answer and three requests left. The purchaser could not read the chat. Switching to Personal Plus and removing the seat left three available. A new English question used one and saved one answer. The provider stub checked that the earlier matching title appeared before archive and was absent after archive. The purchaser's title stayed out of the request. Neither synthetic title appeared in the two application logs.

Keep the [bilingual support draft](APP-STORE-SUBMISSION-DRAFT.md#privacy-and-account-help-for-review) aligned with Membership. Run `node --test tests/subscriptions/release-host/{interrupted-ask-help,subscription-help-fragment}.test.mjs` in Bash. Five local checks passed separately. Recheck from the signed app with the approved limits and a synthetic account. A saved question alone cannot establish a server reservation.

#### Interrupted deletion

The [account test](release-host/deletion-local-auth.mjs) seeded each of two accounts with one question awaiting an answer, an archived chat with a structured reply, and an enabled and a disabled memory. A forced database error rolled back changes to both accounts. When app-data removal succeeded and login removal stalled, the first profile's chat and Memory rows were gone. Its daily count remained until the second session completed login removal. The household successor's records matched their original digests throughout. Reusing the email did not restore the private records or transfer the purchase.

One usage event with neither a user nor session key, two limited deletion audit rows and the original purchase binding remained. Each committed data cleanup recorded its own audit. No conclusion about anonymity, storage backups or provider erasure follows from the database result. See [privacy review](APP-PRIVACY-REVIEW.md#interrupted-requests-and-erasure).

#### Staging V2 comparison

At 23:10 Central the [catalog check](release-host/deletion-catalog.mjs) found 44 of 59 directly referenced tables with row security and 15 absent, including deletion audit and AI usage. The deletion function was absent. Of three related tables only circles was present. Church groups and live translation settings were absent. These are differences from the isolated fixture. Determine which features are in scope before preparing a matching service. Never run the empty-database installer over Staging.

The [isolated catalog run](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50447426856) matched the tested function and all 59 direct and three related tables. With only the expected inputs changed, it detected a missing table, an absent function and a changed expected function body. The same run repeated the signed-in interruption and cleanup successfully.

Run `node tests/subscriptions/release-host/deletion-catalog.mjs` and execute the resulting read-only query on the intended test database. It checks source and manifest hashes, table presence, row security and selected function properties. Check columns, session enforcement, permissions, triggers, deployed function versions and account isolation separately. Even a definition match requires a signed-in rehearsal. Keep the Staging export fixture read-only.

At 23:07 Central the Staging billing watch was quiet with checkout disabled. All 22 Family and 16 ledger routines matched. Nine Memory sources were ready for signed-in testing, six writes were unavailable and two profile changes still required session review. Ask, Memory retrieval and account deletion were absent from the deployed endpoint list. The separate regular Build 363 preflight still showed 21 paired receipts, none unexpired and no signed grace deadline. Its original December 19 checkpoint was superseded by the eligibility change. The invalidated period cannot serve as a new test.

### December 18 late evening private Ask history and Family access

On the [candidate](https://github.com/rodriguezdiego326-max/the-way-app/commit/6a7a34eeaff675968abfb0077d8230b30edafec1), all [three jobs](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50441366102) passed. The regular job passed 1,240 app and service checks and 773 data checks with zero failures or skips. The two other jobs used disposable Ask and export environments. Apple responses and AI output were simulated. No production or Staging writes occurred.

- **Ask.** The app saves the first question before asking for an answer. The new client sends the current conversation ID to Memory retrieval only. Retrieval excludes that chat and archived titles before applying the limit of 15, and discards rows whose archive status is missing. English and Spanish client tests verified that the prior active title reached the Ask request and that the current ID did not. This applies to title retrieval. Recent messages in the open thread, earlier sends and separately saved memories are distinct. Repeat with the paired app and service.
- **Family and privacy.** A removed adult made three personal chats. Retrieval initially matched both previous titles. After one archive and one deletion, neither matched in either language. Only the former adult's two download formats contained the archived conversation. Neither account's downloads contained the deleted chat. A separate signed-in run verified Personal Plus expiry with an accepted seat, and seat removal with a separate active purchase. Neither change reset the daily count. Both environments were removed.
- **Staging V2.** At 22:07 Central, the [Memory check](release-host/memory-readiness.sql) including the archive field returned nine sources ready for account testing. Family matched 22 routines and the ledger matched 16. The separate Staging billing watch reported Free, billing off and no new alerts. Three read paths were ready for account testing, six writes unavailable and two profile changes awaiting session review. The three customer endpoints for Ask, retrieval and account deletion were absent. Keep the export fixture read-only.
- **Build 363.** The regular [preflight](customer-sandbox/billing-retry/grace/preflight-363.mjs) at 22:09 Central returned 21 paired receipts, zero unexpired, no signed deadline and a wait result. The last period was invalidated. See the December 19 update above before arranging a fresh eligible period.
- **Support.** See [public page follow-up](APP-STORE-SUBMISSION-DRAFT.md#public-page-follow-up). The app's signed-out help and a public route to a person are separate checks.

### December 18 candidate and hosted privacy checks

The [privacy and Family candidate](https://github.com/rodriguezdiego326-max/the-way-app/commit/2daa7a1bbcaab9cf5fdebf43b85cf1a5b1015677) passed [all five GitHub jobs](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50439396938). The regular job passed 1,234 app and service checks and 766 data checks, 2,000 total. The four additional jobs used real local Supabase sign-ins with disposable data. Apple transactions and AI responses were simulated. Earlier runs and follow-up checks overlap. The installed Build 363 is unchanged.

- **Ask allowance and permission.** In the [signed-in test](release-host/ask-local-auth.mjs), 13 of 31 client requests succeeded as expected. The remaining cases exercised denials and interruptions. A revoked session was checked separately. Two simultaneous sessions competed for the last request and both showed zero afterward. A seeded prior UTC day did not affect today’s allowance. The [handler](../../supabase/functions/the-way-intelligence/index.ts) rechecks permission before sending, retrying or falling back. If consent is withdrawn or Memory is switched off after reserving a personalized request, the attempt can still count. No subsequent send occurred when the check failed. Previous sends cannot be recalled.
- **Personal context.** [Provider tests](release-host/ask-source-qualification.mjs) verified that the structured profile name and persistent personal record IDs stay out of the provider prompt. Temporary references distinguish records from different sources even if their internal IDs match. This does not redact names in a question or saved text.
- **Family continuity.** In a simulated lapse both adults lost Deep Study and the ability to add household content. Two saved records survived, and the purchaser could not read the other adult’s chat. Renewal restored the accepted adult’s remaining allowance. Another renewal left a removed adult off the plan. A separate service pause and restart preserved balances and private and household content with checkout paused.
- **Account closure.** The [deletion job](release-host/deletion-local-auth.mjs) checked recovery after interruption. The original ID remained linked to the purchase after profile and login deletion. Both the household successor and a new account using the same email were refused ownership. The [new deletion screen](../../src/screens/AccountDeletionScreen.tsx) explains the consequences in both languages. Verify a signed-out billing support route and approve the retained fields, purpose and disposal criteria before publishing the [privacy and support drafts](APP-PRIVACY-REVIEW.md).
- **Hosted limits.** The [current inventory](#one-read-only-check-during-the-apple-wait) distinguishes three reads from two profile changes that need active-session review and six missing writes. These are catalog results. No hosted signed-in changes or policy changes were attempted. Keep hosted release approval open.

#### Earlier chat and export evidence

The [Ask history candidate](https://github.com/rodriguezdiego326-max/the-way-app/commit/b1cda4f71ca42c787ae9c261a5372e9ce4e8bdfb) passed [five jobs](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50434461496). The automated total was 1,987, comprising 1,224 app and service checks and 763 data checks in the regular job. The other four jobs used disposable Supabase accounts. Apple, AI provider responses and licensed source data were simulated. No new TestFlight build was created.

- **Ask history.** The [screen tests](release-host/ask-history-ui.test.mjs) verified draft recovery before generation, one request for repeated submission, an answer still visible after a failed save, old chat text, account changes and late replies. A request may have reached the server even when confirmation is lost. Check history before retrying. The [new transaction](release-host/ask-history-start.sql) saves the title and first question together. A denied first message rolled back both inserts. The app recovered a dropped response by reading the exact new chat once and confirming a single matching question under the same account. It never retries the write automatically. Follow-ups and answer saves remain separate.
- **Required before using this app revision.** Check [the function](release-host/ask-history-readiness.sql) and [the table permissions](release-host/privacy-write-readiness.sql) on the intended service. The function runs as the signed-in user and supplies no new table rights. The new app cannot start a chat without it. Prepare a reviewed migration there only after verifying session-bound policies, the required columns and the composite ownership constraint. Keep the Staging export fixture read-only. Test revocation and two-account isolation before signing. When rolling back, restore the compatible app before retiring its required function.
- **Additional adult.** The [local Family test](release-host/ask-local-auth.mjs) saved a Deep Study answer. Before and after removal, the purchaser could read neither the title nor the messages even with the chat ID. The member retained both turns and lost Deep Study. The [follow-up export test](release-host/extended-export.test.mjs) used a separate disposable database. Both download versions included an archived conversation for its owner only, omitted the deleted conversation and excluded an internal field from the saved answer.
- **Deletion and archive.** [Two local sign-ins](release-host/history-local-auth.mjs) demonstrated a denied delete preserving both messages, one successful parent deletion cascading to both, and 105 messages across two pages surviving archive. The job revoked temporary grants. Confirm the owner-bound foreign key, archive permissions and session policies on the intended service before device testing.

- **Ask and Memory.** The [signed-in retrieval test](release-host/memory-local-auth.mjs) exercised seven sources, both languages, two accounts and consent changes. The client requests study evidence once per question. The handler checks the account and consent before reads and again before returning matches. The [client and handler tests](release-feature-access.test.mjs) found no prayer title for either generic request and only the matching record for a named topic. Word matching can miss synonyms or match an unintended shared word. Consent changes cannot retract information already sent.
- **Temporary audio.** The [Storage test](release-host/storage-local-auth.mjs) seeded four synthetic private objects for two accounts. After a lost delete response and a simulated restart, the other account could not perform the retry. Only the active object and the other account’s file remained. An isolated copy matched both lengths and digests. No terminal object reappeared. The test ended with zero temporary objects and active sessions. Hosted backup coverage and device cleanup still need verification.
- **Billing watch.** The [offline watch test](release-host/billing-alert-path.test.mjs) ran all 16 SQL scenarios through the actual response reader. A ready job followed by an expired lease and a clean result produced the expected sequence. An inconsistent quiet response was rejected. The separate Staging entitlement check matched Free with no unresolved purchase binding. No job was failed on the hosted service and no push was sent.
- **Follow-up verification.** From the repository root run `bash tests/subscriptions/customer-sandbox/billing-retry/grace/check-candidate.sh`. The local run passed 1,195 checks, including 197 grace cases. The separate `bash tests/subscriptions/release-host/check-data-lifecycle.sh` run passed 764 data checks, including the owner-only archive export. Both runs had zero failures and zero skips. Many overlap the GitHub run, so do not add these totals. The [phone comparison](customer-sandbox/billing-retry/grace/README.md#check-a-timed-observation-locally) uses a time range to distinguish a clear observation from uncertain timing.

#### Regular iOS resource comparison

The [earlier package revision](https://github.com/rodriguezdiego326-max/the-way-app/commit/c4a0d4745346159463a3007e94e3bdbd57c7ed8b) separates the owner panel and Staging expiry tools from regular app assets. The [targeted run](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50431824928) passed 305 checks with no failures or skips. They overlap the broader run. Both fresh builds matched their local 218-file manifests, including all 201 Scripture and cross-reference files. Wrong versions, remote content, extra files, altered chapters and diagnostic flags were among the 15 rejected cases per configuration.

Run `bash scripts/check-ios-build-modes.sh` from the repository root with the locked dependencies. It uses temporary directories and offline settings. Only the explicit `owner-apple-diagnostics` web mode contains the owner panel. Existing role checks and native restrictions still apply. The expiry tools require `staging-recovery` and the expiry flag. Never distribute these rehearsals. Build 363 is unchanged.

When a checkout-paused regular device package exists, compare its extracted app against the independently reviewed web directory from the same build and approved backend. Supply the actual marketing version, build number, export choice and service origin. Use the existing signing workflow to verify the signature and provisioning separately.

```sh
python3 -B scripts/verify-regular-ios.py "$REVIEWED_WEB" "$EXTRACTED_APP" \
  --scope "$EXPORT_VERSION" --version "$MARKETING_VERSION" --build "$BUILD_NUMBER" --origin "$APP_ORIGIN"
```

The [resource check](../../scripts/verify-regular-ios.py) checks files and app metadata only. A checkout-enabled build needs a separate review of the native switch, server settings and signed transaction path. A rehearsal cannot establish signing, installation or a real purchase.

#### One read-only check during the Apple wait

From the repository root run `node tests/subscriptions/release-host/staging-release-snapshot.mjs`. Run its SQL on Staging V2 only. It combines nine reports at the same statement timestamp and ends with rollback. It does not change tester settings, schedule an alert, call Apple or claim a receipt.

| Field | December 18 at 21:51 Central | Decision |
| --- | --- | --- |
| `regular_363` | Wait for the window. The latest paid period was invalidated. | Use the [regular Sandbox procedure](customer-sandbox/billing-retry/grace/README.md#physical-check) once the time and eligibility checks permit it. Preserve only the regular preflight row for the period tracker. |
| `staging_monitor` | Quiet and Free, billing disabled | This is the other Sandbox app. Use it for operator health only. A quiet monitor cannot verify grace or notification delivery. |
| `ask` | Project, idle controls, service authority, 13 routines, consent and request guard matched. Five relations missing. | Check the [detailed report](release-host/ask-service-readiness.sql) for missing or changed grants. Matching the database alone cannot authorize a provider or a source. |
| `family`, `ledger`, `six_export_routines_match` | 22 of 22, 16 of 16 and six exact matches | Reconcile any discrepancy against the individual reports before relying on the affected service. |
| `history_start` | Missing | Prepare the compatible chat service before using this app revision. A result of `test_signed_in` only qualifies the function for a real account test. |
| `memory_sources` | Nine of nine ready for a signed-in test | [Inspect the field report](release-host/memory-readiness.sql) if a relation fails. Matching columns, row security and grants alone cannot establish that the hosted account sees only its own rows. |
| `permissions` | Three reads are ready for signed-in tests. AI consent and Memory preferences returned `review_profile_session`. Six Memory and chat writes are unavailable. | Use separate disposable accounts on the intended service for ownership and session checks. Leave the Staging export fixture read-only. |

The [permission report](release-host/privacy-write-readiness.sql) now checks for an active session on profile reads and writes. Staging has an account ID comparison but lacks the reviewed restrictive policy. A different implementation requires review. This check alone cannot establish unauthorized access. The [isolated policy test](release-host/privacy-write-readiness.test.mjs) denied a mismatched session, an ended session and changes to another profile. Weakening or removing the policy restored the review result. The [separate sign-in run](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50439922106) applied the same restrictive condition to a disposable stack. The report recognized both settings. Once the second login ended, it could no longer read the profile or change either setting. The active login still saw the original values. The run removed the test stack. Verify both settings on the intended service before enabling them.

The [storage rehearsal](release-host/staging-ask-storage.mjs) builds a read-only preflight by default. Its separate in-memory trial rejects the actual Staging fingerprint. It requires the consent and Memory fields, idle billing controls and the two service readers. The [integration test](release-host/staging-ask-qualification.mjs) exercises the two log tables and three citation tables together. It verifies column-limited service inserts, denial of service reads of those logs, denial of direct client access and metadata-only service reads. The trial refuses partial installations, a checkout window, enabled billing or changed permissions. Rolling back the savepoint restored the initial inventory.

These five tables have **no hosted installation** from this test. Staging’s function list also lacked `the-way-intelligence`, `memory-retrieval` and `delete-account`. Before a hosted trial, confirm applicable retention, source permissions, the intended destination and provider limits. Verify nonempty authorized sources separately. Keep questions, prior conversation text, user IDs and tokens out of logs and test evidence.

#### Device and checkout

At 20:59 Central the separate Staging app showed Free. Regular Sandbox had 21 paired receipts, zero unexpired and no signed deadline. The latest receipt remains excluded by its refund. The [tracker](customer-sandbox/billing-retry/grace/track-period-363.mjs) now routes a premature or future-dated expiry notice to review, including after the deadline has passed. It distinguishes a signed deadline with no expiry push from notification delivery. All 29 queued Sandbox events matched a receipt, with no attempts, leases or grace deadlines.

Use the updated tracker for each comparison. A phone observation before grace evidence reached the server cannot confirm grace. Delivery at or after the deadline leaves the transition unresolved. For recovery, require the new receipt to be recorded and both relevant notifications to have arrived by the observation time. A later payment cannot establish uninterrupted Family access.

Membership checks the selected product again before handing off to the purchase client. A changed price or trial requires another review. An unavailable or conflicting product, a different account or leaving the screen during the check stops that tap. The later server checks for a purchase pause, changed allowance and outstanding transactions remain in place. Confirm the actual Apple sheet on the signed build. See the [product-by-product review](APP-STORE-SUBMISSION-DRAFT.md#product-review-on-the-signed-candidate).

The [checkout client](../../src/lib/customerAppleSubscriptions.ts) checks whether the original Membership view is still current after the queue read and immediately before calling the native bridge. An abandoned preflight retires only its own reminder. After handoff the app still processes verified receipts, even if iOS changes visibility. On the signed candidate, check interruption before presentation separately from leaving during an Apple sheet. Confirm a fresh tap is needed in the first case and that recovery cannot duplicate a purchase in the second.

#### Privacy controls

The [read-only operations report](release-host/privacy-write-readiness.sql) found policies and grants for profile consent, the Memory preference and memory reads. Staging V2 has the read-only export fixture for individual memories. It lacks both the authenticated active-field update and deletion permissions. **Do not mark hosted memory changes as passed.** Keep that fixture isolated. Evaluate the intended customer environment independently.

The [permission regression](release-host/privacy-write-readiness.test.mjs) uses a disposable database. It checks missing grants, missing policies, the active owner, a second account, an ended session, prohibited content edits and overly broad anonymous privileges. The [real sign-in test](release-host/export-local-auth.mjs) first checks read-only and zero-row denials, then exercises temporary owner-only actions. Of 1,005 synthetic memories, it changed and deleted one, checked a stale retry, deleted the remaining 1,004 and verified the other two accounts and personal prayers. Temporary grants and policies were removed in that test database.

The [Memory screen tests](release-host/memory-pages.test.mjs) cover both languages, switching accounts while a page is loading, changing the last row, retrying a denied write and rejecting incomplete or foreign pages. The [reader](../../src/lib/ownedMemories.ts) fetches 50 records at a time, ordered by creation time and ID. A changed total during navigation requires a reload. This is a live list, so it does not guarantee a snapshot across simultaneous inserts and removals with an unchanged total.

A real local login reached all 1,005 distinct IDs in 21 requests for pages. Deleting one left four on the last page. Removing the rest preserved prayers and the two other users. The [test permissions](release-host/memory-controls-fixture.mjs) use the existing active-session reader. The test rejected a disabled row policy, broad access, a second installation and an altered rollback target. Removing these permissions restored read-only access. Keep this fixture out of hosted migrations.

Before release, compare two authorized test sessions on the intended server. Change the preference and consent separately. Confirm the other session sees the saved values, withdrawal blocks Ask without spending quota, and a different account cannot change either setting. Check unavailable reads, filtered writes, sign-out and retries. Verify the two deletion paths independently. Retain only the scope and result.

#### Ask source and account checks

The [conversation filter](../../supabase/functions/the-way-intelligence/askContext.ts) is shared by the app and server. The service checks the current account setting with AI consent. Only an explicit true value allows personal profile fields, relevant memories, either evidence collection or earlier messages. At most four recent messages are eligible. An empty, malformed or overlong message stops inclusion of that message and everything older. The current question is independent. A verse follow-up can carry structured Bible references with no earlier answer text. The filter does not erase stored records or recall information already processed.

Use synthetic data for the hosted check. Turn off Memory on the second session before sending a previously prepared question on the first. Use a controlled test provider to verify that the question arrives without prior text or saved context. Repeat with permission withdrawn and confirm the service refuses the call before reserving usage. Record counts and outcomes only. The three citation tables and two logging tables still require qualification on the intended service.

The real [commercial source list](../../supabase/functions/the-way-intelligence/commercialSourceGate.ts) remains empty. The isolated catalog accepts only reviewed metadata. Tests reject unapproved sources, changed editions, passage text access and unrelated attributions. English and Spanish recognition uses whole words. For the Spanish setting, “sin” is a preposition and “pecado” selects the sin topic. Tests distinguish “fe” from “fecha” and “sin” from “sing”.

The [service inventory](release-host/ask-service-readiness.sql) now checks column access for the citation relations. Staging still lacks the usage and audit logs and all three citation relations. The noncommercial cache remains out of the commercial flow. Confirm actual approval, rights, coverage, consent, audit handling and spending limits before connecting real services. A same-account token refresh may continue an Ask request. A different profile or a changed account during memory retrieval or response handling must discard the operation.

In the [local Auth rehearsal](release-host/ask-local-auth.mjs), two independent sessions saw matching consent and Memory settings. A request after consent withdrawal returned a permission denial without another usage entry or quota charge. A signed-out client made no call and an independent unsigned request received HTTP 401. The local client made 25 Ask calls, 11 accepted. Signed-in Spanish citation selection, removal of a Family adult, access expiry and checkout recovery all passed.

#### Recheck of Staging and the two unsigned builds

The December 18 read-only comparison matched all 11 Ask functions, two balance readers, 22 Family functions, 16 ledger functions and six export functions. The 38-table comparison remained unchanged. The Family monitor agreed with Free, with zero ready jobs, expired leases or stale active lineages. The existing three refresh reviews and six notification quarantines remained. All 16 simulated alert decisions matched. A real delivery failure still requires a separate check.

After building both offline configurations, run `node scripts/verify-membership-bundle.mjs dist dist-extended`. The tool checks both languages, support and privacy links, marker exclusions and version-specific download routes. It compares the native product list, tier order, durations, Apple links and English and Spanish selections with the December 15 readback. Retain the signed product and link checks in the [submission draft](APP-STORE-SUBMISSION-DRAFT.md#product-review-on-the-signed-candidate). The offline test cannot attest to live pricing, listing state or screen reachability on iOS.

### December 18 evening verification

**Scope.** The new code is on the unsigned candidate branch. Regular Build 363 remains the installed Sandbox build. Customer billing, paid enforcement and the Ask endpoint remain off. The steps under the earlier balance checkpoint describe initial installation and rollback. Do not repeat the installation against a matching database.

#### Staging V2

At 18:02 Central, migration `20261219000253` installed the [two service-only balance readers](release-host/staging-ask-allowance.mjs) in Staging V2. Both denied direct anonymous and signed-in access. Missing and synthetic session probes returned no balance. The [before and after comparison](release-host/staging-reader-continuity.sql) covered 2,212 rows in 38 relations. The count and fingerprint stayed identical, including on the 18:19 recheck. The 43 informational and 13 warning findings from the security advisor were unchanged. Those findings remain open for individual review.

| Read-only check | Result | Follow-up |
| --- | --- | --- |
| [Ask baseline](release-host/ask-readiness.sql) and [readers](release-host/ask-allowance-readiness.sql) | 11 and 2 matched | Verify through the hosted service after the limits, permitted content and service configuration are approved. |
| [Service dependencies](release-host/ask-service-readiness.sql) | Consent and request guard matched. Usage and audit logs and three citation relations absent. Noncommercial cache also absent. | Qualify write-only logging and licensed citation sources in the target environment. Keep the noncommercial cache out of paid requests. |
| [Family](release-host/family-readiness.sql) and [ledger](release-host/ledger-readiness.sql) | 22 and 16 matched. Membership trigger, insert policies and owners verified. | Confirm adult review ownership, signed Apple notifications and hosted transactions. |
| [Export routines](release-host/extended-export-readiness.sql) | The six zero-argument functions matched the [tested catalog](release-host/extended-export-catalog.json), including implementation fingerprints, return types, settings and caller permissions. | Exercise actual hosted sessions with synthetic data before enabling the expanded build. Catalog agreement alone cannot prove account isolation. |
| [Monitor](release-host/staging-subscription-alert.sql) | Free, matched, no new issues, no ready jobs or expired leases. Three existing refresh reviews and six notification quarantines remain. | Preserve the baseline. Verify an actual job failure, operator delivery and resolution under controlled conditions. |

The pinned [alert regression](release-host/check-staging-alerts.mjs) returned 16 checks with no failures. The [read-only simulation](release-host/staging-delivery-drill.sql) returned QUIET for its control and REFRESH_JOBS_READY for the simulated job. All 23 local response tests passed. No job, alert message or scheduled task was created.

#### Candidate and disposable databases

- [Checkout rehearsal](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50415318802) used a simulated store and local Supabase Auth, gateway, Edge and Postgres. Cancellation, interruption and pending state produced no paid rows. After a lost reply, a fresh login recovered the durable purchase while checkout was paused. Four products, interval changes, upgrade, effective downgrade, duplicate Restore and account binding passed. Expired, revoked and Sandbox proofs could not replace the existing plan. This does not establish StoreKit behavior on a customer device.
- [Privacy and recovery verification](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50417166866) uses [ae3912d](https://github.com/rodriguezdiego326-max/the-way-app/commit/ae3912d9025497e0db5fc7ea793cba7e5565bfb7). The default download remains version 3. Setting `VITE_SOLAPATH_ACCOUNT_EXPORT=v9` during the build selects the 72-category download. Missing projections stop file creation. Three disposable users exercised the expanded collector through local Auth and PostgREST, with 108 negative cross-account reads in the base path. Removing a shared adult during collection suppressed the file and excluded the household on retry.
- [Bilingual checks](data-export-ui.test.mjs) exercise permission refusal, privacy explanations, recording scope and owner-specific deletion. A changed account closes the memory confirmation. An interrupted identity check cannot continue into a delete. A second account cannot inherit a prior export. The [logging rehearsal](release-host/staging-ask-qualification.mjs) verifies write-only columns, rejects identity fields and detects incorrect permissions. The rehearsal rolls back both log tables.
- For Build 363, use the [read-only period comparison](customer-sandbox/billing-retry/grace/README.md#compare-the-same-build-363-paid-period) after a qualifying paid period exists. A simulated recovery, a notice by itself and a late renewal cannot establish an iPhone pass within grace.

### Membership and Ask balance on December 18, 2026

**Candidate only.** The regular client now shows the remaining daily allowance for Ask and AI reflection responses in English and Spanish when the service returns a current balance. Status reads use the bearer-verified account, session and assurance level. They neither consume attempts nor set the plan. The service returns only the UTC day, remaining count and limit for this display. An accepted Family invitation can raise the allowance while the adult’s personal plan stays Free. A downgrade preserves usage and clamps the remaining count at zero.

The [signed-in run](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50413528466) used [080bfec](https://github.com/rodriguezdiego326-max/the-way-app/commit/080bfec0aa9c1c2f1a7cee1ce4a78415f5129635) in disposable Supabase stacks. Real local Auth, Edge functions, PostgREST, PostgreSQL and the app service ran with synthetic purchase observations, a simulated native marker and a stub AI provider. Each stack was removed.

- [Ask and Family](release-host/ask-local-auth.mjs) exercised 24 client requests, nine accepted, plus an ended-session check. New accounts for each monthly and annual product moved from Free to paid to expired. The app response matched an independent usage read before and after Deep study. The purchaser and additional adult spent independently. Revocation and withdrawal removed shared access. Test limits of 2, 7 and 11 distinguish tiers in this fixture only.
- [Export](release-host/export-local-auth.mjs) verified three lists of fields and values and 108 negative cross-account reads. Removal during collection discarded the file. [Deletion](release-host/deletion-local-auth.mjs) preserved the other account and transferred ownership once through interruption and retry. Both sessions of the deleted account ended.
- [Regular client run](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50414026625) on [121fef5](https://github.com/rodriguezdiego326-max/the-way-app/commit/121fef5f615d7225e52ad333476018e57d454faf) passed 1,137 checks across the app, subscription and service suites plus 726 data lifecycle checks. Both sessions saw zero after the last request. A lost acknowledgement did not spend twice. After rollback the waiting request succeeded. TypeScript, both languages, the locked web bundle and the comparison of 134 Bible and 67 cross-reference files passed. This is unsigned Linux evidence.
- At 17:51 Central Staging V2 showed all 11 original Ask routines, 22 Family routines and 16 ledger routines matched. The membership trigger, insert policies and function owners passed. Billing remained disabled, with zero new alert items. The private temporary transcription bucket had zero objects. No durable bucket was visible on Staging. Final environment storage, file recovery where applicable and physical device cleanup remain open.
- The [hosted service inventory](release-host/ask-service-readiness.sql) matched consent and rate control. Usage, audit, three citation relations and the noncommercial cache were absent. Keep the commercial path separate from the noncommercial cache. The hosted Ask and customer billing release endpoints were absent. The [optional balance report](release-host/ask-allowance-readiness.sql) returned two missing routines as expected before installation.

#### Preparing a controlled rehearsal

1. Verify the dedicated Staging V2 project, closed billing and idle queues. Run the [baseline](release-host/ask-readiness.sql) and [balance](release-host/ask-allowance-readiness.sql) reports. Require 11 matched and exactly two missing respectively for a first install. Investigate extra signatures or changed grants.
2. For review, run `node tests/subscriptions/release-host/staging-ask-allowance.mjs forward` and the same command with `rollback`. These commands only print SQL. The generated blocks check the Staging fingerprint, closed switches, current definitions and expected grants. Never install the raw fixture separately. The [offline staging test](release-host/staging-ask-qualification.mjs) exercises both directions, rejection on drift and a complete billing inventory comparison. The [reader tests](release-host/ask-allowance-readiness.test.mjs) also check changed search paths, signatures and grants. The two suites passed 43 local integration checks with zero failures. No hosted change was applied.
3. After an authorized install, require exactly two matched readers as well as the 11 baseline matches. Confirm both readers deny direct user access. Verify the authenticated hosted Ask path and approved daily limits first. Only the matching server adapter should receive `SOLAPATH_ASK_ALLOWANCE_ENABLED=true` and the approved `SOLAPATH_APPROVED_ASK_LIMITS` value. Never copy test limits. Leave purchase and product switches unchanged.
4. On the intended signed candidate, compare Membership with the service after accepted and denied requests, UTC reset, consent withdrawal, shared access changes, payment expiry and session changes. Test both languages. Confirm that stale or unavailable balances disappear and that Restore remains available during a pause. The balance is informational. The service checks each request independently.
5. To stop displaying counts, disable the allowance flag first. Confirm normal plan reads and Restore. If database rollback is needed, verify the current routines and use the reviewed rollback only while the Staging guards pass. Confirm both readers are absent, all 11 baseline routines match, and existing usage and billing rows are unchanged. Never discard counters to reverse the display change.

### Staging Family alignment and account continuity on December 18, 2026

**Staging V2 now matches the Family candidate.** At 17:19 Central, the isolated project applied `staging_family_membership_retirement_and_owner_mfa` using the reviewed forward SQL below. The migration checks project identity, all 22 routine definitions and permissions, idle queues, closed checkout, disabled controls and the absence of active or pending seats. It changes two functions and adds one trigger function and its membership trigger. The previously revoked seat stayed revoked. No production project, Apple setting, TestFlight build, customer account or live approval changed.

| Verification | Result |
| --- | --- |
| [Family definitions](release-host/family-readiness.sql) and [membership trigger and policies](release-host/family-wiring.sql) | 22 of 22 matched. The membership trigger was enabled for removal and changes to identity, account, household or role. Both restrictive insert policies remained attached. |
| [Ask](release-host/ask-readiness.sql) and [ledger](release-host/ledger-readiness.sql) | 11 of 11 and 16 of 16 matched. |
| Record comparison at 17:17, 17:19 and 17:24 Central | Identical row counts and ordered SHA-256 digests for 1,173 rows across 28 billing tables, six public Family tables and the Ask counter. The [historical plan checks](release-host/checkout-continuity.sql) passed and all ten Edge function versions were unchanged. |
| [Public callable functions](launch-readiness/staging-callable-readback.sql) | All 13 signed-in privileged definitions matched and denied anonymous execution. The [two Staging-only Sandbox helpers](launch-readiness/staging-callable.test.mjs) supplement the earlier 11. The 90-second test had zero eligible accounts. The test invoked it only in memory. |
| Security advisor | The same 43 policy information items and 13 signed-in function warnings remained. [RLS review](https://supabase.com/docs/guides/database/database-linter?lint=0008_rls_enabled_no_policy) and [privileged function review](https://supabase.com/docs/guides/database/database-linter?lint=0029_authenticated_security_definer_function_executable) remain separate from source matching. |

#### Export, departure and deletion

[Signed-in tests](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50408865132) used independent, disposable Supabase projects. Both stacks were removed. All fixture accounts, invitations, history and seat state were synthetic. No hosted export or deletion rehearsal was run against populated Staging.

- [Export](release-host/export-local-auth.mjs) used real local Auth, the app collector and PostgREST. All three listed exports matched their independent expected fields and values. The largest included 1,005 memories across five pages. All 108 cross-account checks returned zero rows. A permitted adult saw the four shared categories. When the owner removed that adult during the read, the collector rejected the incomplete result, the seat ended and a fresh export preserved personal records while excluding the former household.
- [Deletion](release-host/deletion-local-auth.mjs) used signed-in household creation, invitation and acceptance. A late application error rolled back household and seat changes. An interruption at Auth deletion left ownership with the other adult, preserved the child and walk fixtures and removed the old seat. A second session completed cleanup without repeating the transfer.
- The original empty-database installers still reject application triggers. The [current test adapter](release-host/current-family-fixtures.mjs) verifies exactly one reviewed trigger, its code, wiring and grants in a disposable database. It rejects alternatives, extra hooks and disabled hooks. Keep it out of hosted installers. Staging also has three communication triggers and existing data, so the empty-database procedures remain unsuitable there.
- The [v7 export test](release-host/current-family-export.test.mjs) exercised 69 categories before and after departure with the current ledger and synthetic SQL sessions. Both parties retained only their own seat history. The unrelated account had none. These results cover the opt-in collector and do not establish device file delivery or a retention decision.

#### Overlapping requests

The [PostgreSQL run](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50409432243) passed 1,128 app and subscription checks and 722 lifecycle checks, with no skips. [Ten two-session tests](release-host/family-concurrency.mjs) used real database processes and waited for confirmed lock contention. Concurrent invites allocated one seat, two accepts succeeded only once, and a committed cancellation, departure or approval withdrawal ended sharing. A rolled-back cancellation or departure allowed the waiting acceptance to finish. The disposable PostgreSQL server shut down after testing.

The expanded local lifecycle suite passed 726 checks and the grace suite passed 181. These overlap the GitHub run. The supervised test still needs a fresh eligible paid period, the regular app's confirmed Apple settings, an Apple-signed deadline and a physical iPhone result. On Staging at 17:24 Central all 21 receipts matched, with no active receipt, open checkout window, new alert or signed grace deadline.

### Family sharing and owner MFA on December 18, 2026

**Candidate verified in isolation.** [Source 9bb1950](https://github.com/rodriguezdiego326-max/the-way-app/commit/9bb19502bcd8ac1e6cfe35c88cc47f44f160bdab) passed [all three jobs](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50407488383). The regular job passed 1,115 app and subscription checks and 720 data lifecycle checks with no skips. It also passed type checking, the language contract, a normal web build using offline settings and separate comparisons of 134 Scripture and 67 cross-reference files. The two disposable Supabase stacks were removed. This source follows Build 363 and has no signed device result.

#### What the Family tests establish

- The [English and Spanish panel](../../src/components/family/FamilySubscriptionSeats.tsx) now offers a voluntary personal review request, status and confirmed withdrawal. It collects no birth date, document or free text. An account change, failed seat list or lost response stops further actions until a fresh read. The [nine UI checks](family-seat-ui.test.mjs) also cover duplicate taps, disabled builds and a slow response from a previous account.
- The [local Auth scenario](release-host/ask-local-auth.mjs) used password sessions, a separate reviewer with a real TOTP challenge, PostgREST and the local Edge runtime. An applicant could request only their own review. A missing independent check or missing second factor prevented approval. Only the synthetic reviewer attested to synthetic applicants. Two approvals produced two audit entries. An unrelated user saw no seat.
- The test supplied a synthetic Family purchase and simulated only the native build marker in the Family client. The [local handler](release-host/family-local-edge.mjs) accepts only the isolated CLI host, excludes Apple credentials and leaves new purchases disabled. The purchaser could invite only after both approvals. The recipient gained Deep Study only after acceptance and retained a Free personal plan. Removal and subsequent eligibility withdrawal each stopped shared access. Immediate reapplication was denied. Five of 16 Ask calls succeeded as intended with the simulated AI provider. An additional ended-session check was denied.
- The previous owner exception allowed creation using the role alone. The new regression failed before the change. The candidate requires current owner authority and a verified second factor for that exception. Ordinary authorized subscribers and accepted adults passed with their normal sessions. After withdrawal, new profiles and walks were denied while the existing household rows remained visible. The local tables model household membership and row access only. Production data and actual child records were never used.
- The [deletion rehearsal](release-host/deletion-local-auth.mjs) passed with the updated 14-module SQL package. It covered rollback, interruption after application cleanup, retry through the other session and preservation of the unrelated account.

#### Earlier Staging V2 comparison and rollback preparation

At 17:10 Central the read-only [Family report](release-host/family-readiness.sql) matched 19 of 22 functions. All 11 Ask and 16 ledger routines matched. The only seat was revoked. No Staging schema, account, attestation, seat, checkout setting or Apple configuration was changed.

| Outstanding difference | Candidate behavior |
| --- | --- |
| Seat acceptance | Lock the memberships first and recheck invitation status, expiry and both membership IDs in the final update. |
| Missing membership retirement trigger and function | End pending and accepted seats on departure or a change in membership identity or role. Rejoining cannot restore prior consent. |
| Family creation exception | Require MFA for privileged access while preserving household, session and ordinary entitlement checks. |

The [offline generator](release-host/staging-family-assembly.mjs) prepares an atomic update and the exact earlier definitions for rollback. The [rehearsal](release-host/staging-family.test.mjs) verified all 22 routines, trigger wiring and preservation of household, revoked seat and receipt fixtures. It rejected changed privileges, an incorrect target, open controls, active or pending seats, and a malformed trigger. A failed postcondition left the original definitions intact. These three checks passed in a separate 131-test local run that overlaps the GitHub suites.

| Generated output | SHA-256 |
| --- | --- |
| Forward | `1f3a4f2a7dab236d5db0d586efd66af2a27c6cab395a36b99bfc58b435e4e7ee` |
| Rollback | `a5e2aef7bd4ccbfbe80a5950df2c7a075bf2ce91042d65af4dd366b121276bda` |

The later Staging alignment above checked the installed household policies and trigger. Keep historical replay separate. Before customer rollout repeat the signed-in lifecycle on the final target with independent test accounts. Do not use a live rollback to restore a revoked seat. Independent evidence handling, privacy terms and reviewer coverage remain open. Neither the household role nor the request itself establishes adulthood. No automated approvals or reviewer interface were added.

**Apple checkpoint.** Staging remained Free. All 21 receipts matched, with no unexpired period, signed grace deadline, open checkout window or new monitoring issue. The last receipt remains excluded after refund. Continue the separate [Build 363 procedure](customer-sandbox/billing-retry/grace/README.md#physical-check) using the latest checkpoint and a fresh eligible paid Sandbox renewal.

### Signed-in Ask and account cleanup on December 18, 2026

**Verified in disposable Supabase projects.** The [Ask run](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50404562704) used [source fd438bd](https://github.com/rodriguezdiego326-max/the-way-app/commit/fd438bde95f5b90a3bfc729f9dd5392b4d6b129f). The [follow-up run](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50405391842) used [source 22a3b00](https://github.com/rodriguezdiego326-max/the-way-app/commit/22a3b000eff2b67225433ddb5c557554869ddccc). The follow-up passed 1,083 regression checks, 10 PostgreSQL tests, 12 HTTP and permissions checks, and 703 data lifecycle checks. A download timed out on the first attempt. The retry passed the pinned archive digest check. Type checking, language checks, the offline web build and comparison of 134 Bible and 67 cross-reference files passed. These runs use isolated Linux runners. No hosted account, paid provider, customer receipt or TestFlight build participated.

#### Ask with real sessions

The [client test](release-host/ask-local-auth.mjs) signed in two synthetic accounts across three sessions. It bundled the app's Ask service against the local Supabase SDK and called the API gateway and Edge Runtime. The [local entry point](release-host/ask-local-edge.mjs) restricted requests to the local service and supplied a fixed answer at the provider boundary. Consent checks, Auth, database sessions, reservation RPCs, PostgREST writes and MFA were real. The product, eligibility, seats and limits used test data.

- Five of 15 app requests succeeded as expected. The rest exercised denials, including disabled billing, a full daily allowance after token refresh, withdrawn consent, sign-out, deep study restrictions and shutdown. The client showed the expected English and Spanish messages. A separate request using the signed-out session also failed. The second session remained usable.
- A Family invitation alone did not provide deep study. Acceptance enabled it and removal ended it. The two accounts consumed separate allowances. The owner role needed a verified second factor. Removing that role immediately stopped privileged access.
- Five accepted requests produced five usage rows and five audit rows. The checks excluded account IDs, session IDs, question text and answer text. Direct log reads by the signed-in client failed. These checks do not establish anonymity or authorize retention.

#### Database versions and old installation scripts

The December 9 database fingerprint stopped the independent deletion suite before setup. The December 18 candidate differs in seven of 14 SQL modules covering revocation, refresh timing, grace, Family seat retirement, worker status validation and the checkout allowance query. The bootstrap is unchanged.

| Offline input | SHA-256 | Use |
| --- | --- | --- |
| December 9 package | `d550644492cf86bfadc2c8235c1c9eaeb19b0d1143ed433bf6c46ac30e72465c` | Replay historical scripts whose original preconditions prohibit any application trigger. |
| December 18 package | `5687ef9f7aa1a91fafc52bfe01499a0f2755307afbb0a2d8a1714b5544ddffab` | Earlier December 18 checks before the Family MFA change. |
| December 18 Family MFA package | `5dc3cbdd12d59c895a13a100a8a39be26f290e1319412f192241aa1998d111ce` | Current ledger, deletion and Family checks. |

The [offline fixture](isolated-ledger-fixture.mjs) checks the archive and the SQL inside it before using the historical package. The [version checks](ledger-generation.test.mjs) confirm that the earlier export seed and both earlier deletion scripts still refuse the current database with its Family trigger in place. No installation guard or trigger was disabled. The offline export bundle also supplies inert transcription settings at import time. Running all 254 affected checks first exposed 189 setup failures. All 254 subsequently passed and are included in the expanded suite.

Run `bash tests/subscriptions/release-host/check-data-lifecycle.sh` from the repository root with Node 24, locked dependencies and Python 3. The 703 checks include historical replay, account switching, requester-only export, retry, household transfer, ledger recovery and the current Ask counter. A historical replay passing does not make an old installer suitable for current Staging.

#### Interrupted deletion with real Auth

The [local deletion test](release-host/deletion-local-auth.mjs) ran in a second, empty Supabase project. It used the verified bootstrap, December 18 ledger, 59-table deletion extension with translation attribution, and current Ask counter. A [local-only bundle](release-host/deletion-local-edge.mjs) used the guarded staging handler with the local gateway address and the same SDK version. It required an administrator-marked fixture, a reserved test email domain and an active session. The production endpoint was unchanged.

| Interruption or caller | Result |
| --- | --- |
| Unmarked user or ended session | The endpoint refused the request. Both profiles survived and the audit count stayed at zero. |
| Late error writing the audit row | The app-data transaction rolled back. The profile, rate counter, two linked historical usage rows, daily allowance and both sessions remained. |
| Auth removal blocked by a temporary foreign key | The app-data step committed. The profile, rate counter and linked logs disappeared. The Auth user, two sessions and daily allowance remained. |
| Retry from the other session | After releasing the test hold, the retry removed the Auth user, both sessions and the daily counter. Both old credentials failed afterward. The other account retained its profile, counters, usage rows and sign-in. |

Two audit entries remained because both app-data transactions committed, including the explicit retry after the Auth error. A local cleanup retry after a confirmed server success follows a separate path and must never repeat the server request. The in-memory test also confirms that usage records without an account link remain. They need an approved retention policy.

The [expanded recovery run](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50405779175) on [b14193f](https://github.com/rodriguezdiego326-max/the-way-app/commit/b14193f2a731479634f4091f3976d61be67bf741) includes the original 703 checks plus 17 Edge and React recovery cases. The test now uses the actual **Retry device cleanup** control, waits for the asynchronous account switch and starts each scenario with independent app state. The focused 17 cases passed three consecutive runs locally. The expanded set passed all 720 checks locally and on GitHub with no skips. Count the 703 earlier cases only once.

**Scope still open.** Both local stacks were removed. Reconfirm the final hosted endpoint, active-session policy, database privileges, log retention and source approvals before launch. The real local Auth result does not establish hosted configuration or iOS Keychain behavior. The Apple test continues independently on Build 363. Its next eligible attempt requires a fresh Sandbox period after the configuration window. Keep checkout closed between tests.

At 16:55 Central the [Build 363 observation](customer-sandbox/billing-retry/grace/observe.sql) still excluded the refunded period. All 21 receipts matched uniquely. No active receipt, signed grace deadline, open checkout window or pending recovery proof was present. The Staging alert was quiet, with no new reviews. All ten functions, seven billing snapshots and receipt and daily usage digests matched the earlier inventory. The grace table, service routines and private reader retained their restricted access.

### Ask privacy and database checks on December 18, 2026

[Candidate f6728d5](https://github.com/rodriguezdiego326-max/the-way-app/commit/f6728d59cc052b98f42545c59f7b9a0e9391d8a5) removes an unnecessary copy of the account ID from optional usage records. Previously the handler wrote it into `session_id`. The [regression test](release-host/ask-session-checks.mjs) failed on that identifier before the fix and passed after it. The account still controls consent, the request counter, daily usage and Family eligibility. Existing records and deletion rules are unchanged.

[Database qualification](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50403202326) passed 1,083 regression checks, 10 PostgreSQL tests and 12 HTTP and permissions checks without skips. Some cases repeat across engines. The regular app passed type checking, language checks and offline packaging. All 134 Bible files and 67 cross-reference files matched. The 1,083 regression checks also passed locally.

The suite runs the [actual handler](../../supabase/functions/the-way-intelligence/index.ts) through PostgREST and PostgreSQL. From the repository root on a Linux x86-64 runner with locked dependencies, Node 24, PostgreSQL 16, curl and xz, run `bash tests/subscriptions/release-host/ask-http-ci.sh` as a non-root user. The script checks the archive digest before extracting PostgREST 16.8. The disposable servers use private Unix sockets. Authentication responses and AI generation are simulated. The fixture uses temporary credentials, synthetic users and test limits. No Apple request is made.

| Check | Observed behavior |
| --- | --- |
| Request races | Two inserts or two conditional updates from the same initial balance permit one generation. A lost daily reservation reply consumes one attempt without retrying or generating. |
| Access | Consent withdrawal stops the request before a counter write. Expired, mismatched and deleted sessions cannot spend the daily allowance. Another valid session still works. |
| Day and Family | Yesterday's full counter stays intact while today's allowance is consumed. This uses seeded UTC dates. No live midnight transition was observed. An invitation alone grants no deep study. Acceptance activates it and revocation ends it in both sessions. The buyer spends no attempts. |
| Optional logs | The [HTTP tests](release-host/ask-postgrest.mjs) use the original column definitions with restricted grants. A success writes one usage and one audit row. Neither includes the fixture account, session, question or answer. A denied upgrade adds neither. Anonymous and signed-in client roles cannot read or create entries. The service cannot read provider values or write user or session IDs. |
| Readiness | The [catalog report](release-host/ask-service-readiness.sql) flags client access, service access beyond the permitted insert columns and missing write privileges. It is read-only and checks no customer data. |

**Remaining work.** Staging lacks the customer Ask endpoint and both optional tables. The isolated rehearsal below predates the privacy fix. Keep operational data collection pending review of retention, deletion, authorized diagnostics and possible correlation by query ID, source IDs and timestamps. Legacy account-linked records still need deletion coverage. Test a real authenticated session against the final hosted code using a nonbillable provider before enabling enforcement.

**Apple and Staging at 16:35 Central.** The [history report](customer-sandbox/billing-retry/grace/history.sql) paired 21 receipts uniquely, with no active period, signed grace deadline or pending recovery proof. The separate Staging watch was quiet and Free. No new review appeared. Six quarantined notifications and three refresh reviews remain. The seven snapshots, usage and receipt digests and ten deployed functions still matched the pre-rehearsal inventory. Checkout stayed closed. Keep the [Build 363 test](customer-sandbox/billing-retry/grace/README.md#physical-check) separate.

### Hosted Ask rehearsal on December 18, 2026

**Passed with synthetic callers and a simulated provider.** [Source 77b5b26](https://github.com/rodriguezdiego326-max/the-way-app/commit/77b5b2645210ac9433ffaea7782f847de52b9ea8) ran in a temporary JWT-protected Staging V2 function. The [regression run](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50401794844) passed 1,083 checks plus 10 PostgreSQL tests. The same 1,083 checks passed locally.

The [rehearsal builder](release-host/ask-rehearsal.mjs) bundled the real Ask handler, client and reflection code. The live adapter allowed six fixed Staging API requests. It returned disabled billing, no active session, no checkout limits, no matching profile or rate counter, and a disabled reservation for a random nonexistent account. No account data was returned. A request without the temporary challenge returned HTTP 403.

The authorized request returned HTTP 200 with 28 checks over 19 simulated client requests. The tests exercised sign-out, consent, throttling, daily exhaustion, restricted deep study, unavailability, a lost reply, logging failure, Spanish fallback and a disputed reflection. The harness simulated three provider calls. No request reached a paid provider. Positive reservations, sign-in and telemetry persistence were simulated.

| Staging V2 check | Result |
| --- | --- |
| Source | The 157,242 deployed bytes matched the local assembly, SHA-256 `936f26cb16d81be62296f0077ac02e98dd52441547b29eb9cf79b0596e6e1171`. New runs require a fresh challenge and expiration. |
| Continuity | At 16:28:52, 16:29:41 and 16:30:32 Central, all seven [billing snapshots](release-host/checkout-continuity.sql) matched by count and digest. The 1,007 daily usage rows and 21 regular Sandbox receipts also matched by digest. |
| Isolation | Four accounts, 27 sessions, no rate buckets, no checkout windows and no signed grace rows throughout. Release, binding, enforcement and grace stayed disabled. |
| Cleanup | Removed the temporary function. All 10 existing functions retained the same IDs, versions, verification settings, timestamps and bundle hashes. |

**Still open.** Qualify a real signed-in session through the deployed customer path, with separately isolated writes and a nonbillable provider. Check revocation, consent withdrawal, shared Family access, UTC rollover and cleanup. Review telemetry retention and commercial source approvals separately. The rehearsal did not install the customer Ask endpoint or test a signed iPhone build.

### Daily Ask attempts and Today’s Walk on December 18

[Daily allowance checks](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50400085364) passed 1,048 suite checks and 10 separate PostgreSQL tests on [2a215b7](https://github.com/rodriguezdiego326-max/the-way-app/commit/2a215b7f84395445545ba4c4102d6646df2ed74d). Run the two commands below from the root with locked dependencies. The second requires PostgreSQL server and client binaries and permission to create a local Unix socket.

```sh
bash tests/subscriptions/customer-sandbox/billing-retry/grace/check-candidate.sh
bash tests/subscriptions/release-host/ask-rate-postgres.sh
```

The [daily tests](release-host/ask-daily-concurrency.mjs) use the real handler and reservation routines with synthetic identities, short-term admission and generation. The in-memory database serializes queries. The PostgreSQL run holds the first transaction until the second session is waiting on its lock. One generation wins the first attempt under a one-attempt cap and the last under a five-attempt cap. Rolling back gives the waiting session the attempt. A lost reply after commit can consume the attempt without generating an answer. Both limits are test inputs. Prior-day usage stays intact. The shared adult keeps a separate count and loses deep study on seat revocation.

**Follow-up candidate.** Each access request has a five-second deadline covering headers and JSON. No retry follows an ambiguous counter write. Check authentication failures separately from outages. Today’s Walk uses the same daily allowance as Ask. The client requests a corrective response only when the server explicitly permits an unmetered retry. A response recommending human support does not trigger correction. An unsuccessful correction must leave the saved reflection intact. Test both languages and old-server responses before distribution.

**Hosted scope at the earlier checkpoint.** At 16:18 Central the Staging V2 catalog matched consent and the short-term counter. Usage, audit, three citation tables and the noncommercial cache were absent. The [later rehearsal](#hosted-ask-rehearsal-on-december-18-2026) used synthetic callers and a simulated provider. Qualify the signed-in customer endpoint before activating any limits. Check actual session revocation, consent changes, the UTC boundary, simultaneous requests and Family revocation. Do not infer hosted behavior from a local connection test. Keep Build 363 on the separate Apple grace track.

### Ask limits and checkout on December 18

**Candidate only.** Keep all activation flags unchanged. The draft [usage limits](release-host/usage-family-api.sql) and synthetic test values do not establish the offer. Approve the prices, actual benefits, costs and daily attempt counts together before setting any commercial configuration.

| Plan or path | Candidate behavior |
| --- | --- |
| Free | Standard questions can use the Free daily allowance. Deep study requires additional access. Reading, prayer and existing data remain independent of this purchase flow. |
| Personal Plus | Standard and deep study questions use one Personal Plus allowance per account. |
| Family purchaser | The purchaser uses the Family allowance. Monthly and yearly intervals have the same daily rule. |
| Eligible shared adult | An accepted eligible adult otherwise on Free uses a separate Personal Plus allowance. Confirm household eligibility before advertising shared access. |
| Owner and complimentary | The server resolves these separately. Their limits and personal usage stay out of the checkout response. |

The [Ask handler](../../supabase/functions/the-way-intelligence/index.ts) checks consent and short-term rate limits separately. The [subscription check](../../supabase/functions/the-way-intelligence/subscriptionGate.ts) bypasses daily reservation for safety support or disabled enforcement. When enforced, an accepted reservation consumes one attempt even if the answer fails. Changing plans preserves the counter for the same account and UTC day. The [client](../../src/lib/intelligenceService.ts) distinguishes daily exhaustion from a temporary rate limit, restricted deep study, missing consent and unavailable access. The client sends a single request. The server can retry generation within its configured retry count. Authentication failures and provider throttling stop retries.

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

**Staging V2 database result, December 18 at 15:26 Central**

The [original offline rehearsal](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50386911801) used synthetic Auth responses, a disposable database and the development answer provider. At 14:58 Central, Staging matched only the two session checks. Seven functions were missing and the service role could call both older reservation functions directly.

The [qualified change](https://github.com/rodriguezdiego326-max/the-way-app/commit/410520a93c7ca439462cb3ce630d99e362216bf3) passed [1,009 automated checks](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50391333771). Staging V2 migration `20261218212601` installed the seven functions and the private grant table and revoked both direct service paths. The stored 16,108-byte SQL statement matched the tested forward digest. The following checks passed again at 15:31 Central.

| Check | Result |
| --- | --- |
| [Read-only Ask report](release-host/ask-readiness.sql) | All 11 signatures, bodies, return types, execution permissions, search paths and definer modes matched. |
| Private grants | Row-level security on, zero grant rows and no direct table or column privileges for anonymous, signed-in or service roles. |
| Role checks in read-only transactions | A random synthetic subject with the authenticated database role saw no owner, subscription or translation access. Service calls returned no checkout limits and a disabled reservation. This did not exercise a live Auth session. |
| [Billing ledger](release-host/ledger-readiness.sql) | All 16 functions matched. All 1,173 rows across 28 billing tables retained the same counts and ordered hashes. Checkout window closed. Billing, grace and premium enforcement remained disabled. |
| Sandbox | Free, 21 matched receipts, zero active periods and no signed deadline. The refunded receipt stays excluded. Six notification reviews and three refresh reviews remain on record. No new alert. |

The [offline generator](release-host/staging-ask-assembly.mjs) produces the following checksums at the qualified commit.

```sh
node tests/subscriptions/release-host/staging-ask-assembly.mjs forward | sha256sum
node tests/subscriptions/release-host/staging-ask-assembly.mjs rollback | sha256sum
```

| Direction | SHA-256 |
| --- | --- |
| Forward | `2ca0fb1fd136744f039fd6c160043482a898aca78ff7dc1e153c30c741673e62` |
| Rollback | `182ed443813f5630975110a1c95330b3579dbce7d49a623e156723022db42c5b` |

Rollback was tested only in a disposable database. It restores both prior service grants. Use it only for recovery after reviewing that consequence, confirming the grant table is still empty and verifying the staging fingerprint, inactive controls and idle workers. Any mismatch must halt the operation. Repeat the permission report and compare the billing evidence with the baseline afterward.

### Ask service readiness on December 18

**Candidate only.** [Source b9dcf29](https://github.com/rodriguezdiego326-max/the-way-app/commit/b9dcf2902f1b2fde22c8de54407732b57eecacb5) passed [1,012 checks](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50392329126) with no skips, app type checking, language checks and offline packaging. All 134 Bible and 67 cross-reference files matched. The server and client changes are separate from Build 363. No paid provider request, deployment of the Ask endpoint or Apple operation took place.

- Public health checks return `provider_check: not_run`. They make no provider request and establish liveness only. Any monitor expecting the old connection result must treat the new value as untested.
- The [handler tests](release-host/ask-session-checks.mjs) simulate denied credentials, provider throttling, malformed responses, errors and failed validation. Provider failures use fixed codes in diagnostics. Every answer must pass validation, including a local fallback. If both fail, the service returns 503. The [client checks](release-feature-access.test.mjs) reject missing or failed validation and strip legacy provider diagnostics before history storage. The candidate identifies fallback guidance in English and Spanish. Existing messages were left untouched.
- An unavailable short-term rate check blocks paid calls before daily reservation. An ordinary exhausted bucket returns 429. A storage outage still permits local safety guidance after authentication and consent. The update compares the previous timestamp and balance and checks the returned row. Verify concurrent writes against the target database before rollout.

**Hosted baseline at 15:31 Central.** The [service inventory](release-host/ask-service-readiness.sql) checks catalog metadata without reading questions or account rows. Staging V2 has the consent columns on profiles. Its ten deployed functions do not include `the-way-intelligence`. Seven supporting tables were absent at this checkpoint. The subsequent Staging update below adds the request counter.

| Area | Next check on an isolated host |
| --- | --- |
| Request guard | Confirm one unique bucket per identifier and endpoint, numeric token precision and service-only writes to `rate_limit_buckets`. Exercise simultaneous first requests, two updates of the same balance and a lost write. Confirm only the winning request can reach paid generation. |
| Usage and audit | Verify `ai_usage_log` and `audit_trail` permissions, successful inserts, retention and deletion coverage without logging question text or raw errors. |
| Citations | Check `library_authors`, `library_sources` and `source_chunks` against approved content and the commercial rights filter. Test absent and unapproved sources. |
| Cache | `retrieval_cache` is bypassed when commercial rights enforcement or production billing is active. Keep it outside the commercial rehearsal. |

A catalog match cannot establish runtime behavior. Verify the endpoint with a controlled offline provider first. Repeat the signed-in user, MFA, revocation, Family and reset checks above. Keep checkout and commercial controls paused pending the required approvals and independent release checks.

### Ask request limits and commercial sources on December 18

**Staging V2 at 15:46 Central.** Migration `20261218214600` installed an empty request counter for the isolated Ask rehearsal. Its 11,826-byte statement matched the [tested source](https://github.com/rodriguezdiego326-max/the-way-app/commit/e3e0e1a14829bf9d51ef2ab776d0dd661b5de191). The handler and client changes remain on the candidate branch. The installed Build 363, Apple settings, paid subscriptions and live provider were unchanged.

| Evidence | Result |
| --- | --- |
| [First qualification](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50394687672) | 1,019 suite checks passed. Four concurrency cases passed again with independent PostgreSQL connections. |
| [Access and cleanup](release-host/staging-ask-qualification.mjs) | Hosted row-level security is on. Anonymous and authenticated clients have no direct access. The service can read and insert the four request fields and update only balance and time. A foreign key removes the counter on profile deletion. The actual deletion and rollback tests used disposable profiles only. |
| [Concurrent requests](release-host/ask-rate-concurrency.mjs) | Four simulated requests read the same initial state. With an empty account and again with one token left, one request reached the simulated provider. The others stopped before daily reservation. A lost write reply can spend one short-term token. It never triggered a daily reservation or a provider call in the rehearsal. |
| Refill and precision | The stored balance must match the requested deduction to six decimal places. The tests verified a denial at 5,999 ms, admission at 6,000 ms and fractional credit at 6,001 ms. These are short-term controls independent of the daily subscription allowance. |
| Hosted checks | The [service inventory](release-host/ask-service-readiness.sql) matched consent and rate control. Read-only service-role query plans accepted the read, insert and conditional update. The read and update used the primary key index. No hosted write to a counter was attempted. |
| Billing isolation | All 11 Ask and 16 ledger checks matched. Ordered hashes and counts for 1,173 rows across 28 billing tables remained unchanged. Checkout, binding, grace and premium enforcement stayed off. |

**Reproduction and recovery.** Run these from the repository root. The [PostgreSQL script](release-host/ask-rate-postgres.sh) creates and removes its own socket-only local database. The [SQL generator](release-host/staging-ask-rate.mjs) prints SQL without connecting to Staging. Pin the tested commit before comparing checksums.

```sh
bash tests/subscriptions/release-host/ask-rate-postgres.sh
node tests/subscriptions/release-host/staging-ask-rate.mjs forward | sha256sum
node tests/subscriptions/release-host/staging-ask-rate.mjs rollback | sha256sum
```

| Direction | SHA-256 |
| --- | --- |
| Forward | `4d320cbc250107fa0d211bb14c0a7b72a7018681769913f196edd8f0d7414443` |
| Rollback | `9fed2f8d9c330c02e10242bb55ab28dc518a37118e4387f7e6ae63cd28e0d76c` |

The rollback refuses a populated table, an open checkout window, unexpected permissions or dependencies. Inspect the schema and only use this rollback on the unchanged, empty Staging fixture. Never empty a counter to make rollback possible. The table accepts only the intelligence endpoint and canonical profile identifiers. Review any shared limit table separately before production integration.

**Commercial sources.** [Candidate 4e30cfc](https://github.com/rodriguezdiego326-max/the-way-app/commit/4e30cfc0592461cc8ccc00c499316f471d7d1425) passed [the combined run](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50395256381) with 1,025 suite checks plus four PostgreSQL repetitions. The [six source tests](release-host/ask-source-qualification.mjs) use the real empty commercial approval list and a separate test bundle with fictional approvals. With either commercial control enabled, the empty list results in no library or cache reads. For an approved test work, only the source identifier, verification flag and topic tags are requested from matching passages. Unmatched works, invalid clearances, changed editions and unverified matches cannot supply citations. Matching metadata cannot establish the accuracy of an answer or confer commercial rights.

**Hosted work at the earlier checkpoint.** The customer Ask endpoint was absent. See the [later database checks](#ask-privacy-and-database-checks-on-december-18-2026) for isolated evidence. Recheck those cases on the authenticated hosted path before enforcement. The usage and audit tables remain absent. Confirm their data minimization, retention and deletion behavior before collecting records. Three citation tables and the noncommercial cache are absent. Keep the commercial cache bypass and empty clearance list until reviewed evidence permits a change.

**Logging compatibility review.** The [Ask writer](../../supabase/functions/the-way-intelligence/index.ts) sends the verified account ID as `session_id`, estimates tokens by dividing character counts by four and sends `request_latency_ms`. The [administrative reader](../../src/lib/productionEngine.ts) uses `latency_ms`, and the [existing types](../../src/lib/productionTypes.ts) describe a different audit format. A failed usage read can display as zero. The [base export](../../src/lib/dataExport.ts) and [additional personal selections](../../src/lib/dataExportPersonal.ts) do not explicitly select the new counter. Before activating telemetry, reconcile field types with the deployed schema, verify requester scope and decide how these records should be handled in export and deletion. Never make a service table readable by app clients to fix an administrative display. No telemetry collection, retention period or export scope was changed here.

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
