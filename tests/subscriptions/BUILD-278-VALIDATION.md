# Build 278 — locked internal validation baseline
Date: December 9, 2026 (Central time).
Candidate source: c648f307aa7ae3ec12761618457908f60bce3374 (release branch head before this documentation commit).
Build: 278, version 0.3.1, reported updated by the app owner. No signed IPA or Codemagic log independently inspected in this validation.

## Owner-reported physical iPhone results
All seven checks PASS:
1. Membership screen.
2. Apple pricing (monthly/yearly).
3. Checkout protection (purchase buttons disabled).
4. Purchase restoration controls (restore disabled; manage Apple subscriptions).
5. Family access (existing household access unchanged).
6. Spanish localization (Membership and Family).
7. Existing feature access (Today's Walk, Bible, Ask SOLAPATH, Prayer, My Church).

## Verified CI evidence
- Subscription regression: 152/152 PASS, run 48241376215.
- Application validation and isolated-security: PASS, run 48241376175.
- Combined local Supabase candidate database: PASS, run 48241010578.
- Native locked compilation: PASS, run 48239253766 (earlier native source).
- Live sandbox receiver negative HTTP security tests: 5/5 PASS (earlier endpoint validation).
These checks do not establish successful genuine purchase, restoration, renewal or notification delivery.

## Release decision
Accept Build 278 as the locked internal stability baseline, not a public billing release.
Apple DTS case 24014448: the earlier Dec 9 case search found additional evidence acknowledged and no substantive response. That historical search is superseded by Linda's response at 21:13 UTC, the owner's reply at 21:21:33 UTC, and acknowledgment at 21:22:16 UTC on Dec 9. See [Apple diagnostic status](APPLE-DIAGNOSTIC-STATUS-2026-12-09.md). The StoreKit FB25797217 supplement and separate notification report are prepared, not submitted; no technical resolution is established. Maintain separate StoreKit error 14 / cancellation and sandbox notification URL error 4040007 diagnoses.
Keep all production checkout, premium enforcement, grace activation and billing scheduling disabled. Continue independently with remaining premium resource authorization, safe adult eligibility process, commercial rights audit and staging release preparation. Do not generate repetitive physical builds solely to await Apple. Android and church encoder remain paused.

## Filing status addendum — December 9, 2026

This addendum supersedes the earlier prepared/not-submitted status above. With explicit user authorization, notification report **FB25926088** was filed, the **FB25797217** supplement was posted, and the notification occurrence-time correction was posted and verified. The exact historical API failure time remains unknown. Only diagnostic attachment uploads remain pending for this filing work; both reports remain Open and other release gates remain unchanged. Both native checkout compile flags remain false. See the [current Apple diagnostic status](APPLE-DIAGNOSTIC-STATUS-2026-12-09.md) for submission receipts and evidence limits.
