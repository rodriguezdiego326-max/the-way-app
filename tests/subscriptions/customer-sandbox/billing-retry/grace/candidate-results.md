# Family Monthly release checks · December 18, 2026

## Scope

The regular SOLAPATH app uses the Apple Sandbox and the designated Staging V2 account. The installed iPhone app is still Build 362. The [candidate](https://github.com/rodriguezdiego326-max/the-way-app/commit/1ff01698b07b948e4496251b15e4531524dfa4e3) changes the isolated Membership screen and offline release SQL. These changes have not been applied to a hosted database or distributed to a phone.

## Verified on the release candidate

- Both SQL worker paths now require an explicit status of 4 alongside grace evidence. Before the change, the notification and refresh simulations both committed when the status was null.
- Plan resolution and refresh diagnostics share one check for a current observation, enabled policy and verified deadline. The diagnostic previously reported a denial during verified grace. The stored paid end remains unchanged.
- Local worker and database tests cover monthly and annual Personal Plus and Family. Tests check the owner, accepted adult seat and advanced Ask access through grace, expiry, recovery, product change and refund. They cover removal from a household, a temporary Apple outage and invalid renewal evidence. The Apple service is simulated. Invalid evidence that reaches both queues stays in review.
- On the [shipped screen and client](https://github.com/rodriguezdiego326-max/the-way-app/commit/58692f6e9030237f85634b61f80badb95bf8801b), the simulated delayed recovery had no timer after Free in either language. The candidate requests only server status after about 3, 15 and 60 seconds when a paused Family period ends on screen and first returns Free. The screen keeps showing Free until the server confirms a replacement. A fresh Free session does not start polling. Manual actions, foreground checks, unmount and stale responses are covered. This is a foreground check. It cannot process a new device receipt on its own.

## Reproduce locally

Run `bash tests/subscriptions/customer-sandbox/billing-retry/grace/check-candidate.sh` from the repository root with dependencies installed. This run used Node 24.24.0 and Python 3.12.16. The 521 subscription checks include 60 screen tests. There were 60 additional Apple and Membership checks and two Python signing configuration tests. The recovery suite runs on two schema versions. These totals count test executions.

TypeScript checking of the isolated entry, a Vite 6.4.6 Sandbox bundle with synthetic public configuration, and local package preparation passed. Preparation used a disposable copy of the existing 362 template to check the Swift markers, app identifier, checkout flags and web contents. It did not compile native code, sign, allocate a version or upload anything.

## Apple Sandbox evidence

At 11:22:26 UTC, the [read-only history check](history.sql) matched 17 receipts to 17 distinct purchase or renewal events on one Family Monthly series. There were 3 subscriptions, 11 ordinary renewals and 3 billing recoveries. Two ordinary renewals were recorded after their paid periods ended. The history shows receipt timing only. Neither foreground availability nor a device failure follows from that timing.

There was one invalidated refund, one expiration and three ordinary failed renewals. The two latest recoveries matched the signed transaction times and previous failed period. The first recovery required device evidence. No signed grace deadline has been observed. Production grace and paid checkout remain off.

## Follow-up on the first ordinary renewal

**PASS on Build 362.** The iPhone showed Family with purchases paused. Apple sent an ordinary renewal, and the previous paid period ended at 05:34:48 Central. The new receipt starts at exactly that time and covers the same series until 06:04:48 Central. Staging received it at 05:38:32 after the app reopened. The earlier status lookup had returned Free while the receipt was pending. A later check showed exactly one active period, 18 matched receipts, no duplicate and no pending renewal. This demonstrates foreground synchronization. The underlying periods are continuous, but the display was not tested during the entire interval.

[Redacted result](ordinary-renewal.json) · [Read-only query](follow-ordinary.sql)

## Outstanding device checks

1. After the Apple configuration window, use an eligible paid Sandbox period for a separate grace test. Leave tester renewals on until the next supervised attempt. Accept only a signed grace deadline and Family on the same device after the paid end. Keep recovery within grace and expiration without payment as separate results.
2. Check the bounded delayed recovery and refund behavior on a future owner-only build. Before signing, allocate a new version and review fresh build-specific source, signing and distribution guards. Build 362 cannot exercise the added timers.
