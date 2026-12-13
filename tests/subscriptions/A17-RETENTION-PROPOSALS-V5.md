# A-17 retention proposals — reviewable decisions, not approved policy

All 15 open scopes now have a concrete engineering proposal. **Approved schedules, approval evidence and disposal verification remain null. No new A-17 retention automation was enabled.** Existing source-defined cleanup is described separately; this document does not claim all existing cleanup jobs are disabled.

Periods are proposed product/engineering choices, not legal requirements. Purchase-ownership and provider-specific maximums still require a purpose-specific decision and evidence. An app export pass cannot establish backup erasure or processor retention.

Every exception must identify its limited records, purpose, accountable owner, review/expiry date and restricted access. Recheck and dispose when the exception ends. Do not apply indefinite blanket holds. Before serving any restored backup, replay a restricted minimal erasure ledger kept outside the restore point. Inspect database and object backup lifecycles independently.

## `relation_group:current_export`

**Purpose:** Account, devotional and household records in the base export.

**Proposed period:** Active account data until owner deletes a record or closes account; proposed live-system completion target: immediately where synchronous, no later than 30 days for retried cross-store cleanup.

**Trigger:** Verified record-delete/account-close request.

**Exceptions and shared records:** Preserve independently owned/shared household data under explicit succession policy; minimize departing-user attribution.

**Required disposal checks:** Idempotent account deletion, parent/child ordering, other-account preservation, active-session invalidation, Auth partial failure and restore replay.

Approval: **not approved**. Disposal verification: **not established**. Owner: SOLAPATH app owner; engineering implements; service administrator supplies provider evidence.

## `relation_group:reference_content`

**Purpose:** Licensed reference bodies and catalog metadata may include contribution attribution.

**Proposed period:** Reference catalogs follow content/licensing lifecycle, not user-account age. Proposed requester contribution/verification metadata: until contribution removal, then at most 90 days for a documented dispute.

**Trigger:** Contribution withdrawn, account closed, or source retired.

**Exceptions and shared records:** Licensed bodies remain out of account export; free-text reviewer attribution needs identity resolution before minimization.

**Required disposal checks:** Verified contributor resolution for library_sources, source_batches, source_chunks and sources; no name-based bulk match or licensed-text leak.

Approval: **not approved**. Disposal verification: **not established**. Owner: SOLAPATH app owner; engineering implements; service administrator supplies provider evidence.

## `relation_group:billing_subject_records`

**Purpose:** Purchase ownership, usage, entitlements, seats and subject review outcomes.

**Proposed period:** Propose detailed usage 90 days, terminal notification/retry/review detail 90 days, closed seat/adult-review detail 180 days. Minimal purchase-lineage/transaction ownership maximum remains a pre-launch decision: choose purpose, period and recovery process with qualified privacy review; never infer perpetual retention.

**Trigger:** UTC usage date, terminal event/review closure, seat revoke/expiry. Purchase ownership begins its separate clock at entitlement end/account closure per approved policy.

**Exceptions and shared records:** Retain active entitlement/lease and specifically documented disputes only. Do not delete or transfer a lineage until ownership-resolution and dependent deletion order are approved.

**Required disposal checks:** Synthetic aged usage/notification/seat disposal; active lease exclusion; dependency order; deleted-account purchase replay/restore and hold expiry. These are proposed windows, not approved financial-record requirements.

Approval: **not approved**. Disposal verification: **not established**. Owner: SOLAPATH app owner; engineering implements; service administrator supplies provider evidence.

## `relation_group:communication_records`

**Purpose:** Subject preferences, enrollment and delivery state alongside campaign controls.

**Proposed period:** Propose terminal delivery/test detail 90 days; expired preview/arm bindings within 24 hours; drafts until author deletes/archives, archived draft detail 90 days. Keep minimal opt-out and once-only marker while corresponding account/channel exists; remove at closure under approved suppression policy.

**Trigger:** Delivery becomes terminal, preview/arm expires, draft archived, consent withdrawn or account closes.

**Exceptions and shared records:** Consent withdrawal stops new sends immediately. Do not delete anti-duplicate state before unresolved sends or turn an opt-out into consent.

**Required disposal checks:** Cross-account export, consent revoke, unknown-send no-repeat, preview expiry, dependency cleanup, >page-size receipt deletion and provider copy treatment.

Approval: **not approved**. Disposal verification: **not established**. Owner: SOLAPATH app owner; engineering implements; service administrator supplies provider evidence.

## `relation_group:protected_operations`

**Purpose:** Requester roles, invitations, church participation, complimentary access and audit outcomes.

**Proposed period:** Propose closed role/invitation/grant/action audit 180 days; detailed translation telemetry 30 days; expired pairing/arming state within 24 hours. Dispatch anti-replay tickets kept through their full verification window then at most 24 hours.

