# SOLAPATH Staging database recovery · December 17, 2026

**Hosted restore passed all 13 checks.** Supabase restored the December 17 backup to one temporary Micro project. The original Staging database stayed online. The temporary project was removed after verification.

## Hosted results

All times below are UTC on December 17. The source was SOLAPATH Staging V2 (`axlfbhiedcrefyffmfvs`). Supabase assigned the temporary copy `lbywcjslpexqmxtmuppd` in the same organization and region, ca-central-1. The restore history showed COMPLETED for that target. Spend Cap remained enabled.

| UTC | Observation |
|---|---|
| 06:08:50 | Selected completed physical backup |
| 12:01:29 | Submitted Restore to new project. The provider recorded creation at 12:01:29.59083. |
| 12:01:40 | Supabase restore history timestamp |
| 12:05:12 | Project still reported RESTORING |
| 12:05:30 | First healthy observation, about four minutes from submission |
| 12:05:32 | Unfiltered comparison complete, 13 checks, zero failures |
| 12:05:37 | Independent counts confirmed 39 migrations ending at 20261217015420, five claims, 28 events and three refunds. Billing was disabled. |
| 12:06:33 | Requested deletion of the verified temporary copy only |
| 12:06:40 | Supabase project listing contained only the two original healthy projects |
| 12:06:41 | Original Staging returned MATCHED and QUIET for Family with no ready jobs, expired leases or new review rows. |

The [account and isolation inventory](staging-restore-inventory-20261217.sql) matched all four historical account IDs and creation times as a set. No extra users, Vault entries, database subscriptions, foreign servers, monitored outbound extensions or outbound trigger indicators were found. The clone listed zero Edge Functions. No app traffic, callback or worker was pointed at the clone. The original and restored databases each listed one private bucket and zero object rows. The source Storage dashboard also showed an empty bucket. Storage file recovery and complete service failover remain untested.

The [exact verifier](staging-restore-20261217.sql) ran unchanged in a read-only transaction on the new database, before any application migrations. SHA-256 `9c97eac6da6fd7e40390d6624e3d73b737c4c88efb65df36130959bce3c96ea7`. Its returned row was

```json
{
  "checks": 13,
  "matches_expected_snapshot": true,
  "failures": [],
  "observed_plans": {
    "snapshot": "free",
    "after_expiry": "free",
    "after_refund": "free",
    "before_refund": "family",
    "no_later_sale": "free"
  }
}
```

The copy existed for about five minutes. The dashboard quoted $9.68 per month for compute and $0 for additional disk. At $0.01344 per Micro hour, the estimate is one billed hour. Invoice and credits were not inspected. The Staging watch remained active and scoped to the original project. Delivery of a real alert is still unverified.

## Reference point

The [Staging V2 dashboard](https://supabase.com/dashboard/project/axlfbhiedcrefyffmfvs/database/backups/restore-to-new-project) listed seven completed backups. The selected backup is **2026-12-17 06:08:50 UTC** (12:08:50 a.m. Central). The expected state was reconstructed from retained history. The restored contents matched that independently prepared reference.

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
| later-migration | Only migration_history failed. |
| changed-function | Only membership_body failed. |
| missing-test-event | Only events failed. |
| private-grant | Only private_access failed. |
| Unfiltered current database | The [restore verifier](staging-restore-20261217.sql) correctly rejected current Staging on claims, events, membership body, migration history and plan history. |

The first watch run scheduled for 05:33 Central recorded completion without a published result. Notification delivery is unknown. An independent execution of pinned alert blob `7a6c62ce25bcf845c09903ef3942b1e21d180382` at 05:38:41 Central returned QUIET and MATCHED. No jobs were ready, no leases had expired, and no new review rows appeared. The retained synthetic baseline was six notification and three refresh reviews. Simulations tested alert decisions only. They did not send an incident notification. The watch has a finite 168-run hourly schedule.

The four additional simulations kept every plan probe unchanged, so they demonstrate checks that are independent of the displayed plan. All changes were confined to read-only query inputs or predicates.

## Repeating this drill on a different backup

Use a separate authorized target. Rebuild expected digests and plan probes from the selected timestamp. Validate controls against the original before testing the isolated restore. Query all restored rows without replay filters, check isolation and provider identity separately, and preserve failure evidence before any corrective action. Remove only the temporary target and recheck the source.

[Supabase clone scope](https://supabase.com/docs/guides/platform/clone-project) · [Compute billing](https://supabase.com/docs/guides/platform/manage-your-usage/compute) · [Staging operations guide](STAGING-SUBSCRIPTION-OPERATIONS.md)
