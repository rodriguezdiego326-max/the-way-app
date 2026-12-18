# SOLAPATH Build 360 — FB25926960

Prepared follow-up for the existing report. No personal account details, transaction identifiers or sign-in screenshots are included.

## Family Monthly returns a cancellation result following Apple sign-in

SOLAPATH 0.3.1 (360), internal TestFlight, com.rfgforge.solapath. Related DTS case 24014448. Product com.rfgforge.solapath.family.monthly.

On December 17, 2026 at approximately 7:03 p.m. Central (December 18 at 01:03 UTC), the iPhone tester selected Family Monthly at $9.99/month. The tester reported entering and submitting the Apple sign-in prompt before the app displayed “Cancelled.” The screenshots show the Free plan at 7:03 and a separate sign-in prompt at 7:04. They do not establish the authentication outcome or whether the subscription confirmation sheet appeared.

On 359, the checkout attempt stopped at AppTransaction.refresh() with SKInternalErrorDomain:14. On 360 the isolated internal test calls Product.purchase(confirmIn:options:) with an active foreground UIWindowScene and an appAccountToken, without first refreshing the app receipt. Only the .userCancelled result maps to the observed purchase message. We cannot infer that the tester pressed Cancel.

At 01:07 UTC, a check of verified current entitlements and unfinished transactions found no eligible Sandbox transaction matching the test account. The test server received no signed claim during the checkout window and observed no new Sandbox notification through 01:12:13 UTC.

After the test, the tester confirmed that Media & Purchases was signed in and the Sandbox Apple Account under Developer settings was signed out. We have not established whether the account configuration contributed to the result.

For comparison, on the same Build 360 with Media & Purchases signed out and a dedicated Sandbox Apple Account signed in, Apple displayed a no-charge testing sheet offering a one-week trial for the same product. At 01:19:51 UTC on December 18, the purchase succeeded. We received a matching SUBSCRIBED Sandbox notification at 01:19:53 UTC and recorded the verified transaction for the designated app account at 01:19:58 UTC. SOLAPATH showed Family. The account settings and offer eligibility may differ between attempts. This comparison does not isolate a single cause.

Could the StoreKit team correlate the sign-in and purchase result around 01:03–01:05 UTC and advise which device logs would distinguish authentication failure from dismissal of the purchase sheet?
