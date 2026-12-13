# Temporary transcription cleanup pagination candidate

December 13, 2026. Isolated source candidate on codex/a17-transcription-cleanup, based on the separately tested draft privacy branch. Not merged into the v9 staging export, deployed, signed or phone-qualified.

The existing cleanup requested only the default first page of Storage objects. It now reads sorted pages of up to 100 at offset zero after every deletion, preventing skipped rows as the list shrinks. It confirms an empty list before success, deletes only part-N.m4a names under validated account/job UUIDs, rejects malformed/duplicate/unsafe listings, detects unsuccessful progress, and caps one invocation at 10,000 files. Failure remains visible to existing caller logging; a later invocation can retry remaining files. No new retention timer or automatic hosted cleanup was enabled.

Seven tests execute the actual TypeScript helper: 1,005 objects; empty/exact-page boundaries; invalid scopes; malformed/unsafe names; partial removal and listing failures; no-progress detection; resource bound. Typecheck and focused lint are tracked separately in the execution record.

Caller ownership and server RLS remain existing controls; UUID validation is not authorization. This helper does not establish active-job leases, concurrent-writer exclusion, account-switch identity binding, crash recovery, provider disposal, native orphan cleanup or backups. The existing caller catches cleanup failures and may leave objects for later cleanup. No real objects were listed or deleted. Further hosted synthetic verification and a complete job lifecycle review are required before claiming the temporary-store scope closed.

## Replacement-job protection

Cleanup now matches both recording_id and current_job_id before deleting a transcript job row. A late cancel/finalization from an older job therefore cannot delete the replacement row for the same recording. Two tests execute the actual cancel path with a stateful query adapter and verify both stale-job preservation and current-job removal. All nine focused cleanup tests, typecheck and focused lint passed locally. The new cases are included in the release suite. This does not establish a cross-device active-upload lease or close the account-switch/retry/hosted-storage/native gates.

Release Run 20 (49160714184), source a69851de49576d810ecad60e5711170a19ebedc9, passed all workflow steps including the explicitly registered race regressions, dependency audit, typecheck, lint, language/scripture checks and web build. This is a qualified source candidate, not a signed/device release.

## Account-bound job candidate

Each job binds to its first signed-in account. A retry under another account is rejected before remote work. Ownership is checked before server-state writes, native upload attempts, transcription requests, final local saving and failure cleanup. Server deletion filters include user_id as well as job/recording identity. Cancellation after account switch/sign-out stops native uploads and cleans that job's local parts, but skips remote deletion under the new session. If an owner check fails during server cleanup, local-part cleanup still runs in finally.

Four new actual-module tests cover cross-account retry, cancellation after switch/sign-out, a switch during native preparation, and successful same-account completion. Thirteen focused tests, typecheck and focused lint pass locally. The checks are client-side safeguards in addition to existing server RLS; they do not make an already in-flight network/native operation atomic with account changes, provide a cross-device job lease, or qualify signed/device behavior. Deferred cloud cleanup under the original account still needs a durable retry design.

Release Run 21 (49161685364), source b5f2cd0aca457b8f1747321f46a75e44f441e26d, passed all 1,031 tests plus dependency audit, typecheck, lint, language/scripture checks and web build. The four account-binding regressions are explicitly included. No hosted deployment or signed/device qualification occurred.

## Durable retry candidate for completed jobs

Completed transcription jobs now persist cleanup intent before attempting Storage deletion. The per-account local queue contains only job UUIDs; it contains no audio, transcript text, credentials, email addresses or timestamps. Startup/sign-in, online and document-visible events retry up to ten jobs. The queue caps at 100 without evicting older work, deduplicates entries, shares overlapping same-account drains, preserves entries added during asynchronous work, and removes intent only after owner-scoped cleanup confirms empty. Ownership is checked before every Storage list/remove and again before acknowledging queue completion. Corrupt state fails closed and is not silently erased.

