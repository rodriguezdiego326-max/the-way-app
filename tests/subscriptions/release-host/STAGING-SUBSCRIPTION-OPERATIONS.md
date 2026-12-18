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

## Audio recovery and Storage scope on December 18

### What to recover

The only bucket found in Staging V2 was the private temporary transcription bucket. It allows audio/mp4 with a 1,024-byte object limit. At 14:26 Central it contained no objects. Both metadata tables had row-level security enabled, there were no policies for client access to objects, and the authenticated role did not bypass row security. The list of deployed functions did not include the transcription handler. Keep the upload path closed. An empty listing in a user session alone cannot prove a bucket is empty.

- **Original recording and saved transcript.** Verify the original on the recording device under the same account. Reopen the saved transcript and confirm that a different account cannot export either item. Do not infer that a server snapshot includes the original audio.
- **Temporary transcription parts.** After an interruption, match the job to its owner, confirm outstanding uploads have stopped and reconcile the exact job. Preserve the recovery entry until cleanup succeeds. Do not recreate temporary parts from an older snapshot, replay a provider call or bulk-delete a bucket. If ownership is uncertain, stop for review.
- **Durable Storage objects.** No durable files were present to restore in this environment. Before release, classify the actual target inventory. If it includes required durable files, test a separate authorized copy and verify the bytes, ownership, access restrictions and deletion history. [Supabase backup scope](https://supabase.com/docs/guides/platform/backups) distinguishes database metadata from stored files. The earlier database restore and the client tests do not establish hosted file recovery.

### Read-only check for this Staging fixture

Run only on the designated Staging V2 project with operator visibility. Review any difference before assuming the same scope. This check grants no permission to open uploads, edit policies or call a provider.

```sql
begin read only;
with inventory as (
  select
    (select count(*) from storage.buckets) as buckets,
    (select count(*) from storage.buckets
     where id='sermon-transcription-temp' and public is false
       and file_size_limit=1024 and allowed_mime_types=array['audio/mp4']::text[]) as matching,
    (select count(*) from storage.objects) as objects,
    (select count(*) from pg_policies
     where schemaname='storage' and tablename='objects') as object_policies,
    (select count(*) from pg_class
     where oid in ('storage.objects'::regclass,'storage.buckets'::regclass)
       and relrowsecurity) as protected_tables,
    (select rolbypassrls from pg_roles where rolname='authenticated') as client_bypass
)
select statement_timestamp() as checked_at, inventory.*,
  case when buckets=1 and matching=1 and objects=0 and object_policies=0
    and protected_tables=2 and client_bypass is false
  then 'empty_closed_fixture' else 'review_inventory' end as result
from inventory;
rollback;
```

### Staging Insights verification

On December 18 at 14:27 Central, the separate Insights endpoint was active at version 5 with gateway JWT verification. Its source differs from the normal app function. It checks the signed-in user and uses a service-only sample claim. Anonymous and authenticated roles cannot execute the claim routine. Both test slots were past their deadlines and zero unclaimed slots were open. These checks read deployment metadata, source, permissions and aggregate counts only. They did not test provider success, claim a slot or send a transcript.

### Offline recovery evidence

The [temporary audio tests](../temporary-audio-recovery.test.mjs) exercise the app recovery code and installed Supabase client with an injected transport. They use synthetic job data, real temporary files, and simulated native and provider responses. The tests cover missing session, account switch, lost acknowledgement, invalid listings, partial cleanup and duplicate dispatch prevention. After a simulated lost response, the retry made one saved-result lookup and no second provider request.

A second local run substituted a generated 3.2-second 44.1 kHz AAC recording for the byte fixture. All 31 cases passed. The 27,406-byte original decoded before and after, with identical SHA-256 digest `2a4c303b3d654c2f7fa05a85c91235d6bc439132d29014afad64eddeb8e43f09`. The file stayed local.

The [restart and export tests](../recording-restart.test.mjs) reopen the app store through a fresh module with a retained simulated IndexedDB. They use temporary filesystem copies and a simulated Share interface. No file leaves the test. On a signed candidate, still check iOS recording recovery, same-account export, cancellation and protection of the original. Do not use the Apple grace tester for account deletion.

[GitHub Actions run 50381975427](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50381975427) checked out [e075dcc](https://github.com/rodriguezdiego326-max/the-way-app/commit/e075dcc2d2862de7731d9998b2b7dea0ce0b0b00) and passed 974 checks with no skips. The count comprises 700 subscription, membership and audio checks, 264 Apple and UI checks, two signing configuration tests and eight additional recording restart and export checks. Full TypeScript, language checks, the regular web build and all 201 offline reference assets passed. The candidate and the local comparison retaining the Build 363 Sandbox client, screen and marker each passed the first 966 checks. The eight IndexedDB tests ran in CI using the locked development dependencies. These totals overlap.

To repeat the complete suite after installing locked dependencies, run `bash tests/subscriptions/customer-sandbox/billing-retry/grace/check-candidate.sh` at the repository root. This is an offline rehearsal. It does not qualify a signed customer binary, a live provider or the Apple grace period.
