# SOLAPATH release progress — December 12, 2026 Central

**The v3 staging schema/fixture milestone and disabled-operation qualification are complete. Release is not ready.** No new Actions run, signed build, Apple purchase, public release, production change or account/secret deletion occurred.

## Completed work

- [Reviewed implementation](https://github.com/rodriguezdiego326-max/the-way-app/commit/e6bf244f1942bb928b107de7a5b46d5220374e73): atomic v3 fixture extension, independent expectations/file matching, restricted 48-category client collection and 288 required security checks. The new job is manual, default OFF, exact-commit, isolated-branch, attempt-1-only and mutually exclusive with the old qualification jobs.
- [Staging installation](A17-PERSONAL-INSTALLATION-2026-12-12.json): migration `20261212092623_a17_personal_export_v3_fixture_extension` on `axlfbhiedcrefyffmfvs`; 71 application relations verified, 1,072 original rows unchanged, 80 synthetic records added, no Auth writes. The 410,801 stored SQL bytes exactly match SHA-256 `5da614ccb297b5efad48fcd58d49f4414630d03af8908c04dbbca2035671299a`. A separate read-only verifier passes. Three fixture users remain; sessions, refresh-token rows, MFA factors, App Owners and adult eligibility are zero. All four release controls remain OFF.
- [Current V2 A-08/A-23/A-24](STAGING-V2-DISABLED-OPERATIONS-2026-12-12.json): seven disabled service bridges returned the expected values before and after two separately committed OFF-to-OFF recovery calls. Seven operations-health counters were zero in both observations. Every original/new fixture value and security definition was rechecked. These results do not qualify active billing, shutdown under load or provider restoration.
- [Offline validation](RELEASE-V3-OFFLINE-2026-12-12.json): **1,165/1,165 Node tests across 73 files**, no failures/skips/cancellations/TODO; **17/17 Python tests**; TypeScript, language contract, ordinary web build and synthetic export-device build pass. New JavaScript syntax/lint: 14 files, zero errors/warnings. Repository lint: zero errors, seven existing React warnings. Builds retain existing chunk-size warnings. Full Node log SHA-256: `66b90f8211e3bb9e8e06662cb5cf6f4a3386ce38243f6613dfd36244769b6fa9`.
- [Trigger audit](RELEASE-V3-TRIGGER-AUDIT-2026-12-12.json): 19 isolated/integration workflow definitions and 11 main definitions inspected; zero push matches for the isolated branch, no open PR for it, and no Codemagic automatic trigger. Integration/main are preserved. The complete diff is restricted to staging qualification tools, workflow dispatch and evidence/documentation; app production configuration and pricing are unchanged.

The PostgreSQL rehearsal used synthetic Auth and copied synthetic fixture data. It applied the exact private extension SQL and ran the guarded recovery twice locally before hosted execution. No local simulation is counted as genuine Auth or device evidence. The actual installation binding also passes offline validation using synthetic password placeholders, without a sign-in.

## Findings and corrections

The new qualification transport requires exact returned columns for explicit v3 projections. An injected unexpected private field now fails the response before collection, instead of being silently dropped. Independent safe boundary checks and local signout still run; any required failure blocks the whole result. Regression tests cover malformed/network responses, identity/session/catalog drift, changed original/new data, cross-account leakage, timestamp boundaries, receipt forgery, token refresh, privileged paths, writes and production destinations.

Two existing workflow regression tests depended on job order. The new job was placed so their original isolation assertions remain unchanged and all suites pass. No historical assertion was weakened, and Run 17's v1 scope is preserved.

The [provider security check](STAGING-V2-SECURITY-ADVISORS-2026-12-12.json) completed with no critical issue reported, but is not a zero-findings audit. [Leaked-password protection](https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection) is disabled and remains open. Nine intentional authenticated SECURITY DEFINER entrypoints and 20 deny-access RLS tables remain explicitly documented. Application trigger count is zero; the provider's 11 storage and one Realtime triggers were preserved. No access was expanded to clear an advisor warning.

A live dependency-advisory scan, Deno/native Xcode compilation, genuine v3 client execution and physical v3 delivery were not run. Offline test success does not establish these results.

## Four remaining release areas

| Area | Current verified position | Evidence still required |
| --- | --- | --- |
| A-17 export | v3 schema/fixture installed; 48-category collector and 288-check runner tested offline; [Run 17](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/48948331547) remains its original 122/122 v1 result | One specifically approved current-commit v3 run plus original artifact/post-inventory review; a separately reviewed signed staging build; real iPhone export/share/cache tests; unresolved protected/community/media/retention scope |
| A-03 expiry | [Run 15](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/48897827768) and fresh allowlisted gateway-log review show valid 200 and later 401 `asymmetric_jwt_rejected`; Auth and PostgREST expiry evidence is preserved | Expiration-specific Edge rejection evidence tied to the unchanged genuine bearer; Supabase case SU-592932 still has no technical resolution found |
| Apple StoreKit | DTS 24014448 and Feedback FB25926960/FB25926088 acknowledged; no new verified transaction, restoration or delivered-notification result | Authorized live Feedback Resolution review and current genuine Sandbox purchase/restore/notification evidence; no duplicate submission is needed |
| Final security/release | A-14 defined role/MFA scenario remains PASS; current V2 disabled-operation scopes above pass; full offline regressions pass | Remaining current-V2 Stage A scenarios, full-scope privacy/retention, provider recovery, enabled-policy design/qualification, Apple lifecycle and signed device evidence |

The [provider/device record](RELEASE-PROVIDER-BLOCKERS-2026-12-12.json) distinguishes mailbox acknowledgment from a fix. Automatic approval review rejected observing Apple's identity origin because sign-in/re-authentication requires explicit authorization. No workaround or duplicate support message was attempted. An authorization question remains pending.

The owner confirmed an available iPhone with **SOLAPATH 281** and **SOLAPATH Staging 285**. Build 285's original source compiles the now-deleted project `ovtkhdsvbkvqjbkujrqw`; it is not a V2 device candidate. Neither installed build contains v3 export. Do not enter current fixture passwords into 285 or count older device passes for the new implementation. No repeat of already accepted offline-Bible checks is needed merely to record those passes.

## Immediate controlled continuation

Follow [the v3 runbook](../STAGING-EXPORT-PERSONAL-CI.md). Obtain fresh independent preflight and authorization for **one** current-commit A-17 personal run; existing secrets alone and Run 17's consumed approval cannot authorize it. Keep all other switches false. Validate the downloaded original receipt and independently recheck schema, fixture rows, sign-in history, session/refresh disposition and controls before accepting the bounded client result. Then prepare and review the signed export-only V2 candidate for owner-only device testing. Nothing in this record grants workflow, signing, upload, cleanup or release permission.
