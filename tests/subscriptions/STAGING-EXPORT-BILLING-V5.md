# A-17 billing export v5 — hosted qualification package

December 12, 2026. **Bounded hosted qualification PASS: 23/23 genuine-client checks and independent cleanup/data verification.** [Run 113](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/49058637298) qualified commit `02fe3179256d5b431a48a383039aab3326dc910b`. The [qualification evidence](evidence/A17-BILLING-QUALIFICATION-2026-12-12.json) binds the original installation, reviewed client plan, sanitized receipt and independent inventory. Build 308 now integrates v5, is signed and delivered to owner-only TestFlight, and has completed the bounded physical export/cache sequence. Build 305 retains its earlier v4/cache evidence. Full A-17 remains open.

## Candidate scope

The [reviewed billing projection](staging-export/billing/README.md) adds 12 categories and 46 fields to the existing v4 collector. The opt-in v5 response contains 62 categories and 488 allowed fields. The owner has installed the isolated v5 staging Build 308. The [deletion map](staging-export/billing/RETENTION-DELETION-MAP.md) remains an engineering review, with all 15 retention decisions open.

`prepare-staging-billing-hosted.mjs` combines the reviewed one-function installer with 1,045 deterministic synthetic rows in 12 existing private billing tables. It preserves every one of the 3,176 existing application records across 60 unaffected tables. The preinstallation snapshot fingerprints all 72 tables; the 73rd relation is a view. Its metadata must match the reviewed v4 catalog, including the five authority functions and permissions.

All fixture eligibility is expired, review requests are declined, the shared seat is revoked, observations are ineligible, inbox rows are completed/review and refresh jobs are in review. The fixed January 2026 history is required to be expired at application time. Release, purchase-binding, grace and enforcement controls remain disabled. No cron or administrators may exist. These synthetic rows use the Production enum only to exercise the isolated schema's contract; they are not Apple transactions, receipts or commercial entitlement evidence.

Account foreign keys are resolved from the three existing synthetic email accounts and their memberships inside the transaction. Nonce-derived IDs identify only new fixture records. Crossed lineage/transaction pairs, a matching Sandbox identifier and an unbound notification deliberately exercise exclusion. Account A has 1,005 old daily counters to expose truncation at the provider's 1,000-row limit.

## Installation and verification

The packet locks the existing tables and Auth inventory, requires zero sessions/refresh tokens/MFA, verifies all baseline row fingerprints and rejects unreviewed billing triggers. It creates one zero-argument RPC and grants authenticated execution only. It adds no tables, credentials, users, active eligibility, new recipients, schedules or raw-table grants. Every inserted value and every unaffected row is checked before commit. A repeat install refuses to overwrite the fixture.

Use the generated `body` with the migration tool's transaction; record the exact submitted byte hash in the installation receipt. The separately generated repeatable-read, read-only verifier confirms the data, unchanged schema/authority, disabled controls, inactive history, exact RPC and zero sessions. It must run before client qualification and again after sign-out. A successful HTTP logout response is not a substitute for the independent server inventory.

## Bounded client run

The existing `Validate SOLAPATH` workflow has an additional manual-only `billing-export` job on `codex/release-four-area-closure`. The default branch is unchanged. The branch-only offline workflow has no credential-bearing jobs. A separate [client source plan](evidence/A17-BILLING-CLIENT-PLAN-2026-12-12.json) rebinds the launcher while preserving the immutable installation receipt and all six reviewed packet hashes. It requires this repository and branch, exact reviewed SHA, first run attempt, a clean checkout, completed offline checks and a fresh independent preflight. It shares the staging Auth concurrency lock with previous qualification workflows and never cancels an active run.

The existing three password secrets and fixture binding enter only the client-check step. The runner consumes them from memory, retains no refresh token and writes only a validated sanitized receipt. It makes no application writes, admin requests, token refresh, purchase, message or provider-hook calls. It checks 23 bounded cases:

- Anonymous billing RPC denial.
- Three provider-issued/accepted bearers and exact 62-category exports: 4,078 rows for A, 61 for B and 62 for C.
- A's 1,005 billing counters, push registrations and memories without truncation.
- The private billing schema remains excluded from the Data API for each account.
- Both foreign-account argument attempts for each account fail; the RPC takes no caller-selected account.
- Current-session sign-out for each account, followed by denial of the same bearer at the billing RPC.

