# A-17 requester push export — version 4 candidate

Follow-up: [staging installation and Run #19](A17-PUSH-STAGING-QUALIFICATION.md) now pass 26/26 genuine client checks. The implementation and original offline snapshot below describe the candidate commit; v4 device integration remains pending.

This implements the next bounded A-17 scope after commit `5b7e24965d859afd7e3e05884eaf604217290e51`: two requester-only push history sections. **The candidate has 50 categories and 442 allowed top-level fields.** The installed and previously qualified version 3 remains 48 categories and 429 fields.

`exportAccountDataWithPush()` is a separate opt-in entry point. Existing UI, staging transport, native build scripts and v1–v3 entry points keep their existing contracts. Enabling v4 in a device build requires a subsequent staging integration and qualification milestone; this commit does not make the installed app use it.

| Section | Allowed fields |
| --- | --- |
| Push registrations | `platform`, `environment`, `enabled`, `app_build`, `created_at`, `updated_at`, `last_registered_at`, `invalidated_at` |
| Delivery history | `status`, `attempt_count`, `last_attempt_at`, `created_at`, `updated_at` |

Tokens, installation IDs, device row IDs, delivery row IDs, notification IDs, APNs IDs, internal errors, payloads, actor identities and other recipients are absent from both projected sections. The server's requester ID is transport verification metadata and is removed from these sections. A delivery must match both the requester's registration and the requester's notification; a valid foreign key alone is insufficient. Shared-household membership never grants another adult's push history.

## Implementation and validation

The read-only `export_my_push_records_v1()` RPC takes no account or other arguments. It uses the existing checked active-session helper, an empty search path, an authenticated-only execute grant and explicit field lists. The underlying tables keep RLS enabled with no direct table or column grants for anonymous, authenticated or service roles in this staging candidate. The guarded package installs only two tables, their existing indexes and the projection RPC. It includes the source repository's existing token-constraint correction without replaying push registration, dispatch or sending functions.

One scalar JSONB response avoids REST row-limit truncation. PostgreSQL STABLE semantics keep the two push sections and their exact counts on the calling statement's snapshot. Ordering uses internal primary keys without returning them. The whole account file still consists of sequential reads, not a database-wide atomic snapshot. The server bounds combined push rows at 50,000 and payload bytes at 25 MiB. The collector applies those same limits across the existing categories, new sections and final membership recheck, then rechecks Auth before returning any file. Errors discard the entire result with a generic message.

The [validation receipt](evidence/A17-PUSH-EXPORT-OFFLINE-2026-12-12.json) records 384 passing tests: 113 new projection/schema checks and 271 existing regression checks, with no failures or skips. Tests execute the actual collector and exact guarded SQL in local PostgreSQL with synthetic A/B/C identities. They cover both crossed recipient/device combinations, direct-access and execute denial, revoked/expired sessions, banned/deleted users, absent history, invalidated registrations, more than 1,000 records, row and byte budgets, account changes, membership revocation, malformed responses and source/catalog drift. TypeScript and changed-source lint pass.

Reproduce locally:

```sh
NODE_OPTIONS="--import=$PWD/tests/subscriptions/offline-network-guard.mjs" \
  node --test --test-concurrency=2 \
  scripts/test-staging-push-export-schema.mjs tests/subscriptions/data-export-push.test.mjs \
  scripts/test-a17-coverage.mjs scripts/test-privacy-data-inventory.mjs \
  scripts/test-staging-export-schema.mjs scripts/test-staging-personal-export-schema.mjs \
  tests/subscriptions/data-export.test.mjs tests/subscriptions/data-export-shared.test.mjs \
  tests/subscriptions/data-export-personal.test.mjs tests/subscriptions/data-export-delivery.test.mjs
npm run typecheck
node scripts/prepare-staging-push-export.mjs /new/directory/outside/repository
```

The last command creates a review packet; it does not install it. Installation requires the exact V2 target and purpose settings, an unchanged 71-relation baseline, unchanged authority helpers, exactly the three known synthetic users, no active sessions/refresh tokens/MFA factors, and disabled release controls. Drift or duplicate installation rolls the transaction back.

## Original candidate milestone snapshot

No hosted schema change, real sign-in, push send, workflow run, signed build or iPhone test was performed in this milestone. Source changes are isolated on `codex/a17-push-export-v4`. Earlier Run 18 and Build 296 results do not qualify version 4. The subsequent staging installation and genuine Auth qualification are now recorded in the follow-up above. The remaining next step is v4 staging transport/device integration.

The two relations stay pending in the installed-v3 inventory. The 15 retention decisions, other community/service projections, physical-iPhone cache inspection, A-03 Edge attribution, StoreKit lifecycle and full release readiness remain open. This scope sets no retention schedule and performs no disposal.

Implementation references checked December 12, 2026: [Supabase function privileges and fixed search paths](https://supabase.com/docs/guides/database/functions), [PostgreSQL function volatility](https://www.postgresql.org/docs/current/xfunc-volatility.html). Project-specific conclusions above come from the source contract and local executable checks.
