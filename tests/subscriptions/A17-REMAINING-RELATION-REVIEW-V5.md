# A-17 remaining relation review — v5 / Build 308

**Engineering scope review complete; projections and retention approval remain open.** Reviewed December 12, 2026 against source `22824419610c555635a000b6ff919433aaad3780` and metadata observed `2026-12-13T05:23:23.518523Z` (11:23 p.m. Central). The 89 items are relations, not 89 promised new export categories. Only six are present in this staging catalog; 83 are source-only in this environment.

| Decision | Relations | Meaning |
| --- | ---: | --- |
| Requester projection | 45 | Specific subject rule and safe field proposal; implementation and qualification pending |
| Restricted subject summary | 22 | Minimal own activity/role response with third-party and operational material removed |
| Subject resolution required | 8 | Missing, polymorphic or ambiguous provenance; restricted resolution or schema remediation needed |
| Operational exclusion | 14 | No account export of global controls, secrets or non-subject operational records |

Fields below are design proposals, not a deployed SQL contract. `derived:` values require explicit implementation. Account-related tests and pilots remain subject records. Access to shared content does not establish authorship. Existing Build 308 stays at 62 categories / 488 fields.

## Communication Records

### `private.communication_audit_events`

**restricted subject summary**; source-only here.

Subject rule: actor_id=self OR campaign_owner_id=self; map outcome independently of audience.

Proposed response: `recorded_at`, `actor_kind`, `channel`, `event_type`, `outcome`, `revision`.

Exclude: Other actor identity; draft/source IDs; no subject lookup by free text.

Lifecycle: No subject FK; explicitly erase or minimize actor/owner references after approved audit window.

