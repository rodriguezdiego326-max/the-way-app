# A-17 staging export and iPhone qualification packet

Status: **prepared offline; live execution BLOCKED**. This packet authorizes no
workflow, migration, account creation, signed build, production access or cleanup.
The only target for a later controlled run is SOLAPATH Staging V2,
`axlfbhiedcrefyffmfvs`, with bundle `com.rfgforge.solapath.staging`.

## Verified prerequisite gap

The [read-only catalog snapshot](evidence/A17-V2-CATALOG-2026-12-11.json), observed
at `2026-12-12T03:53:41.336766Z`, contains 24 application relations. Only
`profiles`, `family_profiles`, `family_members` and `family_walks` exist among the
20 export dependencies. The other 16 are absent. Do not start a qualification
against this inventory and call its failure a client regression.

The [source-locked schema/RLS package](STAGING-EXPORT-SCHEMA.md) for the 16 missing
tables and three foreign-key dependencies is now prepared and tested offline.
It has not been applied. Review the concrete package and retake deployment-time
preflight before any later authorized staging operation. Do not replay old
migrations wholesale: early sources contain permissive policies and historical
data backfills. Existing deletion-fixture tables are intentionally policy-free;
their presence alone would not enable ordinary-client export. Every new read
grant needs its own ownership/household policy and positive/negative tests.
Keep all four billing/release controls off. Retake the metadata inventory after
any schema, policy or grant change; a saved snapshot is not current authorization.

The current 20-category export is a bounded subset. The [inventory ledger](evidence/A17-PRIVACY-INVENTORY-2026-12-11.json)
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
| C shared adult | Current exporter intentionally selects only owned households; document this exclusion, and do not claim full shared-adult coverage |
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
the new behavior. First prepare a separately reviewed signed V2 build pinned to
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
6. Verify native Cache file lifecycle on device and review disposal policy; the
   current unique filenames prevent overwrite but do not prove cache erasure.
   Keep recordings and transcript files outside the current export claim.
7. Capture only sanitized outcome, candidate/build identity, counts and evidence
   links. Keep raw synthetic files private; never attach a real account export to
   public GitHub evidence. Keep full A-17 BLOCKED for any missing required check.

No result in this document changes A-03's blocked status, A-14's scoped verified
PASS, Apple StoreKit qualification or production release readiness.
