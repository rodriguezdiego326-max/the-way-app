# V6 staging app and native export qualification

**COMPLETE — staging integration and native simulator qualification.** Exact candidate `255215cf770d0d21333559c685870fa0330ba5c8` is pinned on `codex/a17-community-export-v6`. The staging screen now exports **68 categories / 517 allowed fields** with English and Spanish scope text. Build 308 remains the installed v5 app; v6 signing, owner-only delivery and phone qualification are still pending.

[Release Run 9](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/49077301158) passed **795/795 tests**, dependency audit with zero vulnerabilities, type checking, language checks, all 134 reviewed Scripture assets and the web build. Lint has zero errors and seven existing warnings; the existing bundle-size warning remains.

[Native Run 12, attempt 2](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/49077301135/attempts/2) passed **261/261 focused Node tests, 5/5 Python packaging checks and 14/14 native filesystem/lifecycle cases**, completing at **12:47:08 AM Central on December 13, 2026**. Test suites overlap and are not added together.

## Source and artifact verification

All six export/sanitizer modules match hosted-qualified Run 114 source `4757fea46d148690483f87f1140170baf5b14774`. The file-delivery and app-lifecycle modules match the signed cleanup baseline `52037ad4b5586e74b3685237d557dadb653f14df`; both dependency files remain unchanged. The final signing workflow explicitly fetches the v6 qualification and cleanup commits, so its source checks work with a shallow checkout.

The downloaded **25,550-byte** artifact matches GitHub SHA-256 `853a2e5332a23d52adbe0f5222229943042ecaa770a0c7f14e2fa656ccd2f8c1`. Its receipt SHA-256 is `c945af71bb7ffa54f8d487edae46f73b752d6e202ea1fa15ddf67f7013ddcb25`. Independent comparison matched **31 harness inputs, both harness assets, the entire synthetic v6 payload, 24 application inputs and all seven application assets**. The reconstructed application manifest matches the native receipt. A physical local dependency directory was used to match CI's directory layout and bundle comments; no application source was changed for reconstruction.

The native harness uses the **real Capacitor iOS filesystem plugin and actual staging app lifecycle**, with **simulated share callbacks**. The synthetic payload includes 1,005 circles, billing records, push registrations and deliveries. Checks cover successful sharing, cancellation, share errors, partial writes, stat errors, aborted sharing, active cleanup, cleanup failure/recovery, startup/resume/relaunch cleanup and preservation of unrelated files and saved copies. The compiled executable was not downloaded; its execution is supported by CI logs and the receipt. This is not physical-phone evidence or hardware attestation.

The source-bound [qualification record](evidence/A17-COMMUNITY-V6-NATIVE-QUALIFICATION-2026-12-13.json), [native receipt](evidence/A17-COMMUNITY-V6-NATIVE-RECEIPT-2026-12-13.json), [independent comparison](evidence/A17-COMMUNITY-V6-NATIVE-REVIEW-2026-12-13.json) and [source bindings](evidence/A17-COMMUNITY-V6-NATIVE-SOURCE-2026-12-13.json) retain the result.

## Retained first-attempt failure

Attempt 1 compiled successfully and passed all focused tests, then `xcrun simctl launch com.apple.Preferences` timed out after 121,190 ms. It failed the system-app preflight before installing SOLAPATH or executing any of the 14 native cases. The [failed-attempt review](evidence/A17-COMMUNITY-V6-NATIVE-ATTEMPT1-2026-12-13.json) retains the original artifact and receipt hashes. Its source, payload and application-manifest comparison also matched. The precise cause of that simulator stall remains unestablished. One unchanged-source retry on a fresh disposable simulator passed; the failed attempt is not counted as a pass.

## Signed-build handoff

Use the existing manual `solapath-ios-staging-export` workflow on `codex/a17-community-export-v6` with reviewed commit **`255215cf770d0d21333559c685870fa0330ba5c8`**, the existing V2 public-client configuration and the three synthetic actor IDs. The workflow allocates an unused build number, targets only `com.rfgforge.solapath.staging` at version 0.3.1, and emits a verified IPA and receipt without publishing. Verify the exact signed package and its source/web-resource bindings before owner-only TestFlight delivery.

No new signed build, Apple upload, hosted sign-in, database change or retention job occurred in this milestone. Build 308 remains installed and qualified for v5. Next is the signed v6 staging package, package review and owner-only delivery, followed by bounded phone checks. Full A-17 remains open for the other 69 subject-response candidates, former-household invitation history, four contributor resolutions, six store/provider scopes and 15 retention decisions. The other release areas remain open as recorded in the release checkpoint.
