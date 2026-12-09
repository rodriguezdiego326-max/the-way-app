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
Apple DTS case 24014448: additional evidence acknowledged; no substantive response identified in the case search on Dec 9. Maintain separate StoreKit error 14 / cancellation and sandbox notification URL error 4040007 diagnoses.
Keep all production checkout, premium enforcement, grace activation and billing scheduling disabled. Continue independently with remaining premium resource authorization, safe adult eligibility process, commercial rights audit and staging release preparation. Do not generate repetitive physical builds solely to await Apple. Android and church encoder remain paused.
