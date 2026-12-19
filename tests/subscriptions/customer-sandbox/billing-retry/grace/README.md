# Family Monthly billing grace on Staging V2

The owner-only test plan can retain Family during an Apple-signed grace interval. Checkout, production billing, purchase binding, production grace and feature enforcement remain disabled. The customer test response always returns grantsAccess false. No other user, product or app receives a grace benefit through this path.

The receiver uses the v9 files with recovery.ts replaced and grace.ts added. It verifies the outer notification, transaction and signed renewal from the same envelope. A paid, unrevoked Family Monthly purchase must match the designated owner and existing receipt. Status 4, the grace subtype, matching renewal date and a verified gracePeriodExpiresDate are required. The two-hour Sandbox ceiling is only a rejection limit. No duration is added locally. The private table stores event and receipt references, renewal signing time and deadline. A grace notification cannot create a purchase receipt.

The existing authenticated status routine tries the verified successor first. If it has none and the paid receipt has expired, it checks the signed deadline. An expiration, refund, revocation, conflicting event or newer receipt can close grace earlier. The existing customer endpoint remains v2. The Build 363 screen shows the plan. A visible Family label alone cannot distinguish grace from the original period or a new payment.

## Validation

```sh
node --import ./tests/subscriptions/offline-network-guard.mjs --test --test-concurrency=3 tests/subscriptions/{customer-sandbox*,apple-sandbox-review-ui,billing-grace-policy,entitlement-policy,production-notification-worker,notification-policy,notification-inbox}.test.mjs tests/subscriptions/customer-sandbox/{*.test.mjs,billing-retry/*.test.mjs,billing-retry/recovery/*.test.mjs,billing-retry/grace/*.test.mjs,expired-recovery/*.test.mjs,delivery/*.test.mjs,ios/*.test.mjs}
```

The run includes the original recovery suite on both schemas. Apple verifier inputs are synthetic. No offline result establishes a live Apple pass.

Use install.sql atomically on Staging V2, then verify.sql to check private storage, service-only write paths, account isolation and receipt counts. Verify the published receiver matches the reviewed sources. For rollback, revert to v9 and use disable.sql once all signed deadlines have passed. Preserve historical evidence.

## Build 363 grace rehearsal

Run `bash tests/subscriptions/customer-sandbox/billing-retry/grace/check-candidate.sh` from the root. The [screen rehearsal](grace-screen.mjs) advances the in-memory clock through the original paid end. The same customer screen, HTTP handlers, notification classifier and database routines run in English and Spanish. The simulated Apple verifier, session and StoreKit bridge never contact Apple. Clock changes are limited to the test process and its rolled-back database transaction.

* Confirm no grant before the verified evidence arrives. A late grace notice can restore Family on a scheduled status check. A replay cannot create an extra receipt.
* During grace, require the verified payment proof and one new receipt. A payment can end exactly when grace would have ended, so even the plan and expiration together cannot prove recovery.
* At the signed deadline without payment, require Free, even if the expiration event is late. Check that a subsequent recovery can restore Family and that revocation can remove it.
* The [read-only recovery check](follow-grace.sql) excludes a superseded or ended successor, conflicting failures, invalidation and open checkout. Run it alongside [observe.sql](observe.sql) and the authenticated plan. Do not treat a missing row as a pass.

## Reading recovery history

[Recovery history](history.sql) separates a paired receipt from proof that a particular failed renewal led to its successor. The Staging V2 proof table arrived at 10:23:48 UTC on December 18, 2026. The report uses server receipt time for this boundary.

| Field | Meaning |
| --- | --- |
| `recoveries_before_tracking` | An earlier recovery with a paired receipt and no separate proof. Keep it in history and exclude it from proof passes. |
| `proof_matches` | The receipt has the verified successor timestamps and a prior failure on the same series. |
| `recovery_proofs_pending` | A proof is present but its receipt is still missing. Check again after normal authenticated recovery. |
| `recovery_proofs_missing` | Proof is absent at or after the start of tracking. Review the receiver and notification before proceeding. |
| `recovery_proofs_inconsistent` | The evidence conflicts with the event, receipt or preceding failure. Preserve it for review. |

Pause interpretation on `review_recovery_proof`. Never reconstruct a missing signed proof from a timestamp. The [queued-event report](queued-events.sql) counts Sandbox notifications by type and links them to this owner's Family Monthly receipts without leasing work. An event can contribute evidence while remaining queued. The production worker queue is separate.

