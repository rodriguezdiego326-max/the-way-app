# A-17 staging export and iPhone qualification packet

**December 12, 2026 — version 3 offline candidate:** The [personal-record and
export-device preparation](STAGING-EXPORT-PERSONAL-V3.md) adds 28 explicitly
projected categories (48 total), parent-ownership checks, a guarded schema package
and a separate memory-only export device entry. It has not been installed in
Staging V2, run with genuine sessions or signed for iPhone. Run 17 remains the
original version 1 result; all later expectations and approvals are separate.
Full A-17 and production membership release remain BLOCKED.

Status: **122/122 bounded hosted client checks PASS; full A-17 and device qualification BLOCKED**.
The [shared-household/cache candidate](evidence/A17-SHARED-CACHE-OFFLINE-2026-12-12.md)
is implemented and tested offline after Run 17. Its version 2 manifest is not
qualified by the historical version 1 runner, receipt or file checker.
This packet does not itself authorize workflows, account creation, signed builds,
production access or cleanup. The only target is SOLAPATH Staging V2,
`axlfbhiedcrefyffmfvs`, with bundle `com.rfgforge.solapath.staging`.

## Installed prerequisites and remaining client work

The [deployment record](evidence/A17-SCHEMA-DEPLOYMENT-2026-12-11.md) verifies
19 new tables, their owner/household read policies, and nine supporting indexes.
The [post-installation catalog](evidence/A17-INSTALLED-CATALOG-2026-12-11.json)
contains 43 application relations. All 20 export dependencies now exist; this
supersedes the earlier 24-relation snapshot's sixteen-table gap. Ordinary clients
have no new write privileges. All four release controls remain off and the new
tables and account inventory were empty at the recorded observation.

The original source-locked package remains available for offline reproduction;
it must not be reapplied to the installed project. Do not replay historical
migrations or run `staging-export/sql-fixture.mjs` against a hosted database.
That fixture replaces Auth functions and inserts synthetic Auth/session rows
ONLY inside its local in-memory test engine.

The [hosted fixture and client runner](STAGING-EXPORT-HOSTED.md) are implemented
and tested offline. The [fixture installation](evidence/A17-FIXTURE-INSTALLATION-2026-12-11.md)
now verifies three real provider-created accounts and all 1,072 application rows
against independently declared values. The runner's 122 bounded client checks
passed with genuine sessions in [Run 17](evidence/A17-RUN17-QUALIFICATION-2026-12-12.md).
Independent post-run verification found unchanged fixture values and zero sessions
or refresh-token rows. Do not recreate the users or reseed the installed fixture.
The original one-run approval is consumed and the users no longer meet its
never-signed-in precondition. Preserve genuine Supabase Auth functions and session
issuance. The previous logical packet remains a separate offline artifact and
cannot prove hosted fixture provenance.

The [secure CI handoff](STAGING-EXPORT-CI-SETUP.md) now provides a distinct
manual-only A-17 mode with separate password secrets and exact-commit guards.
Run 17 completed that initial handoff. A separately reviewed procedure, fresh
preflight and explicit one-run approval are required for any future dispatch;
stored secrets do not approve another run.

The Run 17 20-category export was a bounded subset; the new v3 48-category candidate remains a bounded subset. The [inventory ledger](evidence/A17-PRIVACY-INVENTORY-2026-12-11.json)
and [review decisions](staging-export/privacy-inventory-policy.json) identify
omitted personal records, shared records, protected service data and device media.
An A-17 pass for the complete account-data requirement also needs those scope and
retention decisions implemented and qualified. Do not equate a 20-table pass with
all-account export coverage.

## Reproduce the offline packet

From the repository root, with the existing cached dependencies and Node 22:

```sh
node scripts/privacy-data-inventory.mjs \
  tests/subscriptions/evidence/A17-V2-CATALOG-2026-12-11.json \
  tests/subscriptions/staging-export/privacy-inventory-policy.json \
  tests/subscriptions/evidence/A17-PRIVACY-INVENTORY-2026-12-11.json
node scripts/prepare-staging-export.mjs /absolute/new/scratch/a17-packet
node --test scripts/test-privacy-data-inventory.mjs scripts/test-staging-export-file.mjs
```

The packager creates two private-permission expectation files and a review
manifest, refuses existing outputs and cannot send network requests itself. It
does not create Auth users or execute SQL. Logical fixture A has 1,024 expected
rows: one profile, 1,005 memories and one record in each of 18 other categories.
Fixture B has one row per category, 20 total. The actual collector passed both
fixtures through a synthetic adapter capped at 37 rows per request. The fixture
injects a private canary that must never survive sanitization.

These expectations are **logical fixtures, not a hosted seed script**. Real
database defaults, constraints, timestamps and relationships must be represented
in a reviewed seed and independent expectation record before comparing a genuine
download. Never derive the expected file by copying the export under test. Do
not silently trim a genuine download to fit this logical sample.

