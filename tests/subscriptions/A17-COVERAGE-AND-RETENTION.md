# A-17 export coverage and retention — refreshed v4 audit

The audit covers **50 export categories and 442 allowed top-level fields**. It recognizes the completed Build 305 controlled physical-cache milestone and preserves **103 relation-scope reviews and 15 open retention decisions**. Full A-17 and release readiness remain blocked.

## Current observation

The [v4 catalog snapshot](evidence/A17-V4-COVERAGE-CATALOG-2026-12-12.json) was read from SOLAPATH Staging V2 (`axlfbhiedcrefyffmfvs`) on **December 12, 2026, at 7:05 p.m. Central** (`2026-12-13T01:05:06.384286Z`). One system-catalog query read table/column metadata, privileges, policies, keys and five function definitions' hashes and security attributes. No account/application rows were read, and no export/Auth functions or hosted tests were invoked.

The [generated v4 ledger](evidence/A17-V4-CURRENT-COVERAGE-2026-12-12.json) inventories 535 source files and all 182 declared/referenced relations. Declarations and client references are not proof of production deployment. Dynamic SQL, dynamic client names and external processors retain explicit limitations.

| Scope | Count | Interpretation |
| --- | ---: | --- |
| Declared/referenced relations | 182 | Scanned sources plus the staging catalog |
| Observed staging relations | 73 | Previously 71; two push tables were added in the earlier v4 milestone |
| Export categories | 50 | 20 base, 28 personal and 2 push projections |
| Allowed top-level fields | 442 | 429 existing plus 13 push fields; repeated names count per category |
| Membership access prerequisite | 1 | Read for access, not exported as a roster |
| Unexported relations needing scope review | 103 | 19 present in staging; 84 source-only here |
| Reference/control/test relations | 29 | Bulk exclusions; reference contribution attribution still needs review |
| Non-relational stores with unresolved scope | 6 | Includes saved-copy/backup scope despite completed cache checks |
| Retention scopes | 18 | 15 open and 3 non-account control/test/probe exclusions |

All 50 categories and the membership prerequisite satisfy the observed catalog checks. The 48 direct-read categories use their actual ownership/key columns and required grants. The 28 personal projections require explicit column permissions and reject access to omitted fields.

The two push categories use `export_my_push_records_v1()`. Both raw tables have RLS, no policies and no table or column privileges for `anon`, `authenticated` or `service_role`. Their ownership keys and links match the projection. The zero-argument RPC and four authority helpers match the reviewed body hashes, owners, execution permissions and security settings; PUBLIC/anonymous execution is absent. Tokens, routing/device IDs, provider diagnostics, payloads and other recipients are excluded. Metadata matching does not independently prove policy semantics or constitute a fresh actor-isolation run.

## Completed evidence recognized

The [reviewed evidence manifest](staging-export/v4-reviewed-evidence.json) binds 18 historical receipts to exact SHA-256 digests and checks their relevant current source inputs. The manifest itself is pinned in the verifier. Missing receipts, changed sources or altered completion statements leave the corresponding gate open.

| Retained evidence | Accepted scope |
| --- | --- |
| [Run 19](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/49017746200) | 26/26 genuine staging checks across three synthetic accounts, including exact 50-category output, cross-account denial and direct push-table denial |
| Build 299 | Six owner-reported functional passes; five returned files independently matched for A/B/C, English/Spanish and retry; server cleanup last observed at `2026-12-12T21:40:36.188Z` |
| Build 305 | Two controlled native lifecycle observations: two synthetic export files before and zero after resume/relaunch, with unrelated Cache and Documents controls preserved |
| Final Build 305 completion | Owner reported “Finished — signed out”; final reset/sign-out is not an independent post-Finish filesystem inspection |

The Build 305 report is correlated with source `ac7e1f5`, the independently checked signed package and owner-only TestFlight delivery. The copied delivery receipt matches commit `1b03813` byte-for-byte. The original correlation record predates the Finish confirmation and remains unchanged; the separate completion record establishes the later scoped milestone.

These are historical controlled observations, not cryptographic device attestation or proof of exclusive deletion cause. No current session count, secure erasure, saved-copy recall, backup deletion or new-device qualification is inferred. This audit recognizes evidence integrity; it does not rerun signed builds or physical tests.

## Remaining export and retention work

| Review group | Relations | Next review |
| --- | ---: | --- |
| Billing subject records | 14 | Separate usage, ownership, entitlements and seats from signed payloads, reviewer identities and anti-fraud internals |
| Communications | 32 | Separate requester preferences/history from campaign controls, recipient lists and unsubscribe secrets |
| Protected operations | 17 | Define requester role, invitation and church responses without pairing/encoder secrets or administrative evidence |
| Operational telemetry | 13 | Separate requester usage/support records from controls, provider diagnostics and other people's prompts |
| Shared community | 27 | Resolve authored/participant records and third-party content; includes the membership access prerequisite |

These 103 relations are a review queue, not 103 promised export categories. Some may warrant a documented exclusion or narrower response. Push registrations and deliveries are now covered categories, so their former two projection-review entries are removed; their retention decision remains open.

The [retention register](staging-export/retention-decision-register.json) still has no approved periods, approval evidence or verified disposal schedules. Automatic purge remains false. Progress is recorded for the safe push projection and controlled export-cache lifecycle without closing either whole retention scope. Decisions still need purpose, deletion trigger, duration, exceptions/holds, provider and backup treatment, disclosure and tested disposal.

Six non-relational stores remain: provider identity/session metadata, local recordings, temporary transcription, local drafts/preferences, saved export copies/backup scope, and provider logs/backups/support records. Build 305 does not establish recording deletion, transcription expiry, Auth-factor disposal or provider retention. Credentials and licensed reference bodies remain excluded. Requester contribution attribution still needs review.

**Next bounded milestone:** review the 14 billing-subject relations and produce a field-by-field requester projection and retention/deletion map. Make those decisions concrete before any provider change, purge or new test build.

## Verification and reproduction

**202/202 targeted offline Node tests passed across five files**, with no failures, skips, cancellations or TODO cases: current coverage (50), historical inventory (17), push schema/actor behavior, push collector and staging-device transport (135 combined). Tests reject altered grants/functions, missing or overloaded helpers, projection drift, raw push access, missing/changed evidence and fabricated retention approvals. Changed JavaScript lint and whitespace checks pass.

Tests use an in-process offline network guard, not an OS sandbox. SQL actor fixtures run locally. Strict mode writes its report and exits **1**, as expected, while coverage or retention remains open.

```sh
mkdir -p out
node --import ./tests/subscriptions/offline-network-guard.mjs \
  scripts/verify-a17-coverage.mjs \
  tests/subscriptions/evidence/A17-V4-COVERAGE-CATALOG-2026-12-12.json \
  tests/subscriptions/staging-export/privacy-inventory-policy.json \
  tests/subscriptions/staging-export/retention-decision-register.json \
  out/a17-v4-current-coverage.json --require-complete
```

Use `staging-export/v4-catalog-query.sql` for the current metadata shape. Historical queries, v3 catalog/report, installation receipts and source locks remain unchanged. Commit `5b7e249` preserves the original 48-category audit.

This refresh changes audit code, review documents and metadata evidence. No app code, hosted schema/data/permissions, retention jobs, build workflows or installed apps changed. A-03 expiration attribution and Apple purchase readiness remain separate unresolved gates.

Provider documentation checked December 12: [Data API security and grants](https://supabase.com/docs/guides/api/securing-your-api) and [Supabase changelog](https://supabase.com/changelog). Project findings come from timestamped metadata and retained evidence, not documentation alone.