Native review found cancelTranscriptionUploads resolves after URLSession task.cancel(), not upload callback settlement. Automatic durable retry therefore applies ONLY to completed jobs, not cancelled jobs or resumable failed transcriptions. Cancellation no longer performs remote cleanup after a failed native cancellation request, but its existing successful-request path still needs settlement/server-lease qualification. These are separate open gates.

New local metadata key: solapath.transcriptionCleanup.v1.<owner UUID>, JSON array of job UUIDs. No automatic TTL was invented; entries persist until successful cleanup. Export/account-closure handling, queue repair UX, storage-quota failures, native restart verification and multi-WebView coordination require review before shipping. JavaScript in-flight drain sharing is not a cross-device lease. A crash before intent is persisted is not covered. The existing server RLS remains the authorization boundary; client session checks cannot make network requests atomic with account changes. No hosted Storage object was accessed or deleted during these local tests.

Twenty-two focused tests, typecheck and focused lint passed. New coverage includes restart/retry, account changes, partial failures, overlapping drains, bounded/corrupt queues and an account switch between list and remove. Full release verification is tracked separately.

Release Run 22 (49162683221), source 09314277d984c6b0b41ec211fac4fe82cae4b9a7, passed all 1,040 tests with zero failures, zero dependency vulnerabilities, typecheck, lint, language/scripture checks and web build. The nine new regressions are registered in the release suite. No deployment, signed build or device verification occurred.

## Cleanup queue privacy integration candidate

PrivacyCenter wraps its selected hosted collector with an additive local_device_data extension, schema_version 1, scope this_device_only, pending_completed_transcription_cleanup records containing job_id only. The hosted manifest and its counts/version remain unchanged. The extension does not claim other-device coverage or a single-time snapshot. It checks the account before/after collection, rejects abort/account changes, corrupted queues and extension collisions, and enforces the final 25 MiB limit. It is integrated into this candidate's default and staging PrivacyCenter; the separate qualified v9 branch remains untouched pending merge/qualification.

After confirmed server account deletion, finishDeletedSession removes the exact original-account queue even if signed out or switched to another account. Corrupt state can be discarded at this confirmed-deletion boundary. Storage failure returns retry rather than reporting successful local exit. A process-local closed-account guard prevents late finalizers from recreating the queue and stops remaining drain work; it cannot revoke an already in-flight request or coordinate another WebView/device. Ordinary sign-out retains the queue. This local metadata removal is not proof of hosted object deletion; provider disposal remains open.

Regression coverage executes the real export wrapper, queue and deletion-session code: owner/peer isolation, preserved hosted schema, cancel/account-switch/corruption/collision rejection, late enqueue/drain after closure, switched-account cleanup and storage failure/retry without resubmitting deletion.

Release Run 24 (49163799152), source 033e93b3bbabf35e2cf1a442efe7d2c954d9c81e, passed all 1,045 tests with zero failures, zero dependency vulnerabilities, typecheck, lint, language/scripture checks and web build. The preceding Run 23 had four non-UUID fixture failures; the correction retains the same deletion assertions and uses realistic synthetic UUID accounts. No deployed or device-qualified behavior is claimed.

## Native cancellation settlement candidate

Source ef1687d1faf7a55389b5b832d553011983bcc64e makes cancellation wait for every tracked URLSession completion callback. Registration/start is serialized with cancellation; cancelled job IDs reject later starts for the registry lifetime. Concurrent cancel callers each settle once, duplicate callbacks are ignored, and teardown blocks new starts. A 15-second timeout rejects without discarding task tracking. A subsequent cancel can wait for remaining callbacks. Task callbacks run outside the registry lock.

The JavaScript bridge requires settled === true before local or remote cleanup. Native errors, legacy responses and malformed/unsettled replies preserve temporary parts and skip server deletion. A failed cancellation therefore no longer removes local files that an upload may still be using. Cancelled/resumable jobs remain outside the durable cleanup queue. Process-local cancellation markers are in-memory metadata, discarded with the registry; no new persistent native metadata is introduced. This does not establish server-write settlement, durable cancelled-job recovery or other-device leases.

