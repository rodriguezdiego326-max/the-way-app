# Family Monthly recovery on Staging V2

Build 362 received a verified failure and a verified recovery. The device returned no eligible transactions after reopening, a fresh launch and manual verification. Receiver v8 retained the phase and IDs. It did not retain the independently signed transaction's purchase time, expiry or account match. The original event cannot be reconstructed from its hash. See [observations](../evidence.json).

## Deployment on December 18

Staging V2 now runs lifecycle v9 and customer v2. [Deployment checks](deployment.json) record source comparison, permissions and the existing Family period. The first recovery came from a device receipt on v8 and v1. A second retry on v9 and v2 passed automatically on the same iPhone. The proof was verified before the user returned to Membership, and the first status check recorded the recovered period.

For a second retry on the already recovered 10:03:07 UTC period, use [the period-specific readback](follow-recovered-period.sql). It excludes the original recovery event from the new notice count and separates ordinary renewals from recovery. Both observation queries are read only. Recheck the purchase period and receipt count before adapting them for another attempt.

## What changes

The receiver checks both signatures using the existing pinned verifier. The request-local adapter accepts only an active, purchased Sandbox renewal of the regular Family Monthly product. It requires an app account token matching the latest owner receipt in the same series. Missing or unsupported proofs retain the existing notification behavior. The private table stores the earlier receipt reference, notification reference and three signed times. The receiver never writes a receipt.

An authenticated Membership lookup can reconcile one unambiguous proof while checkout is closed. The existing receipt writer checks the designated account, session and disabled release controls. A verified retry must match the prior transaction. A grace period, later receipt, refund, revocation, conflicting renewal, stale proof or missing identity blocks the fallback. The response remains a test plan with grantsAccess set to false. Device submissions retain their existing path. Automatic recovery still requires a Membership check, such as reopening the app.

## Reproducible checks

Run with Node 24 and the repository's locked development dependencies from the root.

```sh
node --import ./tests/subscriptions/offline-network-guard.mjs --test --test-concurrency=3 tests/subscriptions/{customer-sandbox*,apple-sandbox-review-ui,billing-grace-policy,entitlement-policy,production-notification-worker,notification-policy,notification-inbox}.test.mjs tests/subscriptions/customer-sandbox/{*.test.mjs,billing-retry/*.test.mjs,billing-retry/recovery/*.test.mjs,expired-recovery/*.test.mjs,delivery/*.test.mjs,ios/*.test.mjs}
```

The test harness uses a synthetic verifier. It preserves the distinction between recovering on the server and recovering on an iPhone. The private proof is useful only for a newly received eligible event. Do not fabricate, extend or backfill the period.

## Staging deployment and rollback

1. Check the Staging V2 project, checkout closure, receipt count and disabled release, enforcement, purchase binding and grace switches. Confirm the deployed lifecycle v8 and customer v1 sources match the saved baseline hashes below.
2. Apply install.sql as a single migration. Run verify.sql. Require private storage, restricted functions, zero windows, unchanged receipts and isolated controls.
3. For apple-sandbox-lifecycle, retain the original v8 files and JWT setting. Replace index.ts with receiver.ts and add recovery.ts. The included production-notification-http.ts is the exact Staging v8 handler. Use the existing notification-policy.ts. Apple signature verification authenticates this endpoint.
4. For apple-customer-sandbox retain v1 dependencies and JWT verification. Replace index.ts with customer.ts. Compare both deployed file sets with the reviewed sources and recheck verify.sql.
5. To disable the change, restore the original customer function first and lifecycle receiver second. Verify their original files, then apply disable.sql to remove only the added routines. Retain evidence and receipts. A redeployment after disabling requires a reviewed migration that reuses the retained table.

| Baseline | Supabase bundle SHA-256 |
| --- | --- |
| apple-sandbox-lifecycle v8 | b9e8e10550519c7e0500b21f28e2041e28c665bcaebf002d307863821ca57ae2 |
| apple-customer-sandbox v1 | 5422841ef7cfb2bd583bf39fdbd51b96793408e69086295e570d980edcf8b80a |

## Device acceptance

Use the [billing retry procedure](../README.md) with a fresh baseline and cutoff. Record the retry and recovery separately. After the signed recovery, reopen Membership with the original login, with checkout closed. Require a matching new receipt and Family automatically on the phone before the signed expiry. Run observe.sql to compare the latest failed period, recovery proof and receipt without consuming the proof. Compare the device claim timing as well. Matching signed times alone cannot identify which endpoint wrote the receipt. A manual recovery, ordinary renewal or phase alone cannot establish an automatic recovery pass. No live grace result is implied.
