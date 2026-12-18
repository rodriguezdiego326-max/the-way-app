# One missing Family Monthly renewal

On Build 363 the regular app displayed Family with purchases paused. Staging received the current receipt while the previous renewal notice still had no receipt. A rejection and a successful claim occurred close together. The HTTP codes alone cannot identify either transaction.

## Scope

Use history-apply.sql on Staging V2 with the combined recovery and grace schema and all checkout windows closed. It replaces one branch of the service-only receipt function. The existing Sandbox verifier must authenticate the session, verify the device signature and check the bundle, account, product and ownership before invoking the ledger. A status read or server notice alone cannot fill a historical gap.

Only the immediately preceding expired 30-minute Family Monthly interval may be recorded. The existing receipts must bracket it on the same account, product and series. The next receipt must already be current and the status must already be Family with checkout paused. Require a single matching ordinary renewal notice signed up to 90 seconds before the period. Conflicts, recovery notices and expired successors cannot qualify. A duplicate goes through the unchanged replay path.

The native app submits unfinished transactions and current entitlements on foreground. The order is unspecified. If the earlier proof arrives before the successor is recorded, the app can try the older one again on a later foreground. No new purchase, manual restore or altered tester setting is required. A missing device proof stays missing.

## Verification and rollback

Run check-candidate.sh from the repository root. The synthetic tests in history-cases.mjs use the HTTP handler, PostgreSQL routines, replay and rollback. Compare history.sql, follow-363.sql and verify.sql with the pre-change snapshot. Require an exact match to the pending renewal, the same active plan and paid end, unchanged checkout and no duplicate. Never infer a signed grace period from an ordinary renewal.

Use history-revert.sql on the same guarded schema to restore the previous function body. It leaves receipts and notifications intact.
