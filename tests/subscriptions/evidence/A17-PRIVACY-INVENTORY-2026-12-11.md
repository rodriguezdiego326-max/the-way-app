# A-17 inventory and qualification preparation — December 11, 2026 Central

**Completed offline preparation, with a verified hosted prerequisite blocker.**
The source inventory classifies 182 relations, links 518 source-file digests and
records the 24 application relations actually deployed in Staging V2. Only four
of the exporter's 20 table dependencies exist there. No genuine A-17 run can
succeed until the missing schema and ordinary-client policies are prepared.

The application correction adds profile language (`app_language`) and guide
completion (`guide_completed_at`) to the existing export allowlist. Neither field
changes authentication, entitlement, checkout or production configuration.

Base commit: `0484a747a05f5661753dae793dcc979fc82cd79d` on
`codex/staging-v2-security`. This document's containing commit identifies the
synchronized candidate. A-03 stays BLOCKED; A-14 retains its previously verified
scoped PASS. Full Stage A and production membership release remain BLOCKED.

## Inventory evidence and coverage

- [Source inventory and category/field ledger](A17-PRIVACY-INVENTORY-2026-12-11.json)
- [Read-only V2 catalog observation](A17-V2-CATALOG-2026-12-11.json)
- [Explicit dispositions and non-database stores](../staging-export/privacy-inventory-policy.json)
- [Reproducible metadata-only query](../staging-export/catalog-query.sql)
- [Staging and iPhone packet](../STAGING-EXPORT-RUNBOOK.md)
- [Exact validation commands, counts and digests](A17-INVENTORY-VALIDATION-2026-12-11.json)

The scan covers all 126 migration files, 38 candidate/fixture/query SQL files and
351 application/Edge source files; two native Swift files and a retention record
complete the 518 hashed inputs. It is a complete review ledger of that stated
source scope, **not** a claim that historical declarations describe production or
that every external processor has been inventoried. Dynamic dispatch sites are
recorded and reviewed separately. Six names are development-only absence probes,
not real tables. Historical permissive policies were not executed.

The single hosted database query inspected catalogs only: table/view names,
column types, primary/foreign keys, RLS, grants and policy definitions. It did not
read application rows, Auth users, tokens, Storage objects or billing records.
V2 was `ACTIVE_HEALTHY`; production was not accessed. The observation is from
`2026-12-12T03:53:41.336766Z`, not a continuing freshness guarantee. It contains
23 tables and one restricted view across `public`, `private`, and
`billing_candidate`. Managed Auth/Storage internals and external systems are
tracked as separate scope items, not declared absent.

### Current export field map

The corrected sanitizer has 233 top-level allowlisted fields across 20
categories. Existing nested response transformations remain unchanged. A table
being present, or having a policy, does not establish that its runtime actor
boundaries are correct.

| Table | Ownership filter | Allowed fields | Observed V2 status |
| --- | --- | ---: | --- |
| `profiles` | `id` | 20 | Present; hosted test pending |
| `memories` | `user_id` | 11 | MISSING |
| `prayers` | `user_id` | 9 | MISSING |
| `walk_reflections` | `user_id` | 6 | MISSING |
| `ask_conversations` | `user_id` | 6 | MISSING |
| `ask_messages` | `user_id` | 7 | MISSING |
| `family_profiles` | `profile_id` | 6 | Present; hosted test pending |
| `family_members` | `family_profile_id` | 10 | Present; hosted test pending |
| `family_walks` | `family_profile_id` | 20 | Present; hosted test pending |
| `family_prayers` | `family_profile_id` | 10 | MISSING |
| `reach_people` | `user_id` | 9 | MISSING |
| `reach_conversations` | `user_id` | 9 | MISSING |
| `sermon_notes` | `profile_id` | 9 | MISSING |
| `legacy_events` | `profile_id` | 21 | MISSING |
| `legacy_life_seasons` | `profile_id` | 14 | MISSING |
| `legacy_letters` | `profile_id` | 12 | MISSING |
| `legacy_milestones` | `profile_id` | 13 | MISSING |
| `legacy_testimony` | `profile_id` | 11 | MISSING |
| `legacy_scripture_refs` | `profile_id` | 15 | MISSING |
| `legacy_year_reviews` | `profile_id` | 15 | MISSING |

For the deployed profile schema, only its internal `id` is now outside the
profile projection. `family_profiles.profile_id` remains intentionally excluded.
Household child identifiers remain because they link records inside the owned
household. REACH and Family content can describe other people; inclusion follows
the requester's record ownership and is not a claim that this content contains
no third-party information. Shared-adult scope still needs its own decision.

### Remaining source categories

Every relation has exactly one reviewed disposition. A newly discovered or
multiply classified relation blocks inventory generation, preventing silent
coverage drift.

| Disposition group | Relations |
| --- | ---: |
| current export | 20 |
| reference content | 14 |
| absent diagnostic probe | 6 |
| offline fixture | 4 |
| billing control | 5 |
| billing subject records | 14 |
| communication records | 32 |
| protected operations | 17 |
| operations telemetry | 13 |
| shared community | 27 |
| additional personal records | 30 |

