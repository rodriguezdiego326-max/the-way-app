# SOLAPATH subscription release integration — candidate, not activated

Updated 2026-12-09. Current evidence and remaining gates are in [RELEASE-GATES.md](RELEASE-GATES.md). Source 9f02905aa6150486e2f3b1a9fa34a1abca7763d6 passed [app/security run 48451338138](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/48451338138) and [subscription policy run 48451338198](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/48451338198), and produced signed internal 0.3.1 (281). The owner confirms installation and focused checks 5A/5B/5C PASS; see [Build 281 validation](BUILD-281-VALIDATION.md). This does not certify hosted staging or genuine Apple transactions.

## Configuration boundaries

The existing sandbox TEST-only receiver and receipt store remain separate. Do not replace them with these production-adapter candidates. Production payments, premium enforcement, worker scheduling, grace, and commercial content cutover remain disabled. Both native production and internal checkout compile flags remain false in the locked candidate. Assembly/tests do not perform live migration, production URL registration, or public distribution.

Credentials belong in protected server configuration, never source, app manifests, output logs, or the browser. Purchase/status, notification, and worker entrypoints require distinct authenticated-user, Apple-signed-webhook, and worker-secret handling. The worker secret is not an app credential.

## Assemble and validate the host package

Run node scripts/assemble-subscription-release-host.mjs with an explicit temporary output directory and typecheck index.ts, notifications.ts, and worker.ts with Deno. Assembly writes an offline package and does not deploy it. Validate the exact emitted adapters, protected configuration, and gateway behavior in separately identified nonproduction staging before release deployment.

The adapters share a fail-closed release gate. Future production activation requires independently reviewed SOLAPATH_BILLING_RELEASE_APPROVED=true, SOLAPATH_PRODUCTION_BILLING_ENABLED=true, an exact canonical hosted origin match in SOLAPATH_BILLING_EXPECTED_PROJECT_URL, and database billing_release_enabled() returning true. Leave environment flags and database gate false while release gates remain open. Missing/mismatched/unavailable configuration denies access; never set approval merely to bypass a test.

## Assemble the database candidate

Run node scripts/assemble-subscription-release-db.mjs with an absolute temporary output directory outside the repository. It produces candidate.sql, a separate emergency-disable.sql, and a SHA-256 manifest. These are candidates, not tracked migrations or instructions to apply to a live database.

The main assembly has this exact order:

1. entitlement-storage.sql
2. notification-inbox.sql
3. reconciliation-commit.sql
4. entitlement-refresh-planning.sql
5. entitlement-refresh-queue.sql
6. billing-grace-ledger.sql
7. purchase-ownership-binding.sql
8. authenticated-subscription-api.sql
9. release-host/session.sql
10. release-host/family-memberships.sql (actual membership integration)
11. release-host/notification-worker-controls.sql
12. release-host/production-worker-rpc.sql
13. release-host/usage-family-api.sql
14. release-host/feature-adult-review.sql

The fixture family-seats.sql is not a substitute for the actual membership module. **release-host/direct-library-rights.sql is separate from this 14-module assembly.** The isolated workflow applies that rights candidate and direct-library-rights-checks.sql in a separate rolled-back transaction after recovery checks. Its default-OFF configuration and empty clearance register do not authorize content or deploy restrictions. Hosted inclusion requires an explicit migration/configuration and rights review.

