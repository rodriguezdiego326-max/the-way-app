# A-17 non-relational stores and processors — v5 review

Engineering review complete for all six scopes. Outstanding implementation and provider-configuration evidence remain explicit. Build 308 export-cache evidence is retained within its original bounds. No media, Auth, transcript object, provider log or backup was deleted during this review.

## Provider Auth

**Ownership:** Verified provider account ID; authenticated self lookup. Session and recovery information requires reauthentication.

**Observed source / retained evidence:** SecureStorage adapter holds the native Auth session. delete-account verifies the bearer user, deletes application data through RPC, then calls Auth-admin deleteUser. These two calls are not one transaction.

**Proposed response:** Own identity fields: verified email/phone where applicable, created/confirmed/last-sign-in times, sign-in providers and explicit consent metadata; session summaries only after security review. Not yet implemented.

**Exclusions:** Passwords/hashes, access/refresh/JWT tokens, MFA seeds, recovery codes and raw identity-provider payloads.

**Remaining lifecycle work:** Verify deletion retry after app-data success/Auth failure, revoked sessions, recovery factors, identity-provider retention and restore-time suppression.

**Acceptance checks:** Synthetic self/other/expired-session tests; no password/token fields in serialization or logs; interrupted deletion retry; provider evidence.

Sources: [supabase.ts](../../src/lib/supabase.ts), [secureStorage.ts](../../src/lib/secureStorage.ts), [index.ts](../../supabase/functions/delete-account/index.ts). Exact hashes: [store register](staging-export/nonrelational-review-v5.json).

## Device Recordings

**Ownership:** IndexedDB recordings store profileId. Legacy audio, transcript and insights stores join via recordingId. Native audio filename alone has no account identity.

**Observed source / retained evidence:** Per-record delete clears four IndexedDB stores. Native audio is in Documents/SermonRecordings; source sets isExcludedFromBackup=true but ignores attribute-write failures. No verified account-wide cross-store deletion is established by the export-cache test.

**Proposed response:** Separate opt-in media bundle containing only recordings whose profileId matches requester, joined transcript/insights, and explicit original audio selection. Missing metadata must be quarantined for owner identification; never silently attach legacy audio to the next account.

**Exclusions:** Other profiles, unowned legacy files, unsafe paths and raw native filenames as authorization.

**Remaining lifecycle work:** Keep saved recordings until user deletion; define account-close local deletion and retry. Backup-exclusion intent is not physical proof or a guarantee for previously copied/shared audio.

**Acceptance checks:** Physical A/B ownership test, legacy orphan, interrupted native/IndexedDB deletion, large audio delivery, app restart, backup-attribute error and saved-copy disclosure.

Sources: [sermonRecordingStore.ts](../../src/lib/sermonRecordingStore.ts), [sermonRecorderNative.ts](../../src/lib/sermonRecorderNative.ts), [SermonRecorderPlugin.swift](../../plugins/sermon-recorder/ios/Sources/SermonRecorderPlugin/SermonRecorderPlugin.swift). Exact hashes: [store register](staging-export/nonrelational-review-v5.json).

## Temporary Transcription

**Ownership:** Cloud object path is requester ID/job ID/part; job rows identify user_id/current_job_id. Native cache folders use a token and require an owned-job mapping.

**Observed source / retained evidence:** Client tries cloud and native removal on completion/failure/cancel. Cleanup Edge Function batches removals by 100 and deletes stale jobs. Source SQL uses processing inactivity >6h, terminal >1h, orphan object age >24h; hourly scheduler later switched to signed tickets. Existing source behavior is not observed deployment/expiry evidence.

**Proposed response:** Provide completed owned transcript through personal export or recording bundle. Do not dump temporary upload URLs/tokens. A verified in-flight job may be described by safe status/times.

**Exclusions:** Access tokens, signed upload paths, other jobs and active work.

**Remaining lifecycle work:** Source expiry predicates can race job heartbeats between selection and remove; pagination and native orphan cleanup need bounded proof. Client storage.list has no explicit pagination, so complete cloud cleanup is not established.

