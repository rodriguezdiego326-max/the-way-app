# Offline Bible recovery — accepted on Build 281

Updated December 9, 2026, Central time.

**The owner confirms Build 281 installed and 5A, 5B, and 5C PASS. The offline-startup regression is closed on this replacement.** The signed build, upload, TestFlight availability, and exact-source GitHub workflows were independently verified before the owner-reported device result. See [BUILD-281-VALIDATION.md](BUILD-281-VALIDATION.md). Build 280 retains its historical **1–4 PASS / 5 FAIL** result in [BUILD-280-VALIDATION.md](BUILD-280-VALIDATION.md); its installed source mapping remains unverified.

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

Authenticated App Store Connect TestFlight initially listed **version 0.3.1, Build 281, Processing**. The row's delivery UUID matched the upload, with creation time **December 9, 2026, 7:55 PM Central**, to the minute. A subsequent refreshed [TestFlight build list](https://appstoreconnect.apple.com/teams/cba10613-7885-4304-b502-18e77d55781b/apps/6803636196/testflight/ios) shows **Build 281 Internal, Testing**, assigned to **SOLAPATH Internal**, with two invites. Apple processing and internal testing availability were independently confirmed. The owner subsequently confirmed installation and all three focused retest passes; the invite count itself is not installation evidence.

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

These local results cover source, web output, and unsigned iOS asset synchronization. The completed Codemagic run above separately verifies the signed artifact and upload. Installation and focused physical-device behavior are established by the owner's subsequent report below.

GitHub app validation and the locked Codemagic workflow include the 11 offline-reader checks and existing auth-entry recovery contract. Both recorded runs completed those steps successfully.

## Completed verification: Build 281 and focused check 5 retest

On December 9, 2026, Central time, the owner reported **“Test 5 pass”** and explicitly confirmed **“281 installed — 5A pass, 5B pass, 5C pass.”**

| Issued retest | Result |
|---|---|
| 5A: Airplane Mode, Wi-Fi off, full close/relaunch, offline Bible accessible directly or through Read Bible offline without a blocking profile lookup | PASS — owner-reported; entry route not separately specified |
| 5B: Read WEB and RV1909, change books/chapters/text size, close/reopen while offline | PASS — owner-reported |
| 5C: Reconnect, Return to SOLAPATH, existing account and notes/bookmarks available, Family/My Church/Ask/Prayer open, checkout protected | PASS — owner-reported |

**Accept the focused recovery milestone on installed Build 281.** No further build or repeat is required solely to record the result. Preserve Build 280's original failure as historical evidence. Tests 1–4 were not freshly reported on Build 281, and the conditional older-mark/review-notice branches from check 3 remain unconfirmed. No genuine purchase, restore transaction, or signed Apple notification is established. Other [release gates](RELEASE-GATES.md) remain open.
