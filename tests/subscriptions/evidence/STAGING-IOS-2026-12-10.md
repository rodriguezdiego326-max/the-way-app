# SOLAPATH staging iPhone readiness

**December 10, 2026. All four English recovery tests passed on iPhone with Build 285, and the English test cleanup is complete.** The owner confirmed installation of 284 and reported an empty screen after signing in. Apple processed 285 and the same one-person group has access. The owner confirmed installation of 285 and supplied screenshots of English setup and the interrupted deletion. The Spanish device checks remain open. Build 281 remains the latest confirmed installation of the original app. The hosted score remains [7 of 37](HOSTED-DELETION-2026-12-10.md). Production and checkout were unchanged.

## Build 285 on the owner’s iPhone

**Startup retest passed.** The owner confirmed that 285 opened setup after the blank screen on 284. On December 10 at 22:26:52 UTC, staging recorded a successful iPhone session refresh followed by a successful read of the English test profile. The only session still had its original creation time from 21:22:21 UTC. No new password sign-in was recorded. The blank screen did not recur in this retest.

**Setup completion is intentionally unavailable in this recovery build.** The screenshot shows a misleading connection warning on step 3 after attempting to finish setup. At 22:27:48 UTC, the iPhone successfully read the same profile twice without a profile write reaching the gateway. The local test with the actual staging request restrictions and setup handler reproduced those two reads and the failed confirmation. At 22:28:06 UTC, setup was still incomplete, memory and AI consent were off, and the staging project had one profile, one session and zero deletion events. The checkbox in the screenshot did not change the stored setting. In this build, tap **Back** twice and use **Account options** on step 1. Skip **Begin your journey**.

**English Test 1 passed on the iPhone.** The owner opened **Account options** on step 1 and confirmed that `ELIMINAR` left the English deletion button disabled. Canceling and reopening the confirmation cleared the field. Staging recorded zero deletion requests from 21:20 UTC through the 22:36 UTC check and zero deletion audit entries. The disposable English profile and its original session remained intact.

At 22:36:34 UTC, the operator verified that a temporary restriction covered only the English test sign-in. It left the profile eligible for removal. The private table held one matching row, with row security on and no API grants.

**English Test 2 passed on the iPhone.** The owner’s screenshot shows the expected profile removal message, an empty confirmation field and a disabled final button. Staging recorded one iPhone POST to `delete-account` at 22:38:03 UTC. The data removal call returned 204. The temporary foreign key blocked removal of the matching Auth user, which produced the expected 500 response. One new audit entry for `0.3.1 (285)` matched the attempt. The profile was gone and the original sign-in remained active.

At 22:41:47 UTC, the operator verified that the temporary table and its restriction were gone. The same session and identity remained, with zero profiles, one audit entry and no second deletion request.

**English Test 3 passed on the iPhone.** The owner confirmed that closing and reopening the app returned to setup with the same test account, then reopened the deletion confirmation with an empty field and a disabled button. At 04:25:29 UTC on December 11, staging recorded an iPhone session refresh followed by a profile read for the test account. These events occurred on December 10 at 10:25 PM Central. The session retained its original creation time. The 04:27:12 UTC check found zero profiles, one audit entry, no further deletion request, an active sign-in and no temporary restriction.

**English Test 4 passed on the iPhone.** The owner confirmed final deletion, return to the welcome screen after a full relaunch, and continued sign-in in the original SOLAPATH app. At 05:04:20 UTC on December 11, the second data removal call returned 204, Auth deletion of the same disposable identity returned 200, and the iPhone deletion request returned 200. This occurred on December 10 at 11:04 PM Central. The following logout request returned 403 after the identity was removed. The owner’s welcome-screen and relaunch checks verify that local sign-out completed. No device link result was supplied.