All 28 focused JavaScript tests and typecheck passed locally. Native Run 1 (49164865774) passed five scenario groups, including 200 concurrent registration/cancellation races, and an unsigned iOS simulator build of the recorder plugin. This is plugin compilation, not a signed app, full-app native build or physical-device run. Full release result is recorded in native-checkpoint.json. No real hosted objects were accessed or deleted.

Native Run 1 (49164865774) passed all five scenario groups, including 200 concurrent registration/cancellation races, and the unsigned recorder-plugin simulator compile. Release Run 25 (49164865668) passed all 1,046 tests with zero failures, zero dependency vulnerabilities, typecheck, lint, language/scripture checks and web build.

## Hosted temporary-audio cleanup verification — December 13, 2026

Bounded Storage Run 1 (49167262676), source 12561a79504136b44281188ed8c5348e1cbf032d, passed seven genuine staging API checks using existing synthetic A/B accounts and three 32-byte synthetic objects. Verified own upload/list, hidden peer listing, peer download denial, peer upsert denial, peer deletion preserving the object, actual TypeScript cleanup helper deleting A while preserving B, and repeated cleanup with empty lists and denied post-delete downloads. Three offline harness tests also passed, including pre-existing-object refusal and cleanup after a failed isolation check.

Staging initially had transcript tables but no temporary-audio bucket and no Storage object policies. Auth dashboard read-only preflight confirmed no hooks and all seven security-email toggles off; synthetic accounts had zero sessions/MFA. Staging-only migration 20261213213741 created the private sermon-transcription-temp bucket (1 KB file cap, audio/mp4, versioning DISABLED, no lifecycle configuration), with four policies restricted to the two exact synthetic IDs and three exact paths, expiring at 22:30 UTC. This is a test fixture, not production Storage policy parity. No scheduled cleanup or production setting was changed.

After the real API test, independent database verification showed zero bucket objects, zero synthetic A/B sessions and zero refresh-token rows. Migration 20261213213941 removed all four temporary policies; zero Storage object policies remain. The empty private bucket remains, inaccessible to ordinary app clients. No object metadata was deleted through SQL. The one-shot live CI job is disabled in the evidence commit to prevent future implicit re-execution. The critical-severity security check completed with no critical findings; this is not a claim that all advisory severities are clear.

Release Run 26 (49167262600) passed all 1,046 tests, zero dependency vulnerabilities, typecheck, lint, language/scripture checks and web build. This closes bounded API cleanup/account-isolation evidence only. It does not test a live native cancellation against the server, server-side late-write exclusion, cross-device leases, provider/backups disposal, signed delivery or physical-device behavior. Next: server job-state/late-write protection and a bounded native-to-hosted cancellation test; combined v9 integration and release gates remain open.


## Job-state and late-write candidate

The client closes a settled cancellation before sweeping Storage, marks failure before cleanup and scopes subsequent state updates to the registered job. A close error skips the sweep. An initial registration still uses the existing recording upsert. Lost registration responses, competing first registrations, and other clients explicitly reopening jobs remain outside this guarantee. Failed closures may leave objects requiring recovery.

The adjacent job-guard.sql is a **review candidate outside the migration directory**. It adds restrictive authenticated Storage insert/update checks and a transcript part trigger for delayed worker results. A shared row lock ties each database check to the current processing row until transaction end. Existing owner policies are required. Cleanup remains possible after the job closes. No new retention table, timer or grant on application tables is introduced.

Run node --test tests/subscriptions/transcription-cleanup/*.test.mjs from the repository root. The isolated test loads the original transcript migration on synthetic auth and Storage tables in PGlite. It covers sequential transitions, replacement, retry, owner isolation, path and part bounds, a role bypassing RLS, and cleanup. It does not simulate concurrent PostgreSQL connections, Storage service internals or object bytes.

Before rollout, verify two-session lock ordering, Storage API insert/upsert behavior including any privileged paths, and a native cancellation during a real synthetic transfer on isolated staging. Recheck both immediate and delayed object listings and the peer control. This does not provide a cross-device lease or durable revocation of reused job IDs.
