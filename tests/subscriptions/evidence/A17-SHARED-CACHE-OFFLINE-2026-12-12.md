# A-17 shared-household export and temporary-file disposal — December 12, 2026

**Implemented and validated offline; full A-17 remains BLOCKED.** The Privacy
screen now prepares version 2 exports that include the same four shared Family
categories for a current OWNER or ADULT member. Native export files have an
explicit disposal lifecycle, with English/Spanish cleanup-failure recovery.
**994/994 Node tests and 11/11 Python tests passed; zero failed, skipped,
cancelled or TODO cases.** No workflow, hosted operation or signed build ran.

Branch: `codex/staging-v2-security`. Base:
`2570a7bda46331de2cfd1ce296de7f8b5e8f92f2`. The containing commit identifies this
candidate. The [machine-readable evidence](A17-SHARED-CACHE-OFFLINE-2026-12-12.json)
records exact commands, all 67 Node test files, source/log digests, unchanged
protected files, installed plugin source, trigger audit and remaining gates.

## What changed and why

The original collector selected households by ownership. Run 17 consequently
exported zero Family rows for C even though current household RLS allowed C to
read A's four shared categories. Version 2 reads only the requester's membership
using an explicit four-column projection, validates OWNER/ADULT role and household
identity, and retrieves the matching profile, members, walks and prayers through
ordinary SELECT requests. Each request still obeys server RLS. No database
policies, grants, migrations or deployed functions changed.

Membership is checked again before publication. Removal, role changes, household
changes, malformed results, failed reads or account changes invalidate the whole
file. No membership roster, inviter identity, invitation code or other adult's
personal records is exported. Existing allowlists and pagination/count/size/page
limits remain. The local PostgreSQL fixture proves C receives A's shared Family
rows, excludes B, and loses those rows after membership removal. Auth is synthetic
in that local test; this is not a hosted authentication claim.

The version 1 `exportUserData` entrypoint remains available to the historical
runner. The screen uses `exportUserDataWithSharedHouseholds`, whose manifest has
`schema_version: 2` and `household_scope: current_owner_or_adult_membership`.
There are still 20 exported categories. A compatibility check confirms the old
file checker rejects this new manifest. Run 17, its source, original receipt,
fixture-installation record and 122-case meaning remain unchanged. Validating an
old receipt requires its original source; neither its hashes nor its expectations
were rewritten to make the new code appear live-qualified.

Previously, native delivery wrote a Cache file and never explicitly removed it.
The candidate now removes its own file after sharing completes or is cancelled,
and after write/stat/share failure or a cancelled preparation. Cleanup is
serialized. A sweep at launch, foreground return and before a new delivery
removes abandoned files with the exact historical/current export filename format.
It does not recurse or touch recordings, Documents, secure storage, accounts or
secrets. Active writes/shares are excluded, so a late cancelled write cannot
remove the next account's file. The source of an open share remains until the
share promise settles; sign-out cannot recall an already delivered copy.

Only Capacitor's documented missing-file error makes deletion idempotent.
Other cleanup failures produce a fixed safe message and block another file write
until cleanup succeeds. Both languages explain recovery. Native errors, file
contents and paths are never logged. On web, object URLs are revoked even when
creating the download link or initiating the download fails. This is file
unlinking, not a claim of secure physical erasure or control over saved copies.

## Verification

| Check | Verified result |
| --- | --- |
| Selected security/subscription Node regression, 67 files, Node 22.24.0 | 994/994 PASS; zero failed/skipped/cancelled/TODO |
| Shared-household cases, included above | 25 PASS, including actual local PostgreSQL RLS and revocation |
| File/cache cases, included above | 23 PASS with mocked native plugins; races, interrupted files, failures, cancellation and web URL disposal |
| Actual Privacy screen cases, included above | 12 PASS, including both languages and cleanup recovery |
| Staging iOS static Python checks | 11/11 PASS; no native build |
| TypeScript | PASS, no emission |
| Repository ESLint | Zero errors; seven pre-existing warnings in unchanged files |
| Changed application and JavaScript files | Zero lint errors/warnings; five changed JavaScript files pass syntax checks |
| Language contract | PASS |
| Local Vite release-mode web compilation | PASS; existing large-chunk warning; no deployment |
| Built entrypoint | New manifest, membership and cleanup implementation present; development-only Phase 10 screen excluded |
| Historical checker compatibility | Version 1 file checker refuses a version 2 manifest |
| Diff/privacy review | Allowed paths only; credential-pattern scan PASS; original evidence and security configuration byte-identical |