Fixture history is retained for later staging/device qualification; cleanup here means closing issued test sessions and proving data preservation. No test user or historical evidence is deleted. The runner always requires independent server verification and never sets device, full A-17 or release-ready flags.

## Offline validation

The focused suite has 57 tests. It executes the actual installer, projection and opt-in collector against PGlite and tests failure cleanup, identity/dispatch/source drift, canonical fixture ordering, extra/private fields, cross-account substitution, pagination, schema exposure, output bounds, credential redaction and unchanged data. The local provider models PostgREST routing; real provider issuance and API behavior remain hosted checks. The common offline suite includes this file and runs under the network guard.

The preflight dashboard review confirmed seven security email-notification switches off, no Auth hooks, only public/graphql_public exposed and a 1,000-row API limit. Leaked-password protection remains enabled. No dashboard setting was changed in this milestone.

Provider references: [current-session sign-out](https://supabase.com/docs/guides/auth/signout) and [Data API access boundaries](https://supabase.com/docs/guides/api/securing-your-api). The RPC also checks the active session server-side; sign-out is not treated as cryptographic JWT revocation.

## Completed hosted result

At 8:55 p.m. Central, the three existing provider accounts passed all 23 checks. The run made 191 bounded requests, including three password sign-ins and three current-session sign-outs, with zero refresh or privileged requests. All expected values, fields and row counts matched; anonymous requests, foreign-account arguments, raw billing-schema access and the same bearers after sign-out were denied. The downloaded artifact digest and strict receipt validation matched the exact source and client plan.

At 8:56 p.m. Central, the independent read-only verifier again proved all 3,176 original application rows and all 1,045 inactive billing fixture rows unchanged, with exact schema/function permissions and disabled controls. The server inventory had three users and zero sessions, refresh tokens, MFA factors, administrators or active adult eligibility. The fixture remains available for later device qualification.

The same manual run passed all 561 tests in the 44-file offline manifest, audit, typecheck, lint, language, 134 Scripture assets and web build. Lint retains seven preexisting warnings and the build retains its chunk-size warning. The security advisor has no critical findings and eleven authenticated-definer warnings, including the reviewed billing projection. This scoped proof does not close the other A-17 relations, six store scopes, fifteen retention decisions or device/release gates.

## Staging integration candidate

The branch `codex/a17-billing-export-v5` connects the qualified collector to the isolated staging privacy screen in both languages. Its transport permits only the zero-argument billing export RPC under the verified account session and validates the complete 12-category envelope. The ordinary application still uses its existing collector. The five collector files match the hosted-qualified source exactly; the cleanup and lifecycle files match signed Build 296. The package files match the separately qualified toolchain at `02fe317`, including its scoped development dependency fix; they are not represented as identical to Build 296.

The expanded 46-file offline manifest passes **605/605 tests** locally. It adds device-transport and exact-file validation for all three synthetic account exports. Bilingual screen checks cover complete billing delivery, rejection of private billing fields and sign-out clearing. Native packaging guards pass, along with typecheck, lint (seven existing warnings), language, 134 Scripture assets and web builds. The local isolated web manifest has 23 source inputs and seven output assets.

The push-triggered unsigned simulator check passed all 14 native lifecycle/cleanup cases in Run 9, attempt 2, at the exact integration commit `93cac4561d0fcbd3a71dd4c75bc8abc2aeb07f66`. It uses a synthetic v5 payload with 62 categories and 1,005 billing counters, push registrations and push deliveries each, with the real native filesystem plugin and simulated share callbacks. The first attempt timed out while listing simulators before compilation; the same-source retry passed. The [native qualification record](A17-V5-NATIVE-QUALIFICATION.md) preserves both outcomes and independent artifact/source reconstruction. Build 308 is now signed, independently package-verified and delivered to owner-only TestFlight; the bounded physical export/cache sequence is now complete. No hosted sign-in, migration, purchase or Apple upload was part of this offline check.

After [Build 308 owner-only delivery](../../docs/staging-build308-owner-delivery.md), the bounded phone sequence passed: exact A/B/C files, owner-reported English/Spanish sharing and cancellation, controlled resume/restart cache reports, final signed-out confirmation and independent server verification. The [device evidence](A17-V5-BUILD308-DEVICE-QUALIFICATION.md) retains each result and its limits. A file match alone does not establish Auth or complete device qualification.