On December 18 all 29 queued Sandbox events matched a receipt and none had been claimed or attempted. The three recoveries comprised two verified proof matches and one receipt from before tracking. No new proof was pending, missing or inconsistent. This check did not verify Apple billing grace.

## Physical check

The [original Sandbox opt-in](grace-rehearsal-363.json) was followed by a separate eligibility change. On December 19, the owner’s saved overview showed **Only Paid-to-Paid Renewals** and **Only Sandbox Environment**. The editor showed 3 days but the saved overview left the duration blank. Use the tester rate for Sandbox timing and the signed deadline for actual access. The refunded December 18 receipt cannot be reused.

For the next Build 363 check use **December 20, 2026 at 07:46 Central (13:46 UTC)**. This allows 24 hours from observing the saved eligibility setting on December 19, rounded up to the next minute. The exact save time is unknown. A later change requires a new check. Keep renewals on and checkout paused. The time alone never proves grace or authorizes checkout.

To compare the regular paid status with the preflight at one database timestamp, run the first command below. Execute its SQL only on Staging V2. Pipe the single returned JSON object to the second command. The query checks the designated fixture and one active login, supplies no recovery proof and returns no user, transaction or session identifiers.

```sh
node tests/subscriptions/customer-sandbox/billing-retry/grace/post-window-363.mjs
node tests/subscriptions/customer-sandbox/billing-retry/grace/post-window-363.mjs --compare < row.json
```

- `old_period_excluded_compare_free_on_phone` requires a matching invalidated refund, no newer period since the cutoff, no current receipt and paused Free. Compare with the automatic phone display. This closes only the old refund check.
- `compare_phone_and_apple_configuration` requires a fresh Family period and matching paid end. Check the same account on the phone and read the actual grace settings before any supervised renewal test.
- `follow_signed_grace_separately` requires a matching live deadline. Use the grace procedure below. The paid reader alone cannot establish effective access.
- For all other results, leave checkout paused and resolve the wait, session or conflicting evidence. No result authorizes a purchase or a settings change.

Generate the [one-statement preflight](preflight-363.mjs) from the repository root and run the printed read-only transaction on Staging V2. It combines [verify.sql](verify.sql), [observe.sql](observe.sql) and [history.sql](history.sql) at one database timestamp.

```sh
node tests/subscriptions/customer-sandbox/billing-retry/grace/preflight-363.mjs
```

The [combined Staging report](../../../release-host/staging-release-snapshot.mjs) includes the same regular-app preflight under `regular_363`. Use the standalone preflight for the tracker input. The separate `staging_monitor` field reports the dedicated Staging app and cannot establish what regular Build 363 should show.

Only `compare_with_device_and_apple_settings` identifies a fresh paid baseline for comparison. It does not certify eligibility or change renewals. `wait_for_window` means leave the tester alone. `follow_existing_grace` directs the operator to follow the existing signed interval. Stop for other results and inspect the three reports. These reports are read-only. Check that there is one current eligible receipt, the settings are isolated, the checkout window is closed and the observation is `before_paid_end`. Compare the payment time and end with the same account's authenticated status. A different subscription event may already have removed access even if the receipt looks current. Stop for `review_series_conflict`, `ambiguous`, missing results or conflicting evidence. An early ordinary renewal alone cannot prove a new period.

Verify the regular app's [App Store Connect configuration](https://developer.apple.com/help/app-store-connect/manage-subscriptions/enable-billing-grace-period-for-auto-renewable-subscriptions). Test only in Sandbox with paid renewals. Keep all production settings untouched. Apple applies this setting to all auto-renewable subscriptions in that app. The [tester rate](https://developer.apple.com/help/app-store-connect/test-in-app-purchases/manage-sandbox-apple-account-settings) controls Sandbox timing.

1. Verify Family on the designated account with checkout paused, then pin the same current paid end and receipt count using [observe.sql](observe.sql). A future scheduled end by itself cannot establish eligibility. A matching refund, reversal or revocation stops the check even if the receipt flag has not changed. Resolve early failure or expiry notices before attempting the test. Keep renewals on if the period is ineligible. The [Build 363 refund](refund-363.json) removed the 07:04:48 Central period from consideration.
2. Switch off renewals on the dedicated Sandbox tester before renewal. Keep the switch off only for the agreed test interval. Restore it immediately if interrupted.
3. Require signed_grace_active after the original paid end and verify Family automatically on the iPhone. Do not accept an ordinary retry, an unverified notice, a pre-expiry screenshot or a new payment as evidence of grace.
4. Turn renewals back on. Verify a signed successor and automatic Family on the same account. To test an unrecovered expiration separately, observe the signed deadline and Free before re-enabling renewals. Track each result separately. No manual Restore, Verify, refund or repurchase.

