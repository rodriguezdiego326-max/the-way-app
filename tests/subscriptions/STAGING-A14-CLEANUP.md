# A-14 cleanup preparation and application — December 11, 2026 Central

**Cleanup is complete and independently verified.** The approved seven-row
application cleanup was followed by owner-controlled Auth-account and secret
removal. [Final evidence](evidence/A14-CLOSURE-2026-12-11.md) confirms both users
absent, all 21 resource counts zero and the A-14 secret absent. Staging V2
`axlfbhiedcrefyffmfvs` and the separate Auth secret remain intact.
The [application evidence](evidence/A14-CLEANUP-APPLIED-2026-12-11.md) preserves
the earlier before/after snapshot. The reusable [transaction](staging-a14-cleanup.sql)
still defaults to ROLLBACK and must not be rerun. No workflow or production action ran.

## Exact approved application deletion

| Target | Rows | Required fixture state |
| --- | --- | --- |
| `billing_candidate.adult_review_requests` | 2 | Own pending requests, no reviewer or review time |
| `private.app_admins` | 1 | Active reviewer `APP_OWNER` only |
| `public.family_account_memberships` | 2 | One OWNER membership per synthetic household |
| `public.family_profiles` | 2 | Exact fixture names, memory disabled, no current study |

The applicant is `solapath-qualification-v2-a14-applicant-dec11@example.invalid`;
the reviewer is `solapath-qualification-v2-a14-reviewer-dec11@example.invalid`.
Both must still be confirmed, active and the only two users. The SQL resolves
their identifiers internally and emits only aggregate counts. It requires
matching profile/household markers and unchanged relationships. It never emits
user UUIDs, password data, factor secrets, bearer values or raw Auth responses.

## Verified safeguards and tests

- The default final statement is **ROLLBACK**. No approval context is supplied
  by the file, so accidental execution fails before fixture deletion.
- The operator must independently confirm the actual connector project. Custom
  SQL settings are assertions about that review, not proof of project identity
  and not a substitute for the owner's approval.
- Exact project/approval markers and a review timestamp within 15 minutes are
  required. Statement and lock waits are bounded to 15 and 3 seconds.
- Tables are locked for the bounded check/delete transaction. Extra users,
  sessions, refresh tokens not confirmed revoked, changed factors, roles,
  ownership, requests, fixture names or release controls cause rejection.
- Household study content, family members/walks/invitations, review audit,
  eligibility, seats, usage or Storage objects cause rejection. They are never
  silently removed through a cascading foreign key.
- All 22 reviewed inbound application/Auth foreign-key definitions must match.
  Unexpected triggers, rewrite rules or changed dependencies cause rejection.
- Every deletion requires its exact affected-row count. A later failure rolls
  back earlier deletions. A second apply attempt refuses the changed state.
- No DELETE/UPDATE/INSERT targets Auth, profiles or Storage; no schema, grant,
  policy, release configuration or network operation is introduced.

The source-derived PGlite test suite verified rollback, the local commit variant,
preservation of all Auth/profile rows, state drift, unknown revocation, extra
content, foreign-key drift, trigger/rule drift, and an injected late failure.
An initial test-harness failure omitted required grace configuration columns;
the harness now uses the repository's actual default INSERT statements. No
application or production control was changed to make testing pass.

```sh
npx --offline --package=node@22 node --test --test-reporter=spec --test-concurrency=1 scripts/test-staging-a14-cleanup.mjs scripts/test-staging-a14-fixtures.mjs scripts/test-staging-a14-ci.mjs scripts/test-staging-expired-token-ci.mjs tests/subscriptions/release-host-integration.test.mjs
```

**147 passed, 0 failed, skipped, cancelled or TODO:** 41 cleanup, 4 fixture,
34 A-14 runner, 54 expiry and 14 release-host tests. Node syntax checking passed.
The [offline test log](evidence/A14-CLEANUP-OFFLINE-TESTS.txt) is preserved, and
the evidence record includes SHA-256 hashes of the SQL, test source, preflight
and log. Explicit Node ESLint recommended rules found zero errors or warnings
in the new test file; the repository's configured rules target TypeScript.
Application typecheck/lint were not repeated because application source and
dependencies did not change. At preparation, hosted deletion, Auth deletion and
secret removal were NOT RUN. The subsequent approved application-fixture
deletion is verified in the execution evidence. The later owner-controlled Auth
and secret removal is independently confirmed in the final closure record.
The offline suite was not rerun for application or evidence-only closure.