The isolated workflow uses a disposable local Supabase destination, replayed project migrations, transactional candidate tests, synthetic ledger backup/restore, and cleanup. Passing results establish local behavior only. The current workflow replays the full migration tree without an outbound-network guard; the [staging audit](HOSTED-STAGING-QUALIFICATION.md#bootstrap-blocker-tracked-outbound-wiring) identifies live-target schedules/triggers in that tree. Do not rerun it or copy it into hosted staging until a reviewed prerequisite allowlist or effective egress isolation is in place. A localhost SQL destination alone does not prevent outbound integration calls. Before deployment, generate tracked migrations with actual tooling and validate hosted replay, RLS/grants, service-only RPCs, real session revocation, household/resource permissions, account deletion/cascades, quota concurrency, retention decisions, queue limits, monitoring, and recovery.

## Client and Scripture integration

The active reader loads bundled WEB/RV1909 through local providers. These sources are emitted into dist/bible and packaged into the native app; they are not supplied by the external Bible proxy discussed in older notes. Preserve unavailable-translation rejection and provider identity checks. See [SCRIPTURE-PROVENANCE.md](SCRIPTURE-PROVENANCE.md) for exact editions, full comparison evidence, normalization, headings, and rights qualifications.

The source-edition comparisons are complete. [Codemagic run 6b1a05b93bf0ed57602021e7](https://codemagic.io/app/6a873baf8b77c8db0eea5054/build/6b1a05b93bf0ed57602021e7) verified signed 0.3.1 (281), all 134 packaged Scripture assets, internal-only export, disabled checkout markers, and push entitlement. Apple internal testing availability is confirmed, and the owner reports the offline-recovery checks 5A/5B/5C PASS. Build 280's checks 1–4 PASS and 5 FAIL remain historical; conditional older-mark/review-notice checks remain unconfirmed. These records do not require another build. The [dependency audit](DEPENDENCY-AUDIT.md) retains the unresolved development-only tar finding.

## Next milestone: hosted-staging qualification preparation

**Preparation and separate project creation completed December 9, 2026; hosted scenarios remain blocked by the safe bootstrap.** The [qualification packet](HOSTED-STAGING-QUALIFICATION.md) now defines 24 initial scenarios with release controls OFF and 13 later enabled-policy/Apple lifecycle scenarios with explicit blockers. The [assembled package](evidence/SOLAPATH_Staging_Qualification_Package_2026-12-09.zip) pins 16 host modules, the ordered 14-module SQL candidate, separate Library material, recovery SQL, dependency files, manifests, and source/CI evidence to commit `8c0b1ce86f39f3e6b9df9f28ff7f1c3d65168fc4`. See [assembly validation](evidence/STAGING-ASSEMBLY-VALIDATION-2026-12-09.md) for the scope and digests.

Both assemblers completed successfully and their output bytes/digests were independently checked. Existing exact-source [CI run 48459024440](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/48459024440), job 148854370933, step 10, typechecked all three emitted entrypoints with Deno 2.9.9. Local Deno and Docker are unavailable; no local typecheck, new isolated replay, SQL application, deployment, or hosted scenario is claimed. CI did not publish an output digest; the linkage is exact source plus deterministic assembly.

The prepared packet uses the [hosted validation plan](RELEASE-CLOSURE-RUNBOOK.md#4-validate-hosted-staging-and-recovery), the existing assembly order above, and these implemented scenarios:

| Preparation area | Existing references | Evidence the packet must specify |
|---|---|---|
| Auth, gateway, protected operations, and session revocation | [Authenticated API checks](authenticated-subscription-api.test.mjs), [release-host integration checks](release-host-integration.test.mjs) | Synthetic account roles, real-session setup, actor binding, disabled-gate results, revoked/deleted-account denial, and expected request/response evidence |
| Family, resource boundaries, and quota behavior | [Family-seat checks](family-seats.test.mjs), [feature-access checks](release-feature-access.test.mjs), [release-host integration checks](release-host-integration.test.mjs) | Unrelated-household denial, invite/leave/rejoin/revoke paths, independent MFA review and self-approval denial, concurrent quota/UTC rollover, and preserved free/existing-data access |
| Rights, deletion, and recovery | [Separate Library checks](direct-library-rights-checks.sql), [retention draft](BILLING-PRIVACY-RETENTION-DRAFT.md), [recovery plan](RELEASE-CLOSURE-RUNBOOK.md#4-validate-hosted-staging-and-recovery) | Explicit separate Library inclusion, clearance prerequisites, synthetic deletion partial-failure/retry, backup/restore evidence, bounded workers, and cleanup |

The fresh `solapath-subscription-staging` project was created through Supabase's project-creation flow in the existing SOLAPATH organization (`ysgzspnedawcbcedznvq`), region `ca-central-1`. Its assigned reference is **`ovtkhdsvbkvqjbkujrqw`**, and a subsequent metadata read reports **ACTIVE_HEALTHY**. Read-only inventory returned no tables in the requested `public`, `billing_candidate`, or `private` schemas, no Edge Functions, and no migration entries. The [environment record](evidence/STAGING-ENVIRONMENT-2026-12-09.json) preserves the observed identity and inventory. No application SQL, function deployment, credentials retrieval, or synthetic account creation occurred.

The quoted project cost is **$10/month**, with possible usage charges; it is not a hard total spending cap. The unselected branch alternative was quoted at **$0.01344/hour**. No separate `confirm_cost` call or additional paid restore destination was used. A fresh project avoids automatic branch inheritance, but it does not make historical migrations safe. Creation did not automatically apply SQL. This empty target does not yet have the candidate's explicit protected configuration or a qualified application bootstrap.

Before hosted SQL, finish the reviewed prerequisite closure using real schema/RLS/helpers and validate it in an isolated local environment. The source audit identifies six migrations with live-endpoint wiring; some create signing material and register schedules without a rollout guard. Preserve the actual household policies rather than substituting permissive fixtures. The current unchanged host can exercise authentication, denied access, disabled behavior, and explicitly synthetic database recovery. Its positive claim/storage/worker path retains Production assumptions, so enabling approval flags or changing only the Apple adapter environment is not an acceptable staging shortcut.

Existing base prices and plan scope are owner-approved in the [launch specification](../../docs/subscription-launch.md); unresolved usage allowances and implemented benefit coverage still need reconciliation. Keep all activation flags OFF, the Library module separate, and synthetic accounts distinct from real users. The next work is the deterministic prerequisite bootstrap and contained dry-run, followed by explicit staging configuration and the eligible Stage A rows. This milestone created the empty project and recorded metadata; it did not apply SQL, deploy functions, send messages, or enable payment collection.

### Connected environment inventory — December 9, 2026

Read-only Supabase project/branch metadata discovery returned one project within the connected account's visibility:

| Metadata | Observed value |
|---|---|
| Project display name | bolt-native-database-70050774 |
| Project reference | tmdozaxdvammarxsxjai |
| Status and region | ACTIVE_HEALTHY; ca-central-1 |
| Development branches | None returned |
| Explicit production/staging designation | Not present in the returned metadata |

The project reference matches URLs in the tracked SOLAPATH [onboarding integration](../../docs/onboarding-reminder-consent-integration.md) and [payment tracking design](../../docs/subscription-payment-tracking-backend-design.md). That association and healthy status do not establish a separate, isolated test environment. **No clearly separate nonproduction target is verified within this connector's visibility.** This does not establish whether another environment exists outside that visibility.

The initial inventory above inspected no customer records or keys and made no schema, configuration, branch, project, or spending changes. A subsequent project-creation step established `ovtkhdsvbkvqjbkujrqw` as the separate staging target; its healthy metadata and empty application inventory are recorded above. The original associated project remains excluded from synthetic lifecycle/recovery tests. No production data, secrets, functions, or migrations were copied to the new destination.

## Hosted and Apple gates still required

- Reconcile owner-approved plan promises with implemented paid operations and unresolved usage caps. Independent Family eligibility/reviewer coverage, purpose-specific retention, and content-route clearance remain decisions requiring evidence; implementation does not approve them.
- Real hosted Auth/session and household tests must exercise resource permissions, complimentary/owner scopes, revocation, deletion retry/partial failure, and preserved free Bible/prayer/privacy/existing-data access.
- DTS 24014448 / FB25797217 tracks StoreKit error 14 and unexpected cancellation. The [last inspected Apple record](APPLE-DIAGNOSTIC-STATUS-2026-12-09.md) confirms the StoreKit supplement and separate notification report FB25926088, including the occurrence-value correction. A newer owner report says a report was submitted and email sent; current attachment details and any additional receipts have not been independently reconciled. Do not duplicate filing based on the older inventory. The exact failed request time remains unknown, and no shared root cause or technical resolution is established. The original standalone sample remains preserved.
- Real sandbox purchase, notification receipt, trial/monthly/annual lifecycle, same-account restore/cross-account denial, renewal/grace/expiry/refund/revocation, and acknowledgement-before-finish require genuine evidence. Keep locked native flags false; a later sandbox checkout candidate must be separately controlled.
- Source, signed-package, and focused offline-recovery evidence is now recorded for Build 281. Public submission and production activation remain blocked by the outstanding hosted, genuine Apple lifecycle, rights, privacy, product-coverage, and operational gates.

## Recovery scope

Emergency disable must clear server approval/billing flags, disable premium enforcement, stop scheduling, and run reviewed release-host/emergency-disable.sql through a trusted operator. It preserves ledger observations and does not cancel/refund Apple subscriptions or drop schema. It does not modify the separate Library rights configuration. Rehearse recovery in staging with synthetic records and verify legitimate access restoration before reactivation; local simulation alone is insufficient.