Use follow-grace.sql to track recovery after the receipt changes. Check that prior_expiry equals the pinned paid end. This query never submits a proof. Track a pending signed payment, a receipt with matching signed times and the device response separately. A receipt from another path or a conflicting event needs investigation. Recheck verify.sql for isolation and checkout controls.

### Compare the same Build 363 paid period

After the waiting window, check the Apple settings and the iPhone separately. Use
`node preflight-363.mjs` to generate the read-only query for Staging V2. Save
only its single sanitized row in a temporary local JSON file when it returns
`compare_with_device_and_apple_settings` and the device agrees. Never enter
an account ID, transaction ID or signed payload. Keep that original row unchanged.

From this directory run `node track-period-363.mjs < baseline.json` to generate
the follow-up query. Run the SQL read-only against the same environment. It matches
both original timestamps, checks receipt count and compares any successor with
the signed deadline. A missing row, multiple rows, review or stop result leaves
the test inconclusive. A notice alone cannot establish recovery. Record the
automatic iPhone display and time independently before using any manual controls.
A late recovery cannot satisfy the within-grace test. Discard the temporary row
after recording the sanitized result.

If the tracker returns `review_expiry_timing`, the signed end event conflicts
with the deadline or the observation time. Keep the result open even if the
phone already shows Free. Compare the signed event time, deadline and first
automatic transition. A signed deadline can elapse without an expiry push.
Record that case separately from notification delivery.

### Comparing a screen observation

Use the exact UTC timestamps in the preflight row. The tracker preserves up to
six fractional digits. A pin before purchase or at the paid end is invalid.

- Record the first automatic plan and its observation time before using any controls. If the phone clock cannot distinguish the boundary, leave the timing unresolved.
- Use the same period's fresh report. Compare only if `expected_automatic_plan` is present, starting at `compare_from` inclusive and ending at `compare_before` exclusive. Do not extrapolate beyond `checked_at`. For Free, a null upper bound means to compare only through this check. Rerun after a later event or plan change.
- For Family during grace, start at the later of the original paid end and server receipt of the grace notification. If that notification reached the server at or after the signed deadline, `review_grace_delivery` leaves the transition unverified.
- For a recovery, wait until the service has received the grace and recovery notifications and recorded the new receipt. The comparison can begin only after all three are available and the purchase and signature times have been reached. A later Family observation alone cannot establish uninterrupted access. Keep the observation during grace as separate evidence.
- `expiry_notices` counts matching signed expiration notices for this transaction at or after its grace deadline through this check. Zero leaves delivery unconfirmed even if the phone and server both went to Free. Review duplicate notices separately.

A match describes only that observation. A stop or review result supplies no plan to compare. Never infer an iPhone result from SQL.

### Check a timed observation locally

Use `node compare-phone-363.mjs` in this directory with a single JSON object on standard input. Put the fresh, sanitized tracker row under `tracker`. Under `phone`, provide these values from the supervised check.

| Field | Value |
| --- | --- |
| `build`, `app` | 363 and `"regular"` |
| `plan` | `"family"` or `"free"` as actually displayed |
| `automatic`, `sameAccount`, `checkoutPaused` | Boolean observations for this exact check |
| `earliest`, `latest` | Earliest and latest possible UTC observation times, including uncertainty. Use ISO timestamps with seconds and a Z suffix. |

Record the display first. Then refresh the tracker report for the original period. Never invent a precise timestamp from a message that only gives a minute. Use a fresh report that includes `failure_seen` and, for recovery, `recovery_seen` and `successor_recorded`. Both ends of the observation range must fit inside the verified interval and be no later than the report. A manual refresh, a build mismatch, a conflicting period, duplicate expiry notices or an uncertain boundary leaves the comparison open.

A `matches_observation` result covers that single display. Record `expiryNoticeObserved` independently. A `plan_mismatch` needs review before any manual recovery. A late recovery cannot establish recovery within grace. Keep the Apple settings check, eligibility, continuity and second unpaid period separate. Never include a login, account token, screenshot or transaction in the input.
