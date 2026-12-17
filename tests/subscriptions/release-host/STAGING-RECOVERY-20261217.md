# SOLAPATH Staging recovery rehearsal · December 17, 2026

**Read-only rehearsal passed. Physical restore remains untested.** No clone, in-place restore, schema change, queue write, Apple action or customer release occurred.

## Reference point

The [Staging V2 dashboard](https://supabase.com/dashboard/project/axlfbhiedcrefyffmfvs/database/backups/restore-to-new-project) listed seven completed backups. The selected backup is **2026-12-17 06:08:50 UTC** (12:08:50 a.m. Central). The expected state was reconstructed from retained history. The contents of the physical backup have not been read.

| UTC | Evidence | Expected access |
| ---|---|---|
| 05:51:06 | The device recorded a purchase expiring at 06:15:54 | Family |
| 06:03:23.996 | Staging received a matching refund while access was still active | Free |
| 06:08:50 | Backup listed after refund, before scheduled expiry | Free |
| 06:10:40 | Migration version 20261217061040 adds linked resubscription logic | Outside expected snapshot |
| 11:08:16 and 11:09:49 | Later subscription notification and device claim | Family on current Staging only |
| 11:37:59 | Linked DID_RENEW with no separate claim for this renewal | Family through 12:08:15 on current Staging |

A migration version is an expectation, not proof of snapshot contents. The expected ledger has 39 entries ending at 20261217015420. The verifier checks the ledger digest, membership function body, five claims, 28 events including one TEST, three refunds, ownership and access over time. It also checks billing switches, private access, retained queue inventory, cron and HTTP queue indicators, and Storage metadata. The aggregate hashes cover complete source rows in canonical order. No individual transaction, user, receipt or credential is printed.

## Tests run on Staging V2

Each query used a read-only transaction ending in rollback. [The simulation generator](replay-staging-recovery.mjs) uses the reviewed SQL body from migration 20261217015420 and restricts history to the chosen time. Current account, permission, queue and configuration checks use live Staging state. They cannot establish the historical configuration of a backup.

Run `node tests/subscriptions/release-host/replay-staging-recovery.mjs snapshot` from the repository root. Review the emitted SQL before executing it on Staging V2. Substitute a case from this table to repeat each simulation. The two alert cases depend on the existing [alert SQL](staging-subscription-alert.sql) and may report additional independent issues if live conditions change.

| Input | Observed result |
|---|---|
| snapshot | All 13 checks matched. Family one second before the refund boundary, Free immediately after, at backup time, after expiry and at the later sale probe. |
| missing-refund | Rejected by events, refund linkage and plan history. Incorrect Family access at the backup timestamp was detected. |
| wrong-owner | Rejected by account binding, other accounts and plan history. |
| later-sale | Rejected by claim digest and plan history despite Free at the backup timestamp. |
| billing-enabled | The simulated enabled flag caused billing_disabled to fail. |
| alert-mismatch | ALERT with ENTITLEMENT_MISMATCH. |
| alert-queue | ALERT with REFRESH_JOBS_READY. |
| Unfiltered current database | The [restore verifier](staging-restore-20261217.sql) correctly rejected current Staging on claims, events, membership body, migration history and plan history. |

The first watch run scheduled for 05:33 Central recorded completion without a published result. Notification delivery is unknown. An independent execution of pinned alert blob `7a6c62ce25bcf845c09903ef3942b1e21d180382` at 05:38:41 Central returned QUIET and MATCHED. No jobs were ready, no leases had expired, and no new review rows appeared. The retained synthetic baseline was six notification and three refresh reviews. Simulations tested alert decisions only. They did not send an incident notification. The watch has a finite 168-run hourly schedule.

## Isolated provider drill

1. Confirm authorization for a new temporary paid target and its removal. Confirm the selected backup is still listed. If unavailable, derive a new reference from the replacement backup and rerun the controls before grading it. Never restore in place.
2. Verify the destination is a separate project in the intended organization and region. Record the provider backup timestamp, source and new target references, compute tier, start time and isolation controls. Keep app traffic, Apple callbacks, outgoing integrations, workers, credentials and migrations disconnected. Review clone isolation for copied Auth data, roles and Vault material. Do not send email or exercise checkout.
3. At database readiness, verify the new reference independently. Run only the unmodified [restore verifier](staging-restore-20261217.sql) there. Require one row with 13 checks, matches_expected_snapshot true and an empty failures list. Errors and unexpected results need investigation. Do not delete evidence or migrate the clone to make it pass.
4. Confirm external isolation and provider provenance separately. Record elapsed recovery time and the independent Storage inventory. Empty object metadata is not a test of Storage byte recovery. Verify the original Staging plan and watch after the drill. Remove only the authorized temporary target, confirm removal and record compute duration.
5. Retain aggregate results and unresolved differences. Keep production billing off and keep the hosted recovery gate open until actual restore evidence exists.

[Supabase clone scope](https://supabase.com/docs/guides/platform/clone-project) · [Compute billing](https://supabase.com/docs/guides/platform/manage-your-usage/compute) · [Staging operations guide](STAGING-SUBSCRIPTION-OPERATIONS.md)
