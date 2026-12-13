# Billing record deletion and retention map

Engineering review, December 12, 2026. **No retention duration or purge schedule is approved.** The export field-by-field contract is in [README.md](README.md); this map describes stored rows, including fields intentionally excluded from export. Cascades describe the reviewed schema, not a new hosted deletion test.

| Relation | Current deletion or lifecycle behavior | Decision / evidence still required |
| --- | --- | --- |
| adult_review_requests | Subject profile or membership deletion cascades. Reviewer profile deletion sets reviewer_id to null. | Pending/closed request lifetime, reviewed-at history, exceptions and provider/backup treatment. |
| adult_review_audit | Subject profile or membership deletion cascades; reviewer deletion clears the reviewer reference. | Minimum review-audit purpose and lifetime, dispute exceptions, synthetic cascade and recovery proof. |
| family_adult_eligibility | Subject profile or membership deletion cascades. Expired eligibility stops authorization; expiry alone does not delete the row. Review revocation/withdrawal removes eligibility. | Expired-record cleanup rule and proof that removal cannot restore privileges. |
| daily_usage | Auth-user deletion cascades. UTC day separates counters; old days are not automatically purged by that boundary. | Quota/support lookback, cleanup timing and rollover/deletion tests. |
| family_seats | In the hosted schema either participant profile deletion cascades. State changes and invitation expiry do not establish a retention limit. Membership IDs have no deletion cascade here. | Pending/revoked history lifetime and participant deletion effects; requester export must retain only own role and times. |
| lineages | account_id has no Auth/profile foreign key. Account deletion does not automatically remove or transfer this ownership record. | Purpose and maximum retention for the minimal ownership record; account deletion, disputes and approved ownership-resolution procedure. |
| transaction_owners | References lineage with default NO ACTION; no account-delete cascade. | Retention aligned with lineage, explicit disposal order and protection against reassigning a deleted account's purchase. |
| observations | References lineage/account and transaction ownership with default NO ACTION; no direct Auth cascade. Expired entitlement remains an observation. | Entitlement/audit purpose, fields and period; disposal dependency order and access after account deletion. |
| grace_evidence | References an observation with default NO ACTION; grace expiry does not delete evidence. | Grace/dispute evidence period and disposal before dependent observation removal. |
| notification_inbox | No direct account FK; rows can be unbound. Worker acknowledgement marks lifecycle state, not a disposal schedule. Hashes and queue metadata remain personal/operational records requiring review. | Idempotency/replay window, unbound-event handling, support holds, signed/hash metadata lifetime and safe disposal after dependent review rows. |
| notification_review | References its inbox event with default NO ACTION; no direct account cascade. | Review/exception closure period and treatment of events that cannot be attributed to an account. |
| refresh_jobs | References lineage with default NO ACTION. Successful reconciliation removes the matching job; reviewed/exhausted jobs can persist. | Retry/review maximum lifetime, lease-safe cleanup and backlog recovery evidence. |
| family_membership_authoritative | A security-invoker view over membership, eligibility and current Auth validity; stores no separate rows. | Govern the underlying records. Own membership export remains a separate community-scope requirement. |
| library_read_clearances | Global source/chunk rights records with no subject account FK. Clearance expiry is an access-control condition. | Content-rights record policy; attribution and requester contributions remain a separate review. |

## Source and operational ordering

The hosted variants in `release-host/feature-adult-review.sql`, `release-host/family-memberships.sql` and `release-host/usage-family-api.sql` define the cascades above. The standalone `family-seats.sql` fixture is not the hosted profile-FK definition. Other definitions are in `entitlement-storage.sql`, `billing-grace-ledger.sql`, `notification-inbox.sql`, `release-host/notification-worker-controls.sql`, `entitlement-refresh-queue.sql` and `release-host/direct-library-rights.sql`.

`supabase/functions/delete-account/index.ts` calls `delete_account_data` before Auth-admin deletion. App-data cleanup and Auth deletion are separate provider calls, so a partial failure and retry must be verified. A cascaded row is not proof that another service, backup or user-saved export copy was erased. Apple subscription cancellation remains separate from deleting the SOLAPATH account.

Before a purge can be implemented, each relevant purpose needs an approved maximum period and trigger, restricted fields, exceptions/holds, provider and backup handling, a disclosure, and disposal verification on synthetic aged records. No duration is inferred from an expiry timestamp or a queue retry limit. Do not silently preserve records forever, erase purchase ownership, transfer a lineage, or activate a disposal job through this export work.

The 15 open entries in `staging-export/retention-decision-register.json` remain open. This map makes current behavior reviewable; it does not turn a pending decision into an approval.
