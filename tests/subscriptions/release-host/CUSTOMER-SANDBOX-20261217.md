# Customer Sandbox verification, December 17, 2026

## What passed

The regular SOLAPATH app and SOLAPATH Staging use different bundle IDs and products. Both sets of evidence below came from Staging V2. Production was outside this check.

**Regular SOLAPATH.** At 07:05 CST, the [read-only lifecycle check](customer-sandbox-lifecycle.sql) passed all nine assertions for the December 16 Family Monthly subscription. Its recorded Sandbox history has one SUBSCRIBED, three DID_RENEW, one DID_CHANGE_RENEWAL_STATUS and one EXPIRED event, covering four transaction periods. The six events were completed once each. The terminal notification, transaction, expiry and reconciled observation match. The worker authorization window closed, the reconciled result was expired and ineligible, and no paid ledger entry shared the original transaction. The test excludes the unrelated January fixture and the December TEST notification.

The existing regular-app Sandbox receiver and reconciliation worker both target `com.rfgforge.solapath`. Empty POST requests to both returned 400 without submitting signed material. The separate Staging purchase verifier and the locked subscription API both rejected missing authentication with 401. This is a check of existing records and HTTP rejection paths. It does not repeat Apple's signature verification or issue a purchase.

**SOLAPATH Staging.** The [membership RPC check](staging-membership-contract.sql) used transaction-local authenticated role and subject settings for the designated synthetic owner and an unrelated synthetic subject, then rolled back. It required the existing test account to have an active session. The Staging RPC returned verified Family access for the owner at 07:04:55 CST and no result for the unrelated subject. No device token was extracted. This exercise does not test the sign-in exchange.

An existing Staging Sandbox subscription renewed during observation. At 07:07:32 CST a DID_RENEW event linked to the existing claim extended the evaluated expiry from 07:08:15 to 07:38:15. The membership function returned the old expiry one millisecond before receipt and the new expiry at receipt. At 07:08:17, past the previous expiry, the public membership RPC still returned verified Family access. The consumer check passed on both the pre-renewal and post-boundary responses. No purchase, manual renewal, refund or Restore was initiated.

The [offline consumer check](check-membership-contract.mjs) sends the sanitized RPC row through the Staging and customer TypeScript clients with local transport substitutes. The Staging client accepted the decision. The customer client rejected that payload as billing status and made zero purchase calls. The two apps do not share entitlement evidence.

## Code qualification

[Candidate ffa55a8](https://github.com/rodriguezdiego326-max/the-way-app/commit/ffa55a802fca173f392cdc53960c3e26b097fbaf) binds regular-app Sandbox purchase, refresh and Restore to the current owner. Native transaction collection filters by account, and the client checks the precise transaction ID, product, environment, non-granting response and durable persistence outcome. It rechecks the owner before asking native code to finish. The native finish loop checks the verified Sandbox transaction, account and product. Ship the native plugin and client together. The Staging receipt array retains its existing format.

- The [unsigned simulator compile](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50059444299) passed on Xcode 16.4 with internal diagnostic and production checkout compile flags both false. This is a plugin build. Release toolchain, signing and device behavior require their own evidence.
- 189 focused tests and both TypeScript checks passed. The [local SQL tests](../customer-sandbox-lifecycle.test.mjs) detected all nine deliberately broken cases using an in-memory database only.
- To replay the consumer check, supply the single sanitized JSON array from the membership query on stdin to `node --import ./tests/subscriptions/offline-network-guard.mjs tests/subscriptions/release-host/check-membership-contract.mjs` from the repository root. Never supply access tokens or raw transaction data.

## Remaining release work

The original app's older Build 281 diagnostic still lacks a matched durable acknowledgment. A later expired subscription in the notification ledger cannot prove which device, account or build finished that purchase. The regular-app sample verifier remains diagnostic and grants no paid access. Staging V2 has a customer-bundle lifecycle receiver and an expiry worker, but its interactive purchase verifier accepts the Staging bundle only.

Prepare an isolated customer-bundle Sandbox claim and status path with account-bound persistence before the next signed owner test. Keep the customer billing release gates closed. Recheck actual purchase, Restore, account switching, pending transactions, propagation of the checkout pause, and plan changes on that matched candidate. Do not repeat these tests on the existing Build 355 to qualify the regular app.
