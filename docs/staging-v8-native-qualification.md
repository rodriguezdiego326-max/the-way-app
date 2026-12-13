# v8 preferences native qualification

December 13, 2026. Native Run 15 (49113927038), source `b30cd354675ec3573c1e403a183d72d07685a76b`, completed at 07:21:37 Central. All 14 native filesystem/lifecycle cases passed on a fresh disposable iPhone SE simulator, iOS 26.2, after unsigned compilation with Xcode 16.4. The actual native Filesystem plugin was used; Share completion/cancel/error callbacks were simulated.

The fixture carries export version 8, 70 categories and 523 allowed fields, including three preferences and 1,005 rows in each large former-household/community/billing/push collection. Source collector identity remains the Run 118-qualified `6d9b09496b98ccc17c3353b0ba87368e0f13f7e7`. Cleanup and staging entry match signed baseline `52037ad4b5586e74b3685237d557dadb653f14df`.

Artifact 16676133727 SHA-256: `a740bbeebf64eb331e3615dcd5b7aa004d85d7f81d9e18132b006b5565842a78`; archive digest and every case/source/count were independently checked after download. The original verification and simulator selection receipts are retained under `tests/subscriptions/evidence/preferences-native-v8`. Harness manifest bytes match the receipt digest. The receipt's inherited `V7_ENTRY_WITH_UNCHANGED_CLEANUP` label refers to the unchanged entry/cleanup identity; exportVersion/source fields establish v8. Original receipt bytes are unchanged.

Covered: startup, foreground resume, relaunch, completion, cancel, Share error, partial write, stat error, abort, active sweep, visible cleanup failure and retry, interruption recovery and preservation of unrelated/nested/saved copies. The failure case deliberately retains one file until retry. No hosted sessions, Apple upload or physical-device verification occurred.

Run 14 compiled but failed on an obsolete v7/69 preflight assertion before native cache cases ran. The corrected validator is now exercised by local bundling tests and the successful Run 15. Release offline Run 15 (49113927014) also passed all steps.

Signing remains blocked by Codemagic's branch-loading dialog error after one reload/retry; no signing job was submitted. Build 312 remains installed. Next: signed v8 package inspection, existing owner-only delivery and focused physical-iPhone qualification. No public release or production changes.
