# A-17 privacy export correction — December 11, 2026 Central

**Implemented and validated locally.** The isolated candidate now refuses an
incomplete export instead of reporting failed queries as empty successful
results. **693 Node tests and 11 Python configuration tests passed, with zero
failures or skips in the final runs.** Full hosted A-17 remains unqualified.
A-03 remains blocked by Supabase's missing expiration-specific Edge diagnostic;
A-14 retains the previously verified scoped PASS and cleanup.

Base: `ae0331862efdb9d0031600aea38a975ede624504`, branch
`codex/staging-v2-security`. The [validation record](A17-EXPORT-OFFLINE-2026-12-11.json)
contains the tested source digests, exact test-file list/command, raw local log
hashes, reproduced baseline defect, check outcomes and unavailable tests. This
document's containing commit identifies the synchronized candidate.

## Reproduced defects and final behavior

The original exporter was executed offline from the base commit with synthetic
query failures. It resolved after all 20 queries and substituted empty arrays
for six failed categories, including five invalid ownership filters. It exposed
no provider message, but its apparent success could conceal missing user data.

The source-locked local PostgreSQL schema confirms `family_members`,
`family_walks` and `family_prayers` use `family_profile_id`, while `reach_people`
and `reach_conversations` use `user_id`. None has the old `profile_id` filter.
The local minimal deletion fixture omitted `family_prayers`; its exact pinned
CREATE TABLE was added only to the in-memory test. Historical permissive RLS
policies were not replayed, and no hosted schema was changed.

`src/lib/dataExport.ts` now owns collection, with the existing
`productionEngine.ts` export retained as a compatibility re-export:

- Verify the current actor with Auth before and after collection. Subscribe to
  account changes and stop if the caller signs out, changes account, cancels or
  supplies a mismatched identity. Queries still use the ordinary client and RLS.
- Use explicit ownership filters for every read. Family children are collected
  through households owned by the caller; this does not expand shared-household
  permissions or promise all records visible to an adult member.
- Read stable ID-ordered pages of up to 250 with exact counts. Continue through
  smaller provider pages until the declared count is reached. Reject changed or
  missing counts, empty premature pages, malformed/out-of-order/duplicate IDs,
  unrelated owners, query errors and transport failures. A 1,005-row fixture
  returned completely when the provider adapter capped pages at 37 rows.
- Reject exports exceeding 50,000 rows, 25 MiB of collected row JSON or 1,000
  page requests. These are failure boundaries, never silent truncation. Larger
  exports need a separately designed path before full coverage can be claimed.
- Apply the existing allowlist sanitizer inside the collection boundary, so
  callers receive sanitized data only. Add a manifest of the 20 declared
  categories and counts, explicitly labeled `listed_account_records` and
  `sequential_reads`. No raw provider exception or partial export is returned.

The actual Privacy screen now resets on profile changes, clears prepared data
on sign-out, ignores delayed results, prevents duplicate requests, and rechecks
Auth before delivery. Export controls, errors and scope copy are explicit in
English and Spanish. The copy no longer promises every account record. A failed
preparation cannot reveal a Download button or partial file.

Native delivery checks cancellation before writing and before opening the share
sheet. Each export has an unpredictable filename containing no account ID.
Overlapping-write tests prove a cancelled old write cannot overwrite a later
account's file. The existing cache storage behavior remains; this milestone does
not certify native cache retention, OS sharing, or recall a share already opened.

The development-only Phase 10 diagnostic now reports **export preparation**.
It no longer treats the absence of an `other_users` property as proof of privacy
isolation. Its labels and limited manifest check were typechecked and linted;
the live diagnostic sequence was not invoked. It remains excluded from the
release-mode web bundle.

## Verification

