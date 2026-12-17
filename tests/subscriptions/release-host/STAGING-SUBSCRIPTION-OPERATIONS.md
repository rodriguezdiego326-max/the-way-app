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

## Remaining recovery and alert checks

The monitoring queries are ready for manual operator use. Scheduled alert delivery and an isolated hosted restore-and-reconcile exercise are still open. A restore target needs its own reviewed configuration. Confirm that the recovered account and refund history matches the selected snapshot, that billing controls stay disabled on the restore target, and that a revoked transaction stays revoked. The latest backup was taken after the signed refund at 12:03 a.m. Central and before the subsequent 5:08 a.m. resubscription. Those timestamps define the expected history to verify inside the restored database.

Supabase database cloning leaves Storage objects and settings for separate recovery. Confirm compute cost and the isolated destination before creating a restore project. [Supabase restore scope](https://supabase.com/docs/guides/platform/clone-project) · [Compute charges](https://supabase.com/docs/guides/platform/manage-your-usage/compute)
