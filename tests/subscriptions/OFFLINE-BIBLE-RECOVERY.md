# Offline Bible recovery — prepared repair

Updated December 9, 2026, Central time.

**The repair is prepared and locally validated. A signed build and physical-device retest are still pending.** Build 280 retains its reported **1–4 PASS / 5 FAIL** result in [BUILD-280-VALIDATION.md](BUILD-280-VALIDATION.md). No replacement build number or installed source mapping is inferred.

## Cause

Two account-network dependencies prevented bundled Scripture from functioning as an independent offline reader:

1. The application shell required a successful profile lookup before mounting its normal screens. During Build 280's Airplane Mode cold start, that lookup failed and the profile error screen prevented access to the Bible.
2. The normal Bible screen also coordinates account-backed reading history, highlights, notes, keyword marks, and bookmarks. Its initial chapter selection waits for reading history, and its loading state includes annotation requests. Bundling the Scripture assets alone therefore did not remove the account-network dependency from the reading flow.

The first failure is corroborated by the owner's screenshot. The second dependency is established by source inspection; it was not separately reached in the failed device run.

## Prepared behavior

[OfflineReadingBoundary.tsx](../../src/components/OfflineReadingBoundary.tsx) provides a public Scripture route outside the account shell. An offline connectivity hint opens it immediately. If that hint is inaccurate, explicit **Read Bible offline** entry remains available from startup loading, welcome/sign-in, profile failure, and language-save failure.

[OfflineBibleScreen.tsx](../../src/screens/OfflineBibleScreen.tsx) uses the bundled WEB/RV1909 providers through [offlineBible.ts](../../src/lib/offlineBible.ts). It supports book/chapter selection, previous/next navigation, translation switching, text size, and device-only reading preferences. It does not fetch or cache an authenticated profile, notes, markings, or other private account data. The offline route does not mount the account shell's activity, onboarding, or push hooks.

**Return to SOLAPATH** explicitly mounts a fresh account shell and repeats its session/profile/language/onboarding checks. Connectivity changes do not automatically replace the current reader or an active form. A failed stored-session recovery can release the loading screen without granting account access. Both native checkout compile flags remain false; no payment or account-authorization gate is relaxed.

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

These results validate the prepared source, web output, and unsigned local iOS asset synchronization. They do not establish a signed IPA, a successful installation of the repair, or a physical-device pass. Signed-IPA verification remains part of the locked build workflow.

GitHub app validation and the locked Codemagic workflow now include the 11 offline-reader checks and existing auth-entry recovery contract. Record their successful execution against the final source commit separately from the completed local results above.

## Remaining verification: signed build and focused check 5 retest

Create the repair's locked internal candidate using the existing release workflow after its source checks pass. Record the actual source commit, allocated build number, matching Codemagic run, signed identity, disabled checkout markers, and packaged Scripture checks. Do not assign a future build number in advance.

On that installed candidate, repeat the failed and unestablished portions of **check 5**:

1. Enable Airplane Mode, ensure networking is unavailable, fully close the app, and relaunch. Reach the public offline Bible without requiring profile verification; if the platform reports connectivity incorrectly, use **Read Bible offline** from the entry screen.
2. Read WEB and RV1909, switch books and chapters, use previous/next, change text size, and confirm the corrected passages and headings display. Close and relaunch again while offline and confirm reading remains accessible.
3. Restore networking. Confirm the reader stays open until **Return to SOLAPATH** is selected. Return explicitly and verify the existing account loads through its normal checks. Complete check 5's previously unestablished online observations: existing notes/bookmarks and access to Family, My Church, Ask, and Prayer. Confirm purchase and restore remain disabled.

Record actual results and the installed identity. Preserve Build 280's earlier failure as historical evidence; only a reported retest can establish the repair's device result. The other [release gates](RELEASE-GATES.md), including unresolved Apple lifecycle evidence, remain open.