**Trigger:** Role revoked/invitation closed/grant removed, connection expiry or ticket validity end.

**Exceptions and shared records:** Church-level infrastructure can outlive a departing administrator; detach user references without exposing secrets or destroying peers. Audit exceptions require named owner/expiry.

**Required disposal checks:** RESTRICT FK account deletion, SET NULL residual text, invite secret exclusion, provider ingress teardown, ticket replay, active connection protection and audit redaction.

Approval: **not approved**. Disposal verification: **not established**. Owner: SOLAPATH app owner; engineering implements; service administrator supplies provider evidence.

## `relation_group:operations_telemetry`

**Purpose:** Account-linked audit, AI usage and support data mixed with system telemetry.

**Proposed period:** Propose identifiable usage/support metadata 90 days; resolved concern ticket detail 90 days after closure; operational security logs 30 days. Personal query content should not be retained in unowned retrieval logs/cache; source cache expiry is 24 hours but purge is unverified.

**Trigger:** Event date, ticket resolution or cache creation.

**Exceptions and shared records:** Unattributed query data needs restricted subject resolution and collection minimization. Aggregate deletion audit must not be described as irreversibly anonymous solely because it lacks an account key.

**Required disposal checks:** Requester query provenance, user/session/IP distinction, content-free logging, TTL execution, redaction, all known legacy key variants and backup restore replay.

Approval: **not approved**. Disposal verification: **not established**. Owner: SOLAPATH app owner; engineering implements; service administrator supplies provider evidence.

## `relation_group:shared_community`

**Purpose:** Authored and participant records in church, circle and Family community features.

**Proposed period:** Own authored/private records until delete/account close, with proposed live cleanup target <=30 days. Own membership/invitation history: propose 90 days after exit/closure. Shared household/church records follow group existence and documented succession, with departing-user identifiers removed where possible.

**Trigger:** Author deletion/account closure, membership revocation, group dissolution or invitation close.

**Exceptions and shared records:** Current access does not prove authorship. Preserve other members records; group deletion requires its own authority. For legacy unowned content, provide restricted subject resolution instead of guessing.

**Required disposal checks:** Author vs participant vs member tests, parent deletion effects, revoked/former member denial, own membership export, household succession, no peer roster, deleted publisher and author provenance.

Approval: **not approved**. Disposal verification: **not established**. Owner: SOLAPATH app owner; engineering implements; service administrator supplies provider evidence.

## `relation_group:additional_personal_records`

**Purpose:** Push registrations and delivery history include routing and device secrets.

**Proposed period:** Propose invalidated push registrations removed within 30 days, stale never-refreshed registrations after 90 days, delivery detail 30 days; revoke/unregister immediately on explicit disconnect/account closure.

**Trigger:** Invalidation, last registration, delivery event or disconnect.

**Exceptions and shared records:** Do not break an active user registration solely by a transient send failure. Retain only safe requester projection; raw token/provider data stays excluded.

**Required disposal checks:** APNs invalidation/unregister, stale boundary, token rotation, account closure, delivery expiry and provider evidence.

Approval: **not approved**. Disposal verification: **not established**. Owner: SOLAPATH app owner; engineering implements; service administrator supplies provider evidence.

## `relation_group:personal_export_v3`

**Purpose:** Bible, prayer, personal progress, preferences and stored transcript records.

**Proposed period:** User-maintained notes/transcripts/progress/preferences until explicit deletion/account closure; same proposed <=30-day cross-store completion target. Temporary transcription rows use the distinct temporary-store lifecycle.

**Trigger:** Record deletion or account close.

**Exceptions and shared records:** Shared catechism/Family content follows verified household ownership rather than blind user cascade. Local audio/transcript copies need separate deletion.

**Required disposal checks:** All 28 category relationships, local counterparts, explicit account switch, empty/orphan parent, consent revoke, retry and restored backup.

Approval: **not approved**. Disposal verification: **not established**. Owner: SOLAPATH app owner; engineering implements; service administrator supplies provider evidence.

## `store:provider_auth`

**Purpose:** Provider identity, consent and session metadata are separate from credentials.

**Proposed period:** Account identity until verified closure; revoke sessions immediately, complete hard deletion/recovery-factor removal within proposed <=30-day remediation target. Provider audit/log/backups follow verified configured periods rather than an invented maximum.

**Trigger:** Verified account-close or session revoke request.

**Exceptions and shared records:** App-data and Auth deletion may partially fail; track a non-secret deletion receipt and retry. No credential exports or indefinite recovery state.

**Required disposal checks:** Reauthenticate, verify no secret fields, account-close partial failure, session/refresh/MFA removal, provider identity deletion and backup restoration suppression.

Approval: **not approved**. Disposal verification: **not established**. Owner: SOLAPATH app owner; engineering implements; service administrator supplies provider evidence.

