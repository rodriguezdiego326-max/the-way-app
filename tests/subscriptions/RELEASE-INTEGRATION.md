# SOLAPATH subscription release integration — candidate, not activated

Updated 2026-12-10. Current evidence and remaining gates are in [RELEASE-GATES.md](RELEASE-GATES.md). Source 9f02905aa6150486e2f3b1a9fa34a1abca7763d6 passed [app/security run 48451338138](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/48451338138) and [subscription policy run 48451338198](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/48451338198), and produced signed internal 0.3.1 (281). The owner confirms installation and focused checks 5A/5B/5C PASS; see [Build 281 validation](BUILD-281-VALIDATION.md). The later bounded database and contained legacy qualifications are recorded below; these results do not certify the full hosted scenario matrix or genuine Apple transactions.

## Configuration boundaries

The existing sandbox TEST-only receiver and receipt store remain separate. Do not replace them with these production-adapter candidates. Production payments, premium enforcement, worker scheduling, grace, and commercial content cutover remain disabled. Both native production and internal checkout compile flags remain false in the locked candidate. The bounded candidate was separately applied only to the verified staging project. No intentional production deployment was performed; checkout/activation controls remain unchanged and no public distribution was submitted. The separate legacy replay incident and its evidence limits are recorded below.

Credentials belong in protected server configuration, never source, app manifests, output logs, or browser-delivered application code. Use the supported protected credential-entry controls for the disposable Auth fixture. Purchase/status, notification, and worker entrypoints require distinct authenticated-user, Apple-signed-webhook, and worker-secret handling. The worker secret is not an app credential.

## Assemble and validate the host package

Run node scripts/assemble-subscription-release-host.mjs with an explicit temporary output directory and typecheck index.ts, notifications.ts, and worker.ts with Deno. Assembly writes an offline package and does not deploy it. Validate the exact emitted adapters, protected configuration, and gateway behavior in separately identified nonproduction staging before release deployment.

The adapters share a fail-closed release gate. Future production activation requires independently reviewed SOLAPATH_BILLING_RELEASE_APPROVED=true, SOLAPATH_PRODUCTION_BILLING_ENABLED=true, an exact canonical hosted origin match in SOLAPATH_BILLING_EXPECTED_PROJECT_URL, and database billing_release_enabled() returning true. Leave environment flags and database gate false while release gates remain open. Missing/mismatched/unavailable configuration denies access; never set approval merely to bypass a test.

## Assemble the database candidate

Run node scripts/assemble-subscription-release-db.mjs with an absolute temporary output directory outside the repository. It produces candidate.sql, a separate emergency-disable.sql, and a SHA-256 manifest. The assembler itself performs no deployment. The exact qualified body was later installed in the separate staging target through provider-managed migration tooling; that receipt is recorded below and does not authorize application to another project.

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

The fixture family-seats.sql is not a substitute for the actual membership module. **release-host/direct-library-rights.sql is separate from this 14-module assembly.** Its historical local transaction is separate evidence. The current minimal bootstrap and hosted migration exclude Library source/chunk prerequisites and the Library rights candidate; no hosted Library verification or content approval is claimed.

The [current isolated workflow](../../.github/workflows/subscription-release-isolated-db.yml) starts a clean native PostgreSQL/Auth environment on a precreated internal Docker network, with an empty migration directory. The [prerequisite assembler](../../scripts/assemble-subscription-staging-bootstrap.mjs) extracts 109 complete statements from 12 pinned source migrations, preserving the real seven-table foundation, current household policies, helpers, and RPCs. No whole-history replay, outbound dispatch, user triggers, or permissive Auth/RLS substitutes are included. A fixed loopback DB relay validates the exact running internal container on every connection and explicitly rearms for PostgreSQL 17 reset. Native qualification includes candidate transactions, a three-table synthetic ledger backup/restore, structure/RLS checks, and cleanup.

[Run 48477523396](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/48477523396) passed at `e1ff87b8bf0c098def50e047714aec10c2a4b87e`. Its tested body is separately emitted without outer transaction commands for the provider's migration wrapper. The CLI-generated local identity `20261210051111` and hosted ledger version `20261210052628` are distinct, recorded identities; neither is manually substituted for the other.

