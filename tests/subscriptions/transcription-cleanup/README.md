# Temporary transcription cleanup pagination candidate

December 13, 2026. Isolated source candidate on codex/a17-transcription-cleanup, based on the separately tested draft privacy branch. Not merged into the v9 staging export, deployed, signed or phone-qualified.

The existing cleanup requested only the default first page of Storage objects. It now reads sorted pages of up to 100 at offset zero after every deletion, preventing skipped rows as the list shrinks. It confirms an empty list before success, deletes only part-N.m4a names under validated account/job UUIDs, rejects malformed/duplicate/unsafe listings, detects unsuccessful progress, and caps one invocation at 10,000 files. Failure remains visible to existing caller logging; a later invocation can retry remaining files. No new retention timer or automatic hosted cleanup was enabled.

Seven tests execute the actual TypeScript helper: 1,005 objects; empty/exact-page boundaries; invalid scopes; malformed/unsafe names; partial removal and listing failures; no-progress detection; resource bound. Typecheck and focused lint are tracked separately in the execution record.

Caller ownership and server RLS remain existing controls; UUID validation is not authorization. This helper does not establish active-job leases, concurrent-writer exclusion, account-switch identity binding, crash recovery, provider disposal, native orphan cleanup or backups. The existing caller catches cleanup failures and may leave objects for later cleanup. No real objects were listed or deleted. Further hosted synthetic verification and a complete job lifecycle review are required before claiming the temporary-store scope closed.
