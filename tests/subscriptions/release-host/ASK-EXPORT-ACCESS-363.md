# SOLAPATH · Interrupted Ask replies and export access

December 19, 2026 · Milestones 2, 3, 4 and 6 · Release on hold

[Final integrated checks](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50535740215) · [Tested source](https://github.com/rodriguezdiego326-max/the-way-app/tree/05eefdc8f6ef951479dd5759c767b159a47531c0) · [Earlier account closure work](CONCURRENT-ACCESS-363.md)

All 12 jobs passed. The English and Spanish help and Ask interface suite passed 38 tests. Both the existing and migrated counter runs confirmed the login results on all four offers.

## Ask and paid usage

- [Client](../../../src/lib/intelligenceService.ts) and [bilingual tests](ask-reply-continuity.test.mjs) now distinguish a different login to the same account from an access token refresh within the original login. This comparison controls local display only. The server still authenticates the user.
- A login change detected before sending stopped the request. After sending, a replacement login received neither answer content nor a plan-specific error. The interface advises checking Membership before resending because a completed response may count. If the final session read stalls, the existing two-minute response deadline still applies. Nothing resends automatically.
- [Local service qualification](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50535107088) used real local sign-ins, simulated purchases and offline responses for Personal Plus monthly, Personal Plus annual, Family monthly and Family annual. Each test substituted a second login after one completed request, then refreshed the token during a separate request without switching logins. The second login could not receive the first answer. The refreshed login kept its answer. Both completed requests counted exactly once each. The tests also covered a dropped response and two devices competing for the final use.
- This does not demonstrate StoreKit purchase, signed device behavior, provider delivery or approved commercial limits. No customer or provider requests were sent.

## Account closure and downloads

[Combined export rehearsal](customer-closure/survivor-export.mjs) · [Staging comparison](staging-export-lifecycle.mjs) · [Proposed checks](customer-closure/export-guard.mjs)

With a synthetic interruption, the two users retained their original Circle exports, accepted invitation and paid seat. After successful handoff, the surviving user’s download retained their own Circle, private Ask history and daily spend. It no longer contained the paid seat, former owner’s ID or ownerless Circle. The member retained their role. The test did not promote a new Circle owner.

**Hosted Staging finding.** After the synthetic profile was removed while its Auth session was still present, all six export routines returned a result. The community result contained the old Circle and the billing result included usage. A response from the other routes does not establish that it contained any personal records. A mismatched user and login could not read the billing or community exports. No cross-account disclosure was observed in this trial.

The first design depended on a helper used by 45 policies, including first profile creation. That design is superseded. The final proposal changes the six export functions alone, checking their reviewed source before applying a change inside a transaction.

| Export | Removed profile with old login | Surviving adult | New account after profile creation |
| --- | --- | --- | --- |
| Community | Denied | Allowed | Allowed |
| Billing | Denied | Allowed | Allowed |
| Push records | Denied | Allowed | Allowed |
| Former household invitations | Denied | Allowed | Allowed |
| Communication preferences | Denied | Allowed | Allowed |
| Email history | Denied | Allowed | Allowed |

The Staging trial also denied all six before the new profile existed, then allowed the user to create it. The surviving adult’s billing and community results were unchanged by the guard. The test ran under synthetic authenticated roles. It used the data-removal body directly. The Staging closure endpoints remain uninstalled. All trial changes rolled back. The six original routine bodies matched on readback. Across 100 monitored tables the same counts totaled 6,413 records. Staging billing was disabled, with no new subscription alerts. Three existing refresh reviews and six quarantined notifications remained.

**Before deployment** align the actual service, source inventory and recovery procedures. Recheck the deletion endpoint, an interrupted Auth removal and retry, concurrent downloads, all six exported sections, first profile creation and recovery on the intended host. Resolve ownerless circles and retention decisions separately. Existing Staging routines still have the old behavior. No production data or privileges changed.

## App Review evidence

The [offline capture checker](review_screens.py) and [15 tests](test_review_screens.py) use the project’s four recorded product IDs and local image criteria. Added checks cover embedded device metadata, trailing content, color-key transparency, linked files and animated containers. The tool reports a reason without returning the private values. A structurally valid file still needs someone to confirm the actual product screen and remove visible personal details. These are project safeguards. No synthetic capture was submitted as App Review evidence.

A signed iPhone, final product details, reviewer account setup, monitored support address and release approval remain separate requirements. No paid build, Apple change, production deployment or submission was performed.
