# SOLAPATH account deletion in isolated staging

December 10, 2026 · [Machine-readable receipt](DELETION-DATABASE-2026-12-10.json) · [Previous baseline](DELETION-AND-RECOVERY-2026-12-10.md)

**The application-data transaction passed.** A-18 through A-21 still need the authenticated end-to-end path. The Stage A count remains **3 of 37**. Billing and checkout stayed off. Production was untouched.

## The database change

The [assembler](../../../scripts/assemble-deletion-extension.mjs) reads [pinned selections](../deletion-extension-source.json) from 32 migration files. It extracts the 66 ownership statements for 22 tables without running historical backfills or replaying application triggers, jobs, policies, or external calls. It installs the tracked Build 148 deletion function. The function can run only through the service role among the three API roles.

| Scope | Verified |
| --- | --- |
| Direct application dependencies | All 59 are present. The original three were profiles, Family profiles and Family account memberships. |
| New tables | 56 direct dependencies, two parents (`circles` and `church_groups`) and `church_live_translation_settings` for a regression found during review. |
| Access | Row-level security on all 59 additions. No policies, application triggers, direct API role table privileges or audit sequence grants. Anonymous and authenticated SQL calls were denied. |
| Source match | [Contained PostgreSQL run](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/48590445544) at [7225ccc](https://github.com/rodriguezdiego326-max/the-way-app/commit/7225ccc9cc72a672de753a296f4941e188b750ed) generated `20261210161649_subscription_deletion_dependencies.sql` with Supabase CLI 2.84.2. The hosted migration `20261210161822` has the identical 56,266-byte payload and the function body matches the original. |
| Rollback | The [same SQL exercise](../staging-deletion-rollback.sql) passed in PGlite, contained PostgreSQL and hosted staging. A separate read verified zero rows across the extension, original account and billing inventories, zero active sessions and all three switches off. A rolled-back audit insert can leave a sequence gap. |

Five synthetic UUIDs satisfied Auth foreign keys without credentials. Database role changes simulated the application and service callers. A savepoint restored an owner, their seat and translation attribution after deletion. The next three calls removed a Family adult, transferred another household to the remaining adult and removed a third household whose sole owner left. The two surviving accounts retained their prayers, shared walks and review requests. Both test seats disappeared and the three audit records were visible only inside the transaction. All five Auth rows were still present at that boundary, as expected. The outer rollback removed the fixtures.

The [original translation constraints](../../../supabase/migrations/20261118224500_church_live_translation_foundation.sql) could block deletion of either the settings creator or the last editor. [Eight local regression tests](../deletion-live-translation-blocker.test.mjs) reproduce each failure and verify the [staging-only correction](../deletion-translation-attribution.sql). Only the deleted profile's attribution is cleared. The church, settings and other editor survive. Both TypeScript fields now admit null. The correction has no production migration or deployment in this change.

## Checks and limits

The [handler integration](../deletion-handler-db.test.mjs) used the tracked handler, real database function and local Auth substitutes. It tested failure at the final audit insert, interruption after the application transaction, and loss of the success response. Retries completed from a new handler and rejected both stale sessions. [Direct SQL tests](../full-deletion-rpc.test.mjs) verified purchase ownership and ledger preservation. A successful data retry adds another anonymous audit event, so counting these events overstates unique account deletions.

The advisor count remained nine security warnings and five performance warnings. Enabling RLS with no client policy on these deliberately inaccessible tables added 59 informational findings. Additional foreign-key indexes support deletion cascades. The original 15 unindexed keys remain. Unused-index counts depend on the measurement window. [Before and after counts](DELETION-DATABASE-2026-12-10.json) are included in the receipt.

This fixture exercises the complete function on selected data. Further review must cover activity cleanup triggers, shared records with unconstrained profile identifiers, media storage, and the retention of pseudonymous purchase records. It does not establish complete erasure across the live application. No deletion endpoint was deployed and the staging API stayed at version 2.

## Fresh offline iOS build

[The simulator run](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/48590445848) compiled a Release app with Xcode 16.4, checked both checkout locks, verified all 134 Scripture assets and installed it on an iPhone SE (3rd generation) simulator running iOS 26.2. It verified the installed executable and web assets against the build output. Launch succeeded and the process was still alive eight seconds later. The job terminated it afterward.

The isolated build has a different identifier, a synthetic server address and a local-only content security policy. It is unsigned. No distribution, Apple upload or physical-device install occurred. Build 281 remains the last verified signed internal build and predates this recovery route.

[The browser check](../../../scripts/test-offline-deletion-browser.mjs) exercises the built client using two new mobile browser contexts. A local fixture supplies a synthetic sign-in, a missing profile and an interrupted Auth step. The test denies the activity and walk reads attempted at startup. It verifies typed confirmation in each language, cancellation, a cleared confirmation after interruption, relaunch without a duplicate request, explicit retry, one sign-out and removal of local session storage. The web asset digest matches the installed simulator payload. The test uses browser storage and simulated HTTP responses. Native Keychain and live sign-in remain open.

The [first browser run](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/48591718957) exited on a missing favicon file. The local server now returns HTTP 404 for that asset. The [next run](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/48592093527) reached sign-out but the test rejected two advisory startup reads. The final test explicitly denies just those additional GET routes. Its write restrictions remain unchanged.

The [final browser and policy run](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/48592521212) passed both languages and all 38 deletion and recovery checks at [64f7294](https://github.com/rodriguezdiego326-max/the-way-app/commit/64f7294d4c8d0013b94cdcc134c243795e5dbc95). [App validation and contained security](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/48592521217) also passed. The local suites passed 442 tests, including 16 new database checks. TypeScript, the language contract and web build passed. Lint reported seven existing warnings and zero errors. The web build retained chunk size and mixed-import warnings.

## Next verification

Use a staging-only deletion endpoint restricted to dedicated disposable identities. Verify the client destination and disabled delivery settings before creating fixtures. Exercise both failure boundaries through the real endpoint and check the old session, refresh token, unrelated accounts, family data, activity cleanup and retained billing records after retry. Verify the setup route in both languages on a fresh, locked, signed internal build connected to that environment. Keep production and Apple checkout disabled throughout this rehearsal.
