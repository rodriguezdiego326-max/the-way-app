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

The hourly Staging watch is configured for 168 runs. It uses the [read-only alert query](staging-subscription-alert.sql). The first run recorded completion without a published result. The simulated mismatch and ready-queue cases returned the expected issue codes. Delivery to the operator still needs confirmation. For a delivery drill use an explicitly labeled one-time test, keep real subscription and worker data unchanged, and distinguish publication from device receipt.
