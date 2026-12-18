# Family Monthly billing grace on Staging V2

The owner-only test plan can retain Family during an Apple-signed grace interval. Checkout, production billing, purchase binding, production grace and feature enforcement remain disabled. The customer test response always returns grantsAccess false. No other user, product or app receives a grace benefit through this path.

The receiver uses the v9 files with recovery.ts replaced and grace.ts added. It verifies the outer notification, transaction and signed renewal from the same envelope. A paid, unrevoked Family Monthly purchase must match the designated owner and existing receipt. Status 4, the grace subtype, matching renewal date and a verified gracePeriodExpiresDate are required. The two-hour Sandbox ceiling is only a rejection limit. No duration is added locally. The private table stores event and receipt references, renewal signing time and deadline. A grace notification cannot create a purchase receipt.

The existing authenticated status routine tries the verified successor first. If it has none and the paid receipt has expired, it checks the signed deadline. An expiration, refund, revocation, conflicting event or newer receipt can close grace earlier. The existing customer endpoint remains v2. Build 362 only shows the plan and has no grace-specific message.

## Validation

```sh
node --import ./tests/subscriptions/offline-network-guard.mjs --test --test-concurrency=3 tests/subscriptions/{customer-sandbox*,apple-sandbox-review-ui,billing-grace-policy,entitlement-policy,production-notification-worker,notification-policy,notification-inbox}.test.mjs tests/subscriptions/customer-sandbox/{*.test.mjs,billing-retry/*.test.mjs,billing-retry/recovery/*.test.mjs,billing-retry/grace/*.test.mjs,expired-recovery/*.test.mjs,delivery/*.test.mjs,ios/*.test.mjs}
```

The run includes the original recovery suite on both schemas. Apple verifier inputs are synthetic. No offline result establishes a live Apple pass.

Use install.sql atomically on Staging V2, then verify.sql to check private storage, service-only write paths, account isolation and receipt counts. Verify the published receiver matches the reviewed sources. For rollback, revert to v9 and use disable.sql once all signed deadlines have passed. Preserve historical evidence.

## Physical check

Verify the regular app's [App Store Connect configuration](https://developer.apple.com/help/app-store-connect/manage-subscriptions/enable-billing-grace-period-for-auto-renewable-subscriptions). Test only in Sandbox with paid renewals. Keep all production settings untouched. Apple applies this setting to all auto-renewable subscriptions in that app. The [tester rate](https://developer.apple.com/help/app-store-connect/test-in-app-purchases/manage-sandbox-apple-account-settings) controls Sandbox timing.

1. Verify Family on the designated account with checkout paused, then pin the same current paid end and receipt count using [observe.sql](observe.sql). A future scheduled end by itself cannot establish eligibility. A matching refund, reversal or revocation stops the check even if the receipt flag has not changed. Resolve early failure or expiry notices before attempting the test. Keep renewals on if the period is ineligible. The [Build 363 refund](refund-363.json) removed the 07:04:48 Central period from consideration.
2. Switch off renewals on the dedicated Sandbox tester before renewal. Keep the switch off only for the agreed test interval. Restore it immediately if interrupted.
3. Require signed_grace_active after the original paid end and verify Family automatically on the iPhone. Do not accept an ordinary retry, an unverified notice, a pre-expiry screenshot or a new payment as evidence of grace.
4. Turn renewals back on. Verify a signed successor and automatic Family on the same account. To test an unrecovered expiration separately, observe the signed deadline and Free before re-enabling renewals. Track each result separately. No manual Restore, Verify, refund or repurchase.

Use follow-grace.sql to track recovery after the receipt changes. Check that prior_expiry equals the pinned paid end. This query never submits a proof. Track a pending signed payment, a receipt with matching signed times and the device response separately. A receipt from another path or a conflicting event needs investigation. Recheck verify.sql for isolation and checkout controls.