The separate legacy `ios-build220-validation.yml` SQL job unintentionally replayed the full history in [run 48477523412](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/48477523412) and finished before cancellation. Automatic approval review blocked whole-run cancellation. That run supplies **no containment evidence**; actual outbound attempts or delivery from it remain unverified. Historical hold `366fd26f7832f5ccf0d8a0321553d8ea07f2e013` deliberately stopped the SQL job, as confirmed by [run 48478089168](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/48478089168). The contained replacement at `c8beb195c38464b12b4196a6eb024705959b9fff` now preserves the original patch/checks, adds the actual missing prerequisite tables and owner/sermon RPC checks, and passed security plus app validation in [run 48485380309](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/48485380309). Its [native receipt](evidence/BUILD220-CONTAINED-CI-2026-12-10.json) records isolation, rejection of the unpatched fixture, rollback, and cleanup. This supersedes the hold without qualifying the historical replay. Do not replay the full history in local, CI, or hosted staging.

## Client and Scripture integration

The active reader loads bundled WEB/RV1909 through local providers. These sources are emitted into dist/bible and packaged into the native app; they are not supplied by the external Bible proxy discussed in older notes. Preserve unavailable-translation rejection and provider identity checks. See [SCRIPTURE-PROVENANCE.md](SCRIPTURE-PROVENANCE.md) for exact editions, full comparison evidence, normalization, headings, and rights qualifications.

