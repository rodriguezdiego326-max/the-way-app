# Latest locked internal TestFlight candidate — device validation
Date: December 9, 2026, Central time.

## Replacement candidate: Build 281 available in TestFlight

The repair is published at **9f02905aa6150486e2f3b1a9fa34a1abca7763d6**. That exact commit passed [GitHub app/isolated-security run 48451338138](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/48451338138) and [subscription policy run 48451338198](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/48451338198). The [locked internal Codemagic run](https://codemagic.io/app/6a873baf8b77c8db0eea5054/build/6b1a05b93bf0ed57602021e7) finished successfully in 3m 58s. Its signed-identity log verifies **0.3.1 (281)**, all 134 Scripture assets, internal-only export, disabled checkout markers, and the push-entitlement check. Publishing reported **UPLOAD SUCCEEDED** with no archive-upload errors at December 9, 19:55:59 Central. Apple initially showed Processing; a subsequent refreshed [TestFlight build list](https://appstoreconnect.apple.com/teams/cba10613-7885-4304-b502-18e77d55781b/apps/6803636196/testflight/ios) shows **Build 281 Internal, Testing**, assigned to **SOLAPATH Internal**, with two invites. **Apple processing and internal testing availability are confirmed; installation and device verification remain pending.** Install 0.3.1 (281), then use the focused [Build 281 check 5 retest](OFFLINE-BIBLE-RECOVERY.md#remaining-verification-build-281-and-focused-check-5-retest).

## Latest reported installation: Build 280

The owner reports **Build 280 installed**, with focused checks **1–4 PASS and 5 FAIL** in [BUILD-280-VALIDATION.md](BUILD-280-VALIDATION.md). The supplied Airplane Mode screenshot shows “Could not load your profile” and an unconfirmed profile status; the offline cold start is blocked before the Bible can open. The online portion of check 5 and the conditional older-mark/unresolved-notice branches of check 3 are not separately established. Build 280 has not passed the focused device gate. The [offline Bible repair](OFFLINE-BIBLE-RECOVERY.md) is signed and uploaded as the replacement described above; Build 280's failed result is unchanged. Both checkout locks remain in place. The results below describe the previous installation and do not transfer to Build 280 or 281. Build 280's installed source commit and signed build evidence remain unverified.

## Previous installation

The app owner reported the previous locked internal build installed and all ten physical-device checks passing. Expected build was 279 or the next available number; exact installed build number, signed IPA and Codemagic build log have not been independently confirmed. The prepared source baseline was c56d8949dc4f073f686d6195c2538bd8dfd2060d; exact installed commit remains unverified.
## Owner-reported checks
1. Membership screen and Apple pricing — PASS
2. English subscription disclosures — PASS
3. Spanish subscription disclosures — PASS
4. Manage Apple subscriptions link — PASS
5. Apple refund link — PASS
6. Account deletion warning — PASS
7. Spanish account deletion confirmation — PASS
8. Checkout and restoration remain disabled — PASS
9. Family and Church access — PASS
10. Existing Bible, Ask and Prayer functionality — PASS
No actual primary-account deletion or real purchase is established by these checks.
## CI evidence
Prepared source: application and isolated-security run 48293326748 passed. Subscription entitlement/privacy fixture run 48292334995 passed. Isolated database candidate including privacy SQL and synthetic recovery run 48292292906 passed. These are not production or hosted staging validation.
## Decision
Accept reported locked device regression; do not label the exact signed build verified until its identity is confirmed. Keep production and diagnostic checkout disabled. No additional physical build solely to wait for Apple. The earlier Dec 9 DTS case 24014448 search found only automated acknowledgments; the later confirmed response from Linda at 21:13 UTC, owner's reply at 21:21:33 UTC, and acknowledgment at 21:22:16 UTC supersede that historical check. See [Apple diagnostic status](APPLE-DIAGNOSTIC-STATUS-2026-12-09.md): StoreKit FB25797217 remains unresolved, and the supplement and separate notification report are prepared, not submitted. Genuine signed notification, checkout, lifecycle, licensing, complete premium feature scope, retention approval, independent adult eligibility process and hosted staging remain release blockers. No public submission.

## Filing status addendum — December 9, 2026

This addendum supersedes the earlier prepared/not-submitted status above. With explicit user authorization, notification report **FB25926088** was filed, the **FB25797217** supplement was posted, and the notification occurrence-time correction was posted and verified. The exact historical API failure time remains unknown. Only diagnostic attachment uploads remain pending for this filing work; both reports remain Open and other release gates remain unchanged. Both native checkout compile flags remain false. See the [current Apple diagnostic status](APPLE-DIAGNOSTIC-STATUS-2026-12-09.md) for submission receipts and evidence limits.
