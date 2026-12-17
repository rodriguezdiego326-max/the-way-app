# SOLAPATH Staging subscription operations

Run the [read-only Staging subscription check](staging-family-operations-health.sql) in **SOLAPATH Staging V2**. Run [operations-health.sql](operations-health.sql) for the existing subscription job queues. The results contain aggregate state and timestamps without exposing account, transaction or receipt identifiers.

| Result | Operator response |
| --- | --- |
| MATCHED | The plan and any active expiration agree with the recorded signed receipts and Apple lifecycle events. A linked resubscription can be active before Restore records the device receipt. |
| ACTIVE_PURCHASE_AWAITING_BINDING | Compare the Apple subscription notification with the account-bound receipt verification. A first purchase requires a verified device receipt. |
| ENTITLEMENT_MISMATCH | Compare the most recent signed purchase, renewal, expiry and refund with the plan returned to the signed-in account. Preserve the original records for reconciliation. |
| SIGNED_PURCHASE_FIXTURE_REQUIRED | Verify that the dedicated Staging account has previously recorded a signed purchase. |
| STAGING_SCOPE_MISMATCH | Verify the target and the existing Sandbox fixture and billing controls before interpreting any plan result. |

For a ready job or expired lease, inspect the existing worker result and review reason before taking action. Preserve notification and receipt evidence. Compare review counts and timestamps with the documented fixture baseline to identify new review work.

## December 17, 2026 verification

- The hosted check returned **MATCHED** at **5:24 a.m. Central**. Family Monthly was active through **5:38:15 a.m. Central**. Both active-purchase exception counters were zero.
- Historical checks matched the genuine signed resubscription before device Restore, refund before expiration and renewal. Four simulated conditions exercised entitlement disagreement, a first purchase without a bound receipt, invalid billing controls and a missing fixture. The live check and all seven replay or simulated checks passed.
- The existing reconciliation and refresh queues had zero ready jobs and zero expired leases. The six notification-review records and three refresh-review records have the same January 1 synthetic fixture dates as the prior inventory. [Prior recovery preflight](../evidence/STAGING-RECOVERY-PREFLIGHT-2026-12-15.json)
- Supabase showed seven completed database backups, including **December 17 at 12:08:50 a.m. Central**. The connector returned zero development branches. [Staging backup inventory](https://supabase.com/dashboard/project/axlfbhiedcrefyffmfvs/database/backups/restore-to-new-project)

## Hosted recovery and alert status

The [December 17 hosted restore](STAGING-RECOVERY-20261217.md) passed 13 checks against the actual backup, including account binding and refund enforcement. Supabase confirmed the temporary copy was removed. No object files were available for a Storage recovery test.

## Billing alert delivery · December 17, 2026

**The owner received the hourly Staging Billing Watch notification on the iPhone. The one-time test appeared in ChatGPT, but the owner did not receive its push notification.** The [one-time test](staging-delivery-drill.sql) used the watch's decision logic with synthetic inputs on Staging V2. The scheduled task ran once and ended. The result for that run appeared in the intended ChatGPT conversation. The test did not create a real incident or exercise the recurring watch's six-hour suppression rule.

| Central time | Evidence |
| --- | --- |
| 6:14:16 a.m. | Requested test time |
| 6:16:46 a.m. | The control returned QUIET. The simulated ready job produced only REFRESH_JOBS_READY. Reference SP-1217-121646. |
| 6:16:50 a.m. | ChatGPT recorded the matching result, 154 seconds after the scheduled time. The provider did not confirm device delivery. |
| 6:17:25 a.m. | A separate manual check of the pinned watch query returned QUIET and MATCHED. |
| 6:18:54 a.m. | A fresh manual check with the decoder included in the updated watch returned QUIET and MATCHED. Family was active. No jobs were ready, leases expired or reviews newly added. |
| 6:27:07 a.m. | A new read-only check returned QUIET and MATCHED with Family active, billing disabled and no new review work, ready jobs or expired leases. |

### Watch response handling

A separate hourly run completed at 6:16:10 a.m. with a check-unavailable message. It could not verify one Supabase row after retry. The original raw reply for that attempt was unavailable. A later response contained a null structuredContent field and an encoded JSON object in the text block. Its result field wrapped the row array in a notice and matching boundary lines.

The hourly watch retains its 168-run schedule, pinned SQL, Staging-only scope, notification thresholds and suppression rule. Its instructions now include the [tested response decoder](read-billing-alert.mjs). It accepts the observed envelope and rejects malformed, ambiguous and contradictory results. After one safe retry, an unverifiable check still reports unavailable. A manual readback confirmed the saved instructions and a fresh response passed. The same scheduled run ID later showed completion at 6:19:43 a.m. with no result attached. This does not establish a verified quiet run. Check a distinct scheduled run before declaring the recurring issue resolved.

### Regression checks

From this directory, run `node --test read-billing-alert.test.mjs` for 23 response tests. Run `node check-staging-alerts.mjs` to check the watch source pin and emit the read-only synthetic decision query. On Staging V2 the query returned 16 checks and zero failures. Both scripts passed on December 17.

The owner reported receiving only the Staging Billing Watch notification. That confirms the watch can reach the phone. It does not verify push delivery of the simulated REFRESH_JOBS_READY alert (SP-1217-121646). Provider delivery status was unknown. The reason for the missing test push is undetermined. This check covers ChatGPT operator notifications and gives no evidence about push delivery from the SOLAPATH app.
