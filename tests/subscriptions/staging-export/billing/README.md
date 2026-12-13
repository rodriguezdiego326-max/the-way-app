# A-17 billing export candidate

Status: offline implementation and qualification complete; not installed or device-qualified.

The candidate adds 12 requester-only categories and 46 allowed fields. Its opt-in v5 collector combines these with the existing v4 export for 62 categories and 488 allowed fields. Installed Build 305 and its 50-category export are unchanged. This is not complete-account coverage or a retention-policy approval.

## Fourteen relation decisions

| Relation | Candidate category | Allowed fields |
| --- | --- | --- |
| billing_candidate.adult_review_requests | billing_adult_review_requests | requested_at, state, reviewed_at |
| billing_candidate.adult_review_audit | billing_adult_review_audit | action, recorded_at |
| billing_candidate.family_adult_eligibility | billing_adult_eligibility | verified_at, expires_at |
| billing_candidate.daily_usage | billing_daily_usage | day_utc, feature, used |
| billing_candidate.family_seats | billing_family_seats | participant_role, state, created_at, expires_at, accepted_at, revoked_at |
| billing_candidate.lineages | billing_purchase_lineages | original_transaction_id |
| billing_candidate.transaction_owners | billing_transaction_ownership | original_transaction_id, transaction_id |
| billing_candidate.observations | billing_observations | original_transaction_id, transaction_id, observed_at, signed_at, product_id, apple_status, expires_at, eligible, environment |
| billing_candidate.grace_evidence | billing_grace_evidence | original_transaction_id, observed_at, renewal_signed_at, grace_expires_at, paid_renewal |
| billing_candidate.notification_inbox | billing_notifications | original_transaction_id, transaction_id, environment, notification_type, signed_at, received_at, state |
| billing_candidate.notification_review | billing_notification_reviews | original_transaction_id, transaction_id, reason, recorded_at |
| billing_candidate.refresh_jobs | billing_refresh_jobs | original_transaction_id, state |
| billing_candidate.family_membership_authoritative | No duplicate table export | Derived authorization view; its underlying subject eligibility is projected, and own membership remains a separately open community export item. |
| billing_candidate.library_read_clearances | Excluded from billing subject response | Global content-rights registry, not an account record. Contribution attribution remains a separate reference-content review. |

## Ownership and exclusions

See [RETENTION-DELETION-MAP.md](RETENTION-DELETION-MAP.md) for the stored-record lifecycle and pending decisions, including fields excluded from export.

The zero-argument RPC obtains its actor from the existing active-session helper. Subject requests, audit and eligibility require both the account and membership to agree. Seat history includes only the requester's purchaser/recipient role and state/timestamps, including revoked history; no other participant, family or membership identifier is returned. Purchase and transaction references belong to the requesting account's immutable lineage. They are personal data, not credentials or anonymous data. Observations and grace evidence follow that ownership. Notifications require matching lineage and transaction ownership and Production environment; Sandbox collisions, unbound events and crossed service rows are excluded. This export cannot establish that an unbound notification belongs to the requester.

Reviewer identities, other participants, signed payloads, hashes, leases, attempts, queue timing and service credentials are excluded. A combined 50,000-row budget rejects partial results; each bounded database response and the final serialized file are limited to 25 MiB. The v5 wrapper spans both collections with an Auth-change listener, collects billing first, then uses v4's unchanged final Auth and household checks. Its two responses are sequential snapshots, not one cross-service transaction.

## Guarded installation

The assembler pins the reviewed 73-relation catalog and catalog-query bytes. It requires the exact V2 project/purpose, postgres installer, three named synthetic users, no app sessions or MFA factors, unchanged authority functions, all billing switches off, no administrators or cron, no public schema creation rights, and no RPC collision. It creates one function, grants authenticated execution only, and verifies the catalog and function after installation. It never applies the packet. A fresh hosted preflight remains necessary.

The local fixture represents six pre-existing non-billing service-privilege booleans with SELECT because PGlite lacks Supabase's default ACLs. Those fixture-only grants are not in the installation packet and do not claim the exact underlying hosted ACL.

## Verification and remaining work

25 PostgreSQL tests and 36 collector tests pass, including three-account isolation, crossed ownership, grant/target drift, missing/revoked/expired sessions, bans, deleted accounts, over-1000-row completeness, row/byte limits, error sanitization, account switches and household revocation. These run inside the broader 504-test Node 22 suite. Synthetic SQL observations are not Apple transactions or genuine Auth sessions.

Before a new native build: install and verify the reviewed candidate in V2, add a bounded synthetic billing fixture and hosted runner with explicit cleanup, connect the opt-in collector to the staging device harness, then obtain physical-device export evidence. Preserve v4 receipts as historical evidence; do not relabel them v5. Remaining non-billing relations, provider/device stores and all 15 open retention decisions remain open in the broader review. No purge, retention duration, ownership transfer, release activation or production change is included.