The Node network guard was preloaded and inherited by Node subprocesses. It is
an in-process guard, not an OS sandbox. All provider, delivery and credential
values used by tests are synthetic. The tests neither log in to staging nor
refresh tokens, invoke privileged APIs, operate checkout or contact production.
No test results were inferred from a green workflow.

Intermediate verification found a mock that reported “file absent” without
modeling its removal; the mock was corrected. Narrowing the membership projection
also exposed TypeScript's select-string inference; the provider result now enters
an explicit unknown-value boundary and retains all runtime validation. Review
then extended web URL cleanup to link-creation failures. Final tests cover the
corrected source. No security expectation was weakened.

## Remaining gates and next work

This closes the **offline shared-household/cache implementation milestone**. It
does not implement all account records. Bible annotations/progress, additional
personal Walk/Prayer/REACH updates, preferences, server transcripts and other
records in the [privacy inventory policy](../staging-export/privacy-inventory-policy.json)
remain outside these 20 categories. Protected billing/communication/audit subject
projections, third-party content, device media and provider retention require
separate scope and retention decisions. Sequential reads are not a database
snapshot, and a final membership recheck cannot eliminate all later changes.

The current iPhone recovery builder permits profile reads but rejects the other
export tables. It must not be used to claim a working export build. Prepare a
separate reviewed export-only native request policy, source-bound expectations,
and a subsequent-run procedure before requesting a signed V2 device candidate.
The old never-signed-in preflight and installed seed cannot be replayed, and the
`fb75fa9` one-run approval is consumed. No new workflow or build is authorized by
this record. Complete omitted subject-owned projections first, while keeping
service/media decisions explicit; then qualify the reviewed V2 candidate with
fresh approval and physical iPhone save/reopen, cancellation, account-switch and
interruption/cleanup evidence in both languages.

| Gate | Status |
| --- | --- |
| A-03 | BLOCKED: expiration-specific Edge diagnostic remains unverified; Supabase SU-592932 |
| A-14 | Prior scoped Run 16 PASS unchanged |
| A-17 bounded version 1 | Prior [Run 17](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/48948331547) PASS unchanged |
| A-17 version 2 shared/cache path | Offline implementation PASS; hosted/device NOT RUN |
| Full A-17 / current V2 Stage A / Apple StoreKit / production membership release | BLOCKED |

## Files and synchronization

Application: `src/lib/dataExport.ts`, `src/lib/dataExportFile.ts`,
`src/lib/nativeInit.ts`, `src/screens/PrivacyCenterScreen.tsx`.

Tests: `data-export-shared.test.mjs` (new), `data-export-delivery.test.mjs`,
`data-export-fixture.mjs`, `data-export-ui.test.mjs`, and
`staging-export/sql-fixture.mjs`, all under `tests/subscriptions`.

Records: this report and JSON companion; `RELEASE-GATES.md`,
`STAGING-EXPORT-RUNBOOK.md`, `STAGING-EXPORT-HOSTED.md`,
`STAGING-EXPORT-CI-SETUP.md`, `BILLING-PRIVACY-RETENTION-DRAFT.md`, and
`staging-export/privacy-inventory-policy.json` under the same directory.

All 19 isolated-branch, 19 integration-branch and 11 main-branch workflow files
were audited. Their push filters exclude the isolated branch; there was no open
PR from it and no automatic Codemagic trigger. Only the isolated branch is
eligible for this synchronization. Main and integration remain unchanged; the
remote commit/tree/file bytes and zero new Actions runs are verified after sync.
No production configuration, dependency, pricing, checkout, recovery-build
request policy, workflow or original qualification evidence changed. No account,
secret or hosted fixture was deleted.

Provider references: [Filesystem v8](https://capacitorjs.com/docs/v8/apis/filesystem)
and [Share v8](https://capacitorjs.com/docs/v8/apis/share), plus the installed
package source digests in the JSON evidence. iOS share completion/cancellation
was checked in the installed Swift implementation; actual device behavior remains
unverified by this milestone.