The six non-relational scopes cover provider Auth metadata and credentials,
IndexedDB/native recordings, temporary transcription objects, local drafts and
preferences, export caches/shared files, and provider logs/backups/support.
Missing personal coverage includes Bible annotations/keywords and reading
history, life/profile selections, prayer/REACH updates, account preferences,
usage, memberships and server transcripts. Billing, communications and audit
records need purpose-specific subject projections; restricted tables must not
be exposed wholesale. Legal retention periods and third-party sharing scope
remain unapproved, and no purge or disclosure policy was silently invented.

## Implemented preparation and verification

`privacy-data-inventory.mjs` regenerates the ledger from source and the saved
catalog. It detects missing tables/fields, ownership or stable-key mismatches,
RLS/grant/policy absence and anonymous access. It deliberately cannot produce a
hosted qualification PASS from catalog metadata, even when all tables appear.

`prepare-staging-export.mjs` creates a local packet with two logical synthetic
fixtures and a three-actor hosted/device plan. It writes new files with mode
0600 outside the repository, refuses overwrite, and contains no login, network,
SQL seed, deployment or dispatch path. The packet was actually generated.
A has 1,024 expected rows including 1,005 memories; B has 20 rows. Both actual
collector outputs matched independent expected projections with a 37-row adapter
cap. C's adult-member scenario is prepared for the later hosted run, not tested
as a real user here. Actual database defaults and dependencies still need a
source-locked seed and independent expected inventory.

`check-staging-export-file.mjs` compares a local file to those expectations and
checks all category values/counts, source digests, timestamp bounds and exact
serialization. It rejects duplicate keys, malformed/BOM JSON, truncation,
foreign rows, unexpected fields, stale evidence and unsafe file inputs. It
outputs only classifications/counts. A matching artifact reports
`fullA17Pass: false`; a supplied expectation file is not authenticated proof of
where records came from. The checker is not a generic production export reader.

| Verification | Final result |
| --- | --- |
| Full selected offline security/subscription regression, 62 files | **750/750 PASS**, zero failed/skipped/cancelled/TODO |
| New cases included in that total | **57**: 17 inventory, 38 file/packet, two profile-field cases |
| Python staging-iOS configuration | **11/11 PASS**; static only |
| Application TypeScript | PASS |
| Repository ESLint | Zero errors; seven existing warnings in unchanged files |
| Seven changed JavaScript files | Syntax PASS; lint zero errors/warnings |
| Language contract | PASS |
| Local release-mode web build | PASS; existing large-chunk warning, no deployment |
| Built application entrypoint | Updated sanitizer field sequence verified in the current HTML-linked bundle |
| Source-digest reconciliation and diff whitespace | PASS |

**761 distinct cases passed in this milestone.** Earlier milestone totals are
included where applicable and must not be added again. The Node network guard
was preloaded for regression/build checks; it is not an OS-level sandbox. The
schema test used in-memory PostgreSQL; client, Auth and native adapters were
synthetic. No hosted actor, real password, refresh, purchase, checkout or new
workflow was exercised.

The first focused run passed 121/122: the CLI diagnostic test also received the
host's experimental proxy warning. Its child process now disables runtime
warnings so the assertion tests application output exactly. The second focused
run passed 122/122; the subsequent broader run also includes the added packet
case. No security assertion or application error suppression was weakened.

Deno, a signed V2 iOS build, real iPhone sharing/cache behavior, hosted RLS and
full data-access coverage were not qualified. The installed older staging build
cannot substitute for the new candidate. No production configuration, workflow,
tracked migration, dependency or original A-03/A-14 receipt was changed.

## Synchronization and next milestone

Fresh workflow inspection covered 19 isolated, 19 integration and 11 main
GitHub definitions. No push pattern matches the isolated branch and it has no
open PR. The checked Codemagic configuration declares no automatic triggers.
Synchronize only `codex/staging-v2-security`; verify the remote tree, file bytes,
preserved integration/main heads and resulting commit's Actions count.

Supabase SU-592932 still had only its automatic acknowledgment in the message
search during this milestone. No new diagnostic or support message was created.
A-03 must remain blocked on expiration-specific Edge evidence. Preserve A-14's
verified role/MFA and cleanup result independently.

The next implementation milestone is a bounded, source-locked **staging export
schema/RLS package** for the missing 16 tables and their dependencies, followed
by real local PostgreSQL actor-isolation tests and an independently specified
seed. Prepare that package before any live staging application or signed-device
run. Full A-17 additionally requires the remaining subject-projection and
retention decisions; green file comparison is insufficient.

Official references checked: [Supabase grants and RLS](https://supabase.com/docs/guides/database/postgres/row-level-security),
[Data API security](https://supabase.com/docs/guides/api/securing-your-api), and the
[current explicit-grants change](https://supabase.com/changelog/45329-breaking-change-tables-not-exposed-to-data-and-graphql-api-automatically).
These support checking both object privileges and row policies; the actual V2
findings come from the saved catalog observation.