Declaration: [20261206042120_communication_build215_security.sql:6](../../supabase/migrations/20261206042120_communication_build215_security.sql#L6). All related migration/source hashes are in the [machine-readable review](staging-export/remaining-relation-review-v5.json).

### `private.communication_branded_owner_attempts`

**requester projection**; source-only here.

Subject rule: owner_id=self.

Proposed response: `language`, `status`, `created_at`, `finished_at`, `unsubscribed_at`.

Exclude: session_id,generation,address_hash,footer_hash,token_hash,token_expires_at,draft_id.

Lifecycle: Auth cascade; terminal attempts need bounded history; preserve minimal opt-out suppression separately.

Declaration: [20261205211755_communication_branded_owner_email_pilot.sql:10](../../supabase/migrations/20261205211755_communication_branded_owner_email_pilot.sql#L10). All related migration/source hashes are in the [machine-readable review](staging-export/remaining-relation-review-v5.json).

### `private.communication_branded_owner_control`

**restricted subject summary**; source-only here.

Subject rule: owner_id=self; return only own armed state and expiry.

Proposed response: `expires_at`.

Exclude: Session, footer hash and control material.

Lifecycle: Revoke own arming immediately; clear expired singleton binding; do not export global controls.

Declaration: [20261205211755_communication_branded_owner_email_pilot.sql:2](../../supabase/migrations/20261205211755_communication_branded_owner_email_pilot.sql#L2). All related migration/source hashes are in the [machine-readable review](staging-export/remaining-relation-review-v5.json).

### `private.communication_campaign_plans`

**restricted subject summary**; source-only here.

Subject rule: owner_id=self; restricted author response.

Proposed response: `revision`, `channel`, `audience`, `created_at`, `cancelled_at`.

Exclude: Eligibility fingerprints, recipient counts, arbitrary content JSON without field review.

Lifecycle: Auth cascade; sanitize author content separately; archive/close schedule must include dependent receipts.

Declaration: [20261204230448_communication_campaign_planning.sql:12](../../supabase/migrations/20261204230448_communication_campaign_planning.sql#L12). All related migration/source hashes are in the [machine-readable review](staging-export/remaining-relation-review-v5.json).

### `private.communication_campaign_previews`

**restricted subject summary**; source-only here.

Subject rule: owner_id=self; own preview existence and expiry.

Proposed response: `revision`, `expires_at`.

Exclude: Session, eligibility JSON and draft identifiers.

Lifecycle: Auth cascade; discard after expiry; exclude active preview from premature cleanup.

Declaration: [20261204230448_communication_campaign_planning.sql:3](../../supabase/migrations/20261204230448_communication_campaign_planning.sql#L3). All related migration/source hashes are in the [machine-readable review](staging-export/remaining-relation-review-v5.json).

### `private.communication_drafts`

**requester projection**; source-only here.

Subject rule: created_by=self; author-owned campaign draft.

Proposed response: `created_at`, `updated_at`, `revision`, `channel`, `audience`, `title_en`, `body_en`, `title_es`, `body_es`, `archived`.

Exclude: Other authors and recipient audience expansion.

Lifecycle: created_by lacks FK here; account closure needs explicit removal after dependent plans are resolved.

Declaration: [20261204064110_communication_center_draft_foundation.sql:3](../../supabase/migrations/20261204064110_communication_center_draft_foundation.sql#L3). All related migration/source hashes are in the [machine-readable review](staging-export/remaining-relation-review-v5.json).

### `private.communication_email_enrollments`

**requester projection**; source-only here.

Subject rule: profile_id=self.

Proposed response: `enrolled_at`, `revoked_at`.

Exclude: Address hash and generation.

Lifecycle: Auth cascade; record consent withdrawal immediately; keep minimal suppression only for approved purpose/window.

Declaration: [20261205151257_communication_email_consent_unsubscribe_foundation.sql:3](../../supabase/migrations/20261205151257_communication_email_consent_unsubscribe_foundation.sql#L3). All related migration/source hashes are in the [machine-readable review](staging-export/remaining-relation-review-v5.json).

### `private.communication_email_unsubscribe_tests`

**requester projection**; source-only here.

Subject rule: profile_id=self; real account-linked tests still subject data.

Proposed response: `issued_at`, `expires_at`, `used_at`.

Exclude: Token hash and generation.

Lifecycle: Auth cascade; expiry invalidates token but does not establish row purge.

Declaration: [20261205151257_communication_email_consent_unsubscribe_foundation.sql:10](../../supabase/migrations/20261205151257_communication_email_consent_unsubscribe_foundation.sql#L10). All related migration/source hashes are in the [machine-readable review](staging-export/remaining-relation-review-v5.json).

### `private.communication_external_control`

**operational exclusion**; source-only here.

Subject rule: Global enabled singleton; no account linkage.

Proposed response: No account-export fields.

Exclude: All global switch values.

Lifecycle: Global operational configuration; not an account-history export.

Declaration: [20261204165405_communication_external_owner_tests.sql:2](../../supabase/migrations/20261204165405_communication_external_owner_tests.sql#L2). All related migration/source hashes are in the [machine-readable review](staging-export/remaining-relation-review-v5.json).

### `private.communication_external_tests`

**requester projection**; source-only here.

Subject rule: owner_id=self.

Proposed response: `draft_revision`, `channel`, `language`, `status`, `created_at`, `finished_at`.

Exclude: Session, device, destination fingerprint, other owners.

Lifecycle: Auth cascade; retain bounded terminal result history; never retry an unknown send merely for cleanup.

Declaration: [20261204165405_communication_external_owner_tests.sql:7](../../supabase/migrations/20261204165405_communication_external_owner_tests.sql#L7). All related migration/source hashes are in the [machine-readable review](staging-export/remaining-relation-review-v5.json).

### `private.communication_global_control`

**operational exclusion**; source-only here.

Subject rule: Global pause/generation singleton; no account linkage.

Proposed response: No account-export fields.

Exclude: All global control state.

Lifecycle: Operational configuration; separately expire operational history where it exists.

Declaration: [20261206042120_communication_build215_security.sql:170](../../supabase/migrations/20261206042120_communication_build215_security.sql#L170). All related migration/source hashes are in the [machine-readable review](staging-export/remaining-relation-review-v5.json).

### `private.communication_in_app_pilot_control`

**operational exclusion**; source-only here.

Subject rule: Global enabled singleton; no account linkage.

Proposed response: No account-export fields.

Exclude: All global switch values.

Lifecycle: No requester record in this relation.

Declaration: [20261204233656_communication_in_app_owner_pilot.sql:3](../../supabase/migrations/20261204233656_communication_in_app_owner_pilot.sql#L3). All related migration/source hashes are in the [machine-readable review](staging-export/remaining-relation-review-v5.json).

### `private.communication_in_app_pilot_receipts`

**requester projection**; source-only here.

Subject rule: recipient_id=self; owner-only invariant additionally enforced.

Proposed response: `language`, `title`, `body`, `published_at`, `read_at`, `withdrawn_at`, `consent_revoked_at`.

Exclude: Other recipients and owner/plan identifiers.

Lifecycle: Recipient/Auth or parent-plan cascade; keep own delivered message subject to withdrawal policy.

Declaration: [20261204233656_communication_in_app_owner_pilot.sql:8](../../supabase/migrations/20261204233656_communication_in_app_owner_pilot.sql#L8). All related migration/source hashes are in the [machine-readable review](staging-export/remaining-relation-review-v5.json).

### `private.communication_in_app_publication_control`

**restricted subject summary**; source-only here.

Subject rule: armed_owner=self; own armed state only.

Proposed response: `expires_at`.

Exclude: Session, preview and global arm values.

Lifecycle: Auth sets owner null; clear the whole armed tuple on revoke/expiry so orphan session state cannot persist.

Declaration: [20261205055924_communication_in_app_controlled_distribution.sql:14](../../supabase/migrations/20261205055924_communication_in_app_controlled_distribution.sql#L14). All related migration/source hashes are in the [machine-readable review](staging-export/remaining-relation-review-v5.json).

### `private.communication_in_app_publication_previews`

**restricted subject summary**; source-only here.

Subject rule: owner_id=self.

Proposed response: `expires_at`.

Exclude: Session, snapshot hash, language counts, plan identifiers.

Lifecycle: Auth/plan cascades; expired previews need explicit disposal.

Declaration: [20261205055924_communication_in_app_controlled_distribution.sql:4](../../supabase/migrations/20261205055924_communication_in_app_controlled_distribution.sql#L4). All related migration/source hashes are in the [machine-readable review](staging-export/remaining-relation-review-v5.json).

### `private.communication_in_app_publications`

**restricted subject summary**; source-only here.

Subject rule: owner_id=self; restricted publisher response.

Proposed response: `published_at`, `withdrawn_at`.

Exclude: Audience counts and raw recipient lists.

Lifecycle: Auth/plan cascade; preserve each recipient's own history only under shared-message policy.

Declaration: [20261205055924_communication_in_app_controlled_distribution.sql:22](../../supabase/migrations/20261205055924_communication_in_app_controlled_distribution.sql#L22). All related migration/source hashes are in the [machine-readable review](staging-export/remaining-relation-review-v5.json).

### `private.communication_in_app_receipts`

**requester projection**; source-only here.

Subject rule: recipient_id=self.

Proposed response: `language`, `title`, `body`, `published_at`, `read_at`, `consent_revoked_at`.

Exclude: Other recipients; raw publication identifiers.

Lifecycle: Auth/publication cascade; withdrawal affects display separately from history retention.

Declaration: [20261205055924_communication_in_app_controlled_distribution.sql:32](../../supabase/migrations/20261205055924_communication_in_app_controlled_distribution.sql#L32). All related migration/source hashes are in the [machine-readable review](staging-export/remaining-relation-review-v5.json).

### `private.communication_owner_test_guard`

**restricted subject summary**; source-only here.

Subject rule: owner_id=self; purpose-limited own attempt summary.

Proposed response: `channel`, `source_kind`, `created_at`.

Exclude: Source IDs and anti-duplicate internals.

Lifecycle: Auth cascade; cleanup must not defeat duplicate-send protection while source attempts remain.

Declaration: [20261206042120_communication_build215_security.sql:322](../../supabase/migrations/20261206042120_communication_build215_security.sql#L322). All related migration/source hashes are in the [machine-readable review](staging-export/remaining-relation-review-v5.json).

### `private.communication_preferences`

**requester projection**; source-only here.

Subject rule: profile_id=self.

Proposed response: `channel`, `opted_in`, `updated_at`.

Exclude: Other profiles.

Lifecycle: Auth cascade; honor opt-out immediately; do not interpret deleting suppression as consent.

Declaration: [20261204074106_communication_consent_and_private_test_inbox.sql:3](../../supabase/migrations/20261204074106_communication_consent_and_private_test_inbox.sql#L3). All related migration/source hashes are in the [machine-readable review](staging-export/remaining-relation-review-v5.json).

### `private.communication_push_rehearsals`

**restricted subject summary**; source-only here.

Subject rule: owner_id=self.

Proposed response: `checked_at`.

Exclude: Audience/device counts, source and plan IDs.

Lifecycle: Auth/plan cascade; no personal recipient list in export.

Declaration: [20261206014837_communication_push_audience_readiness.sql:18](../../supabase/migrations/20261206014837_communication_push_audience_readiness.sql#L18). All related migration/source hashes are in the [machine-readable review](staging-export/remaining-relation-review-v5.json).

### `private.communication_push_reviews`

**restricted subject summary**; source-only here.

Subject rule: owner_id=self.

Proposed response: `expires_at`.

Exclude: Session, snapshot hash, recipient/device counts.

Lifecycle: Auth/plan cascade; discard expired review bindings without sending.

Declaration: [20261206014837_communication_push_audience_readiness.sql:4](../../supabase/migrations/20261206014837_communication_push_audience_readiness.sql#L4). All related migration/source hashes are in the [machine-readable review](staging-export/remaining-relation-review-v5.json).

### `private.communication_reconciliation_reviews`

**restricted subject summary**; source-only here.

Subject rule: actor_id=self OR verified own source attempt; separately resolve source_kind/source_id.

Proposed response: `channel`, `source_kind`, `observed_status`, `disposition`, `recorded_at`.

Exclude: Other actors and evidence internals.

Lifecycle: No subject FK; explicit minimized audit disposal required; source mapping is not an arbitrary ID lookup.

Declaration: [20261206052020_communication_build216_reporting.sql:82](../../supabase/migrations/20261206052020_communication_build216_reporting.sql#L82). All related migration/source hashes are in the [machine-readable review](staging-export/remaining-relation-review-v5.json).

### `private.communication_test_control`

**operational exclusion**; source-only here.

Subject rule: Global enabled singleton; no account linkage.

Proposed response: No account-export fields.

Exclude: All global switch state.

Lifecycle: No requester record in this relation.

Declaration: [20261204074106_communication_consent_and_private_test_inbox.sql:10](../../supabase/migrations/20261204074106_communication_consent_and_private_test_inbox.sql#L10). All related migration/source hashes are in the [machine-readable review](staging-export/remaining-relation-review-v5.json).

### `private.communication_test_inbox`

**requester projection**; source-only here.

Subject rule: recipient_id=self.

Proposed response: `draft_revision`, `language`, `title`, `body`, `created_at`.

Exclude: Other recipients and draft identifiers.

Lifecycle: Auth cascade; real tester messages are subject data even though labeled test.

Declaration: [20261204074106_communication_consent_and_private_test_inbox.sql:16](../../supabase/migrations/20261204074106_communication_consent_and_private_test_inbox.sql#L16). All related migration/source hashes are in the [machine-readable review](staging-export/remaining-relation-review-v5.json).

### `private.onboarding_reminder_deliveries`

**requester projection**; source-only here.

Subject rule: user_id=self.

Proposed response: `reminder_stage`, `status`, `created_at`, `resolved_at`.

Exclude: Attempt token, APNs ID, device ID, provider error and retry internals.

Lifecycle: Auth cascade; terminal history window and duplicate suppression must be designed together.

Declaration: [20261202072839_20261202090000_onboarding_reminder_foundation.sql.sql:141](../../supabase/migrations/20261202072839_20261202090000_onboarding_reminder_foundation.sql.sql#L141). All related migration/source hashes are in the [machine-readable review](staging-export/remaining-relation-review-v5.json).

### `private.onboarding_reminder_devices`

**requester projection**; source-only here.

Subject rule: user_id=self.

Proposed response: `environment`, `app_build`, `device_timezone`, `enabled`, `invalidated_at`, `last_registered_at`, `created_at`, `updated_at`.

Exclude: Installation ID, push token, registration version.

Lifecycle: Auth cascade; unregister/invalidate on sign-out or revocation; separately remove stale rows.

Declaration: [20261202072839_20261202090000_onboarding_reminder_foundation.sql.sql:119](../../supabase/migrations/20261202072839_20261202090000_onboarding_reminder_foundation.sql.sql#L119). All related migration/source hashes are in the [machine-readable review](staging-export/remaining-relation-review-v5.json).

### `private.onboarding_reminder_rollout`

**operational exclusion**; source-only here.

Subject rule: Global rollout mode.

Proposed response: No account-export fields.

Exclude: Mode and rollout controls.

Lifecycle: No requester record in this relation.

Declaration: [20261202072839_20261202090000_onboarding_reminder_foundation.sql.sql:100](../../supabase/migrations/20261202072839_20261202090000_onboarding_reminder_foundation.sql.sql#L100). All related migration/source hashes are in the [machine-readable review](staging-export/remaining-relation-review-v5.json).

### `private.onboarding_reminder_state`

**requester projection**; source-only here.

Subject rule: user_id=self.

Proposed response: `status`, `consent_active`, `enrolled_at`, `completed_at`, `app_language`, `created_at`, `updated_at`.

Exclude: Other accounts.

Lifecycle: Auth cascade; withdrawal stops sends immediately; terminal state is not proof of deletion.

Declaration: [20261202072839_20261202090000_onboarding_reminder_foundation.sql.sql:107](../../supabase/migrations/20261202072839_20261202090000_onboarding_reminder_foundation.sql.sql#L107). All related migration/source hashes are in the [machine-readable review](staging-export/remaining-relation-review-v5.json).

### `private.onboarding_reminder_test_accounts`

**requester projection**; source-only here.

Subject rule: user_id=self; real test participation.

Proposed response: `added_at`.

Exclude: Other testers.

Lifecycle: Auth cascade; remove designation when test enrollment ends; own participation remains reviewable.

Declaration: [20261202072839_20261202090000_onboarding_reminder_foundation.sql.sql:167](../../supabase/migrations/20261202072839_20261202090000_onboarding_reminder_foundation.sql.sql#L167). All related migration/source hashes are in the [machine-readable review](staging-export/remaining-relation-review-v5.json).

### `private.welcome_email_jobs`

**requester projection**; source-only here.

Subject rule: user_id=self.

Proposed response: `kind`, `status`, `created_at`, `resolved_at`.

Exclude: Lease, attempt token, internal result and retry state.

Lifecycle: Auth cascade; keep minimal once-only marker while account exists; bound detailed terminal history.

Declaration: [20261203135227_welcome_email_outbox.sql:13](../../supabase/migrations/20261203135227_welcome_email_outbox.sql#L13). All related migration/source hashes are in the [machine-readable review](staging-export/remaining-relation-review-v5.json).

### `private.welcome_email_scheduler_state`

**operational exclusion**; source-only here.

Subject rule: Global scheduler minute singleton.

Proposed response: No account-export fields.

Exclude: Replay/timing state.

Lifecycle: Operational anti-replay state; no requester record.

Declaration: [20261203214756_welcome_email_signed_scheduler.sql:1](../../supabase/migrations/20261203214756_welcome_email_signed_scheduler.sql#L1). All related migration/source hashes are in the [machine-readable review](staging-export/remaining-relation-review-v5.json).

### `private.welcome_email_settings`

**restricted subject summary**; source-only here.

Subject rule: test_user_id=self; own test designation only.

Proposed response: `derived:test_designated`.

Exclude: Global mode and other test account IDs.

Lifecycle: Auth nulls test_user_id; remove designation after test; mode stays global.

Declaration: [20261203135227_welcome_email_outbox.sql:7](../../supabase/migrations/20261203135227_welcome_email_outbox.sql#L7). All related migration/source hashes are in the [machine-readable review](staging-export/remaining-relation-review-v5.json).

## Protected Operations

### `private.app_admins`

**requester projection**; present in staging.

Subject rule: profile_id=self; no authority to read roster.

Proposed response: `role`, `active`, `created_at`, `updated_at`.

Exclude: Other administrators.

Lifecycle: Profile cascade; immediate role revocation; requester role export does not grant administrator actions.

Declaration: [20261116074613_build155_app_owner_church_access_admin.sql:11](../../supabase/migrations/20261116074613_build155_app_owner_church_access_admin.sql#L11). All related migration/source hashes are in the [machine-readable review](staging-export/remaining-relation-review-v5.json).

### `private.apple_sandbox_transactions`

**requester projection**; source-only here.

Subject rule: user_id=self; separate Sandbox label.

Proposed response: `transaction_id`, `original_transaction_id`, `signed_date`, `environment`, `product_id`, `state`, `expires_at`, `verified_at`.

Exclude: app_account_token,signed_payload_hash,bundle and other users.

Lifecycle: Auth cascade; synthetic/testing status does not exempt account-linked records from review.

Declaration: [20261202005151_20261202000000_apple_sandbox_persistence.sql.sql:60](../../supabase/migrations/20261202005151_20261202000000_apple_sandbox_persistence.sql.sql#L60). All related migration/source hashes are in the [machine-readable review](staging-export/remaining-relation-review-v5.json).

### `private.church_admin_audit_log`

**restricted subject summary**; source-only here.

Subject rule: target_profile_id=self OR actor_profile_id=self; separate target and actor roles.

Proposed response: `action`, `verified_role`, `created_at`, `derived:subject_role`.

Exclude: Other actor/target IDs, claim or membership IDs.

Lifecycle: SET NULL leaves history; minimize and bound after account closure; do not erase another subject's history indiscriminately.

Declaration: [20261116074613_build155_app_owner_church_access_admin.sql:21](../../supabase/migrations/20261116074613_build155_app_owner_church_access_admin.sql#L21). All related migration/source hashes are in the [machine-readable review](staging-export/remaining-relation-review-v5.json).

### `private.church_audio_pairings`

**restricted subject summary**; source-only here.

Subject rule: updated_by=self; own configuration action only.

Proposed response: `state`, `updated_at`.

Exclude: Config/session JSON, pairing secrets, errors, operation IDs.

Lifecycle: Church cascade; updater SET NULL; provider teardown and secret revocation are separate.

Declaration: [20261123003809_church_audio_pairings.sql:3](../../supabase/migrations/20261123003809_church_audio_pairings.sql#L3). All related migration/source hashes are in the [machine-readable review](staging-export/remaining-relation-review-v5.json).

### `private.church_consolidation_audit`

**subject resolution required**; source-only here.

Subject rule: No actor key; before_state may contain personal data; authorized administrative subject search only.

Proposed response: `occurred_at`, `derived:redacted_own_change`.

Exclude: Raw before_state, other churches' participants, unrestricted reason text.

Lifecycle: Snapshot and free-text redaction needed; no claim that absence of account FK makes this anonymous.

Declaration: [20261128043630_church_directory_choices.sql:136](../../supabase/migrations/20261128043630_church_directory_choices.sql#L136). All related migration/source hashes are in the [machine-readable review](staging-export/remaining-relation-review-v5.json).

### `private.church_group_invites`

**operational exclusion**; source-only here.

Subject rule: Group token registry without subject author; membership history handled separately.

Proposed response: No account-export fields.

Exclude: Invite code and rotation secrets.

Lifecycle: Group cascade; rotate/revoke token and purge unusable tokens under operational schedule.

Declaration: [20261116182934_build159_pastor_studies_private_groups_bilingual_guide.sql:88](../../supabase/migrations/20261116182934_build159_pastor_studies_private_groups_bilingual_guide.sql#L88). All related migration/source hashes are in the [machine-readable review](staging-export/remaining-relation-review-v5.json).

### `private.church_list_hidden`

**requester projection**; source-only here.

Subject rule: profile_id=self; safe church context reference.

Proposed response: `derived:church_reference`.

Exclude: Other profiles.

Lifecycle: Profile/church cascade; own hidden-directory preference is personal data.

Declaration: [20261128043630_church_directory_choices.sql:5](../../supabase/migrations/20261128043630_church_directory_choices.sql#L5). All related migration/source hashes are in the [machine-readable review](staging-export/remaining-relation-review-v5.json).

### `private.church_live_provider_config`

**operational exclusion**; source-only here.

Subject rule: Church-level provider routing configuration; no account subject key.

Proposed response: No account-export fields.

Exclude: Stream key, room, ingress URL/ID and credentials.

Lifecycle: Church cascade alone does not delete LiveKit ingress; authorized service teardown required.

Declaration: [20261118224500_church_live_translation_foundation.sql:68](../../supabase/migrations/20261118224500_church_live_translation_foundation.sql#L68). All related migration/source hashes are in the [machine-readable review](staging-export/remaining-relation-review-v5.json).

### `private.church_member_invitations`

**requester projection**; source-only here.

Subject rule: Join membership_id to church_memberships.profile_id=self OR invited_by=self; derive own role.

Proposed response: `status`, `created_at`, `expires_at`, `responded_at`, `derived:participant_role`.

Exclude: Other participant identity and membership IDs.

Lifecycle: Membership cascade; inviter SET NULL; expired invitation state requires explicit disposal.

Declaration: [20261128052211_church_member_invitations.sql:35](../../supabase/migrations/20261128052211_church_member_invitations.sql#L35). All related migration/source hashes are in the [machine-readable review](staging-export/remaining-relation-review-v5.json).

### `private.church_stream_sources`

**restricted subject summary**; source-only here.

Subject rule: updated_by=self; own configuration action only.

Proposed response: `state`, `updated_at`.

Exclude: Config/session JSON, encoder secrets, operation IDs and diagnostics.

Lifecycle: Church cascade; updater SET NULL; external receiver must revoke connection independently.

Declaration: [20261122184012_church_stream_source_connections.sql:3](../../supabase/migrations/20261122184012_church_stream_source_connections.sql#L3). All related migration/source hashes are in the [machine-readable review](staging-export/remaining-relation-review-v5.json).

### `private.church_study_delete_audit`

**restricted subject summary**; source-only here.

Subject rule: actor_profile_id=self; actor's own action.

Proposed response: `study_title`, `study_status`, `deleted_at`.

Exclude: Other actors, church names/IDs and assignment counts.

Lifecycle: Actor SET NULL retains text; minimize titles after approved dispute window and protect unrelated subjects.

Declaration: [20261116081923_build156_admin_delete_church_studies.sql:11](../../supabase/migrations/20261116081923_build156_admin_delete_church_studies.sql#L11). All related migration/source hashes are in the [machine-readable review](staging-export/remaining-relation-review-v5.json).

### `private.complimentary_access`

**requester projection**; source-only here.

Subject rule: profile_id=self; church grants require separate verified entitlement response.

Proposed response: `scope`, `active`, `updated_at`.

Exclude: Grantor identity, note and other church/account grants.

Lifecycle: Profile/church cascade; revocation immediate; church grants are not a roster export.

Declaration: [20261127222022_translation_measurement_and_grants.sql:26](../../supabase/migrations/20261127222022_translation_measurement_and_grants.sql#L26). All related migration/source hashes are in the [machine-readable review](staging-export/remaining-relation-review-v5.json).

### `private.complimentary_access_audit`

**restricted subject summary**; source-only here.

Subject rule: Join grant_id to a self profile grant OR actor_id=self; orphan subjects require administrative resolution.

Proposed response: `active`, `created_at`, `derived:subject_role`.

Exclude: Free-text note, other actor and grant identities.

Lifecycle: Grant/actor SET NULL can lose subject mapping; export before mapping destruction or restricted manual process.

Declaration: [20261127222022_translation_measurement_and_grants.sql:39](../../supabase/migrations/20261127222022_translation_measurement_and_grants.sql#L39). All related migration/source hashes are in the [machine-readable review](staging-export/remaining-relation-review-v5.json).

### `private.founding_church_slots`

**restricted subject summary**; source-only here.

Subject rule: assigned_by=self; own assignment action; church benefit response requires current authorized role.

Proposed response: `assigned_at`, `subscription_discount_percent`.

Exclude: Church name, notes, slot roster and other assigners.

Lifecycle: SET NULL retains church_name/note; minimize independent of assignment expiry; preserve global capacity accounting.

Declaration: [20261128064046_founding_church_subscription_discount.sql:3](../../supabase/migrations/20261128064046_founding_church_subscription_discount.sql#L3). All related migration/source hashes are in the [machine-readable review](staging-export/remaining-relation-review-v5.json).

### `private.push_dispatch_tickets`

**subject resolution required**; source-only here.

Subject rule: subject is polymorphic text; inspect scope producer before any subject response.

Proposed response: `scope`, `issued_at`, `consumed_at`.

Exclude: Nonce, signature and raw subject token.

Lifecycle: Short-lived anti-replay record; retain through verification window then dispose; never treat all subjects as account IDs.

Declaration: [20261203224949_signed_push_dispatch_foundation.sql:11](../../supabase/migrations/20261203224949_signed_push_dispatch_foundation.sql#L11). All related migration/source hashes are in the [machine-readable review](staging-export/remaining-relation-review-v5.json).

### `private.translation_connections`

**requester projection**; source-only here.

Subject rule: profile_id=self.

Proposed response: `mode`, `created_at`, `expires_at`, `last_seen`, `state`.

Exclude: Room name, sequence/correlation identifiers, other profiles.

Lifecycle: Profile/church cascade; four-hour expiry stops access but needs row/provider disposal.

Declaration: [20261127222022_translation_measurement_and_grants.sql:2](../../supabase/migrations/20261127222022_translation_measurement_and_grants.sql#L2). All related migration/source hashes are in the [machine-readable review](staging-export/remaining-relation-review-v5.json).

### `private.translation_observations`

**requester projection**; source-only here.

Subject rule: Join connection_id to translation_connections.profile_id=self.

Proposed response: `observed_range`, `state`.

Exclude: Connection ID and sequence internals.

Lifecycle: Connection cascade; dispose with bounded connection telemetry.

Declaration: [20261127222022_translation_measurement_and_grants.sql:16](../../supabase/migrations/20261127222022_translation_measurement_and_grants.sql#L16). All related migration/source hashes are in the [machine-readable review](staging-export/remaining-relation-review-v5.json).

## Operations Telemetry

### `public.account_deletion_audit`

**operational exclusion**; source-only here.

Subject rule: Source stores event/time/app version only; no account key.

Proposed response: No account-export fields.

Exclude: All aggregate operational audit rows.

Lifecycle: Retain aggregate counts under audit purpose; correlation/timing is not certified anonymization; do not reconstruct identity.

Declaration: [20261103030927_build108_delete_account_data.sql:24](../../supabase/migrations/20261103030927_build108_delete_account_data.sql#L24). All related migration/source hashes are in the [machine-readable review](staging-export/remaining-relation-review-v5.json).

### `public.ai_usage_log`

**requester projection**; source-only here.

Subject rule: user_id=self; legacy session_id-only rows require verified linkage.

Proposed response: `provider`, `model`, `input_tokens`, `output_tokens`, `retrieval_operations`, `model_cost_usd`, `request_latency_ms`, `success`, `created_at`.

Exclude: Session ID, raw provider errors, other accounts.

Lifecycle: Latest deletion SQL removes user_id and exact account-string session_id matches; other legacy sessions unresolved.

Declaration: [20260819032858_phase7_production_schema.sql:37](../../supabase/migrations/20260819032858_phase7_production_schema.sql#L37). All related migration/source hashes are in the [machine-readable review](staging-export/remaining-relation-review-v5.json).

### `public.app_settings`

**operational exclusion**; source-only here.

Subject rule: Global key/value configuration; no requester key.

Proposed response: No account-export fields.

Exclude: Raw settings JSON.

Lifecycle: If a setting later contains personal data, reclassify; configuration exclusion is not permission to hide embedded subjects.

Declaration: [20260819030421_phase6_1_admin_rls.sql:12](../../supabase/migrations/20260819030421_phase6_1_admin_rls.sql#L12). All related migration/source hashes are in the [machine-readable review](staging-export/remaining-relation-review-v5.json).

### `public.audit_trail`

**subject resolution required**; source-only here.

Subject rule: query_id has no verified requester foreign key; resolve via authenticated request provenance.

Proposed response: `model_version`, `response_version`, `provider`, `confidence_state`, `source_unavailable`, `created_at`.

Exclude: Raw query linkage, warnings and source/validator internals.

Lifecycle: No subject cascade; add trustworthy provenance or a restricted subject-resolution procedure.

Declaration: [20260819032858_phase7_production_schema.sql:99](../../supabase/migrations/20260819032858_phase7_production_schema.sql#L99). All related migration/source hashes are in the [machine-readable review](staging-export/remaining-relation-review-v5.json).

### `public.feature_flags`

**operational exclusion**; source-only here.

Subject rule: Global feature switches.

Proposed response: No account-export fields.

Exclude: Switch values and release controls.

Lifecycle: Operational configuration outside account export.

Declaration: [20260820014042_phase10_production_hardening.sql:118](../../supabase/migrations/20260820014042_phase10_production_hardening.sql#L118). All related migration/source hashes are in the [machine-readable review](staging-export/remaining-relation-review-v5.json).

### `public.rate_limit_buckets`

**restricted subject summary**; source-only here.

Subject rule: identifier equals verified account ID only; do not match shared IP or arbitrary session text.

Proposed response: `endpoint`, `last_refill_at`, `created_at`.

Exclude: Identifier, IP, token capacity and security internals.

Lifecycle: Latest deletion handles account-string identifier only; shared/IP bucket lifecycle separate.

Declaration: [20260819032858_phase7_production_schema.sql:64](../../supabase/migrations/20260819032858_phase7_production_schema.sql#L64). All related migration/source hashes are in the [machine-readable review](staging-export/remaining-relation-review-v5.json).

### `public.regression_tests`

**operational exclusion**; source-only here.

Subject rule: Developer test definitions; no requester identity.

Proposed response: No account-export fields.

Exclude: Queries, expected properties, diagnostic details.

Lifecycle: Only sanitized synthetic test inputs permitted; unexpected real content requires incident-specific subject handling.

Declaration: [20260819032858_phase7_production_schema.sql:151](../../supabase/migrations/20260819032858_phase7_production_schema.sql#L151). All related migration/source hashes are in the [machine-readable review](staging-export/remaining-relation-review-v5.json).

### `public.release_gate`

**operational exclusion**; source-only here.

Subject rule: Global release validation and notes.

Proposed response: No account-export fields.

Exclude: Gate flags and reviewer notes.

Lifecycle: No requester record by design; prohibit personal evidence in notes.

Declaration: [20260819032858_phase7_production_schema.sql:217](../../supabase/migrations/20260819032858_phase7_production_schema.sql#L217). All related migration/source hashes are in the [machine-readable review](staging-export/remaining-relation-review-v5.json).

### `public.retrieval_cache`

**subject resolution required**; source-only here.

Subject rule: Normalized query and result JSON have no subject key; never search another account's query by similarity.

Proposed response: `derived:verified_requester_content`.

Exclude: Other prompts, licensed excerpts, raw cached result JSON.

Lifecycle: 24-hour expiry column is not purge proof; stop personal prompt caching until identity/expiry enforcement is verified.

Declaration: [20260819032858_phase7_production_schema.sql:80](../../supabase/migrations/20260819032858_phase7_production_schema.sql#L80). All related migration/source hashes are in the [machine-readable review](staging-export/remaining-relation-review-v5.json).

### `public.retrieval_log`

**subject resolution required**; source-only here.

Subject rule: Query/summary/citation JSON lacks requester linkage.

Proposed response: `derived:verified_requester_query_and_summary`.

Exclude: Other users' prompts, ranking, rejected sources and licensed bodies.

Lifecycle: No account cascade; add provenance or minimized no-content logging and qualified subject lookup.

Declaration: [20260819023731_phase6_library_rag_schema.sql:206](../../supabase/migrations/20260819023731_phase6_library_rag_schema.sql#L206). All related migration/source hashes are in the [machine-readable review](staging-export/remaining-relation-review-v5.json).

### `public.system_versions`

**operational exclusion**; source-only here.

Subject rule: Global software version catalog.

Proposed response: No account-export fields.

Exclude: Operational catalog rows.

Lifecycle: No requester record by design.

Declaration: [20260819032858_phase7_production_schema.sql:11](../../supabase/migrations/20260819032858_phase7_production_schema.sql#L11). All related migration/source hashes are in the [machine-readable review](staging-export/remaining-relation-review-v5.json).

### `public.theological_concern_reports`

**requester projection**; source-only here.

Subject rule: user_id=self; sanitize response_snapshot to own conversation only.

Proposed response: `concern_category`, `concern_detail`, `status`, `created_at`, `derived:own_response_excerpt`.

Exclude: Reviewer notes, other users' response content and query correlation ID.

Lifecycle: Latest deletion explicitly removes own reports; bounded resolved-ticket history proposal.

Declaration: [20260819032858_phase7_production_schema.sql:195](../../supabase/migrations/20260819032858_phase7_production_schema.sql#L195). All related migration/source hashes are in the [machine-readable review](staging-export/remaining-relation-review-v5.json).

### `public.theological_reviews`

**subject resolution required**; source-only here.

Subject rule: reviewer_id text may identify requester as reviewer; query_id lacks verified subject link.

Proposed response: `review_state`, `concern_categories`, `created_at`, `derived:own_review_contribution`.

Exclude: Raw response snapshot, reviewer notes, suggested correction until redacted.

Lifecycle: Do not expose another user's reviewed response; resolve reviewer and request subject separately.

Declaration: [20260819032858_phase7_production_schema.sql:174](../../supabase/migrations/20260819032858_phase7_production_schema.sql#L174). All related migration/source hashes are in the [machine-readable review](staging-export/remaining-relation-review-v5.json).

## Shared Community

### `public.accountability_relationships`

**requester projection**; source-only here.

Subject rule: profile_id=self; partner-only relation yields own participant status without owner's private areas.

Proposed response: `areas`, `opt_in`, `created_at`, `updated_at`, `derived:participant_role`.

Exclude: Other participant IDs; private owner areas when requester only partner.

Lifecycle: Latest deletion covers profile_id only; partner references need detach/minimization decision.

Declaration: [20260819230824_phase8_together_church_schema.sql:348](../../supabase/migrations/20260819230824_phase8_together_church_schema.sql#L348). All related migration/source hashes are in the [machine-readable review](staging-export/remaining-relation-review-v5.json).

### `public.church_admin_claims`

**requester projection**; source-only here.

Subject rule: profile_id=self.

Proposed response: `requested_role`, `status`, `created_at`, `updated_at`, `reviewed_at`.

Exclude: Reviewer identity and other applicants.

Lifecycle: Profile/church cascade; reviewer SET NULL; bound closed claims.

Declaration: [20261104065814_church_studies_publishing_and_admin_claims.sql:56](../../supabase/migrations/20261104065814_church_studies_publishing_and_admin_claims.sql#L56). All related migration/source hashes are in the [machine-readable review](staging-export/remaining-relation-review-v5.json).

### `public.church_group_memberships`

**requester projection**; source-only here.

Subject rule: profile_id=self.

Proposed response: `status`, `joined_at`, `derived:group_reference`.

Exclude: Member roster and other profiles.

Lifecycle: Profile/group cascade; revoke access immediately; do not export peer membership.

Declaration: [20261116182934_build159_pastor_studies_private_groups_bilingual_guide.sql:69](../../supabase/migrations/20261116182934_build159_pastor_studies_private_groups_bilingual_guide.sql#L69). All related migration/source hashes are in the [machine-readable review](staging-export/remaining-relation-review-v5.json).

### `public.church_groups`

**restricted subject summary**; source-only here.

Subject rule: leader_profile_id=self for leadership contribution; own membership context via verified group membership.

Proposed response: `name`, `description`, `meeting_day`, `created_at`, `derived:own_role`.

Exclude: Other leaders and membership roster.

Lifecycle: Church/group deletion can cascade others' discussions; account departure should detach role, not remove group blindly.

Declaration: [20260819230824_phase8_together_church_schema.sql:606](../../supabase/migrations/20260819230824_phase8_together_church_schema.sql#L606). All related migration/source hashes are in the [machine-readable review](staging-export/remaining-relation-review-v5.json).

### `public.church_live_translation_settings`

**restricted subject summary**; source-only here.

Subject rule: created_by_profile_id=self OR updated_by_profile_id=self; own action metadata.

Proposed response: `enabled`, `input_type`, `source_language`, `target_language`, `created_at`, `updated_at`, `derived:own_role`.

Exclude: Provider diagnostics and other editor identity.

Lifecycle: Both profile FKs RESTRICT in declaration; resolve before account deletion without deleting shared church configuration.

Declaration: [20261118224500_church_live_translation_foundation.sql:4](../../supabase/migrations/20261118224500_church_live_translation_foundation.sql#L4). All related migration/source hashes are in the [machine-readable review](staging-export/remaining-relation-review-v5.json).

### `public.church_memberships`

**requester projection**; source-only here.

Subject rule: profile_id=self.

Proposed response: `personal_role`, `verified_church_role`, `membership_status`, `created_at`, `derived:church_reference`.

Exclude: Other members and administrative evidence.

Lifecycle: Latest deletion explicitly removes own membership; role revocation and invitation cleanup together.

Declaration: [20260819230824_phase8_together_church_schema.sql:411](../../supabase/migrations/20260819230824_phase8_together_church_schema.sql#L411). All related migration/source hashes are in the [machine-readable review](staging-export/remaining-relation-review-v5.json).

### `public.church_prayer_items`

**subject resolution required**; source-only here.

Subject rule: No author/profile key in declaration; church membership alone does not prove authorship.

Proposed response: `derived:verified_own_prayer_contribution`.

Exclude: Other parishioners' prayer requests and unrestricted church content.

Lifecycle: Church cascade; add provenance for new writes and restricted legacy-subject resolution.

Declaration: [20260819230824_phase8_together_church_schema.sql:575](../../supabase/migrations/20260819230824_phase8_together_church_schema.sql#L575). All related migration/source hashes are in the [machine-readable review](staging-export/remaining-relation-review-v5.json).

### `public.church_profiles`

**requester projection**; present in staging.

Subject rule: user_id=self; author/admin contribution only, not whole directory.

Proposed response: `name`, `city`, `website`, `created_at`, `source`.

Exclude: Other church owners; canonical/operational identifiers.

Lifecycle: Latest deletion releases user_id and source='released', preserving shared church; review free-text personal content before release.

Declaration: [20260819230824_phase8_together_church_schema.sql:381](../../supabase/migrations/20260819230824_phase8_together_church_schema.sql#L381). All related migration/source hashes are in the [machine-readable review](staging-export/remaining-relation-review-v5.json).

### `public.church_studies`

**restricted subject summary**; source-only here.

Subject rule: published_by_profile_id=self identifies publication action, not proof of all content authorship.

Proposed response: `title`, `description`, `status`, `published_at`, `updated_at`, `derived:publication_role`.

Exclude: Other publisher IDs; unverified authors' study material.

Lifecycle: Publisher SET NULL preserves shared study; separate authored-contribution/redaction process.

Declaration: [20260819230824_phase8_together_church_schema.sql:511](../../supabase/migrations/20260819230824_phase8_together_church_schema.sql#L511). All related migration/source hashes are in the [machine-readable review](staging-export/remaining-relation-review-v5.json).

### `public.church_study_assignments`

**subject resolution required**; source-only here.

Subject rule: Parent study publisher is not proven assignment author; verify contribution.

Proposed response: `derived:verified_own_assignment_content`.

Exclude: Whole shared study or other authors' discussions.

Lifecycle: Parent cascade; add author provenance; do not infer authorship solely from membership.

Declaration: [20260819230824_phase8_together_church_schema.sql:541](../../supabase/migrations/20260819230824_phase8_together_church_schema.sql#L541). All related migration/source hashes are in the [machine-readable review](staging-export/remaining-relation-review-v5.json).

### `public.circle_check_ins`

**requester projection**; source-only here.

Subject rule: profile_id=self; legacy user_id must agree or receive separate review.

Proposed response: `state`, `note`, `visibility`, `created_at`.

Exclude: Other participants and circle roster.

Lifecycle: Latest deletion checks both keys; disagreement is not permission to include another subject.

Declaration: [20260819230824_phase8_together_church_schema.sql:288](../../supabase/migrations/20260819230824_phase8_together_church_schema.sql#L288). All related migration/source hashes are in the [machine-readable review](staging-export/remaining-relation-review-v5.json).

### `public.circle_invitations`

**requester projection**; source-only here.

Subject rule: invited_by_profile_id=self OR accepted_by_profile_id=self; derive participant role.

Proposed response: `expires_at`, `revoked_at`, `accepted_at`, `created_at`, `derived:participant_role`.

Exclude: Invite code and other participant IDs.

Lifecycle: Latest deletion removes inviter rows; accepted_by has no declared profile FK here; detach on account deletion.

Declaration: [20260819230824_phase8_together_church_schema.sql:123](../../supabase/migrations/20260819230824_phase8_together_church_schema.sql#L123). All related migration/source hashes are in the [machine-readable review](staging-export/remaining-relation-review-v5.json).

### `public.circle_members`

**requester projection**; source-only here.

Subject rule: profile_id=self.

Proposed response: `role`, `joined_at`, `derived:circle_reference`.

Exclude: Peer membership roster.

Lifecycle: Latest deletion removes own membership; removal does not erase authored content automatically.

Declaration: [20260819230824_phase8_together_church_schema.sql:92](../../supabase/migrations/20260819230824_phase8_together_church_schema.sql#L92). All related migration/source hashes are in the [machine-readable review](staging-export/remaining-relation-review-v5.json).

### `public.circle_sermon_discussions`

**requester projection**; source-only here.

Subject rule: created_by_profile_id=self with parent/access checks for attached context.

Proposed response: `sermon_title`, `discussion_body`, `scripture_references`, `created_at`, `updated_at`.

Exclude: Other authors and private parent context.

Lifecycle: Auth/circle cascade; own text can contain other people's information, so sensitive content remains protected.

Declaration: [20261109055947_build141_circle_sermon_discussions.sql:40](../../supabase/migrations/20261109055947_build141_circle_sermon_discussions.sql#L40). All related migration/source hashes are in the [machine-readable review](staging-export/remaining-relation-review-v5.json).

### `public.circles`

**requester projection**; present in staging.

Subject rule: owner_profile_id=self; current membership only for limited own membership context.

Proposed response: `name`, `circle_type`, `description`, `privacy`, `created_at`, `updated_at`.

Exclude: Peer roster and unrelated circles.

Lifecycle: No owner FK in definition; latest account-deletion function does not explicitly remove owned circles; ownership release/transfer must be defined.

Declaration: [20260819230824_phase8_together_church_schema.sql:59](../../supabase/migrations/20260819230824_phase8_together_church_schema.sql#L59). All related migration/source hashes are in the [machine-readable review](staging-export/remaining-relation-review-v5.json).

### `public.encouragements`

**requester projection**; source-only here.

Subject rule: from_profile_id=self for authored message; recipient-only gets receipt metadata after third-party review.

Proposed response: `action_type`, `created_at`, `derived:participant_role`, `derived:own_authored_message`.

Exclude: Other participant identity; recipient-only message body pending third-party disclosure rules.

Lifecycle: Latest deletion uses legacy user_id; verify agreement with from_profile_id and detach to_profile_id on closure.

Declaration: [20260819230824_phase8_together_church_schema.sql:320](../../supabase/migrations/20260819230824_phase8_together_church_schema.sql#L320). All related migration/source hashes are in the [machine-readable review](staging-export/remaining-relation-review-v5.json).

### `public.family_account_memberships`

**requester projection**; present in staging.

Subject rule: profile_id=self; active household authority rechecked at export completion.

Proposed response: `role`, `joined_at`, `derived:family_reference`.

Exclude: Other adults' roster and inviter identity.

Lifecycle: Existing access prerequisite is not exported; membership/profile cascade and owner succession govern shared records.

Declaration: [20261115193033_build148_shared_family_accounts.sql:46](../../supabase/migrations/20261115193033_build148_shared_family_accounts.sql#L46). All related migration/source hashes are in the [machine-readable review](staging-export/remaining-relation-review-v5.json).

### `public.family_invitations`

**requester projection**; present in staging.

Subject rule: created_by_profile_id=self OR accepted_by_profile_id=self with requester role.

Proposed response: `expires_at`, `accepted_at`, `revoked_at`, `created_at`, `derived:participant_role`.

Exclude: Invite code and other adults' identities.

Lifecycle: Family cascade; profile SET NULL for issuer/acceptor; expiry alone leaves row.

Declaration: [20261115193033_build148_shared_family_accounts.sql:120](../../supabase/migrations/20261115193033_build148_shared_family_accounts.sql#L120). All related migration/source hashes are in the [machine-readable review](staging-export/remaining-relation-review-v5.json).

### `public.family_journey_progress`

**requester projection**; source-only here.

Subject rule: Join family_profile_id to current verified active membership before and after export.

Proposed response: `pathway`, `lesson_number`, `lesson_title`, `status`, `completed_at`, `created_at`.

Exclude: Other households and former member access.

Lifecycle: Shared household record without actor attribution; retain only while household exists under shared-content policy.

Declaration: [20260818042340_phase4_family_schema.sql:160](../../supabase/migrations/20260818042340_phase4_family_schema.sql#L160). All related migration/source hashes are in the [machine-readable review](staging-export/remaining-relation-review-v5.json).

### `public.family_prayer_updates`

**requester projection**; source-only here.

Subject rule: Join family_prayer_id through family_prayers to current verified active household.

Proposed response: `body`, `created_at`.

Exclude: Other households; any child/adult identity outside approved family scope.

Lifecycle: Prayer cascade; current-household projection must stop on revocation and missing parent.

Declaration: [20260818042340_phase4_family_schema.sql:143](../../supabase/migrations/20260818042340_phase4_family_schema.sql#L143). All related migration/source hashes are in the [machine-readable review](staging-export/remaining-relation-review-v5.json).

### `public.family_sermon_discussions`

**requester projection**; source-only here.

Subject rule: family_profile_id belongs to current verified active household; final membership recheck.

Proposed response: `sermon_title`, `main_point`, `scripture_references`, `discussion_question`, `discussion_body`, `status`, `created_at`, `completed_at`.

Exclude: Other/former households.

Lifecycle: Family cascade; shared content may survive one adult's departure; disclose ownership rule.

Declaration: [20261109070348_build142_family_sermon_discussions.sql:38](../../supabase/migrations/20261109070348_build142_family_sermon_discussions.sql#L38). All related migration/source hashes are in the [machine-readable review](staging-export/remaining-relation-review-v5.json).

### `public.group_discussions`

**requester projection**; source-only here.

Subject rule: profile_id=self; legacy user_id must agree; verify parent for context.

Proposed response: `topic`, `body`, `is_ai_summary`, `created_at`.

Exclude: Other members' posts and unauthorized group context.

Lifecycle: Latest deletion checks both keys; group cascade affects every member and must not be used for one-account purge.

Declaration: [20260819230824_phase8_together_church_schema.sql:638](../../supabase/migrations/20260819230824_phase8_together_church_schema.sql#L638). All related migration/source hashes are in the [machine-readable review](staging-export/remaining-relation-review-v5.json).

### `public.prayer_acknowledgements`

**requester projection**; source-only here.

Subject rule: profile_id=self; only own action.

Proposed response: `created_at`, `derived:prayer_reference`.

Exclude: Other acknowledgers and third-party prayer body.

Lifecycle: Parent prayer cascade; latest deletion removes self; no inferred consent to export full prayer.

Declaration: [20260819230824_phase8_together_church_schema.sql:192](../../supabase/migrations/20260819230824_phase8_together_church_schema.sql#L192). All related migration/source hashes are in the [machine-readable review](staging-export/remaining-relation-review-v5.json).

### `public.sermons`

**requester projection**; present in staging.

Subject rule: user_id=self; own sermon record with third-party/ministry text protected.

Proposed response: `date`, `speaker`, `title`, `passage`, `series`, `created_at`.

Exclude: Other users' sermon notes and church rosters.

Lifecycle: Latest deletion removes self sermons; inspect downstream note cascades before qualifying cross-account preservation.

Declaration: [20260819230824_phase8_together_church_schema.sql:443](../../supabase/migrations/20260819230824_phase8_together_church_schema.sql#L443). All related migration/source hashes are in the [machine-readable review](staging-export/remaining-relation-review-v5.json).

### `public.shared_prayers`

**requester projection**; source-only here.

Subject rule: profile_id=self; own authored content only.

Proposed response: `title`, `description`, `related_scripture`, `status`, `visibility`, `created_at`, `updated_at`.

Exclude: Other authors and circle participants.

Lifecycle: Latest deletion removes self; circle cascade; access revocation cannot authorize a whole-circle export.

Declaration: [20260819230824_phase8_together_church_schema.sql:157](../../supabase/migrations/20260819230824_phase8_together_church_schema.sql#L157). All related migration/source hashes are in the [machine-readable review](staging-export/remaining-relation-review-v5.json).

### `public.shared_reflections`

**requester projection**; source-only here.

Subject rule: profile_id=self with valid parent context.

Proposed response: `body`, `visibility`, `created_at`.

Exclude: Other authors and study participant lists.

Lifecycle: Latest deletion removes self; parent circle/study cascade; orphan handling must be tested.

Declaration: [20260819230824_phase8_together_church_schema.sql:256](../../supabase/migrations/20260819230824_phase8_together_church_schema.sql#L256). All related migration/source hashes are in the [machine-readable review](staging-export/remaining-relation-review-v5.json).

### `public.shared_scripture_studies`

**requester projection**; source-only here.

Subject rule: assigned_by_profile_id=self; reconcile legacy user_id; label own assignment contribution.

Proposed response: `passage_reference`, `reading_objective`, `observe_prompt`, `understand_prompt`, `discuss_prompt`, `apply_prompt`, `prayer_prompt`, `go_deeper_prompt`, `meeting_date`, `created_at`.

Exclude: Other assignees, licensed text and unrelated study content.

Lifecycle: Latest deletion uses legacy user_id; verify author linkage; deleting parent can remove others' reflections.

Declaration: [20260819230824_phase8_together_church_schema.sql:218](../../supabase/migrations/20260819230824_phase8_together_church_schema.sql#L218). All related migration/source hashes are in the [machine-readable review](staging-export/remaining-relation-review-v5.json).

## Reference contribution attribution

All 14 reference relations were separately reviewed. Ten retain a reference-content exclusion; four need a specific contribution-resolution action. Bibliographic names are not authenticated account identifiers. This is not a claim that narrative/JSON fields contain no personal information.

| Relation | Disposition | Decision |
| --- | --- | --- |
| `public.bible_translations` | reference content exclusion | Catalog/reference material has no authenticated account-owner field in reviewed declarations; author/translator names are bibliographic, not an account binding. Keep licensed bodies out; separately handle a verified contributor request. Do not claim there is no personal information in free text. |
| `public.confessional_documents` | reference content exclusion | Catalog/reference material has no authenticated account-owner field in reviewed declarations; author/translator names are bibliographic, not an account binding. Keep licensed bodies out; separately handle a verified contributor request. Do not claim there is no personal information in free text. |
| `public.doctrine_taxonomy` | reference content exclusion | Catalog/reference material has no authenticated account-owner field in reviewed declarations; author/translator names are bibliographic, not an account binding. Keep licensed bodies out; separately handle a verified contributor request. Do not claim there is no personal information in free text. |
| `public.doctrines` | reference content exclusion | Catalog/reference material has no authenticated account-owner field in reviewed declarations; author/translator names are bibliographic, not an account binding. Keep licensed bodies out; separately handle a verified contributor request. Do not claim there is no personal information in free text. |
| `public.library_authors` | reference content exclusion | Catalog/reference material has no authenticated account-owner field in reviewed declarations; author/translator names are bibliographic, not an account binding. Keep licensed bodies out; separately handle a verified contributor request. Do not claim there is no personal information in free text. |
| `public.library_confessions` | reference content exclusion | Catalog/reference material has no authenticated account-owner field in reviewed declarations; author/translator names are bibliographic, not an account binding. Keep licensed bodies out; separately handle a verified contributor request. Do not claim there is no personal information in free text. |
| `public.library_creeds` | reference content exclusion | Catalog/reference material has no authenticated account-owner field in reviewed declarations; author/translator names are bibliographic, not an account binding. Keep licensed bodies out; separately handle a verified contributor request. Do not claim there is no personal information in free text. |
| `public.library_sources` | contributor resolution required | verified_by is free text, not an account FK; resolve requester verification/contribution metadata through authorized provenance, excluding license notes and other reviewers. |
| `public.scripture_references` | reference content exclusion | Catalog/reference material has no authenticated account-owner field in reviewed declarations; author/translator names are bibliographic, not an account binding. Keep licensed bodies out; separately handle a verified contributor request. Do not claim there is no personal information in free text. |
| `public.source_batches` | contributor resolution required | reviewer_notes can contain contributor details without an account key; restricted redaction/subject resolution required. |
| `public.source_chunks` | contributor resolution required | citation_metadata JSON may contain attribution; map verified contributor metadata without exporting licensed chunk text. |
| `public.source_doctrines` | reference content exclusion | Catalog/reference material has no authenticated account-owner field in reviewed declarations; author/translator names are bibliographic, not an account binding. Keep licensed bodies out; separately handle a verified contributor request. Do not claim there is no personal information in free text. |
| `public.sources` | contributor resolution required | author/publication_info are bibliographic strings, with no account linkage; verified user contributions require provenance, not a name match. |
| `public.theological_authors` | reference content exclusion | Catalog/reference material has no authenticated account-owner field in reviewed declarations; author/translator names are bibliographic, not an account binding. Keep licensed bodies out; separately handle a verified contributor request. Do not claim there is no personal information in free text. |

Source cascade/expiry notes are evidence of declared behavior, not proof of deployed production disposal. Per-relation hashes cover all matching migrations, including later changes; the latest reviewed source account-deletion function is in `20261115193033_build148_shared_family_accounts.sql`. Provider Auth deletion is a separate call. No raw account records were read for this review.