**English cleanup verified.** The operator reconciled the two test audit IDs, timestamps and build values against the expected interrupted request and successful retry. Only those two synthetic audit entries were removed. At 05:28:59 UTC on December 11, staging had zero Auth users, identities, sessions, active refresh tokens, profiles, prayers, deletion audit entries and app admins. The temporary restrictions were absent and all four billing controls were off. The Spanish account had not yet been created.

## Internal TestFlight build 285

[Apple build details](https://appstoreconnect.apple.com/teams/cba10613-7885-4304-b502-18e77d55781b/apps/6845691284/testflight/ios/bf2b1fb9-bd36-4fe0-8dd3-0a2ebbd8c666) · [Owner group](https://appstoreconnect.apple.com/teams/cba10613-7885-4304-b502-18e77d55781b/apps/6845691284/testflight/groups/2f3e2ef0-55a6-44d1-a590-dad6a6f1cec7) · [Codemagic receipt](https://codemagic.io/app/6a873baf8b77c8db0eea5054/build/6b1b1a68dbc5e11544785ff3)

| Check | Verified result |
| --- | --- |
| Destination | SOLAPATH Staging 0.3.1 (285), `com.rfgforge.solapath.staging`, Apple ID `6845691284`. Apple showed Complete, then Ready to Test, then Testing. |
| Access | The existing internal SOLAPATH Staging - Owner group had one tester and manual build distribution. The build went from zero groups to that one internal group. No new testers or public submission. |
| Source | [Staging correction](https://github.com/rodriguezdiego326-max/the-way-app/commit/488c76f6224777773622788c81bcf20f8458b1fb) and [pinned upload](https://github.com/rodriguezdiego326-max/the-way-app/commit/8201b2d9db5952fff68ba47ed3f357d7baf0f7d7). The temporary workflow required the expected source, counter, staging Apple ID and sole prior Apple build 284. |
| Signed package | SOLAPATH-Staging.ipa, 18,351,227 bytes. SHA-256 `e75cf1f9750087469c543e8939d5ad2aeb3d8efbb42d42ca5a779030a737207d`. |
| Web payload | SHA-256 `70da58f7be2c8d46ecb32ee240467d14dc2bb9f18b527be4da2223f455aa7757` matched after native sync and in the signed app. All 134 reviewed Scripture assets passed. |
| Apple receipt | The uploader logged a missing resume file, then confirmed the full transfer. Delivery UUID `bf2b1fb9-bd36-4fe0-8dd3-0a2ebbd8c666` matches Apple's processed record. |
| Cleanup | [Removal of the upload workflow](https://github.com/rodriguezdiego326-max/the-way-app/commit/591ef1cbfda997307cf96c52897296c8e67be1ab) restored the exact corrective tree. The regular staging workflow remains export-only. |

The [app and security checks](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/48652123700) and [entitlement and bilingual recovery checks](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/48652123722) passed at the upload revision. The manual hosted Auth reset and exercise remained skipped. Both [offline simulator jobs](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/48652073578) passed installation and launch at the corrective revision. In a separate offline upgrade test using the two verified browser payloads, the persisted 284 test session reached setup directly in 285 in English and Spanish. That simulation used browser storage. The iPhone session refresh is recorded separately above.

## Build 284 device failure and staging correction

**English Test 1 stopped before account options.** The owner saw an empty screen after signing in and supplied a screenshot. On December 10 at 21:22 UTC, staging Auth accepted the disposable account (HTTP 200). The iPhone then requested a daily walk (403) and activity counts (404). Later requests showed activity counts alone. No profile read reached the gateway in this sequence. One confirmed test user, its incomplete English profile and one session remained. There were no deletion events. No deletion hold was armed.

In an offline copy of the 284 client, the two HTTP errors alone still allowed setup. Making the optional Realtime socket constructor throw synchronously instead reproduced the empty screen, request order and missing profile read in both languages. Reopening with stored sign-in attempted activity alone and failed before setup again. This is a local reproduction. The phone did not provide a JavaScript stack trace.

The staging recovery target now omits activity subscriptions, push startup and premature Today rendering. Its only allowed REST read is the profile. The existing Auth and account deletion safeguards remain in place. A 15-second profile deadline leads to an explicit retry, with no deletion or automatic retry. No database permissions were expanded.

With socket creation blocked, the corrected offline client passed fresh sign-in, stored-session restoration, a deliberately stalled profile, manual retry, cancellation, interrupted deletion, relaunch, reconfirmation and local sign-out in English and Spanish. The offline test payload SHA-256 was `6d00526eb719282b262e929433f62d0c78b0ddf66aa96b1ff3d47385fb694ec9`. Physical device retesting remains open.

## Internal TestFlight build 284

[Apple build details](https://appstoreconnect.apple.com/teams/cba10613-7885-4304-b502-18e77d55781b/apps/6845691284/testflight/ios/a3b46c8c-23a6-40c4-8b1c-207bb0d6441e) · [Owner group](https://appstoreconnect.apple.com/teams/cba10613-7885-4304-b502-18e77d55781b/apps/6845691284/testflight/groups/2f3e2ef0-55a6-44d1-a590-dad6a6f1cec7) · [Codemagic receipt](https://codemagic.io/app/6a873baf8b77c8db0eea5054/build/6b1b049ddbc5e115447855e9)

| Check | Verified result |
| --- | --- |
| Build and destination | Version 0.3.1 (284), bundle `com.rfgforge.solapath.staging`, Apple ID `6845691284`. Apple marked the upload **Complete** and the build **Internal**. |
| Verified source | [`089f584bbc4b21770a1c7afd80a5a04d4e68aef1`](https://github.com/rodriguezdiego326-max/the-way-app/commit/089f584bbc4b21770a1c7afd80a5a04d4e68aef1). Application code matched Build 283. The only intervening changes were release documentation and a temporary upload workflow. |
| Signed IPA | `SOLAPATH-Staging.ipa`, 18,351,323 bytes. SHA-256 `490005be272a5135fe895a613d773847119f72f1984364abfa0c9780cd8c10b3` |
| Web payload | SHA-256 `71dce75dadf9c6c703ed5b3afb21eb9df52fe0374a01a30c04890f4ab4e28937` matched Build 283 and the signed app. All 134 Scripture assets passed again. |
| Apple delivery | The uploader logged a missing local resume file, then reported a successful full transfer. Delivery ID `a3b46c8c-23a6-40c4-8b1c-207bb0d6441e` matches the processed Apple build. |
| Access | The internal group **SOLAPATH Staging - Owner** has one tester and one build. Automatic distribution is off. Apple showed **Invited** for the account holder. The invitation arrived at 20:51:39 UTC. No external testers or public release. |

The [app and isolated security checks](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/48634383605) and [entitlement policy checks](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/48634383169) passed at the upload revision. Both manual live Auth jobs were skipped. Offline browser tests passed again in English and Spanish.

The manual job required the reviewed source tree, build number 284, the exact staging Apple record, an empty Apple build list and a matching web payload. The signed package passed the same profile, certificate, isolation and checkout checks as Build 283. The [cleanup commit](https://github.com/rodriguezdiego326-max/the-way-app/commit/779c51a47e024aba3a66ee512d6644b694c61fca) removed the temporary job and restored the full repository tree to its pre-upload state. The ordinary staging export remains local to Codemagic. No test users, holds or account deletions were created for this upload.

## Signed staging build 283

The [manual Codemagic run](https://codemagic.io/app/6a873baf8b77c8db0eea5054/build/6b1af487dbc5e11544784e5c) finished in 2m 29s. Its [workflow](../../../codemagic.yaml) exports an internal-only IPA and collects the verified file. It has no Apple upload step.

| Item | Verified result |
| --- | --- |
| Source | [`cda9ec85cc31edacf2d3d4874c0b9b85a1498744`](https://github.com/rodriguezdiego326-max/the-way-app/commit/cda9ec85cc31edacf2d3d4874c0b9b85a1498744) on `codex/ios-subscription-release-integration` |
| Workflow | `solapath-ios-staging-recovery` on a macOS M2 builder |
| Signed identity | `com.rfgforge.solapath.staging`, **0.3.1 (283)**, iPhoneOS |
| Artifact | `SOLAPATH-Staging.ipa` (17.50 MB) |
| Signed IPA SHA-256 | `88e1117637e4fe677a3eb248da4a0d1957c60d5649d23bc2e2e4c0e02d7e8c75` |
| Web payload SHA-256 | `71dce75dadf9c6c703ed5b3afb21eb9df52fe0374a01a30c04890f4ab4e28937` |

The [client checks](../../../scripts/build-staging-ios.mjs) verified rejection of an invalid key and acceptance of the staging publishable key at the pinned Auth endpoint. The web payload matched across the build directory, native sync and signed app. All 134 reviewed Scripture assets passed in the exported package.

The [native verifier](../../../scripts/verify-staging-ios.py) checked the signature, Apple team, profile, certificate and validity dates. It matched the signed version and bundle to the staging configuration, checked for shared Keychain access, production callback schemes and push entitlements, and verified that both checkout paths stayed locked. The signed build number came from the builder. The earlier simulator's 282 was a test value.

These results cover the exported Build 283 package. The later installation reports apply to 284 and 285. The startup retest above covers session persistence across the update. Interrupted deletion and account isolation still need separate on-device results.

## Live signing inventory

The initial Apple inventory showed only the existing identifiers and the production app. After owner approval, the following staging resources were created and verified.

| Resource | Verified result |
| --- | --- |
| [Apple Developer identifier](https://developer.apple.com/account/resources/identifiers/list) | **SOLAPATH Staging** uses the explicit ID `com.rfgforge.solapath.staging`. No optional capabilities were selected. |
| [App Store Connect record](https://appstoreconnect.apple.com/apps/6845691284/distribution/info) | Apple ID `6845691284`, SKU `SOLAPATH-STAGING-IOS`, iOS only, English (U.S.), limited access. The default 1.0 draft remains in Prepare for Submission. No upload occurred during registration. The later internal TestFlight upload is recorded above. |
| [Apple distribution profile](https://developer.apple.com/account/resources/profiles/list) | **SOLAPATH Staging App Store** is an App Store profile for the explicit staging ID and expires August 20, 2027. It uses the existing distribution certificate. |
| [Codemagic signing identities](https://codemagic.io/teams/6a873b6283f29eaf6ae84119) | Imported only `SOLAPATH_Staging_App_Store`. Codemagic identified **SOLAPATH Distribution** as the matching certificate. Both production profiles remained in place. |
| [Codemagic client configuration](https://codemagic.io/app/6a873baf8b77c8db0eea5054/settings) | Verified both masked entries in `solapath_staging_ios_client`. They contain the numeric `SOLAPATH_STAGING_APPLE_ID` and the existing `SOLAPATH_STAGING_PUBLISHABLE_KEY` from the staging project. No new key was created. |

The [Codemagic Apple record check](https://codemagic.io/app/6a873baf8b77c8db0eea5054/build/6b1addcddbc5e115447843d8) ran on [a99c4f1](https://github.com/rodriguezdiego326-max/the-way-app/commit/a99c4f1b9fa795ab0eeea6e066f056f96ebe9add). Both the bundle identifier and app record returned `MATCH` for the exact staging ID. The later Build 283 run verified the signed package itself.

## What passed before signing

- [Staging checks](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/48600942133) passed 11 native verifier tests, six staging client checks and 52 deletion and recovery tests. The [signing verifier](../../../scripts/verify-staging-ios.py) requires an exact app match and an explicitly empty Apple build list before treating a record as new. The temporary staging app loses both production callback schemes. The verifier compares the export team and profile selection to the signed app, checks profile dates and confirms that the Apple signing certificate belongs to the profile and is in date. That earlier run exercised the controls with fixtures before the signed export.
- The [browser test](../../../scripts/test-staging-ios-browser.mjs) ran locally and in GitHub Actions in English and Spanish. It started with no signed-in session, rejected an unmarked user, verified a marked user, rejected the other language's confirmation word and confirmed cancellation made zero deletion calls. A simulated Auth failure removed the profile and left a session. A fresh browser page recovered that session. Only a new confirmation retried the deletion. The local session and owner draft cleared after an HTTP 403 logout response, while the ordinary storage key and a different user's draft remained intact. All requests ended in local handlers. Browser payload SHA-256 was `bc95fef9d33f7fd1513d911a9bf8e2822917bee4f3e3716836d57a7a4b442955`.
- The [staging simulator job](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/48600936360/job/149346829207) compiled, installed and launched the unsigned Release target on an iPhone SE (3rd generation), iOS 26.2, with Xcode 16.4. The test used the exact staging identifier, an inert key, a second local-only network policy and synthetic version 0.3.1 (282). It checked the staging display name, absence of URL registrations, checkout locks, executable, plist and all 134 Scripture assets. The app process remained alive for eight seconds. The native test did not exercise login, iPhone Keychain or a hosted session. The executable SHA-256 was `22d94437421eb3c31859ead91b5bcdaecfad8c3f4ff1df5d731dbee3c5819a0a`. The web payload SHA-256 matched across build, sync, package and installation at `19a61480f1c85bbcf741b9ea02e9262f7bcdaed5de2836ca4f2aae54b4686cd4`.

The [original offline target](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/48600936360/job/149346829411) also passed its install and launch regression. The [app and security checks](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/48601415786) and [policy and recovery checks](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/48601415733) passed again on the revision adding the registration lookup. Lint reported seven existing warnings and no errors.

## Physical iPhone recovery checks

**Build 284 installation confirmed by the owner.** Before the device tests, the December 10 staging check at 21:03:30 UTC found zero Auth users, identities, sessions, unrevoked refresh tokens, profiles, prayers and account deletion audit entries. The four billing switches were off. The deployed staging deletion handler and session check matched the reviewed files exactly. The earlier temporary hold was absent and the retired launcher still returned a static 410 in its deployed code.

Use **SOLAPATH Staging 0.3.1 (285)**. The existing English test session reached setup. Confirm that the original SOLAPATH installation is still present. The welcome screen can show the ordinary SOLAPATH name. Leave the original session intact. Use only the dedicated staging test accounts once the operator has prepared them. Never run the deletion check with a personal account.

1. The first English fixture was retained across the update. Keep billing and delivery disabled. Verify it is the sole fixture and reconcile cleanup before the Spanish test. Use separate confirmed `@example.invalid` test accounts for English and Spanish with server-assigned `solapath_fixture=deletion-v1`, incomplete setup and matching profile languages. The staging client blocks profile writes. The [earlier operator](HOSTED-DELETION-2026-12-10.md) and its temporary holds were retired.
2. For each account, use the matching session and open **Account options** or **Opciones de cuenta** on step 1. Confirm that the other language's word leaves deletion disabled and that canceling clears the field and sends no request.
3. Have the staging operator block only that test identity's Auth deletion. Enter `DELETE` in English or `ELIMINAR` in Spanish. Verify the profile removal message and a cleared field. Confirm one interrupted request, the missing profile and the retained Auth session before releasing the hold.
4. Force-close and reopen. The same account must reach setup without creating a profile or sending another deletion request. Return to account options and confirm again from a blank field. Check for successful sign-out, no restored session after reopening and no effect on the original app or links.
5. Reconcile both attempts for each account. The [native client](../../../src/lib/productionEngine.ts) sends the app version and build. The [automated exercise](../staging-deletion/exercise.ts) used a unique run marker instead. Track only the exact new test audit IDs in the isolated window, never select rows for cleanup by app version alone. Verify fixture, session and hold cleanup even on interruption. Record no passwords or tokens.