## Hosted read-only evidence

The [prepared evidence](evidence/A14-CLEANUP-PREPARED-2026-12-11.json) records:

- Inventory at `2026-12-12T02:28:28.173684Z`: two users/profiles/households/
  memberships, one reviewer, two verified TOTP factors and pending requests;
  zero sessions, unrevoked refresh tokens, review audits, eligibility and seats;
  all four release controls false.
- Catalog at `02:28:54.625132Z`: expected dependencies, no application triggers,
  and zero Storage objects. The household-to-profile foreign key is RESTRICT;
  the profile-to-Auth-user foreign key is CASCADE.
- Dependency read at `02:34:12.651635Z`: no family content, invitations, audit,
  eligibility, seats, usage, Storage objects, rewrite rules or refresh tokens
  not confirmed revoked.
- At `02:36:33.317616Z`, the [read-only preconditions](evidence/A14-CLEANUP-PREFLIGHT.sql)
  extracted before the first DELETE from the prepared transaction passed on V2.
  It ran inside `BEGIN READ ONLY` and ended with ROLLBACK. No cleanup or row
  deletion was executed against the hosted database, even as a preview.

## Controlled application and owner cleanup

All five steps below are complete. The seven application rows were removed
first; the owner then removed the two Auth accounts and exact A-14 secret.
Final independent verification confirmed zero remaining fixtures. The sequence
is retained as the reviewed procedure; the transaction must not be rerun.

1. Obtain explicit approval for the seven application rows above. Reconfirm the
   connected project, no concurrent staging Auth work, original receipt hashes,
   current inventory and exact reviewed source. Recheck if any observation aged
   or another staging task ran; the script independently rejects changed state.
2. After approval, use a copy of the reviewed SQL. Immediately after its BEGIN,
   set transaction-local `solapath.a14_cleanup_project` to
   `axlfbhiedcrefyffmfvs`, `solapath.a14_cleanup_approval` to
   `A14-RUN16-APP-FIXTURES-ONLY`, and `solapath.a14_cleanup_reviewed_at` to the
   actual fresh review's UTC timestamp. Replace only the final ROLLBACK with
   COMMIT. Inspect the resulting diff; never weaken a failed guard or refresh
   the timestamp without a new review.
3. Independently run [staging-a14-inventory.sql](staging-a14-inventory.sql).
   Expect zero households, memberships, reviewer rows and pending requests;
   two Auth users/profiles/verified factors remain; sessions and unrevoked
   refresh tokens remain zero; all release controls remain false.
4. The owner removes only the two named Auth users through
   [Staging V2 Auth Users](https://supabase.com/dashboard/project/axlfbhiedcrefyffmfvs/auth/users)
   and only `SOLAPATH_STAGING_A14_CONFIG` through
   [repository Actions secrets](https://github.com/rodriguezdiego326-max/the-way-app/settings/secrets/actions).
   Account and secret removal are not authorized by this preparation. Leave
   `SOLAPATH_STAGING_AUTH_CONFIG`, other resources and the project unchanged.
5. Independently verify account, identity, session, refresh-token, MFA/factor
   challenge, profile and application-fixture cleanup and secret absence.
   Failed or unavailable checks keep operational closure pending.

Current official [Supabase user-management guidance](https://supabase.com/docs/guides/auth/managing-user-data)
confirms the supported dashboard path, warns that account deletion alone does
not expire a previously issued JWT, and notes Storage ownership can block user
deletion. The prepared procedure requires zero sessions and live/unknown refresh
tokens before deleting application fixtures and never disables session checks,
constraints, RLS or gateway verification.

A-14 is qualified PASS for the defined role/MFA scenario, including final
disposable-resource cleanup. Full current-V2 Stage A still needs the other
scenario evidence. A-03
awaits an expiration-specific Edge diagnostic; Supabase's acknowledgment now
identifies **SU-592932** and contains no diagnostic answer. Production, Apple
StoreKit and membership release gates remain unchanged.
