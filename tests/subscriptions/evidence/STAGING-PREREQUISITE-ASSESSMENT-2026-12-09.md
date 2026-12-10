# SOLAPATH staging prerequisite allowlist assessment

**Status: static preparation only; hosted SQL execution remains BLOCKED.**

**Environment follow-up:** the separate empty project was created after this static review. [Its metadata record](STAGING-ENVIRONMENT-2026-12-09.json) establishes the target identity and empty inspected application inventory; it does not qualify the bootstrap assessed here.

Prepared for the December 9, 2026 staging decision. Source checkout HEAD: `8c0b1ce86f39f3e6b9df9f28ff7f1c3d65168fc4`. This assessment reads repository source only. No SQL, migration, network request, deployment, secret access, or live database inspection was performed. Docker is unavailable in this workspace, so no fresh local bootstrap validation was possible.

## Decision

An independent empty project named `solapath-subscription-staging` is a viable environment choice after the separate cost decision. **Creating it would not make a database bootstrap qualified.** Do not copy or replay the complete migration directory. The source allowlist below identifies the real objects needed for candidate14, but mixed migrations and lifecycle dependencies prevent treating it as a complete executable bootstrap.

## 1. Candidate modules: explicit order

The existing [assemble-subscription-release-db.mjs](https://github.com/rodriguezdiego326-max/the-way-app/blob/8c0b1ce86f39f3e6b9df9f28ff7f1c3d65168fc4/scripts/assemble-subscription-release-db.mjs) assembles these 14 modules in this order. Keep their exact source, grants, RLS, disabled defaults, and order. A source scan of these modules found no `net.*`, `cron.*`, `vault.*`, or HTTP destination strings; that scan is a narrow static check, not a runtime isolation proof.

1. [entitlement-storage.sql](https://github.com/rodriguezdiego326-max/the-way-app/blob/8c0b1ce86f39f3e6b9df9f28ff7f1c3d65168fc4/tests/subscriptions/entitlement-storage.sql)
2. [notification-inbox.sql](https://github.com/rodriguezdiego326-max/the-way-app/blob/8c0b1ce86f39f3e6b9df9f28ff7f1c3d65168fc4/tests/subscriptions/notification-inbox.sql)
3. [reconciliation-commit.sql](https://github.com/rodriguezdiego326-max/the-way-app/blob/8c0b1ce86f39f3e6b9df9f28ff7f1c3d65168fc4/tests/subscriptions/reconciliation-commit.sql)
4. [entitlement-refresh-planning.sql](https://github.com/rodriguezdiego326-max/the-way-app/blob/8c0b1ce86f39f3e6b9df9f28ff7f1c3d65168fc4/tests/subscriptions/entitlement-refresh-planning.sql)
5. [entitlement-refresh-queue.sql](https://github.com/rodriguezdiego326-max/the-way-app/blob/8c0b1ce86f39f3e6b9df9f28ff7f1c3d65168fc4/tests/subscriptions/entitlement-refresh-queue.sql)
6. [billing-grace-ledger.sql](https://github.com/rodriguezdiego326-max/the-way-app/blob/8c0b1ce86f39f3e6b9df9f28ff7f1c3d65168fc4/tests/subscriptions/billing-grace-ledger.sql)
7. [purchase-ownership-binding.sql](https://github.com/rodriguezdiego326-max/the-way-app/blob/8c0b1ce86f39f3e6b9df9f28ff7f1c3d65168fc4/tests/subscriptions/purchase-ownership-binding.sql)
8. [authenticated-subscription-api.sql](https://github.com/rodriguezdiego326-max/the-way-app/blob/8c0b1ce86f39f3e6b9df9f28ff7f1c3d65168fc4/tests/subscriptions/authenticated-subscription-api.sql)
9. [release-host/session.sql](https://github.com/rodriguezdiego326-max/the-way-app/blob/8c0b1ce86f39f3e6b9df9f28ff7f1c3d65168fc4/tests/subscriptions/release-host/session.sql)
10. [release-host/family-memberships.sql](https://github.com/rodriguezdiego326-max/the-way-app/blob/8c0b1ce86f39f3e6b9df9f28ff7f1c3d65168fc4/tests/subscriptions/release-host/family-memberships.sql)
11. [release-host/notification-worker-controls.sql](https://github.com/rodriguezdiego326-max/the-way-app/blob/8c0b1ce86f39f3e6b9df9f28ff7f1c3d65168fc4/tests/subscriptions/release-host/notification-worker-controls.sql)
12. [release-host/production-worker-rpc.sql](https://github.com/rodriguezdiego326-max/the-way-app/blob/8c0b1ce86f39f3e6b9df9f28ff7f1c3d65168fc4/tests/subscriptions/release-host/production-worker-rpc.sql)
13. [release-host/usage-family-api.sql](https://github.com/rodriguezdiego326-max/the-way-app/blob/8c0b1ce86f39f3e6b9df9f28ff7f1c3d65168fc4/tests/subscriptions/release-host/usage-family-api.sql)
14. [release-host/feature-adult-review.sql](https://github.com/rodriguezdiego326-max/the-way-app/blob/8c0b1ce86f39f3e6b9df9f28ff7f1c3d65168fc4/tests/subscriptions/release-host/feature-adult-review.sql)

The separate direct-Library candidate is **not** part of candidate14. Do not silently add it: its `library_sources`/`source_chunks` and rights-policy prerequisites form a separate scope.

## 2. Proposed prerequisite source allowlist

These are **statement/object selection boundaries**, not permission to replay each entire source file. They preserve existing application definitions rather than introduce fixture tables or permissive helper stubs.

| Order | Required objects / behavior | Exact source and selection boundary |
|---|---|---|
| A | Supabase-managed `auth.users`, `auth.sessions`, `auth.uid()`, `auth.jwt()`; native roles `anon`, `authenticated`, `service_role` | Platform-provided foundation. Do not synthesize these objects. Candidate [session bridge](https://github.com/rodriguezdiego326-max/the-way-app/blob/8c0b1ce86f39f3e6b9df9f28ff7f1c3d65168fc4/tests/subscriptions/release-host/session.sql) needs real sessions, expiry, deleted-user and ban state. |
| B | `public.profiles` definition and RLS enabled | Profile table block from [20260818023517_create_the_way_schema.sql](https://github.com/rodriguezdiego326-max/the-way-app/blob/8c0b1ce86f39f3e6b9df9f28ff7f1c3d65168fc4/supabase/migrations/20260818023517_create_the_way_schema.sql). **Do not retain its historical allow-all anon/authenticated policies.** Current column evolution still needs closure before claiming full application-schema parity. |
| C | Profile FK to `auth.users(id) ON DELETE CASCADE`; `select_own_profile`, `insert_own_profile`, `update_own_profile`, `delete_own_profile` | Profile-specific statements from [20260824175753_phase13_rls_user_isolation.sql.sql](https://github.com/rodriguezdiego326-max/the-way-app/blob/8c0b1ce86f39f3e6b9df9f28ff7f1c3d65168fc4/supabase/migrations/20260824175753_phase13_rls_user_isolation.sql.sql). Preserve `auth.uid() = id` semantics and appropriate table privileges. Do not copy this file's unscoped loop that drops every public policy into a partial bootstrap. |
| D | `family_profiles`, `family_members`, `family_walks`; exact columns, FKs, constraints, RLS enablement | Table blocks from [20260818042340_phase4_family_schema.sql](https://github.com/rodriguezdiego326-max/the-way-app/blob/8c0b1ce86f39f3e6b9df9f28ff7f1c3d65168fc4/supabase/migrations/20260818042340_phase4_family_schema.sql). Historical allow-all policies are superseded; the final household policies in row F must be installed atomically before exposing the schema. |
| E | `private` schema privileges; `family_account_memberships` and its unique/index constraints; `private.is_family_account_member(uuid)`, `private.is_family_owner(uuid)`; membership read policy and grants | Relevant blocks from [20261115193033_build148_shared_family_accounts.sql](https://github.com/rodriguezdiego326-max/the-way-app/blob/8c0b1ce86f39f3e6b9df9f28ff7f1c3d65168fc4/supabase/migrations/20261115193033_build148_shared_family_accounts.sql). This adds the transitive `family_profiles` dependency; preserving only a membership fixture would be invalid. |
| F | Current family-profile owner FK (`ON DELETE RESTRICT`), limited profile grants, owner/member RLS; household SELECT/INSERT/UPDATE/DELETE policies for family members and walks | Same shared-family source. Preserve existing permissive household policies because candidate14 adds restrictive INSERT policies that must combine with them. Do not replace the existing policies with candidate-only checks. |
| G | `private.app_admins` actual table/constraints and revokes; `public.get_app_admin_role()` and its grants | Selected blocks from [20261116074613_build155_app_owner_church_access_admin.sql](https://github.com/rodriguezdiego326-max/the-way-app/blob/8c0b1ce86f39f3e6b9df9f28ff7f1c3d65168fc4/supabase/migrations/20261116074613_build155_app_owner_church_access_admin.sql). Role comes from active private registry rows, not JWT user metadata. Whole-file replay also needs church claims/memberships/profiles/audit objects outside this bounded selection. |
| H | Current `private.require_app_owner()` requiring APP_OWNER plus AAL2, with original restricted execution grants | Current definition from [20261204051947_harden_owner_overrides_and_record_associations.sql](https://github.com/rodriguezdiego326-max/the-way-app/blob/8c0b1ce86f39f3e6b9df9f28ff7f1c3d65168fc4/supabase/migrations/20261204051947_harden_owner_overrides_and_record_associations.sql); initial grants must be retained from [20261127222022_translation_measurement_and_grants.sql](https://github.com/rodriguezdiego326-max/the-way-app/blob/8c0b1ce86f39f3e6b9df9f28ff7f1c3d65168fc4/supabase/migrations/20261127222022_translation_measurement_and_grants.sql). Whole-file owner hardening also alters unrelated prayer/sermon policies and cannot be used unchanged against only candidate prerequisites. |
| I | RLS on `private.app_admins` | Specific statement from [20261207055845_ios_build220_security_hardening.sql](https://github.com/rodriguezdiego326-max/the-way-app/blob/8c0b1ce86f39f3e6b9df9f28ff7f1c3d65168fc4/supabase/migrations/20261207055845_ios_build220_security_hardening.sql). Other statements in this file require unrelated church tables/functions. |
| J | Exact candidate14 modules above | Apply only after all prerequisite objects, final policies, privileges, and helper definitions have been verified. All candidate feature/billing/grace switches remain off. |

### Lifecycle scope that cannot be discarded

The shared-family migration also defines real family creation, invitations, accept/revoke/remove/leave RPCs and account deletion. A test that promises application family lifecycle behavior must retain the actual RPCs and their grants; merely inserting membership rows as database owner would not validate that path.

Its `public.delete_account_data(uuid,text)` touches many application families: legacy, notes/Bible, reading history, prayers, walks, AI usage/rate limits, Reach, prodigals, church, circle, profile preferences, and an account-deletion audit. It also implements family ownership transfer. This is a concrete unresolved transitive graph, not a reason to replace deletion with a stub.

The later [20261115234603_build152_shared_activity.sql](https://github.com/rodriguezdiego326-max/the-way-app/blob/8c0b1ce86f39f3e6b9df9f28ff7f1c3d65168fc4/supabase/migrations/20261115234603_build152_shared_activity.sql) adds membership insert/delete and profile-delete triggers. Those generate or scrub database activity records; networking is added by separate push-dispatch migrations. Excluding the activity system narrows lifecycle parity and must be recorded as untested.

## 3. Whole outbound families deferred

None of these families is a prerequisite of candidate14. Do not select an old scheduler while excluding only its replacement, or include a replacement that expects a skipped job/table.

| Family | Known source members to keep out of the initial bootstrap | Reason |
|---|---|---|
| Transcription cleanup | [20261108155423_build134_transcription_temp_audio_cleanup.sql](https://github.com/rodriguezdiego326-max/the-way-app/blob/8c0b1ce86f39f3e6b9df9f28ff7f1c3d65168fc4/supabase/migrations/20261108155423_build134_transcription_temp_audio_cleanup.sql); [20261203232016_signed_sermon_cleanup_foundation.sql](https://github.com/rodriguezdiego326-max/the-way-app/blob/8c0b1ce86f39f3e6b9df9f28ff7f1c3d65168fc4/supabase/migrations/20261203232016_signed_sermon_cleanup_foundation.sql); [20261203232137_switch_sermon_cleanup_to_signed_tickets.sql](https://github.com/rodriguezdiego326-max/the-way-app/blob/8c0b1ce86f39f3e6b9df9f28ff7f1c3d65168fc4/supabase/migrations/20261203232137_switch_sermon_cleanup_to_signed_tickets.sql) | Registers hourly outbound cleanup at the live host; later replacement still calls live and requires the original cron row. |
| Activity/reminder dispatch and signing | [20261116015909_build154_activity_push_dispatch.sql](https://github.com/rodriguezdiego326-max/the-way-app/blob/8c0b1ce86f39f3e6b9df9f28ff7f1c3d65168fc4/supabase/migrations/20261116015909_build154_activity_push_dispatch.sql); [20261203224949_signed_push_dispatch_foundation.sql](https://github.com/rodriguezdiego326-max/the-way-app/blob/8c0b1ce86f39f3e6b9df9f28ff7f1c3d65168fc4/supabase/migrations/20261203224949_signed_push_dispatch_foundation.sql); [20261203225223_switch_push_dispatchers_to_signed_tickets.sql](https://github.com/rodriguezdiego326-max/the-way-app/blob/8c0b1ce86f39f3e6b9df9f28ff7f1c3d65168fc4/supabase/migrations/20261203225223_switch_push_dispatchers_to_signed_tickets.sql) plus related dispatch RPC/reminder deployment family | Activity INSERT can enqueue live-host HTTP; new signing keys are generated locally, so absent copied production secrets do not prevent attempts. Reminder `test_only` still targets the hardcoded live host. |
| Welcome outbound scheduling | [20261203214756_welcome_email_signed_scheduler.sql](https://github.com/rodriguezdiego326-max/the-way-app/blob/8c0b1ce86f39f3e6b9df9f28ff7f1c3d65168fc4/supabase/migrations/20261203214756_welcome_email_signed_scheduler.sql); [20261203220727_welcome_email_minute_schedule.sql](https://github.com/rodriguezdiego326-max/the-way-app/blob/8c0b1ce86f39f3e6b9df9f28ff7f1c3d65168fc4/supabase/migrations/20261203220727_welcome_email_minute_schedule.sql) | Every-minute cron. Production-mode/job/credential guards exist, but scheduling and live-bound dispatch are unnecessary here. |
| Outbox/reminder state | [20261203135227_welcome_email_outbox.sql](https://github.com/rodriguezdiego326-max/the-way-app/blob/8c0b1ce86f39f3e6b9df9f28ff7f1c3d65168fc4/supabase/migrations/20261203135227_welcome_email_outbox.sql); reminder foundation/rollout/reconciliation family | Defer unless the agreed lifecycle test needs it. If included later, preserve actual disabled defaults and local queue semantics; do not add its dispatch/scheduler family. |

This is an exclusion boundary for a positive allowlist, **not a claim that every repository migration has been exhaustively checked for all outbound mechanisms**. Every selected statement still needs review. No live endpoint acceptance, notification delivery, or production modification was established by this audit.

## 4. Existing isolated workflow: material limitation and execution hold

[subscription-release-isolated-db.yml](https://github.com/rodriguezdiego326-max/the-way-app/blob/8c0b1ce86f39f3e6b9df9f28ff7f1c3d65168fc4/.github/workflows/subscription-release-isolated-db.yml) pins SQL to `127.0.0.1:55322`, starts disposable Supabase, and tests candidate defaults, grants/RLS, ledger transitions, rejection of fabricated sessions, emergency disable, and a synthetic-ledger backup/restore.

However, it first copies **all** application migrations and runs `supabase start` / `db reset --local --no-seed`. Its source contains no explicit cron disablement, pg_net disablement, or network-egress containment. A local database destination is not outbound-network isolation. Both initial replay and later reset replay can install the known jobs/triggers.

**Prohibit rerunning this workflow until outbound containment is implemented and verified before the first migration can execute.** Do not rely on secrets being absent, jobs not reaching their next tick, candidate transaction rollback, or downstream rejection of signatures. This task did not modify, dispatch, or disable the remote workflow.

Earlier passing CI results establish the assertions it executed; they do not qualify an outbound-safe hosted bootstrap, real hosted Auth sign-in/recovery/MFA, or the full application account-deletion lifecycle. In particular, its fabricated JWT/session rejection test is not an actual Auth login test.

## 5. Precise unresolved work and stop condition

1. **Final schema/privilege closure:** reconcile all profile-column changes, final base table grants, later policy changes, and function privileges. Verify the selected-source boundary produces the current intended relevant schema, not the historical allow-all state.
2. **Lifecycle closure:** decide whether this milestone validates only hosted Auth/candidate access or also application family/account deletion. The latter requires the real RPC dependencies above, including activity-trigger consequences, and a larger reviewed bundle.
3. **Atomic extraction:** produce a deterministic source-hashed bootstrap from the selected statements. No ad hoc regex stripping of policy/scheduler SQL, permissive fixtures, or replacement owner helpers.
4. **Outbound containment and assertions:** reject the live project reference, network functions, scheduling commands, and unexpected dispatch triggers in the selected artifact. Verify no active unreviewed cron jobs or outbound triggers before creating synthetic users. Runtime containment must precede any replay.
5. **Fresh disposable execution:** validate the exact selected artifact on a clean environment with containment, verify RLS/policy/helper definitions and actual synthetic authorization behavior, then review the result. Docker is unavailable here; none of this execution was performed.
6. **Hosted target guard:** after that validation and separate environment approval, pin a newly created staging project reference and reject `tmdozaxdvammarxsxjai` before any hosted write. Do not use the live project as a fallback.

**Conclusion: allowlisted source targets and exclusions are concrete; the executable bootstrap is not qualified. Hosted SQL and candidate deployment remain blocked. Stop here rather than fabricate a reduced schema or imply that empty-project creation completes validation.**


## 6. Six migration evidence hashes

SHA-256 of exact source bytes read during this static audit. These are evidence anchors, not an execution allowlist.

| Source file | SHA-256 |
|---|---|
| [20261203225223_switch_push_dispatchers_to_signed_tickets.sql](https://github.com/rodriguezdiego326-max/the-way-app/blob/8c0b1ce86f39f3e6b9df9f28ff7f1c3d65168fc4/supabase/migrations/20261203225223_switch_push_dispatchers_to_signed_tickets.sql) | `19459b1a057a1744f1aefad9b200db4ba505cadca671f8fb1bdca360d8b6aa1a` |
| [20261203214756_welcome_email_signed_scheduler.sql](https://github.com/rodriguezdiego326-max/the-way-app/blob/8c0b1ce86f39f3e6b9df9f28ff7f1c3d65168fc4/supabase/migrations/20261203214756_welcome_email_signed_scheduler.sql) | `c106b569d7c0ea864c1e43a76d135f2a9548a0c57e2357ad92d74a46bfb488a8` |
| [20261108155423_build134_transcription_temp_audio_cleanup.sql](https://github.com/rodriguezdiego326-max/the-way-app/blob/8c0b1ce86f39f3e6b9df9f28ff7f1c3d65168fc4/supabase/migrations/20261108155423_build134_transcription_temp_audio_cleanup.sql) | `37a2e427d5d35711f990d2ba842ebc475e19eabc2833d6fa2fe9c7e1d508dc72` |
| [20261203232137_switch_sermon_cleanup_to_signed_tickets.sql](https://github.com/rodriguezdiego326-max/the-way-app/blob/8c0b1ce86f39f3e6b9df9f28ff7f1c3d65168fc4/supabase/migrations/20261203232137_switch_sermon_cleanup_to_signed_tickets.sql) | `22a238dd5e173c29a96562ad2d5c1709c809eaec60bbe5b80aab2be1d73344e9` |
| [20261203220727_welcome_email_minute_schedule.sql](https://github.com/rodriguezdiego326-max/the-way-app/blob/8c0b1ce86f39f3e6b9df9f28ff7f1c3d65168fc4/supabase/migrations/20261203220727_welcome_email_minute_schedule.sql) | `fe777eae16d0c883083a98bf847e529d68a6d6f8a8b17a93b20ee0fadfa272ba` |
| [20261116015909_build154_activity_push_dispatch.sql](https://github.com/rodriguezdiego326-max/the-way-app/blob/8c0b1ce86f39f3e6b9df9f28ff7f1c3d65168fc4/supabase/migrations/20261116015909_build154_activity_push_dispatch.sql) | `a7b759627c093e457856c79c9ee52f70fbab68ca412b1608bd71bb4274fc2511` |
