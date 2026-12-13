# A-17 communication preference export candidate

Current: combined v8 hosted qualification passed Run 118. See [COMBINED-HOSTED-QUALIFICATION.md](COMBINED-HOSTED-QUALIFICATION.md). Signed/native/device qualification remains pending; earlier status notes below are historical.

Full v8 app integration is implemented and tested offline; see [APP-INTEGRATION.md](APP-INTEGRATION.md). Combined hosted/native/device qualification remains pending.

Current status: **bounded staging RPC qualified**. See [HOSTED-QUALIFICATION.md](HOSTED-QUALIFICATION.md), the original hosted receipt and independent postcheck record. The following sections preserve the earlier preparation/offline milestone.

## Historical milestone record

December 13, 2026. Offline implementation only; no installed RPC, app category, hosted fixture write or new TestFlight build. Build 312 remains unchanged.

## Implemented projection

The no-argument export_preferences() function resolves the account from Auth, validates subject/role/session/expiry claims, checks the corresponding nonexpired session and existing unbanned, nondeleted, nonanonymous account, and returns only existing preference rows. Account/session rows are share-locked for the transaction. Token and session time limits are checked again before returning.

Output: schema_version 1 and communication_preferences containing channel, opted_in and updated_at, ordered by channel. The verified primary key and channel constraint bound output to three rows, so this category needs no pagination. Explicit false values remain false. Missing preferences remain absent, with no fabricated consent choices or dates. No account IDs, tokens, enrollment details or message content are exported. There is no arbitrary-subject argument.

adapter.sql reproduces the reviewed preference table's columns, defaults, key, foreign key, channel constraint and RLS/table-grant restrictions. It expects an Auth schema and intentionally excludes production communication workers and consent side effects. It is an offline adapter, not a drop-in deployment migration. projection.sql installs only into a candidate schema and grants function execution to authenticated; it does not grant direct private-table access.

## Validation

`node --test tests/subscriptions/communication-preferences/test.mjs`

Five test groups passed; focused ESLint passed. Coverage includes exact A/B/empty-account output, false values, field exclusions, missing/malformed/expired claims, foreign sessions, revoked and expired sessions, banned/deleted/anonymous/missing accounts, anonymous/service-role access denial, denied private-table reads/writes and nonexistent arbitrary-subject RPC signature. Repeated exports leave every preference row unchanged and produce zero mutation-canary events.

Tests use PGlite and synthetic Auth functions/claims. They verify SQL logic, not JWT signature validation, live provider enforcement, simultaneous revocation, HTTP transport, app integration or physical-device behavior. The mutation canary establishes absence of table writes in the fixture; it does not claim the actual production trigger bodies were executed. Only this new candidate was tested in this milestone; the separate contributor candidate retains its prior 19-test result.

## Live metadata and source review

Read-only main-project metadata at 6:16:07 a.m. Central confirmed RLS enabled, no table policies, and explicit table grants returned only for postgres. Three row triggers fire after DELETE or UPDATE OF opted_in: communication_email_revoke_preference, communication_pilot_revoke_consent and communication_publication_revoke_consent. Reviewed migration bodies revoke enrollment/receipt consent; the export uses SELECT and invokes no preference setters. Metadata is recorded in metadata-review.json with source hashes. Role inheritance, schema privileges and provider routing still need hosted verification.

No user rows or source/message content were read from the main project. No consent change, enrollment, dispatch, retention change or database write occurred.

## Next: bounded staging integration preparation

Prepare a staging-only installation and test plan bound to axlfbhiedcrefyffmfvs, explicitly excluding main project tmdozaxdvammarxsxjai. Check that the table is still absent, verify actual Auth columns/roles and the existing Build 312 export contract, then add only the scoped table/projection and synthetic fixtures needed for qualification. Do not install production dispatch workers, copy user preferences or replace existing export behavior. Verify denied direct grants, exact A/B/empty output, real authenticated requests, session revocation, unchanged consent, safe collection and temporary-file cleanup before qualifying a new app category.

All 69 prior subject-response candidates remain open at hosted/delivery scope, plus the additional owner onboarding request relation, four contributor cases, six provider/storage scopes and 15 retention decisions. This implementation advances one candidate offline and does not close it.

Staging preparation now exists in prepare.mjs, install-manifest.json and STAGING-HANDOFF.md. Eight combined offline tests pass and the real v7 baseline was verified read-only. The packet remains unapplied; the dedicated authenticated runner and independent post-install verifier are next.

Runner/verifier milestone: 13 offline test groups pass, including 16 synthetic client checks within one test. Read RUNNER-VERIFIER.md for the configuration trust boundary and remaining protected-workflow integration. No genuine hosted Auth result is claimed.
