# Current A-17 coverage and retention review

Follow-up: [push export v4 staging qualification](A17-PUSH-STAGING-QUALIFICATION.md) passes installation verification and 26/26 genuine client checks for 50 categories. The owner reports Build 299 installed and all six functional device checks passed, with independently matched A/B/C files and zero remaining staging sessions or refresh-token rows; see [v4 native verification](A17-V4-NATIVE-QUALIFICATION.md). Build 305 subsequently completed the controlled physical-iPhone resume/relaunch cache observations, with a validated report and owner-confirmed Finish check; see [physical-cache verification](A17-PHYSICAL-CACHE-VERIFICATION.md). The observation and source ledger below preserve the earlier installed-v3 review at commit `5b7e249`; they are not a refreshed v4 audit or production coverage.

The retained v3 audit accounts for **48 export categories and 429 top-level allowed fields**. Version 4 implements 50 categories; its two push projections and current qualification evidence must be incorporated into a refreshed audit before new completion counts are asserted. The previous inventory counted only the 20 base categories and assumed every readable table had a table-wide SELECT grant. Version 3 adds 28 explicit projections; two preference tables use `profile_id` as their primary key, and the new tables intentionally use column grants.

`verify-a17-coverage.mjs` parses the real base allowlist and personal projection literals, checks the independently reviewed personal contract, and records the correct ownership, stable-key, parent and household scopes. It treats `family_account_memberships` as an access prerequisite, never as an exported roster. Historical version 1 inventory and schema tests retain their original 20-category meaning.

## Current result

The [fresh metadata observation](evidence/A17-COVERAGE-CATALOG-2026-12-12.json) is from **December 12, 2026, 7:34 a.m. Central** (`13:34:27.486057Z`) on SOLAPATH Staging V2, `axlfbhiedcrefyffmfvs`. It contains 71 application relations. Both metadata reads in this milestone used only system catalogs. No account/application rows, Storage objects, credentials or production records were read.

| Source scope | Count | Meaning |
| --- | ---: | --- |
| Declared/referenced source relations | 182 | Scanned source and staging catalog; not a production inventory |
| Export categories | 48 | 20 base plus 28 personal projections |
| Allowed top-level fields across categories | 429 | Repeated names in different categories are counted separately |
| Membership prerequisite | 1 | Read for access, not exported |
| Unexported relations requiring scope review | 105 | Includes the membership prerequisite; not automatically 105 missing user-data categories |
| Reference/control/test relations | 29 | Excluded from bulk export; reference contribution attribution still has an open decision |
| Non-relational stores | 6 | Auth metadata, recordings, temporary transcription, local drafts/preferences, export copies, provider records |
| Retention decision scopes | 18 | 15 open; three non-account control/test/probe scopes |

All 48 export tables and the membership prerequisite pass the observed metadata checks: required columns and UUID keys exist, RLS and relevant SELECT policies are present, selected-column or table grants are available, and anonymous column access is absent. The 28 personal projections also reject newly accessible omitted columns. Metadata does not prove row-policy semantics or rerun genuine Auth qualification.

The [generated current report](evidence/A17-CURRENT-COVERAGE-2026-12-12.json) records fields, source digests, prerequisite results, remaining relations and completion blockers. The [retention register](staging-export/retention-decision-register.json) supplies a purpose, export action and required evidence for every relation group and non-relational store. It contains no approved schedule, disposal verification or enabled purge job.

## Remaining scope

| Review group | Relations requiring export-scope review |
| --- | ---: |
| Billing subject records | 14 |
| Communication records, including controls needing separation | 32 |
| Protected operations | 17 |
| Operational telemetry and controls | 13 |
| Shared community, including membership access metadata | 27 |
| Push registrations and delivery records | 2 |

Resolve requester data, configuration, credentials, other people's content and operational evidence before implementing new subject responses. The two requester push projections listed in this historical ledger have since been implemented and qualified in v4; their retention decisions remain open. The next bounded audit should reconcile those projections, refresh metadata and source digests, and record the completed physical-cache evidence without marking unrelated retention scopes complete. Requester-authored community content and protected-service projections still require their own authorization, scope and retention review.

Retention work must define purposes, deletion triggers, durations, exceptions/holds, provider and backup treatment, and tested disposal. No default period has been invented. The three non-account exclusions are development absence probes, synthetic fixture relations and global billing controls. Reference contribution metadata remains open even though licensed source bodies are excluded from bulk export.

## Verification and use

**230/230 relevant Node tests passed**, with zero failures, skips, cancellations or TODO cases, across six files: current coverage, historical inventory, schema/RLS assembly, base export, shared-household export and personal export. The 21 new coverage cases include selected-column/filter/key grants, unexpected private-column access, anonymous access, membership prerequisites, actual preference keys, source drift, malformed literals, parent links, missing/duplicate retention scopes and fabricated approval fields. Changed JavaScript lint and diff-whitespace checks pass.

The regression run loaded Node's offline network guard; this is an in-process guard, not an OS sandbox. Local PostgreSQL actor tests use synthetic Auth fixtures. The strict completeness command writes a reviewable report and exits **1** while requirements remain open. That refusal is expected; inventory-generation success is not an A-17 PASS.

```sh
node scripts/verify-a17-coverage.mjs \
  tests/subscriptions/evidence/A17-COVERAGE-CATALOG-2026-12-12.json \
  tests/subscriptions/staging-export/privacy-inventory-policy.json \
  tests/subscriptions/staging-export/retention-decision-register.json \
  out/a17-current-coverage.json --require-complete
```

Create the output directory first. Use `current-catalog-query.sql` for new metadata observations, including per-column privileges. The historical `catalog-query.sql` and original receipts are unchanged. Omitting `--require-complete` runs the inventory generator only. Neither mode changes hosted state or activates release flags.

## Preserved evidence and limits

Earlier evidence remains distinct: Run 18's 288 hosted checks, Build 296's seven functional iPhone checks and exact saved-file comparisons, and native-cache run 48977332160's 14 simulator filesystem cases. Share callbacks were simulated in the cache audit. The later Build 305 physical-cache evidence is recorded separately and does not change the historical scope of these receipts.

Full A-17, A-03 expiration-specific Edge attribution, Apple StoreKit lifecycle and production release readiness remain open. The correction changes audit code, metadata evidence and review records. Application source, database grants/policies, account rows, installed builds, workflows and Codemagic configuration remain unchanged.

Provider references checked December 12: [explicit Data API grants](https://supabase.com/docs/guides/api/securing-your-api), [RLS](https://supabase.com/docs/guides/database/postgres/row-level-security), and the [explicit-grants change](https://supabase.com/changelog/45329-breaking-change-tables-not-exposed-to-data-and-graphql-api-automatically). Project results come from the timestamped catalog, not documentation alone.