The source-edition comparisons are complete. [Codemagic run 6b1a05b93bf0ed57602021e7](https://codemagic.io/app/6a873baf8b77c8db0eea5054/build/6b1a05b93bf0ed57602021e7) verified signed 0.3.1 (281), all 134 packaged Scripture assets, internal-only export, disabled checkout markers, and push entitlement. Apple internal testing availability is confirmed, and the owner reports the offline-recovery checks 5A/5B/5C PASS. Build 280's checks 1–4 PASS and 5 FAIL remain historical; conditional older-mark/review-notice checks remain unconfirmed. These records do not require another build. The [dependency audit](DEPENDENCY-AUDIT.md) retains the unresolved development-only tar finding.

<a id="next-milestone-hosted-staging-qualification-preparation"></a>

## Hosted staging qualification — current checkpoint

**December 10, 2026: bounded database qualification, the contained legacy security conversion, and staging API version 2's anonymous boundary are complete. [Run 48501068830](evidence/STAGING-AUTH-RUN-48501068830/receipt.json) passed all 33 ordinary authentication checks, including MFA and current-session sign-out. All 37 full hosted scenarios remain unqualified.** The [original API/security milestone](evidence/STAGING-API-AND-LEGACY-QUALIFICATION-2026-12-10.md), [database evidence report](evidence/STAGING-BOOTSTRAP-QUALIFICATION-2026-12-09.md), [native legacy receipt](evidence/BUILD220-CONTAINED-CI-2026-12-10.json), [version 2 API receipt](evidence/STAGING-API-V2-QUALIFICATION-2026-12-10.json), and [scenario packet](HOSTED-STAGING-QUALIFICATION.md) distinguish passed subsets from real Auth, lifecycle, and recovery requirements.

| Evidence | Recorded result |
|---|---|
| Native execution and artifact | Source `e1ff87b8bf0c098def50e047714aec10c2a4b87e`; [run 48477523396](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/48477523396) PASS; artifact `16369047922`; downloaded ZIP SHA-256 `902ef71c6a2e17980a21bcada81812ebc144711bde08163a5f004516acde366e`. |
| Hosted migration | `subscription_staging_qualification`, server version `20261210052628`; 122,933-byte body SHA-256 `8c0696c1337d50ef5d8be837dfd6dda56d7d0a7928e19b02d15194a6b7767eda` matches the stored migration exactly. |
| Database behavior | Structural ACL/RLS and read-only disabled behavior PASS; real household helper/RPC and RLS fixture PASS inside a rolled-back SQL transaction. Synthetic SQL role claims are not real Auth sessions or MFA evidence. |
| Actual hosted REST boundary | [14/14 anonymous denials PASS](evidence/STAGING-ANONYMOUS-HTTP-2026-12-09.json): 13 HTTP 401 / 42501; private schema HTTP 406 / PGRST106. No authenticated client or Edge Function path was exercised. |
| Earlier database inventory | The read at `2026-12-10T06:45:04.937187Z` confirms 23/23 application tables with RLS; billing, feature enforcement, and grace OFF; zero Auth users/sessions/factors, profiles, app admins, and households. No service credentials retrieved. |
| Earlier bootstrap inventory | The [original bootstrap verification](evidence/STAGING-BOOTSTRAP-QUALIFICATION-2026-12-09.md) additionally found zero ledger/seat/usage/review fixtures and no user triggers or application live-endpoint/HTTP/cron wiring matches. The fresh read did not repeat those wider checks. |
| Staging API version 1 | `subscription-staging-api`, gateway `verify_jwt=true`; frozen CI artifact source `c8beb195c38464b12b4196a6eb024705959b9fff`. All 12 returned runtime source files match upload inputs. Initial HTTP check 2/6: valid gateway requests hit `Deno.env.set` unsupported during startup. [Deployment](evidence/STAGING-API-V1-DEPLOYMENT-2026-12-10.json) and [runtime failure](evidence/STAGING-API-STARTUP-FAILURE-2026-12-10.json) preserved. Not qualified. |
| Current staging API version 2 | Already deployed from `da7e93f8084199e36d91d8825720e94b2e89c579`; provider `ezbr_sha256` is `1ee277b9f8339dc61cb326f5a8d3ce492479ee1a249ea6803332b7a4137fea91`; gateway `verify_jwt=true`. All 12 returned files exactly match the deterministic 14-file assembly. The provider did not return input-only `candidate/notification-policy.ts` or `deno.lock`, so deployed bytes for those two are not independently compared. [Original deployment receipt](evidence/STAGING-API-V2-DEPLOYMENT-2026-12-10.json) and [current revalidation receipt](evidence/STAGING-API-V2-QUALIFICATION-2026-12-10.json) retain their separate scopes. No redeployment in this revalidation. |
| Version 2 exact-source CI and frozen artifact | [Entitlement policy run 48488246732, job 148952417549](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/48488246732/job/148952417549) and [Build 220 run 48488246424](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/48488246424) PASS. Frozen package artifact `16374300341`, digest `4648850dc1e012b9f78bdd1de196abd4bbbae3adae19aa83162bae65b2917214`. The original receipt records 30 focused offline guard passes and the manual Auth job correctly skipped on push; those are not real Auth passes. |
| Version 2 anonymous API boundary | Six of six checks PASS, completed `2026-12-10T06:41:47.171Z`: no credentials 401; publishable-key-only handler 401 `unauthorized`; malformed bearer 401; signed-anonymous bearer handler 401 `unauthorized`; GET handler 405 `method_not_allowed`; OPTIONS 204 with an empty body. This closes the observed startup failure; it does not qualify genuine user sessions or full A-01/A-02 rows. |
| Protected Auth preparation | [Fresh preflight](evidence/STAGING-AUTH-PREFLIGHT-2026-12-10.json), completed `2026-12-10T06:44:02.662Z`: all seven security-email toggles OFF, no Auth Hooks, TOTP enabled, SMS disabled. Historical zero-user and absent-secret observation before the user completed credential entry. |
| Protected manual Auth attempt | [Run 48494210958](evidence/STAGING-AUTH-RUN-48494210958/receipt.json), source `04b54a092a996cf46b4ab5d4940a3c726f1a1c87`: app/security jobs PASS, Auth job blocked in configuration parsing/validation before an Auth child. One confirmed ordinary user and the encrypted repository secret were present at that point. The secret value was unread. Private runner files removed. At 07:17:46 UTC: one user, zero sessions/factors/admins, all three DB controls OFF. All 33 assertions were NOT RUN in that attempt. |
| Protected-input diagnostic | [Run 48495028395](evidence/STAGING-AUTH-RUN-48495028395/receipt.json), source `5b07e47fe23a0a4fa7afeeaef67501fc5b7a4cde`, reports `strong_synthetic_password_required`. The fixed code means the password field failed its string/20–256-character guard. It does not reveal the value, exact length, or account match. No Auth child ran; private files removed. At 07:23:20 UTC: one user; zero sessions/factors/profiles/admins/households/memberships; all three DB controls OFF. |
| [First baseline](evidence/STAGING-AUTH-RUN-48497165971/receipt.json) | 22/23. Malformed bearer returned 401; the harness did not recognize this platform format. A separate dummy-token probe reproduced the specific denial. Original failure preserved. |
| [One-time pre-MFA cleanup](evidence/STAGING-AUTH-RUN-48498969727/receipt.json) | Native global sign-out returned 204; independent inspection found zero sessions and factors. No qualification assertions. Untrusted metadata remained. |
| [Ordinary rerun](evidence/STAGING-AUTH-RUN-48499168009/receipt.json) | Baseline 23/23 PASS including the malformed-token denial. App and isolated security jobs PASS. MFA enrollment returned 200 but no challenge or verification was observed. One AAL1 session and one unverified factor remained. MFA failed to produce a report, sign-out did not run. The retry required a fresh account. |
| [Dashboard cleanup](evidence/STAGING-AUTH-CLEANUP-48499168009.json) | Both disposable users were deleted. The 07:58 UTC check found zero users, sessions and MFA factors. The encrypted repository secret was retained for that retry. |
| [Run 48501068830](evidence/STAGING-AUTH-RUN-48501068830/receipt.json) | 23 baseline, 6 MFA and 4 sign-out checks passed. App validation and isolated security passed. Ordinary user only. No active sessions or unrevoked refresh tokens remained. The test user, verified factor and encrypted test secret remained at inspection. |
| [Staging cleanup](evidence/STAGING-AUTH-CLEANUP-48501068830.json) | The 14:59 UTC check confirmed zero users, identities, MFA factors, challenges, sessions and unrevoked refresh tokens. GitHub Actions no longer listed the staging secret. The other four repository secret names matched the original list. |

The target is `solapath-subscription-staging`, reference **`ovtkhdsvbkvqjbkujrqw`**, in SOLAPATH organization `ysgzspnedawcbcedznvq`, region `ca-central-1`. Its [creation inventory](evidence/STAGING-ENVIRONMENT-2026-12-09.json) is historical: it was empty then and now contains only the qualified application subset above. The quoted recurring cost remains **$10/month plus possible usage charges**, not a total usage cap. No second paid restore destination was created. Publishable and legacy anonymous keys were used through protected temporary configuration for the anonymous API checks; the earlier REST checks used only the publishable key. No key values belong in this record.

The original [preparation package](evidence/SOLAPATH_Staging_Qualification_Package_2026-12-09.zip) and [assembly evidence](evidence/STAGING-ASSEMBLY-VALIDATION-2026-12-09.md) remain historical source-`8c0b1ce86f39f3e6b9df9f28ff7f1c3d65168fc4` evidence. Exact-source [CI 48459024440](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/48459024440) typechecked all three emitted host entrypoints with Deno 2.9.9. The later staging-only API package is separately identified above; notification and worker entrypoints remain undeployed. A typecheck alone does not establish hosted runtime compatibility, as the preserved version 1 failure demonstrates.

The nine SECURITY DEFINER advisor warnings were [reviewed as intentional privileged RPC boundaries](evidence/STAGING-PRIVILEGED-RPC-REVIEW-2026-12-09.md), with no concrete authorization blocker found for this bounded database scope. That source review does not qualify real bearer/session behavior. All findings remain recorded: five additional warnings concern RLS performance; informational findings cover 15 unindexed foreign keys, 17 RLS tables without policies, two unused indexes, and one fixed Auth connection-count setting. No critical finding was reported. Do not equate the structural/anonymous passes with a zero-finding security approval or change grants merely to suppress a finding.

The legacy security conversion and version 2 API startup recovery are complete within their recorded scopes. The [protected Auth procedure](STAGING-AUTH-RUNBOOK.md) now records successful ordinary sign-in, MFA and current-session sign-out. No full deletion/export, hosted provider backup, Library, or Apple lifecycle qualification has run. The packet maps partial evidence without declaring a complete A-01–A-24, B-01–B-11, or C-01–C-02 PASS.

The unchanged production adapters can provide useful disabled responses once correctly deployed, but their positive claim/storage/worker path retains Production assumptions. Never enable production approval flags or change only the Apple SDK environment to bypass that limitation. Existing base prices and plan scope are owner-approved in the [launch specification](../../docs/subscription-launch.md); usage allowances, implemented benefit coverage, independent Family eligibility, retention, and rights remain separate gates. The controlled staging actions did not rebuild the client, unlock checkout, send messages, or enable payment collection. This statement does not establish the separate legacy replay's outbound behavior.

### Connected environment inventory — December 9, 2026

Read-only Supabase project/branch metadata discovery returned one project within the connected account's visibility:

| Metadata | Observed value |
|---|---|
| Project display name | bolt-native-database-70050774 |
| Project reference | tmdozaxdvammarxsxjai |
| Status and region | ACTIVE_HEALTHY; ca-central-1 |
| Development branches | None returned |
| Explicit production/staging designation | Not present in the returned metadata |

The project reference matches URLs in the tracked SOLAPATH [onboarding integration](../../docs/onboarding-reminder-consent-integration.md) and [payment tracking design](../../docs/subscription-payment-tracking-backend-design.md). That association and healthy status do not establish a separate, isolated test environment. **At that initial inspection, no clearly separate nonproduction target was verified within the connector's visibility.** The subsequent creation and bounded qualification above supersede that initial limitation.

The initial inventory above inspected no customer records or keys and made no schema, configuration, branch, project, or spending changes. A subsequent project-creation step established `ovtkhdsvbkvqjbkujrqw` as the separate staging target; its initially empty inventory is preserved in the environment record, and its later bounded migration/qualification is recorded above. The original associated project remains excluded from synthetic lifecycle/recovery tests. No live-project data/configuration export or full migration history was copied to the staging destination; the installed prerequisite statements came from reviewed, pinned repository sources.

## Hosted and Apple gates still required

- Reconcile owner-approved plan promises with implemented paid operations and unresolved usage caps. Independent Family eligibility/reviewer coverage, purpose-specific retention, and content-route clearance remain decisions requiring evidence; implementation does not approve them.
- Real hosted Auth/session and household tests must exercise resource permissions, complimentary/owner scopes, revocation, deletion retry/partial failure, and preserved free Bible/prayer/privacy/existing-data access.
- DTS 24014448 / FB25797217 tracks StoreKit error 14 and unexpected cancellation. The [last inspected Apple record](APPLE-DIAGNOSTIC-STATUS-2026-12-09.md) confirms the StoreKit supplement and separate notification report FB25926088, including the occurrence-value correction. A newer owner report says a report was submitted and email sent; current attachment details and any additional receipts have not been independently reconciled. Do not duplicate filing based on the older inventory. The exact failed request time remains unknown, and no shared root cause or technical resolution is established. The original standalone sample remains preserved.
- Real sandbox purchase, notification receipt, trial/monthly/annual lifecycle, same-account restore/cross-account denial, renewal/grace/expiry/refund/revocation, and acknowledgement-before-finish require genuine evidence. Keep locked native flags false; a later sandbox checkout candidate must be separately controlled.
- Source, signed-package, and focused offline-recovery evidence is now recorded for Build 281. Public submission and production activation remain blocked by the outstanding hosted, genuine Apple lifecycle, rights, privacy, product-coverage, and operational gates.

## Recovery scope

Emergency disable must clear server approval/billing flags, disable premium enforcement, stop scheduling, and run reviewed release-host/emergency-disable.sql through a trusted operator. It preserves ledger observations and does not cancel/refund Apple subscriptions or drop schema. It does not modify the separate Library rights configuration. Rehearse recovery in staging with synthetic records and verify legitimate access restoration before reactivation; local simulation alone is insufficient.