| Check | Actual outcome |
| --- | --- |
| Full selected offline security/subscription regression, 60 files | 693/693 PASS, zero failed/skipped/cancelled/TODO |
| New export cases, included above | 47 collection, 10 actual React screen, eight mocked device delivery, one source-schema test: 66 total |
| Staging iOS configuration tests | 11/11 PASS; static Python checks only |
| Application TypeScript, final source | PASS, no emission |
| Repository ESLint | Zero errors; seven existing warnings in unchanged React files |
| Changed application files ESLint | Zero errors and warnings |
| Six changed JavaScript test/helper files | Syntax PASS; targeted ESLint zero errors/warnings |
| Language contract | PASS |
| Final local Vite release-mode web build | PASS; existing large-chunk warning retained; no deployment |
| Built entrypoint | Current `index.html` points to a bundle containing the export error/scope/manifest implementation |
| Diff whitespace | PASS |

Tests exercise the actual collector, sanitizer and React screen with synthetic
Auth/query adapters; device calls are mocked. The schema test uses in-memory
PostgreSQL and pinned source. They perform no hosted login, token refresh,
privileged API call, checkout, production request or external send. The existing
Node network guard was preloaded during regression/build checks; it is an
in-process guard, not an OS sandbox. Deno, a native iOS build and physical-device
sharing were not available or performed. The earlier 638-test receipt milestone
is historical; these 704 current test cases include its applicable Node coverage
and must not be added to it as new distinct scenarios.

Two intermediate checks failed and were corrected before the final run. The
unmount test found a listener retained until a pending query settled; cancellation
now releases it immediately. The schema test exposed the minimal fixture's
missing Family-prayer dependency; the exact local source DDL supplied that
dependency. No expected security result was relaxed to obtain a pass.

## Hosted qualification remains open

This is a useful correction within the existing 20-category export. It does not
establish a full data inventory: billing/usage, additional account activity,
adult-member shared records, other Family/Legacy categories, media, device-only
records and retention decisions remain separately scoped. Sequential client
reads are not a transactionally consistent backup. Count/order guards detect
several concurrent-change cases but cannot prove a single database snapshot.

Before a genuine A-17 run, reconcile the complete required record/field inventory
and authorized Family sharing scope, verify the V2 schema and RLS for every
included category, and prepare two disposable accounts plus unrelated household
fixtures with known expected records. Include a fixture above the provider row
cap, one failed read, sign-out/account-switch cases, and on-device file/share
validation in both languages. Verify the downloaded manifest and allowed fields
against independent seeded expectations. No credentials, fixtures or workflow
were created for that future run, and no signed build was distributed.

Supabase **SU-592932** was rechecked during this milestone: only the automatic
acknowledgment was available. There is no new A-03 diagnostic. Preserve
[Run 15's blocked receipt](A03-EXPIRY-RUN15-48897827768.json) and
[A-14's final closure](A14-CLOSURE-2026-12-11.md) unchanged. Full current-V2 Stage A,
Apple StoreKit lifecycle qualification and production membership release remain
blocked. New workflow execution still needs its own reviewed purpose and
authorization; the two earlier one-run approvals were already consumed.

## Changed files and synchronization boundary

Application: `src/lib/dataExport.ts`, `src/lib/dataExportFile.ts`,
`src/lib/productionEngine.ts`, `src/screens/PrivacyCenterScreen.tsx`, and
`src/screens/Phase10TestScreen.tsx`.

Tests: the five `tests/subscriptions/data-export*.mjs` files and the Auth-event
adapter in `tests/subscriptions/deletion-recovery-ui.test.mjs`. The latter retains
all deletion/recovery assertions; its eight cases passed in the broader run.

Records: this report and its JSON companion, `RELEASE-GATES.md`, and
`HOSTED-STAGING-QUALIFICATION.md`. No workflow, migration, deployed function,
dependency, price, checkout control, production configuration or original
qualification receipt was edited.

Workflow definitions were freshly audited on the isolated branch (19), integration
(19) and main (11). Push filters exclude this branch; its open PR count was zero.
Only `codex/staging-v2-security` is eligible for synchronization. The remote tree,
file bytes, unchanged integration/main heads and zero runs for the resulting
commit must be checked after the update.

Official API references reviewed: [counted selection](https://supabase.com/docs/reference/javascript/select),
[ordered inclusive ranges](https://supabase.com/docs/reference/javascript/range),
and [server-verified user lookup](https://supabase.com/docs/reference/javascript/auth-getuser).