**Acceptance checks:** Active heartbeat during cleanup; >100-object list; boundary ages 1h/6h/24h; partial batch failure; signed-ticket replay; native crash orphan; account-switch cancellation.

Sources: [sermonTranscription.ts](../../src/lib/sermonTranscription.ts), [index.ts](../../supabase/functions/cleanup-sermon-transcription-temp/index.ts), [index.ts](../../supabase/functions/transcribe-sermon-part/index.ts), [20261108155423_build134_transcription_temp_audio_cleanup.sql](../../supabase/migrations/20261108155423_build134_transcription_temp_audio_cleanup.sql), [20261203232137_switch_sermon_cleanup_to_signed_tickets.sql](../../supabase/migrations/20261203232137_switch_sermon_cleanup_to_signed_tickets.sql), [SermonTranscriptionParts.swift](../../plugins/sermon-recorder/ios/Sources/SermonRecorderPlugin/SermonTranscriptionParts.swift). Exact hashes: [store register](staging-export/nonrelational-review-v5.json).

## Local Drafts Preferences

**Ownership:** theway_draft_<profileId>_<key> and consent keys are account-scoped; global drafts, UI language, translation and pending invite keys are device-scoped.

**Observed source / retained evidence:** Draft expiry is seven days and is enforced when loadDraft reads that entry. Sensitive=true still stores the first 50 characters, which can remain sensitive personal text. Global draft fallback and whole-draft cleanup helpers exist. This is a source finding, not a demonstrated cross-account disclosure.

**Proposed response:** Own account-scoped drafts, saved times and consent choices only. Label device-wide language/translation as device preferences if user elects to include them. No automatic assignment of global legacy drafts.

**Exclusions:** Invite codes, credentials/Auth keys, other profiles and licensed offline Bible bodies. User-created Bible annotations remain in the personal export.

**Remaining lifecycle work:** Replace sensitive prefix with non-content marker or explicit secure opt-in; expire dormant drafts during launch/account lifecycle; handle consent revocation and account-close cleanup; inspect legacy global values safely.

**Acceptance checks:** A/B key isolation, malicious/corrupt envelope, seven-day boundary without reading draft, storage failure, sign-out/restart and consent cleanup. Use synthetic sensitive marker to prove no prefix persists.

Sources: [productionEngine.ts](../../src/lib/productionEngine.ts), [i18n.tsx](../../src/lib/i18n.tsx), [inviteRouter.ts](../../src/lib/inviteRouter.ts), [offlineBible.ts](../../src/lib/offlineBible.ts), [sermonInsights.ts](../../src/lib/sermonInsights.ts), [sermonTranscription.ts](../../src/lib/sermonTranscription.ts). Exact hashes: [store register](staging-export/nonrelational-review-v5.json).

## Export Cache And Shares

**Ownership:** Only generated root Cache export files use the exact reviewed filename pattern; in-memory prepared export belongs to the active account.

**Observed source / retained evidence:** Build 308 bounded device sequence passed: A/B/C exact 62-category exports, owner-reported account-switch invalidation and cancellation/retry, two controlled resume/relaunch observations with 2->0 files and preserved controls. Final owner Finish/sign-out and server session check recorded separately.

**Proposed response:** Continue existing v5 file delivery. Provide clear copy-retention disclosure for Files, recipient apps and backups; user/recipient copies cannot be recalled.

**Exclusions:** Unrelated Cache/Documents contents, recordings, other apps and secure storage.

**Remaining lifecycle work:** Current-cache cleanup is qualified only within its recorded controlled bounds; no secure-erasure, backup-disposal or hardware-attestation claim. Failed cleanup must remain visible and retried.

**Acceptance checks:** Retain existing source-bound Build 308 evidence. Additional tests only for code changes/new failure paths; do not repeat a signed build just for this review.

