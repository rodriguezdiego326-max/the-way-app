# SOLAPATH deletion and recovery checks

December 10, 2026 · [Source f425e16](https://github.com/rodriguezdiego326-max/the-way-app/commit/f425e1686956f0bbb5c2419f79d05b688c3cb02e) · [Aggregate results and dependency inventory](DELETION-AND-RECOVERY-2026-12-10.json)

**Three hosted checks passed with every release control off.** The other 34 rows in the [qualification matrix](../HOSTED-STAGING-QUALIFICATION.md) remain open. The new client code requires a fresh internal package. Signed Build 281 is unchanged.

## Hosted staging

The operator verified the project, organization, migration, sole Edge Function, locked version 2 package and absent scheduler before running the drill. The [structural checks](../staging-hosted-verification.sql) passed before and after it. Only the three already-disabled database controls received updates. No production changes, fixture accounts, scheduled jobs or Apple requests were part of the drill.

| Row | What ran | Verified result |
| --- | --- | --- |
| A-08 | Seven public billing functions under the service role in read-only SQL transactions before and after recovery | Release returned false. Purchaser returned null. Reserve returned disabled. Enqueue returned zero. Neither claim returned a row. The synthetic notification returned unknown. |
| A-23 | Two separately committed executions of the [emergency-disable body](../release-host/emergency-disable.sql) with extra guards | Both preserved the three false singletons. Ledger, household and membership tables remained empty. No Library tables were present. Shutdown of an enabled service still needs a separate test. |
| A-24 | Six snapshots with the [operations-health query](../release-host/operations-health.sql) around the two executions and service checks | Billing remained off. All seven health counters and 23 supplemental counts were zero throughout. A final standalone health query agreed. |

The emergency script checks enabled values. The drill also required exactly one row per control and rejected unexpected triggers or rules. The health query counts quarantine entries in the review table. A separate count checked manual-review rows in the inbox. Empty queues establish the clean baseline only.

## Deletion recovery

A data deletion can commit before the separate Auth step fails. On relaunch the previous client routed a signed-in person without a profile to setup. That screen had no route back to deletion. The new route is **Setup → Account options → Delete My Account** or **Configuración → Opciones de cuenta → Eliminar mi cuenta**. No setup completion, profile creation or automatic deletion is required. Both routes retain typed confirmation and the Apple subscription notice. Retrying a failed local sign-out sends no second deletion request.

| Local test | Passed | Coverage |
| --- | ---: | --- |
| [Edge Function](../delete-account-edge.test.mjs) | 8 | Tracked handler with simulated Auth and database calls. Verified caller identity, operation order, failures and explicit retries. |
| [App and screens](../deletion-recovery-ui.test.mjs) | 8 | Real React components in JSDOM. Verified English and Spanish recovery, account changes, a late startup response, confirmation reset, duplicate taps and failed sign-out. |
| [Family deletion](../deletion-family-cascade.test.mjs) | 5 | Local PostgreSQL with Auth shims. Exercised the tracked Family and profile deletion fragments, adult removal, successor selection, sole owner, review and seat cleanup, unrelated data, usage timing and rollback after a late failure. |
| [Encrypted ledger recovery](../ledger-recovery.test.mjs) | 1 | Two in-memory PGlite databases. A modified copy was rejected. Counts and sorted hashes for two lineages, two transaction owners and three observations matched. Revoked access remained free and reassignment failed. |

The 22 new checks are included in the 179 subscription tests. Another 158 related checks passed. TypeScript, the language contract and the web build passed. Lint produced seven warnings in unchanged files and zero errors. The build retained chunk size and mixed-import warnings. GitHub passed [subscription and recovery checks](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/48586720346) and [app and isolated security validation](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/48586720413). Both manual Auth jobs were skipped as intended.

The [local fixture](../isolated-ledger-fixture.mjs) verifies the reviewed bootstrap and candidate digests. The A-22 drill used authenticated encryption bound to both hashes, a one-use nonextractable key, and an empty destination. The copy stayed in memory, both databases closed and no backup file was retained. This covers three synthetic tables only. Hosted provider recovery, real Auth, storage and the full application remain open.

## Next verification

1. Build a contained deletion fixture from reviewed dependencies. The staging inventory found only three of 59 public tables referenced by the [tracked data function](../../../supabase/migrations/20261115193033_build148_shared_family_accounts.sql). The [receipt](DELETION-AND-RECOVERY-2026-12-10.json) lists all 56 missing tables. The data function and [deletion endpoint](../../../supabase/functions/delete-account/index.ts) are absent. Keep outbound work disabled and exclude the historical migration replay.
2. Use a dedicated synthetic session and an independently checked staging client. Verify the complete data transaction, force a late rollback in isolation, and exercise a separate Auth failure. Reopen the app and complete deletion without onboarding. Check revoked access, unrelated data and Family ownership.
3. Verify the new route on a fresh locked internal build in both languages. Keep checkout disabled. Apple subscription lifecycle and hosted backup checks retain their separate requirements.
