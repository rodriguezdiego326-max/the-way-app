# A-17 export coverage and retention — v5 engineering review

**The remaining engineering review is complete. Full account export, retention implementation and release readiness remain open.** Build 308's qualified scope remains **62 export categories / 488 allowed top-level fields**. This milestone reviewed the remaining **89 non-billing relations**, **14 reference attribution cases**, **six non-relational stores**, and **15 retention decisions** without changing the app or enabling deletion.

## Current evidence

Read-only staging metadata observed at **11:23 p.m. Central on December 12, 2026** (`2026-12-13T05:23:23.518523Z`) still contains **73 relations**. The source inventory contains **182 declared/referenced relations across 537 source files**. Only **six** of the 89 remaining relations are deployed in this staging catalog; **83** are source-only here. This is not a production database inventory.

The v5 verifier checks all observed table metadata against the retained catalog, the existing five authority/push function checks, and the billing RPC's exact source-derived body, signature, owner, security attributes and execution grants. Catalog matching passed. It is not a new actor-isolation test.

The evidence manifest binds seven historical evidence files and 19 relevant source files by SHA-256. It recognizes Run 113's 23/23 hosted checks, signed package/source verification, owner-only TestFlight delivery and the Build 308 bounded phone sequence. Three A/B/C files match the exact independent expected export; account-switch and cancellation/retry observations are owner-reported. Two controlled cache observations each show 2->0 temporary files and preserved controls. The final server session observation remains timestamped `2026-12-13T05:13:39.66113+00`, with three users and zero sessions/refresh rows/MFA factors. No new sign-in, device run or current session observation is claimed here.

## Completed review and implementation queue

| Outcome | Count | Next action |
| --- | ---: | --- |
| Requester projections | 45 | Implement exact subject/parent checks and scalar field contracts |
| Restricted subject summaries | 22 | Return only own actions/roles, with peer identities and operational evidence removed |
| Subject provenance/resolution | 8 | Add trustworthy linkage or a restricted subject-response process |
| Operational exclusions | 14 | Keep global controls, tokens and non-subject operational records out of account export |
| Reference contribution checks | 14 | Ten reference exclusions; four specific contributor-resolution actions |
| Non-relational stores | 6 | Implement or verify each documented ownership/export/disposal boundary |
| Retention proposals | 15 | Obtain purpose-specific approval and verify disposal before activation |

All **89 relation reviews are documented**. The **75 subject-response implementations/resolutions** remain open; that is not a claim of 75 future export categories. The previous 14 billing dispositions are already reviewed separately: 12 qualified projections, one derived authorization view and one global rights registry. The old v4 report's 103-review count is historical and must not be substituted for this current ledger.

Detailed artifacts:

- [Per-relation subject, field, exclusion and lifecycle review](A17-REMAINING-RELATION-REVIEW-V5.md)
- [Six stores and processor evidence requirements](A17-NONRELATIONAL-REVIEW-V5.md)
- [Fifteen concrete retention proposals](A17-RETENTION-PROPOSALS-V5.md)
- [Generated v5 review ledger](evidence/A17-V5-COVERAGE-REVIEW-2026-12-12.json)
- [Timestamped catalog metadata](evidence/A17-V5-COVERAGE-CATALOG-2026-12-12.json)
- [Build 308 bounded device qualification](A17-V5-BUILD308-DEVICE-QUALIFICATION.md)

## Findings requiring implementation

1. **Sensitive local drafts:** `saveDraft` persists the first 50 characters when `sensitive=true`. A text prefix can still be sensitive. Replace it with a non-content marker or an explicit secure-storage choice, and verify cleanup of existing prefixes. Seven-day draft expiry currently occurs on read, so dormant drafts need a lifecycle sweep.
2. **Incomplete account linkage:** retrieval logs/cache/audit records and some church content lack trustworthy requester provenance. Never infer ownership by matching text or current membership. Four reference-content cases also require verified contributor resolution.
3. **Shared-content deletion:** source deletion transfers Family ownership or preserves shared church records, while some profile references use RESTRICT and some audit fields survive SET NULL. Qualify dependency order, requester attribution removal and other-account preservation against the actual target schema before claiming complete account deletion.
4. **Temporary transcription:** source has 1h terminal, 6h inactive-processing and 24h orphan thresholds, but timestamp expiry alone is not disposal proof. Verify active-job races, paginated cloud removal, native orphan retry and the deployed scheduler. Do not purge active work.
5. **Device recordings:** ownership lives in IndexedDB metadata while audio lives in native Documents. Backup exclusion is attempted with ignored errors. Build 308's export-cache test does not establish recording/account-close deletion or successful backup exclusion.
6. **Provider copies:** independently verify logs, Auth, object storage, backups, support and CI artifact retention. Supabase documents database backups and Storage objects separately; OpenAI documents endpoint application state separately from abuse-monitoring logs. The [processor review](A17-NONRELATIONAL-REVIEW-V5.md) links those primary sources and records that project settings were not observed.

## Retention decisions

The existing 18-scope register retains 15 open decisions and three non-account exclusions. Each open scope now has purpose, proposed period, trigger, exceptions, owner, backup handling and disposal acceptance checks. Proposed examples include 90-day detailed communication/usage history, 30-day diagnostic/delivery history, seven-day drafts, and current transcription thresholds with active-job protection. These are engineering recommendations, not approved policy or legal minima. Purchase-ownership maximums and actual provider periods still require an explicit supported decision. No record should be retained indefinitely merely because a decision is pending.

The `automaticPurgeEnabled:false` flag means no new A-17 retention schedule was activated. It does not claim pre-existing source-defined cleanup is disabled. The review changes no app behavior, hosted schema/data/grants, provider plan, build or distribution.

## Validation and next bounded milestone

Run the source-bound validator and targeted tests:

```sh
node --import ./tests/subscriptions/offline-network-guard.mjs --test \
  scripts/test-a17-v5-review.mjs scripts/test-a17-coverage.mjs \
  scripts/test-privacy-data-inventory.mjs
node --import ./tests/subscriptions/offline-network-guard.mjs \
  scripts/verify-a17-v5-review.mjs out/a17-v5-coverage-review.json --require-complete
```

**99/99 targeted offline tests pass**, with zero failures/skips/cancellations/TODOs. Changed JavaScript lint and whitespace checks pass. The old v4 regression expectation was updated to require rejection of its changed native source inputs; the historical v4 evidence manifest and verifier were preserved, and v5 recognition uses its separate pinned evidence.

Normal review validation passes; `--require-complete` must exit 1 while implementation/approval gaps remain. It never enables jobs or queries providers. Historical v3/v4 evidence and immutable Build 308 receipts remain unchanged.

**Next technical milestone:** prepare the offline requester-safe projection for the six already-hosted remaining relations: `private.app_admins`, `public.church_profiles`, `public.circles`, `public.family_account_memberships`, `public.family_invitations`, and `public.sermons`. Include own-role/membership isolation, invitation-token exclusion, revoked-parent checks and shared-record preservation. Address the sensitive-draft prefix as a separately bounded privacy fix. Actual deployment/build and retention activation follow their own concrete verification requirements. A-03 expiration attribution and Apple purchase readiness remain separate release gates.
