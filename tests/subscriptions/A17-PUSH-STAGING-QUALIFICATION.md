# A-17 push export staging qualification

The v4 candidate adds requester-only push registration and delivery history to the existing 48 export categories. The installed iPhone Build 296 still uses v3. This qualification does not change the app, enable push delivery, or establish full A-17 or production release readiness.

## Prepared scope

- Target only SOLAPATH Staging V2 (`axlfbhiedcrefyffmfvs`).
- Preserve all 70 existing base tables and their 1,160 rows by comparing complete row fingerprints before and after installation.
- Add the reviewed two-table schema and no-argument projection RPC in one guarded transaction.
- Insert 1,007 disabled synthetic registrations and 1,009 synthetic delivery rows. Two crossed-owner deliveries must remain invisible.
- Account A must export all 1,005 of its registrations and all 1,005 of its deliveries despite the API's 1,000-row setting. Accounts B and C each receive one of each.
- Use the three existing synthetic accounts and existing repository secrets. No account creation, password changes, refresh requests, administrator API, provider sends, or production operations.
- Run one manual workflow at an exact reviewed commit on `codex/a17-push-export-v4`. The runner signs out each acquired session and checks that its bearer can no longer call the RPC.

## Local validation

On December 12, 2026, all 422 tests passed with the offline network guard, including 38 new hosted-run harness tests. The exact installer and independent verifier succeeded in a local PostgreSQL-compatible fixture. The checks cover source/branch/dispatch guards, exact 50-category exports, row-limit coverage, forbidden direct table reads, cross-account arguments, cleanup, provider failures, malformed receipts, and data/grant drift. Six new JavaScript modules passed lint with zero errors or warnings; the workflow parsed and `git diff --check` passed.

Local synthetic Auth is test-harness evidence only. Hosted evidence requires an independently verified installation record, fresh Auth/API preflight, a genuine provider-issued token run, and a separate server-side cleanup check. The installation record must precede the manual run and bind the runner's source files and exact SQL hashes.

## Current status

Installed in staging by migration `20261212193849_a17_push_export_v4_fixture_extension`, from source `3cfdb56ecf879f7284003e0db63a9cfd54f88f14`. The independent read-only verifier passed; all existing rows, catalog, and authority functions matched. At 19:39:21 UTC on December 12, 2026, the server had three users and zero sessions, refresh-token rows, MFA factors, or app administrators. All 1,007 registrations were disabled. The preinstallation baseline and source-bound installation record are in `evidence/A17-PUSH-PREINSTALL-BASELINE-2026-12-12.json` and `evidence/A17-PUSH-INSTALLATION-2026-12-12.json`. Genuine Auth qualification remains pending.

The 15 retention decisions, physical-device cache verification, A-03 expiration attribution, and any other previously open release gates remain separate. This milestone does not close them.
