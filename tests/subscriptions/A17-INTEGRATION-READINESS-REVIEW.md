# A-17 integration readiness review — December 13, 2026

Status: review complete; contributor hosted integration blocked. This review changes no database, app, TestFlight build or retention policy. Build 312 remains the qualified bounded baseline.

## Verified environment gap

Read-only pg_catalog observations at approximately 6:12–6:14 a.m. Central found 154 public/private base tables in the main SOLAPATH-associated project and 56 in staging. No account data, document content, row counts or secrets were read. RLS flags are metadata, not proof of effective authorization.

The 75 non-excluded subject-response candidates from the earlier 89-relation ledger reconcile as follows:

| Scope | Main project | Staging | Disposition |
| --- | --- | --- | --- |
| Six previously bounded candidates | Present | Present | Existing Build 312 coverage remains bounded |
| Remaining 69 candidates | Present | Absent | Faithful staging schema and implementation required |
| Four contributor cases | Present | Absent | Offline candidate only; real adapters still required |
| Additional owner_onboarding_reminder_requests | Present | Absent | Newly identified coverage delta outside prior ledger |

The six present candidates are app_admins, church_profiles, circles, family_account_memberships, family_invitations and sermons. Neither source presence nor absence establishes whether personal rows exist. The main project remains excluded from synthetic test writes. Snapshot observations are not a permanent inventory guarantee.

Evidence: evidence/A17-INTEGRATION-INVENTORY-2026-12-13.json contains metadata; evidence/A17-INTEGRATION-REVIEW-2026-12-13.json records the set reconciliation and next contract. Assertions verified unique candidate sets, exact six-present/69-absent split, no missing main candidate and the additional table. No application code changed, so the previously recorded 19 passing candidate tests were not rerun for this metadata/document-only milestone.

## Contributor integration decision

The isolated candidate at 25d254b3cd79801d0da2e5c7493442a68f7d929d implements account isolation, evidence binding, source/parent invalidation, immutable audit bindings, reviewer revocation and optimistic consistent collection. It is not a deployment migration.

| Gate | Finding | Required action |
| --- | --- | --- |
| Real source shape | Main contributor columns exist; bibliographic/free-text attribution still has no requester key | Bind evidence to real records through trusted provisioning; never infer by name |
| Parent/deletion semantics | Main source_chunks.source_id cascades on library_sources deletion; fixture audit FK restricts deletion | Adapt invalidation/audit survival to real cascades before integration |
| Record lifecycle | Main sources have no fixture-style deleted_at; sources has additional verification_notes/work metadata | Define actual revision/deletion hooks and fingerprint inputs against complete current columns |
| Reviewer and session authority | Synthetic reviewer Boolean/Auth stub only | Verify real role, MFA and active session enforcement; build trusted provisioning API |
| Export completion | Offline generation/collector tests pass with interleaved writes | Qualify hosted simultaneous writers, lock/deadlock/timeout behavior and final authenticated delivery |
| Retention | Offline audit deletion denied | Define approved disposal/restore handling; no indefinite-retention inference |

Do not deploy the fixture tables or overwrite main source semantics. A faithful isolated staging schema may be prepared from reviewed actual definitions with synthetic data; its permissions and installation scope must be reviewed before execution.

## Next implementation: communication preference export

Main private.communication_preferences has exactly profile_id UUID, channel TEXT, opted_in BOOLEAN and updated_at TIMESTAMPTZ, all non-null. Its primary key is (profile_id, channel); profile_id references auth.users(id) ON DELETE CASCADE. channel is restricted to in_app, email or push. Declaration: supabase/migrations/20261204074106_communication_consent_and_private_test_inbox.sql. Later consent/unsubscribe triggers must be inspected before any hosted fixture write.

The requester-only export contract is channel, opted_in and updated_at, ordered by channel, selected exclusively using server-verified requester identity. Never accept an arbitrary subject parameter. Export existing false values; do not fabricate defaults or timestamps for missing rows. Do not export profile_id, another account's preferences, enrollment tokens or message content. Export must not change consent, call preference setters, enroll a user, or send email/push/in-app messages.

Next work: implement this projection and exact A/B/empty/false/invalid-session tests offline; inspect current policies, grants and triggers; prepare a scoped staging-only schema adapter and collection integration. Keep it disabled in Build 312 until hosted and delivery qualification. This milestone prepares the contract; it does not add the category or close a case.

## Newly identified coverage delta

private.owner_onboarding_reminder_requests is outside the earlier 89-relation and 14-reference ledger and absent from staging. Current columns: request_key UUID, requested_by UUID, requested_at TIMESTAMPTZ, network_request_id BIGINT, all non-null. requested_by references auth.users(id) ON DELETE CASCADE; request_key is the primary key. No corresponding declaration was found in the checked-out migration directory using the exact relation name.

Treat this as one additional unresolved subject-response candidate pending provenance and field review. A possible requester summary is requested_at with a safe action label; exclude request_key and network_request_id. This is a proposed disposition, not a verified export contract. The previous 69-candidate count remains a scoped ledger count, not an exhaustive current total. Track **69 prior candidates plus one newly identified relation**, four contributor cases, six provider/storage scopes and 15 retention decisions. Full A-17 and release readiness remain false.
