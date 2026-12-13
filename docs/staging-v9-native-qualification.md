# v9 retained email records native qualification

December 13, 2026. Native Run 16 (49116810180), source d668eeeee8a76ac8faa9d02b368098fec3635929, passed all 14 actual native filesystem/lifecycle cases at 7:50:40 a.m. Central (2026-12-13T13:50:40.842Z). The unsigned app ran on a fresh disposable iPhone SE (3rd generation) simulator with iOS 26.2. Capacitor Filesystem was real; Share callbacks were simulated.

The fixture contains version 9, 72 categories, 528 allowed fields, three preferences, one enrollment and one unsubscribe-test record, plus 1,005 records in each large former-household/community/billing/push category. Nine collector modules are pinned to Run 120-qualified source 86669f1ebafa500bf10f5140a540c95be55090ec. Cleanup/entry source remains 52037ad4b5586e74b3685237d557dadb653f14df.

Artifact 16677886202 SHA-256: 06eddd9674f46f1e3c353f8a9e1f4f0eb3a47c0b3775468168b156c4e2428b7b. Downloaded archive, exact source/counts, all 14 case results and harness manifest byte digest were independently verified. Original verification and simulator-selection bytes are retained in tests/subscriptions/evidence/email-native-v9.

Passed: actual startup, foreground and relaunch cleanup; completion, cancel, Share failure, partial write, stat failure, abort and active-write protection; visible cleanup failure with retry; interrupted-write recovery; preservation of unrelated, nested and user-saved copies. The deliberate cleanup failure retains a file until the successful retry. The longer runtime did not require a retry or weakened assertion.

The local/native gate passed 343 guarded tests, five packaging tests and typecheck. Release Run 17 (49116810191) passed all 1,012 broad tests, audit, typecheck, lint, language/scripture checks and web build. Separate draft/transcription cleanup candidate d48ffb14c97877900f7ea294ccca0d00af8f1282 passed all 1,025 release tests in Run 18 (49117044708), but is not part of the v9 collector candidate.

No hosted sessions, Apple upload, signed v9 package or physical-device qualification occurred in this native run. Codemagic signing remains blocked by its branch-loader error after one reload/retry. Build 312 remains the latest installed phone-qualified app. Production and retention policy are unchanged. Next delivery step is signing and inspecting the qualified v9 package, then existing owner-only TestFlight and focused phone verification when signing is available.
