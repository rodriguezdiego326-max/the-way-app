# December 21 — signed 364 post-login startup blocker

## Physical and hosted evidence

- SOLAPATH Staging 0.3.1 (364) owner-only delivered. The owner signed in, saw an otherwise blank parchment background, then force-closed/reopened and saw the same blank screen. No Today, Ask, Family, privacy or purchase check may be marked passed.
- Read-only Staging observation: disposable English fixture's successful password Auth exchange at 01:34:24 Central, persisted sign-in and active session; authenticated user reads succeeded at 01:34:51 and 01:38:12 Central. No fixture-bound profile read observed in the sampled requests. No password, synthetic account identifiers, token, or unrelated user content is included in this review.
- Signed source: 490118bf6bf07a6f28d430eb71837a2c68dc5aea, tree 6e1f9b84a95bad1fe0ddc71123c525107d09592e. Original sources used for the local regression were matched to their exact repository Git blob SHA.

## Failure mechanism and proposed change

The customer-device Vite mode differs from the older staging-recovery mode. The fixture build deliberately installs a throwing WebSocket constructor. AppContent only excluded the older mode from activity subscriptions, bounded profile entry and receipt recovery; the activity hook synchronously invokes subscribeToActivity on the signed-in transition. The focused regression runs the actual source hook, subscription function and isolated builder's denied socket with an instrumented React/SDK channel. On the exact original source it reproduces the customer_fixture_realtime_disabled exception. The normal startup shell had no enclosing boundary around its own effects.

Recognize both isolated modes for the startup exclusions; keep the distinct customer-device build mode, fixture-only fetch, unique auth namespace, denied socket, StoreKit and native push fences. Add a fixture-only localized root retry screen with a generic message, not raw errors; no change to the regular application's default error UI. Require the source regression and existing transport tests in the manually selected workflow before compilation/signing. No live service, production configuration, tester, fixture, user account or App Store record is changed by the review.

## Results and limits

- Original exact-source regression: 1 pass / 4 fail, including reproduced denied socket error on the actual activity hook path.
- Corrected source: 5 startup regressions plus 19 existing fixture transport tests, 24/24 pass; shell syntax and whitespace pass.
- This is a source-level reproduction using an instrumented SDK channel and hook runner, not an actual WebKit crash trace, full React mount, real locked-SDK rerun, native compile or iPhone pass. The exact production SDK test, unsigned web/native artifact and owner-only phone launch must be independently qualified before/after any replacement shipment.
- No additional paid run, release, purchase or upload performed. Existing 364-specific one-attempt signing and Apple-inventory restrictions remain intentionally closed; replacing 364 requires fresh independently reviewed Apple inventory, exact source/package/fixture-route binding and separate signed-run authorization. Do not reuse the old activation or upload 364 again. Preserve the cleanup/fixture expiry or use a new separately bounded fixture set.
