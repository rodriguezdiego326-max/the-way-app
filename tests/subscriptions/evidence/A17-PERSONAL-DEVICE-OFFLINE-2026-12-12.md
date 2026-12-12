# A-17 personal records and export device preparation — December 12, 2026

**Completed offline. Full A-17 and production membership release remain BLOCKED.**

Branch: `codex/staging-v2-security`. Base: `24803949b7030fe087c6efee47b860fbf1377268`.
The commit containing this record identifies the final candidate source. The
[machine-readable record](A17-PERSONAL-DEVICE-OFFLINE-2026-12-12.json) binds the
source files, full test command, test-log digests, schema and unsigned web outputs.
The [implementation and next procedure](../STAGING-EXPORT-PERSONAL-V3.md) describes
exact scope, how to reproduce the offline packages and the remaining approval gates.

## Delivered

- Version 3 exports 48 listed categories: the original 20 plus 28 reviewed personal
  and household categories, with explicit new field projections, actual primary
  keys, type checks, parent ownership and a final Auth/membership recheck.
- An independently reviewed projection contract and synthetic PostgreSQL fixture
  test all three actors, 37-row provider pagination, isolation, failure handling,
  private-field stripping and column-level permissions.
- A source-locked schema package adds 27 export tables and one foreign-key
  dependency, plus narrow read access to existing walks. It has not been applied.
- A separate export-only entry and offline builder use memory-only sessions,
  original-bearer Auth verification, strict staging request rules and the actual
  English/Spanish export/file-delivery UI. The unsigned web build uses synthetic
  configuration. No native app or TestFlight build was produced.

## Verification

| Check | Result |
|---|---|
| Full Node regression, 70 files, Node 22.24.0 | **1,094 passed; 0 failed; 0 skipped; 0 cancelled** |
| Python staging/build guard tests | **11 passed** |
| New personal collector suite | 51 passed, included above |
| New schema/package suite | 18 passed, included above |
| New device transport/build suite | 29 passed, included above |
| English/Spanish Privacy UI suite | 14 passed, included above |
| TypeScript | PASS |
| Repository lint | 0 errors; 7 pre-existing warnings |
| Changed JavaScript lint and syntax | 12 files; 0 errors/warnings |
| Language contract | PASS |
| Ordinary app and separate export web builds | PASS; bundle-size advisories remain |
| Hosted v3, new provider sessions, iPhone/share/cache checks | **NOT RUN** |

Node tests ran with the existing in-process network guard; this is not an OS
network sandbox. PostgreSQL/Auth fixture activity was in-memory and synthetic.
The full final regression log SHA-256 is `d08c4e9f9ff4ab18b6ec6da133897ffd56e0252f0be60d24b79a618ff0b9ec48`.

## Findings corrected

The added preference tables use `profile_id` rather than `id`; collection now
uses each reviewed table's real stable key. New child rows cannot refer to a
parent belonging to another account. Provider/private fields and nested objects
outside approved projections cannot enter the delivered file or diagnostic.

The first schema comparison failed because duplicate foreign-key local columns
had nondeterministic tie order across recorded PostgreSQL and local PGlite.
Comparison now sorts the complete tuple and preserves every duplicate/value;
actual FK, grant, column and RLS mutations still fail. Initial TypeScript errors
were corrected without changing the app's ES2020 target. One unused test import
was removed. Final package review also corrected an outside-repository path check
and added a regression for a misleading `..name` path.

## Scope and release decisions

`push_devices` and `push_deliveries` keep their service-restricted permissions.
No device tokens, installation IDs or delivery credentials are exported. Shared
catechism uses current household membership; historical orphan rows are not
silently exposed. Complete-account/community/media and protected-service retention
remain open. The ordinary Supabase client, recovery builder, native configuration,
workflows, historical migrations and billing/pricing configuration are unchanged.

Run 17 remains **122/122 bounded v1 checks PASS**, at its original source and
receipt. This work does not change or extend that live result, reseed its 1,072
rows, reset user sign-in history, or reuse its consumed approval. A-14 retains its
previously qualified scope. A-03 still lacks provider-specific expired-bearer
Edge evidence. Full Stage A, current iPhone validation, Apple StoreKit resolution
and production membership release remain BLOCKED.

The trigger review examined 19 isolated-branch, 19 integration-branch and 11 main
workflow definitions. Push filters exclude this branch, Codemagic has no automatic
trigger, and no open PR targets or originates from this branch. No workflow was
launched. Remote commit/content and zero-run checks are performed after synchronization.

Next: prepare and independently verify a version 3 hosted fixture/expectation packet
for the existing users, preserving all original rows and evidence; freeze the exact
staging change for approval. Native signing/distribution and a new live qualification
remain separate approvals. No accounts, sessions, secrets, billing settings or
production resources were changed in this milestone.

## Files changed

- `scripts/assemble-staging-personal-export.mjs`
- `scripts/build-staging-export-device.mjs`
- `scripts/prepare-staging-personal-export.mjs`
- `scripts/test-staging-personal-export-schema.mjs`
- `src/lib/dataExport.ts`
- `src/lib/dataExportPersonal.ts`
- `src/screens/PrivacyCenterScreen.tsx`
- `src/stagingExport/App.tsx`
- `src/stagingExport/client.ts`
- `src/stagingExport/config.d.ts`
- `src/stagingExport/index.html`
- `src/stagingExport/main.tsx`
- `src/stagingExport/transport.ts`
- `tests/subscriptions/RELEASE-GATES.md`
- `tests/subscriptions/STAGING-EXPORT-CI-SETUP.md`
- `tests/subscriptions/STAGING-EXPORT-HOSTED.md`
- `tests/subscriptions/STAGING-EXPORT-PERSONAL-V3.md`
- `tests/subscriptions/STAGING-EXPORT-RUNBOOK.md`
- `tests/subscriptions/data-export-fixture.mjs`
- `tests/subscriptions/data-export-personal.test.mjs`
- `tests/subscriptions/data-export-ui.test.mjs`
- `tests/subscriptions/staging-export-device.test.mjs`
- `tests/subscriptions/staging-export/hosted/collector.mjs`
- `tests/subscriptions/staging-export/hosted/model.mjs`
- `tests/subscriptions/staging-export/personal/projection-contract.json`
- `tests/subscriptions/staging-export/personal/source-lock.json`
- `tests/subscriptions/staging-export/personal/sql-fixture.mjs`
- `tests/subscriptions/staging-export/personal/synthetic-fixture.mjs`

This report and its JSON companion are also new.
