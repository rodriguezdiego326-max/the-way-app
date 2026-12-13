# Former-household invitation export v7

Status: **installed and independently verified on Staging V2; genuine-client qualification pending.** The [hosted handoff](HOSTED-HANDOFF.md) records the guarded installation and prepared 29-check runner. All 954 offline release tests pass. The installed phone app still uses the qualified v6 collector. This extends invitation coverage; it does not complete A-17 or release readiness.

The candidate adds one category and three allowed fields to v6: **69 categories / 520 allowed fields** in total. It extends the already-reviewed invitation relation, so the other **69 subject-response candidates** remain unchanged. Build 310 remains the qualified device baseline for 68 categories / 517 fields.

## Subject and field decision

The category is `former_household_invitation_history`. A row qualifies only when its stored creator or acceptor is the authenticated requester, its parent household still exists with a different non-null owner, and the requester has no current membership in that household.

| Field | Meaning |
| --- | --- |
| `participant_role` | `issuer`, `acceptor` or `both`, derived only from the stored requester links |
| `issued_at` | The requester's own issuance timestamp; null for an acceptor-only row |
| `accepted_at` | The requester's own acceptance timestamp; null for an issuer-only row |

No invitation code, row identifier, household identifier/name, peer identity, expiration date or revocation date enters this category. A peer's acceptance date is not returned to the issuer, and a peer's issuance date is not returned to the acceptor. Current-household categories retain their existing v6 contract.

The name describes invitations outside the requester's current household. These records alone do **not** prove prior membership, departure date or why access ended. Missing counterpart links are allowed when the requester's own stored attribution remains. Both-erased links, missing parents, null-owner parents and households still owned by the requester are excluded; identity is never inferred from text. Household deletion cascades remove its invitation rows, which this export cannot recover. Invalid or missing own-action timestamps reject the entire result rather than inventing dates or silently skipping a subject record.

The independent [contract](projection-contract.json), [SQL projection](projection.mjs) and [actual TypeScript collector](../../../../src/lib/dataExportFormerHousehold.ts) are compared in the tests.

## Authorization and complete-file behavior

The zero-argument public function `export_my_former_household_invitations_v1()` is `SECURITY INVOKER`. Its private implementation is `SECURITY DEFINER` with an empty search path, derives the actor from the existing active-session helper and requires agreement with `auth.uid()`. Both functions revoke default execution and grant only `authenticated`. No table access, schema creation rights, roles or policies are added.

The client verifies Auth and current membership before the new RPC, compares the RPC membership envelope, runs the unchanged v6 collector, verifies its household output, checks membership again, and verifies Auth again. An Auth listener covers the whole operation. All six membership reads count toward the 50,000-row limit; the final serialized export must also fit within 25 MiB of UTF-8. Extra keys, inconsistent counts, wrong actors, invalid dates, changed membership, revoked sessions, cancellation and provider failures reject the whole file using the fixed error `data_export_unavailable`.

These sequential reads do not form an atomic account-wide snapshot. A membership change that is entirely reverted between observations may not be detected. The SQL response itself uses its statement snapshot. No complete history, account-wide erasure or retention guarantee follows from this export.

## Guarded staging packet and live preflight

[The assembler](../../../../scripts/assemble-staging-former-household-export.mjs) generates an additive packet and a separate read-only preflight. It performs no provider operation by itself. The packet pins the qualified v6 generator digest and checks the retained catalog, existing export/authority functions, three synthetic accounts, zero sessions/refresh rows/MFA, disabled release controls and absence of active administrator roles, cron jobs, schema-creation rights and new-function collisions.

Explicit table and column checks reject client writes to invitation attribution or membership records and protected household owner identifiers. They include effective privileges inherited through PUBLIC. The installer locks the reviewed tables and repeats the existing-function/catalog guards before checking the exact new function bodies, owners, signatures, search paths and grants.

The generated installer contains only two new function definitions and their execution grants. It does not insert fixtures, alter retained records, change deletion behavior, approve a retention period or enable billing. Its project/purpose settings must be supplied explicitly by the reviewed caller.

At **December 13, 2026, 3:34:25 a.m. Central**, the exact generated preflight passed against SOLAPATH Staging V2 in a repeatable-read, read-only transaction. It reported `a17_former_household_preflight_verified` with existing 68/517 and candidate 69/520 scope. This verifies installation prerequisites only; it is not hosted RPC or genuine-client qualification. [The evidence](../../evidence/A17-FORMER-HOUSEHOLD-V7-OFFLINE-2026-12-13.json) records the query digest and timestamp. Preconditions must be checked again immediately before any later installation.

## Validation

**893/893 offline release tests passed**, including the 98 new former-household cases. Typecheck, repository lint, language contract, all 134 reviewed Scripture assets and the production web build passed. Seven existing lint warnings, existing dynamic-import warnings and the bundle-size warning remain.

Tests execute the generated SQL in disposable PostgreSQL/PGlite and run the actual TypeScript collector. All three synthetic actors receive exactly their own action projections. Coverage includes leaving/joining households, owner consistency, erased links, cascade deletion, peer-action exclusion, invalid provenance, anonymous/service-role denial, session revocation/expiration, account switches, membership changes, field/count tampering, more than 1,000 rows, combined limits, and installation permission drift. Synthetic Auth shims are not evidence of genuine hosted authentication.

Run from the repository root with the pinned Node runtime:

```sh
node scripts/test-release-closure-offline.mjs
npm run typecheck
npm run lint
node scripts/test-language-contract.mjs
node scripts/verify-scripture-assets.mjs
npm run build:web
```

## Next execution gate

Independent v7 hosted expectations, the exact-source genuine-client runner, guarded installation and post-installation verification are complete. Next, qualify all three accounts plus revoked-bearer and isolation checks, and independently reverify all retained/added values and zero sessions. After hosted qualification, integrate the opt-in collector into the staging app, qualify native delivery/cache behavior, and obtain a new signed staging build for phone validation. Build 310's existing source and evidence remain intact.

No retention/deletion policy is approved here. The [community lifecycle map](../community/RETENTION-DELETION-MAP.md), four contributor resolutions, six store/provider scopes and all 15 retention decisions remain open.
