# Offline Bible recovery — Build 281 available in TestFlight

Updated December 9, 2026, Central time.

**Build 281 is signed, uploaded, and available for internal testing from the published repair source. Both exact-source GitHub workflows passed. Apple shows Testing in the SOLAPATH Internal group; installation and physical-device retest remain pending.** Build 280 retains its reported **1–4 PASS / 5 FAIL** result in [BUILD-280-VALIDATION.md](BUILD-280-VALIDATION.md); its installed source mapping remains unverified.

## Cause

Two account-network dependencies prevented bundled Scripture from functioning as an independent offline reader:

1. The application shell required a successful profile lookup before mounting its normal screens. During Build 280's Airplane Mode cold start, that lookup failed and the profile error screen prevented access to the Bible.
2. The normal Bible screen also coordinates account-backed reading history, highlights, notes, keyword marks, and bookmarks. Its initial chapter selection waits for reading history, and its loading state includes annotation requests. Bundling the Scripture assets alone therefore did not remove the account-network dependency from the reading flow.

The first failure is corroborated by the owner's screenshot. The second dependency is established by source inspection; it was not separately reached in the failed device run.

## Repair behavior

[OfflineReadingBoundary.tsx](../../src/components/OfflineReadingBoundary.tsx) provides a public Scripture route outside the account shell. An offline connectivity hint opens it immediately. If that hint is inaccurate, explicit **Read Bible offline** entry remains available from startup loading, welcome/sign-in, profile failure, and language-save failure.

[OfflineBibleScreen.tsx](../../src/screens/OfflineBibleScreen.tsx) uses the bundled WEB/RV1909 providers through [offlineBible.ts](../../src/lib/offlineBible.ts). It supports book/chapter selection, previous/next navigation, translation switching, text size, and device-only reading preferences. It does not fetch or cache an authenticated profile, notes, markings, or other private account data. The offline route does not mount the account shell's activity, onboarding, or push hooks.

**Return to SOLAPATH** explicitly mounts a fresh account shell and repeats its session/profile/language/onboarding checks. Connectivity changes do not automatically replace the current reader or an active form. A failed stored-session recovery can release the loading screen without granting account access. Both native checkout compile flags remain false; no payment or account-authorization gate is relaxed.

## Published source and signed internal build

Published repair commit: **9f02905aa6150486e2f3b1a9fa34a1abca7763d6** on codex/ios-subscription-release-integration.

| Exact-source verification | Result |
|---|---|
| [GitHub app and isolated-security workflow 48451338138](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/48451338138) | SUCCESS; app-validation and isolated-security jobs both passed |
| [GitHub subscription entitlement policy workflow 48451338198](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/48451338198) | SUCCESS |

The [Codemagic replacement run](https://codemagic.io/app/6a873baf8b77c8db0eea5054/build/6b1a05b93bf0ed57602021e7) finished successfully in **3m 58s** using **SOLAPATH — Locked Subscription Release Candidate (Internal Only)** from that exact commit. Its allocation log confirmed highest visible build **280** and allocated build **281**. The signed-identity log verifies **iOS 0.3.1 (281)**, all **134 Scripture assets**, internal-only export, disabled checkout markers, and the push-entitlement check.

The Codemagic Scripture/reader stage completed with **11 tests passed, 0 failed**, auth-entry recovery PASS, and 134 reviewed source assets verified. Web build, emitted-asset verification, Capacitor sync, and native signing completed successfully.

Publishing reported **UPLOAD SUCCEEDED** and no archive-upload errors. The upload was **18,350,683 bytes**, with delivery UUID **8ded4078-9fa0-40d9-b7af-2b934c77b5f9**. The completion log time is **December 9, 2026, 19:55:59 Central** (December 10, 01:55:59 UTC).

Authenticated App Store Connect TestFlight initially listed **version 0.3.1, Build 281, Processing**. The row's delivery UUID matched the upload, with creation time **December 9, 2026, 7:55 PM Central**, to the minute. A subsequent refreshed [TestFlight build list](https://appstoreconnect.apple.com/teams/cba10613-7885-4304-b502-18e77d55781b/apps/6803636196/testflight/ios) shows **Build 281 Internal, Testing**, assigned to **SOLAPATH Internal**, with two invites. Apple processing and internal testing availability are confirmed. Installation and device results remain pending; the invite count does not establish either.

## Completed local verification

| Check | Result |
|---|---|
| TypeScript | PASS |
| Auth-entry recovery contract | PASS |
| Language contract | PASS |
| Lint | 0 errors; 8 pre-existing warnings |
| Targeted UI, Scripture, membership, and release-lock checks | 45/45 PASS, including 11 offline-reader checks |
| Production web build | PASS; existing chunk-size warnings remain |
| Emitted dist/bible inventory, translation identities, and pinned hashes | All 134 assets PASS |
| Capacitor iOS synchronization | PASS |
| Copied ios/App/App/public/bible inventory, translation identities, and pinned hashes | All 134 assets PASS |

These local results cover source, web output, and unsigned iOS asset synchronization. The completed Codemagic run above separately verifies the signed artifact and upload. Installation and physical-device results remain pending.

GitHub app validation and the locked Codemagic workflow include the 11 offline-reader checks and existing auth-entry recovery contract. Both recorded runs completed those steps successfully.

## Remaining verification: Build 281 and focused check 5 retest

Install **0.3.1 (281)** from TestFlight and record the actual installation. Signing, upload, Apple processing, internal testing availability, and source checks are complete; they do not replace the physical-device retest.

On the installed Build 281, repeat the failed and unestablished portions of **check 5**:

1. Enable Airplane Mode, ensure networking is unavailable, fully close the app, and relaunch. Reach the public offline Bible without requiring profile verification; if the platform reports connectivity incorrectly, use **Read Bible offline** from the entry screen.
2. Read WEB and RV1909, switch books and chapters, use previous/next, change text size, and confirm the corrected passages and headings display. Close and relaunch again while offline and confirm reading remains accessible.
3. Restore networking. Confirm the reader stays open until **Return to SOLAPATH** is selected. Return explicitly and verify the existing account loads through its normal checks. Complete check 5's previously unestablished online observations: existing notes/bookmarks and access to Family, My Church, Ask, and Prayer. Confirm purchase and restore remain disabled.

Record actual results and the installed identity. Preserve Build 280's earlier failure as historical evidence; only a reported retest can establish Build 281's device result. The conditional older-mark/review-notice branches from check 3 remain unconfirmed and are not promoted to passes by this focused retest. The other [release gates](RELEASE-GATES.md), including unresolved Apple lifecycle evidence, remain open.