For an exact logical fixture download, the local checker is:

```sh
node scripts/check-staging-export-file.mjs \
  /absolute/private/download.json /absolute/new/scratch/a17-packet/a17-A.expected.json
```

It checks the current collector/sanitizer digests, all categories and row values,
manifest counts, timestamp bounds and exact serialization. It rejects duplicate
JSON keys, extra fields, incomplete pages, unexpected actors/values and unsafe
file inputs. Output contains only fixed classifications and counts. Even success
reports `fullA17Pass: false`: file equality cannot establish Auth, RLS, fixture
provenance, device delivery or complete account coverage.

## Controlled staging evidence to prepare

Use three explicitly disposable fixtures: A owns household A; B owns an unrelated
household; C is an adult member of household A without ownership. Account labels
and fixture IDs go in sanitized receipts; passwords, tokens, real names and raw
export data never go into Actions logs, public evidence or support messages.

| Check | Required observation |
| --- | --- |
| Candidate identity | Exact reviewed source, V2 project and staging bundle; no retired project or production endpoint |
| Before/after inventory | Expected fixture counts, schema/policy/grant digests and four release controls still off |
| Known records | Every allowed field and count compared to independently seeded expectations; language and guide-completion fields included |
| Pagination | More rows than the configured provider cap, with all expected IDs present exactly once |
| A/B isolation | Direct ordinary-client reads and exports exclude the unrelated actor, including nested and household data |
| C shared adult | Version 2 must include the same four shared Family categories as A via C's self-filtered current membership; exclude B and all unrelated adult personal records. Verify revocation and membership change fail closed. Run 17's version 1 result omitted these categories for C |
| Failed read | Safe fixture-only failure prevents success and download; no weakened policy, production failure injection or raw provider error |
| Session changes | Sign-out, switch A to B, switch away/back and delayed responses cannot revive A's prepared file |
| Protected material | No Auth tokens, passwords, invite codes, internal JSON, service secrets or unrelated participant records |
| Safety | No token-refresh test, purchase, checkout, privileged end-user request, email/push send or production access |

The schema/grant setup and fixture administration are distinct reviewed staging
operations, never evidence that the ordinary-client security path succeeded.
No automatic cleanup is included. Inventory only the new named fixtures, and
review their manual retirement separately; preserve V2 and unrelated resources.

## iPhone sequence — not performed

The previous installed staging build predates this candidate and cannot establish
the new behavior. The existing `scripts/build-staging-ios.mjs` is a recovery-only
client: its request policy permits profile reads but denies the other export
tables. Prepare and test a separate, explicit ordinary-client export policy and
its exact source/fixture expectations before requesting a signed build. Do not
widen the recovery policy or reuse its deletion/refresh permissions implicitly.
Then prepare a separately reviewed signed V2 build pinned to
the tested source. Distribution and any build workflow need their own authorized
scope; this packet neither starts them nor changes Codemagic configuration.

1. Verify the installed app identity and V2 connection. Leave the original
   SOLAPATH app unchanged. Sign in as fixture A using the approved secure flow.
2. In English, open Privacy → Download My Data. Verify limited-scope copy, prepare
   the file, save it to Files and reopen it as valid JSON. Independently check the
   expected records; a visible “Export ready” state is insufficient.
3. Cancel the share sheet, retry and verify there is no false delivery claim.
   Test a failed preparation and confirm no partial Download button appears.
4. Prepare A's export, sign out, and sign in as B. Confirm A's ready state is
   gone. Repeat while preparation/share-file writing is pending. Verify B's file
   contains only the reviewed B projection. Already-shared copies cannot be
   recalled by signing out.
5. Repeat preparation, retry/cancellation, save and reopen in Spanish, including
   language preference and guide completion. Confirm understandable errors.
6. Verify native Cache disposal after completed/cancelled/failed sharing, abort
   during writes, overlapping exports and account switches. Relaunch after an
   interrupted export and verify only exact export filenames are removed; repeat
   on foreground return. Inject a local cleanup failure, verify a visible safe
   error and blocked next write, then recover. Keep the active share's source
   until its promise settles. Offline mocks verify this candidate behavior but
   do not prove physical erasure, Files delivery or disposal while the OS suspends
   or kills the app. Copies already saved or sent are outside app control.
   Keep recordings and transcript files outside the current export claim.
7. Capture only sanitized outcome, candidate/build identity, counts and evidence
   links. Keep raw synthetic files private; never attach a real account export to
   public GitHub evidence. Keep full A-17 BLOCKED for any missing required check.

No result in this document changes A-03's blocked status, A-14's scoped verified
PASS, Apple StoreKit qualification or production release readiness.