Sources: [dataExportFile.ts](../../src/lib/dataExportFile.ts), [PrivacyCenterScreen.tsx](../../src/screens/PrivacyCenterScreen.tsx), [nativeInit.ts](../../src/lib/nativeInit.ts), [cacheCheck.ts](../../src/stagingExport/cacheCheck.ts), [cacheCheckNative.ts](../../src/stagingExport/cacheCheckNative.ts), [cacheCheckRuntime.ts](../../src/stagingExport/cacheCheckRuntime.ts). Exact hashes: [store register](staging-export/nonrelational-review-v5.json).

## Provider Logs Backups Support

**Ownership:** Provider-specific request/account references, restricted support tickets and restore inventory; application table ownership alone is insufficient.

**Observed source / retained evidence:** Source routes database/Auth/storage via Supabase, AI/transcription/insights to OpenAI, translation via LiveKit and receiver paths, email via Gmail, and build artifacts through Codemagic/GitHub/Apple. Production provider configuration and actual retention periods were not inspected in this staging/source review.

**Proposed response:** Verified subject-specific metadata or a documented restricted support response, with processor escalation when needed; no bulk logs/backups.

**Exclusions:** Secrets, signing/decryption material, other users, full raw request logs and public-repository publication of subject exports.

**Remaining lifecycle work:** Record each service owner, enabled environment, endpoint, fields sent, configured log/artifact period, data region, backup expiry, subprocessors and deletion/request route. Support attachments need access controls and expiry. CI is a separate development-data processor; do not infer all app content is sent there.

**Acceptance checks:** Read-only provider configuration evidence, one synthetic request locator, verified deletion/expiry response, restore with erasure ledger replay, separately checked object backups, support-ticket deletion and CI artifact expiry.

Sources: [index.ts](../../supabase/functions/the-way-intelligence/index.ts), [index.ts](../../supabase/functions/transcribe-sermon-part/index.ts), [index.ts](../../supabase/functions/generate-sermon-insights/index.ts), [index.ts](../../supabase/functions/church-live-feed-admin/index.ts), [index.ts](../../supabase/functions/welcome-email-worker/index.ts), [customEncoderGateway.ts](../../src/lib/customEncoderGateway.ts), [codemagic.yaml](../../codemagic.yaml). Exact hashes: [store register](staging-export/nonrelational-review-v5.json).

## Processor evidence requests

These are source-identified processor groups, not a verified list of every active production service. No account configuration, retention plan or deletion guarantee is inferred from documentation.

| Processor | Data/purpose | Evidence still required |
| --- | --- | --- |
| Supabase | Database, Auth, object storage, Edge Function logs, backup/restore | Database backups contain Storage metadata, not Storage object bytes. Inspect database recovery and object-backup disposal separately; public plan documentation does not establish this project setting. |
| OpenAI API | Intelligence, transcription, sermon insights, live translation where configured | Data controls distinguish abuse-monitoring logs from endpoint application state; defaults and approved exceptions differ. Do not promise zero retention from store:false or an app deletion alone. |
| LiveKit / configured encoder receiver | Church audio/translation transport | Enabled endpoint/hosting owner, recording/egress status, operational log period, ingress/room revoke/delete and backup behavior. |
| Gmail | Welcome and controlled communication email | Sent-message and support mailbox copies, SMTP/application log period, restricted search and deletion route; recipient copies remain outside recall. |
| Codemagic / GitHub / Apple | CI signing/delivery logs, sanitized qualification artifacts and TestFlight | CI artifact/log expiration and secret lifecycle evidence; Apple test feedback/crash data; public Git history retains the explicitly authorized ciphertext. No decryption key in Git; no claim of retroactive erasure. |

Provider documentation checked December 12, 2026: [Supabase backups](https://supabase.com/docs/guides/platform/backups) distinguishes database backup metadata from Storage object bytes; [OpenAI API data controls](https://developers.openai.com/api/docs/guides/your-data) distinguishes abuse-monitoring retention and endpoint application state. These are public service descriptions, not evidence of SOLAPATH account settings. No new paid plan, provider retention setting, key rotation or retention job is authorized by this document.