## `store:device_recordings`

**Purpose:** Local audio, transcripts and insights may persist independently of account records.

**Proposed period:** Keep user-saved recordings until explicit record/account-local deletion. Delete owned native audio plus IndexedDB transcript/insights together and retry at next app use after failure. No age purge of recordings is proposed.

**Trigger:** Explicit owned recording deletion or confirmed account-close local cleanup.

**Exceptions and shared records:** Unowned legacy media is quarantined for explicit identification, not assigned or silently deleted. User-saved/shared copies are outside recall.

**Required disposal checks:** Physical A/B ownership, legacy orphan handling, interrupted cross-store deletion, native backup attribute error, exported copy disclosure and restart.

Approval: **not approved**. Disposal verification: **not established**. Owner: SOLAPATH app owner; engineering implements; service administrator supplies provider evidence.

## `store:temporary_transcription`

**Purpose:** In-flight and abandoned transcription objects exist in native caches and provider storage.

**Proposed period:** Propose keeping existing source thresholds: terminal job older than 1h, processing with no heartbeat for 6h, orphan object older than 24h; run hourly with fresh active-job recheck before deletion. Client cleanup attempts immediately on finish/cancel/failure.

**Trigger:** Terminal timestamp, last heartbeat or orphan object creation.

**Exceptions and shared records:** Exclude active/leased work and owner retries. A maximum processing deadline needs explicit product decision before forced deletion; do not reset age indefinitely without review.

**Required disposal checks:** 1h/6h/24h boundaries, heartbeat race, >100 objects, paginated listing, partial batch failure, native orphan sweeps and no active-job deletion.

Approval: **not approved**. Disposal verification: **not established**. Owner: SOLAPATH app owner; engineering implements; service administrator supplies provider evidence.

## `store:local_drafts_preferences`

**Purpose:** Local drafts, language/translation preferences and invitation state use device storage.

**Proposed period:** Keep source seven-day draft age as proposed maximum, enforce on launch/account lifecycle as well as read. Persist no sensitive text prefix by default. Account consent values last until withdrawn/deleted; device-wide preferences remain until user reset with clear labeling.

**Trigger:** Draft saved_at, account change/closure, consent withdrawal or device reset.

**Exceptions and shared records:** Do not attribute global legacy drafts to a new account; do not delete another account data during account-local cleanup. Invite codes are never exportable.

**Required disposal checks:** Seven-day unread expiry, exact account prefix, corrupted envelope, synthetic sensitive marker absent from storage, backup behavior and storage failure.

Approval: **not approved**. Disposal verification: **not established**. Owner: SOLAPATH app owner; engineering implements; service administrator supplies provider evidence.

## `store:export_cache_and_shares`

**Purpose:** Temporary app export files and copies saved or shared by the user have different lifecycles.

**Proposed period:** Retain current app-cache behavior: remove after share promise settles on success/cancel/failure and retry abandoned files on launch/foreground/before delivery. No guaranteed wall-clock expiry while app is suspended. Saved/shared copies are user/recipient controlled.

**Trigger:** Share settlement, failed/aborted write, lifecycle resume/relaunch or new delivery.

**Exceptions and shared records:** Protect active writes/shares and unrelated files; cleanup failure blocks further delivery until retried. No secure-erasure or backup-recall promise.

**Required disposal checks:** Preserve Build308 bounded sequence and prior failure tests; test changes only. Disclose saved-copy/backup limits and verify retry behavior for any new implementation.

Approval: **not approved**. Disposal verification: **not established**. Owner: SOLAPATH app owner; engineering implements; service administrator supplies provider evidence.

## `store:provider_logs_backups_support`

**Purpose:** External processor logs, encrypted backups and support attachments are not visible in the application catalog.

**Proposed period:** Propose 30-day application diagnostic logs and 90 days after closure for support attachments; choose the shortest verified provider backup/artifact window compatible with recovery needs. Exact provider periods remain unresolved until actual configuration evidence is recorded.

**Trigger:** Log/event creation, support closure, artifact creation or backup rotation.

**Exceptions and shared records:** Provider contract/state may impose a different bound; document it explicitly. Restricted incident/hold records require owner, purpose and review date. No paid upgrade approved by this review.

**Required disposal checks:** Provider setting evidence for each environment, synthetic request locator/disposal, object backups separately from DB, CI expiry and restore with deletion-ledger replay.

Approval: **not approved**. Disposal verification: **not established**. Owner: SOLAPATH app owner; engineering implements; service administrator supplies provider evidence.

The [machine-readable proposal register](staging-export/retention-proposals-v5.json) maps exactly to the 15 open entries in the existing retention decision register. The three control/test/probe exclusions remain separate. The verifier rejects invented approvals, enabled purge flags and missing schedules.
