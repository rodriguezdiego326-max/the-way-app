# Family Monthly billing retry

Regular SOLAPATH Build 362 uses the designated synthetic account on Staging V2. The earlier [refund check](../../evidence/CUSTOMER-362-REFUND-20261218.json) passed on both server and iPhone. This next check is independent of the refunded period. Keep production, feature enforcement, purchase binding, and grace disabled. No access decision reads the evidence table.

## Verified automatic recovery on December 18

**PASS for regular Build 362 on Staging V2.** With checkout closed, the existing period ended at 10:33:07 UTC. Apple reported a failed renewal a second later and the server returned Free. After the tester restored renewals, Staging verified the recovery at 10:34:02 UTC. The first authenticated status check recorded a matching receipt at 10:34:19 UTC. The owner confirmed the automatic change from Free to Family with purchases paused. One new receipt was recorded. [Deployment and device evidence](recovery/deployment.json) includes the read-only checks and request metadata.

The switch was restored to ON. This test covered a failed renewal without grace. Live billing grace and production access remain separate.

## Earlier manual Restore check on December 18

Staging recorded a matching retry at 10:00:45 UTC, a recovery notification at 10:03:12 UTC and the recovered transaction at 10:20:58 UTC. The signed period runs from 10:03:07 to 10:33:07 UTC. The membership readback returned recovered_family with checkout paused. Earlier automatic checks and Verify had shown Free. See [device and server evidence](evidence.json) for the distinction between server recovery and hands-free recovery. The [server fallback candidate](recovery/README.md) was not deployed during this observation.

## Before a physical test

Use [permissions.sql](permissions.sql) and [readback.sql](readback.sql) on Staging V2. The December 18 baseline is 13 receipts. Require Free, paused checkout, no active receipts, verified controls and no unexpected events. The readback uses this specific baseline only. If another attempt occurs, pin its actual opening time and review the baseline separately.

Use the dedicated Sandbox tester only. Allow Purchases & Renewals must start on. Changing this switch affects all devices and active subscriptions on that tester. Keep the dedicated tester isolated and leave the personal account untouched.

## Live sequence

1. With owner approval, open one bounded window for one Family Monthly purchase. Confirm the no-charge Apple test sheet and dedicated account. Stop on any ambiguity. Close checkout after the purchase. Require initial_family on the server and Family on the iPhone with purchases paused.
2. In the test account's developer settings, turn Allow Purchases & Renewals off before the next renewal. Record the verified purchase expiration and wait for a signed failure matching the same period. No other purchase or refund is needed.
3. Require retry_free after the paid period ends, with Free on the phone. Preserve this observation before restoring the switch. Expiration alone, an early failure notice, or a missing phase cannot establish that billing retry occurred.
4. Turn Allow Purchases & Renewals back on. Always restore the original setting if interrupted. Wait for Apple's recovery notification. Reopen with the same login to allow the new receipt to sync. Require recovered_family and automatic Family on the device. Confirm the new period is bound to the original series. No repurchase, no reopened checkout.
5. Record each step separately. A recovery notice without a new receipt cannot pass. A separate live grace test is outstanding. If GRACE_PERIOD appears, restore the tester switch and stop this test. Do not count Free as correct during verified grace. The client does not currently have a verified grace deadline, and no live grace policy was enabled.

## Receiver and repeatable checks

Staging receiver version 8 uses [index.ts](index.ts) and [notification-policy.ts](../../notification-policy.ts) over the unchanged version 7 supporting modules. Signature verification remains the authentication boundary. Only supported verified Sandbox Family Monthly events use the dedicated RPC. The three phase values reflect failed renewal with absent subtype, GRACE_PERIOD, and BILLING_RECOVERY. Unknown subtypes remain unclassified. The existing inbox and the phase are recorded in a single transaction. No Apple account data or signed payload is copied into the phase table. To roll back ingress use the verified v7 file set, retaining stored evidence.

Run `node --test tests/subscriptions/customer-sandbox/billing-retry/billing-retry.test.mjs` in a checkout with development dependencies. See [evidence.json](evidence.json) for the exact checks already performed.

[Apple testing procedure](https://developer.apple.com/documentation/storekit/testing-failing-subscription-renewals-and-in-app-purchases) · [Notification subtypes](https://developer.apple.com/documentation/appstoreservernotifications/subtype)
