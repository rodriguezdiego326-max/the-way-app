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
