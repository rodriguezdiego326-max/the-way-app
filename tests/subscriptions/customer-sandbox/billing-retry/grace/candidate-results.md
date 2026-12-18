# Family Monthly release checks · December 18, 2026

## Scope

The regular SOLAPATH app uses the Apple Sandbox and the designated Staging V2 account. The initial baseline was Build 362. The owner has since tested Build 363. The [candidate](https://github.com/rodriguezdiego326-max/the-way-app/commit/1ff01698b07b948e4496251b15e4531524dfa4e3) changes the isolated Membership screen and offline release SQL. The Build 363 sections below document the subsequent owner distribution and Staging-only changes. Production changes remain outside this record.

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

## Build 363 follow-up on December 18

The [owner-only delivery](delivery-363.json) passed the first Family check on the regular app. The previous period was still missing from the receipt history. After the [Staging repair](history-repair.md), the 06:45 Central screenshot showed Family and paused checkout. Staging recorded the missing 06:04:48 to 06:34:48 period at 06:45:41 Central. All 20 receipts matched distinct Apple events, with one current period. Its original end remained 07:04:48. See the [redacted result](gap-363.json) and [read-only check](check-gap-363.sql). The screenshot is associated with Build 363 by the device test instructions.

### Combined screen and ledger checks

The current check-candidate.sh run passed 552 subscription tests, 60 additional checks and 2 Python checks on each of the QA source and the delivered Build 363 source with the test and SQL changes applied locally. These totals include 16 new [screen scenarios](screen-cases.mjs). They connect the real membership screen and client to the HTTP handler and the combined in-memory PostgreSQL schema. Session, Apple verification outputs, StoreKit bridge and timer progression are simulated. The test clock overrides are confined to rolled-back local transactions. No Apple request or build was needed.

Both languages cover a fresh proof after an ordinary renewal, a rejected proof, delayed billing recovery, a verified grace deadline, a missing renewal signature, expiration, and both arrival orders for a late receipt. An older proof arriving first remains unfinished until the same series has a current successor and the app gets the proof again. A late receipt never extends that successor. The live ordering cannot be inferred from HTTP sizes alone.

### Open-screen ordinary renewal on Build 363

**Passed for the regular app in Sandbox.** The owner reported that Family stayed visible and purchases remained paused. The Apple renewal reached Staging about 45 seconds before the original 07:04:48 Central paid end. The new paid period starts exactly at that boundary. Staging recorded it 3.47 seconds later and reported Family through 07:34:48. All 21 receipts matched distinct events. One was active and checkout remained closed.

[Read-only query](rollover-363.sql) · [Redacted observation](rollover-363.json)

The observation covers the visible result and the two adjacent paid intervals. Request metadata alone cannot establish which callback ran or rule out a momentary server response of Free before the receipt arrived. A normal renewal cannot establish recovery from a failed renewal or an Apple grace deadline.

### Delayed refund on Build 363

**Passed for the regular app in Sandbox.** The owner saw the pending message at 07:16 Central with Family still active, checkout closed and the duplicate refund button hidden. The renewal-status change and the unlinked request for usage information were insufficient to remove the plan.

Staging received a signed REFUND for this same renewal at 07:23:52, approximately 10 minutes 56 seconds before the scheduled 07:34:48 end. The authenticated plan was Free at 07:23:59. Thirteen successful status-sized requests arrived at roughly 31-second intervals from 07:17:52 to 07:24:06. The owner reported the change to Free during the hands-off check. Staging still showed Free with checkout closed at 07:25:43. No extra receipt was recorded. The timing is consistent with polling, but the request metadata cannot prove the exact callback or screen transition time.

[Period check](refund-363.sql) · [Redacted server and iPhone evidence](refund-363.json) · [Receipt history](history.sql)

Two distinct receipts now have signed refunds. At the last check, the previous refunded receipt was flagged invalidated, while the new one was still inside its paid dates and lacked the separate device flag. The signed refund alone removed this period from the test plan. The unexpired receipt count is a date-based check and cannot establish access. Queue completion, separate revocation and a production entitlement remain independent.

The updated suite passed 569 subscription checks, 60 additional checks and two Python checks per environment with no skips. The six added English and Spanish scenarios deliver a delayed refund, return from the background after the 20-check limit, and let the original period expire without a decision. One additional history test distinguishes an unrelated refund from a matching one and subsequent invalidation. The Apple verifier and device are simulated in those tests.

### Grace test eligibility after the refund

The read-only grace check now rejects a refunded period even when its scheduled end is in the future and the separate device flag is still false. The live check returned stop_refund_or_revocation on the same period after the server and phone showed Free. Five added cases cover refund, reversal, revocation, early expiry and early retry. Both source sets passed 574 subscription checks, 60 additional checks and two Python checks each, with no skips. These are diagnostic and test changes only.

### Grace rehearsal and post-refund observation

**Offline rehearsal passed. Live grace is still unverified.** Each local run passed 599 subscription checks, 60 additional checks and two Python checks. The two runs covered the QA branch and the Build 363 source with the same new tests and read-only diagnostics. The 25 added cases include seven full screen paths in each language and 11 evidence checks. Eight of those evidence checks failed on the earlier reports. The corrections are confined to read-only diagnostics. They cannot change the customer's plan.

A matched recovery is now rejected as current when a later event ended that payment, another receipt has superseded it, the original is invalidated, the grace failure is ambiguous or the test controls are unsafe. An unclassified failure cannot qualify as an eligible starting period. The [screen tests](grace-screen.mjs) include equal grace and recovered end times, an expired grace interval with a subsequent recovery, revocation and no recovery. These tests use simulated Apple evidence.

The Staging plan was Free both before and after the refunded 07:04:48 Central period reached its scheduled 07:34:48 end. The matched receipt count remained 21, checkout stayed paused, and the number of unexpired receipts dropped from one to zero. This verifies the server state at both checks. A separate expiry notification was not present in those samples. See the [redacted results](grace-rehearsal-363.json).

The [configuration record](deployment.json) confirms Sandbox opt-in at 04:52:33 Central on December 18. For the next supervised test, allow the full [Apple change window](https://developer.apple.com/help/app-store-connect/manage-subscriptions/enable-billing-grace-period-for-auto-renewable-subscriptions/) through 04:52:33 Central on December 19. This is a testing recommendation. Apple did not return the renewal type or duration. If an eligible paid renewal again produces ordinary retry, inspect the Apple configuration before repeating it.

### Grace deadline and notification backlog rehearsal

Five new offline tests initially failed when the last grace observation was less than five minutes old and the signed deadline had just passed. Access had closed correctly, but the planner and queue deferred the next check. Both now use the earlier of the normal five-minute check and the verified deadline for the latest observation. Disabled policy and superseded evidence cannot accelerate the check. Execution still depends on worker scheduling, queue capacity and existing backoff.

With a simulated missed notification, the first available worker run verified the renewal and restored the existing Family seat. Retry, refund and an Apple outage left both users without paid access. No duplicate seat or job was created. The fixture also checks held leases, review, expired evidence and helper permissions.

Two additional tests exposed a misleading empty-queue response. With six renewal notices, the worker now reports `batch_limit` after five, leaves the sixth untouched, then completes it on the next run. The same limit applies to notices with no bound owner. Refresh errors retain priority.

The [offline suite](check-candidate.sh) passed in the candidate and again with the Build 363 client source substituted locally. Each run passed 610 subscription checks, 60 Apple and Membership checks and two signing checks. The coordinator also passed strict TypeScript checking. These are local simulations with no deployment or new Apple evidence.

### Refund replay and reversal rehearsal

A later lookup could restore a refunded transaction when the transaction signature tied the revocation timestamp. The grace path also rejected every subsequent version of a refunded transaction. Six offline cases reproduced these issues before the fix.

The candidate treats a notification as a prompt to verify the current subscription. A signed revocation overrides a conflicting active status. To restore the same transaction, the ledger requires a verified eligible transaction signed after the last revocation. Grace also requires newer signed renewal evidence and all existing policy checks. This is a conservative local rule for ambiguous evidence. A distinct renewal can qualify independently. See Apple’s [notification types](https://developer.apple.com/documentation/appstoreservernotifications/notificationtype) and [notification timestamp guidance](https://developer.apple.com/documentation/appstoreservernotifications/signeddate).

The isolated run passed 14 new checks, including duplicate and late notices, a second refund, an intervening denial, retry after a conflict, Restore with an old receipt, and expiry without payment. The reversal preserved the paid end and original Family seat. Strict TypeScript checks passed for the coordinator and purchase binding. The full suite passed 624 subscription, 60 Apple and Membership, and two signing checks in each of the candidate and the local Build 363 client configuration. Apple responses were simulated. No device reversal, deployment or production data change was involved.

### Family seat continuity and account changes

The release candidate treats a seat as consent between two continuous household memberships. Leaving, changing the household or account, or changing roles retires both pending and accepted invitations for that relationship. The old record stays revoked even if the identifiers are reused. Both parties stop seeing it in their active lists. A replacement adult still needs current eligibility and must accept a new invitation. Ordinary edits, temporary holds and billing retry leave consent intact. The same seat can resume when eligibility and payment recover.

Eight new Family scenarios failed before this change. Local tests now cover departure by either party during grace, rejoining, membership changes, replacement, recovery, private trigger permissions and preserved Ask usage. The existing invitation management checks run while both members still belong to the household. The departure test separately checks that a previously accepted invitation disappears from both lists.

The API now checks the original authenticated account and session again before changing seats or writing receipts and before returning a plan, seat information or a transaction acknowledgement. If a write completes during sign-out, the saved result remains with the original account. The response withholds the identifier and a receipt can be retried. These checks are separate from the database write and cannot cancel a write already in progress. The local tests include parallel accounts, a new session for the same account, an unavailable session lookup, and sign-out during Apple verification.

The production checkout client checks the initiating account when the Apple sheet returns and after the final native acknowledgement. The simulated cancellation, pending and final completion cases previously returned a result to the wrong active account. An already completed native finish is never repeated by the check.

Both offline runs passed 711 checks each, including 645 subscription checks, 64 Apple and Membership checks and two signing checks. One run used the candidate throughout. The other used the same candidate changes with the Build 363 Sandbox client and Membership screen substituted locally. The checkout client, subscription handler, coordinator and purchase binding passed strict TypeScript checks. No new binary, hosted release, live StoreKit event or physical test was part of this rehearsal.

### Plan switches, pending purchases and temporary lookup failures

The offline release candidate now distinguishes a verified receipt from a change in the current plan. A pending or uncertain checkout keeps both purchase buttons disabled on the open Membership screen. A receipt for the existing plan cannot by itself confirm a switch to another tier. A new plan appears only when the service returns it. The screen offers Check receipts and Restore when billing is available, and it never starts a purchase during recovery.

The checkout review is local to the mounted screen. It clears when the requested tier change is confirmed. A pending change between monthly and annual billing on the same tier cannot be inferred from the tier alone. The member can check Apple subscription management for dates. Closing the screen discards this local review and opening it again fetches status. No cross-session protection is claimed.

Fourteen checks initially failed across the status client and bilingual UI. A failed or malformed plan lookup now displays a retry message instead of the launch preview. The explicit release lock and checkout pause remain separate. Recovery tests cover cancelled purchases, partial receipts, an outage during a pending change, and a checkout pause coinciding with a downgrade.

The database rehearsal covered eight transitions between Personal Plus and Family, using both billing intervals and checking the active product during grace and after renewal. A separate Personal Plus purchase retained its own access and usage when the Family plan was refunded, downgraded or left. Switching plans did not reset the daily Ask allowance.

Both offline runs passed 746 checks each, including 657 subscription checks, 87 Apple and Membership checks and two signing configuration tests. One used the candidate throughout. The other substituted the Build 363 Sandbox client and Sandbox Membership screen with the same candidate release code. The updated client and Membership screen passed strict TypeScript checking. The runs used simulated Apple responses and no device, upload or deployment.

### Checkout review across app restarts

The earlier screen-only limitation is superseded for the iOS release candidate. Before handing off to the Apple sheet, the client writes and reads back a device-only reminder under an account-specific key. It records a random attempt ID, target tier, whether this is a tier change and a review state. It stores no receipt, signed transaction, token, Apple transaction ID or raw account ID. A reminder never changes paid access.

A fresh login to the same account reloads an unresolved reminder. A different account gets its own independent check. A cancelled sheet removes its reminder. The client checks for a verified change to the requested tier, and a receipt for the existing tier cannot resolve a pending billing interval change. A delayed response from before the attempt cannot clear it. Storage failures block another checkout without disabling the existing plan or receipt recovery.

When the member has independently established that nothing is pending, the English and Spanish screens offer a way to clear the reminder. Check receipts or Restore must first finish without unresolved records. Open Manage Apple subscriptions, review the reminder and explicitly confirm. Opening the link does not establish the Apple result. Clearing the reminder only removes that device record. It cannot buy, cancel, enable checkout or override a pause.

The first ten added persistence tests failed before the change. Both full offline runs passed 768 checks each, with 657 subscription, 109 Apple and Membership, and two signing checks. One used the candidate throughout and one substituted the Build 363 Sandbox client and Sandbox Membership screen. Strict TypeScript checks passed. Three additional simulated Staging responses (Family, Free during recheck and Free after expiry) left customer billing closed and opened zero Apple purchase sheets.

The tests recreated the client using a shared mock store and simulated the native storage adapter. They do not establish real Keychain persistence after a force-quit, behavior on another device or protection after storage loss. Test those device transitions in a suitable future internal build. No live Apple request, product change, distribution or deployment was performed.

### Automatic recovery of unfinished purchases

In the regular iOS release candidate, sign-in, returning to the foreground and StoreKit updates can trigger a check for unfinished purchases. The native release switch remains off. When enabled, the check requires the same signed-in account and the server's permission to reconcile. It never starts a purchase or opens an Apple sync prompt. Apple updates trigger a fresh read and cannot grant a plan. Membership refreshes from the service in English and Spanish.

Recovery waits for an active checkout or manual check. Repeated copies of a receipt are checked once per batch. Conflicting copies remain unfinished while independent receipts can proceed. A successful finish requires server confirmation for the matching transaction. Automatic checks remember up to 100 completed IDs for the active login. An interrupted check can retry on a later foreground event, Apple update or manual check.

All 94 focused checks passed. Both full offline runs passed 788 checks each (657 subscription, 129 Apple and Membership, two signing). The comparison initially caught a Build 362 marker copied into the local Build 363 test directory. Applying only the recovery changes to the original 363 Swift source preserved its marker and passed the unchanged checks. Targeted TypeScript checks passed. The Swift bridge had source checks only. Native compilation and device tests of delayed approval, relaunch and account changes remain open for an appropriate internal build. No binary, distribution or live settings changed.

### Unfinished purchases before checkout and recovery after an outage

An eligible checkout now inspects the signed-in user's verified unfinished StoreKit transactions even if this installation has no saved reminder. The screen keeps the server plan visible when the queue is unreadable or has outstanding work. Both paid tiers stay locked and the receipt and Restore controls remain available. A purchase tap checks again and rechecks the server pause before opening checkout. A StoreKit update observed during that check or while saving the reminder invalidates the earlier queue result. The client abandons the attempt before calling the native purchase method and lets recovery handle the update.

Status, claim and passive queue reads each have a 15-second client deadline. The deadline does not cancel an in-flight server write. After a claim timeout the remaining receipts stay unresolved until a fresh check. A late response cannot independently finish a transaction. Interactive Apple sheets and native completion do not use this deadline. A visible signed-in session can retry after an online event. It never requests a sync on reconnect.

The combined screen and client tests reproduced a stale receipt warning after service recovery in English and Spanish. They now check that the warning clears when the service confirms Family, a concurrent checkout pause is respected and the sheet and sync counts remain zero. A separate test caught an update arriving during reminder storage and confirms that only the actual receipt is submitted.

Both offline runs passed 809 checks each (657 subscription, 150 Apple and Membership, two signing), including 21 new tests. One used the QA candidate and one used the Build 363 Sandbox client, screen and build marker with the same candidate changes. Targeted TypeScript checks passed. The tests simulated Apple, network status and storage. The deadline tests used an accelerated clock. They do not establish event delivery or timing on a real device, or cover an update arriving after the native purchase call starts. No live configuration, build, purchase or entitlement changed.

### StoreKit handoff, plan changes and grace evidence

The iOS candidate rechecks the unfinished queue and the Apple update counter after product lookup. When an update interrupts checkout before the sheet, the app clears only the unsent attempt and explains the interruption in English or Spanish. It records a finish for duplicate suppression only when the bridge reports finishing the exact transaction. A server-verified entitlement may already be absent from the queue. An absent item remains eligible for a future scan. Malformed and mismatched replies leave work unresolved.

While an enabled Membership screen is visible and idle, it checks the plan every minute without reloading prices or requesting Apple sync. Hidden screens, manual actions and newer responses invalidate earlier checks. An older plan lookup cannot clear the current reminder. Expiry, recovery and a resumed checkout update the visible controls. The regular release switch remains off.

Eight new simulations reproduced misleading precheck or recovery reports. The read-only diagnostics now flag a conflicting subscription, expiration or revocation on the same series and reject ambiguous starting receipts. Tests preserve early ordinary renewals and older events that predate the new period. The service's plan logic was unchanged.

At 13:14 Central on December 18, the revised Staging V2 observation still excluded the refunded period and the recovery report returned no qualifying row. All 21 receipts matched unique events in the history check. There were no signed grace deadlines and no open checkout windows. The separate Staging billing monitor matched Free with no new alerts. These checks did not submit a receipt or change a setting.

Both offline configurations passed 845 checks each, with 667 subscription, 176 Apple and Membership, and two signing checks. Each passed targeted strict TypeScript validation. The second run used the [Build 363 Sandbox client and screen](https://github.com/rodriguezdiego326-max/the-way-app/commit/54b45dc919d4ec53b32e5f7b3b99a1cf4e2f951e) and preserved the 363 marker alongside candidate changes. The first full run identified an outdated test adapter that omitted a finish response. The revised rehearsal checks the queue and returns the exact ID only after the matching server acknowledgement.

Swift checks inspected source only. Native compilation, real StoreKit timing and physical validation of this candidate remain open. The installed Build 363 is unchanged. No upload or production deployment was performed.

### Preserve purchase reminders across sign-out failures

The session and checkout adapters use separate keys under the same plugin prefix. When session deletion failed, the fallback could clear every key under that prefix, including pending reminders for other accounts. A silent deletion failure could also leave a session behind. Session cleanup now verifies removal and retries only that key once. If removal remains unconfirmed, it reports a generic error without device details.

Three new tests failed on the old adapter. Four adapter cases now cover transient errors, permanent errors, silent failures and already absent keys. A fifth test exercises the installed Supabase sign-out client and Capacitor web adapter with simulated local storage and a fake logout endpoint. It checks session, user and verifier removal and preserves two distinct account reminders during ordinary logout, retry and recovery after a persistent failure.

Each offline configuration passed 850 checks (667 subscription, 181 Apple and Membership, two signing), with zero skips. Targeted strict TypeScript validation passed. Native Keychain behavior still needs a device check. On the next appropriate internal candidate, verify that sign-out and relaunch cannot show another account’s reminder, then sign back in as the original owner and verify the pending reminder still prevents a duplicate checkout. Use simulated pending evidence for this check.

### Confirm sign-out before returning to Welcome

The regular app now unmounts private screens and stops automatic purchase recovery as soon as sign-out begins. It checks the session before requesting sign-out and confirms its removal before returning to Welcome. A returned service error, storage exception or unchanged session shows a retry action. The old account cannot restart recovery through an intervening token refresh. A different login during cleanup cancels the previous attempt. The offline reader returns to the retry screen without reopening the prior profile.

All eight new English and Spanish app tests initially reproduced an active recovery listener during cleanup. They now pass through failure, retry, repeated taps, offline reading and account switching. These tests render the regular App component with simulated auth events, platform services and child screens. The retry screen is in memory. Restarting the app after a failed sign-out still requires independent device validation.

Both offline runs passed 858 checks each (667 subscription checks, 189 Apple and UI checks, two signing checks). The comparison preserves the Build 363 Sandbox client, screen and native marker. The updated regular entry point was bundled for tests. Strict TypeScript checking covered the Membership, billing and storage modules only. This result does not establish full normal-app compilation or device behavior.

### Unsigned StoreKit bridge qualification

[GitHub Actions run 50369778505](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50369778505) succeeded on [the isolated Build 363 source](https://github.com/rodriguezdiego326-max/the-way-app/commit/ebfd20f5e89f6184a69096682d77579df7323499). The Swift source matched the candidate with only its Sandbox build number changed from 362 to 363 before packaging. The test package preserved the production checkout lock.

The run passed 218 isolated checks with zero failures or skips. Xcode 26.3 (17C529) compiled both iPhoneOS 26.2 and iPhoneSimulator 26.2. The inspector confirmed unsigned packages and eight resources in each. The simulator launched the isolated sign-in screen in English and Spanish. This establishes native compilation of the updated bridge and isolated startup. The 218 checks overlap earlier coverage and are separate from the 858 local checks. The run did not sign in, initiate a payment, validate the regular app UI or change the owner's installed build.

### Restart protection and purchase reminders after account deletion

[Source 118dc99](https://github.com/rodriguezdiego326-max/the-way-app/commit/118dc99bcadb599cfbc8fec30a7bcdf7b84de688) passed [the regular app checks](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50373414081) with 877 offline checks. Six restart cases and six deletion cases failed before the fixes. Ten restart scenarios across English and Spanish and nine deletion scenarios now cover these paths.

- An interrupted sign-out records a device-local digest of the account ID. When that account returns, the app shows a retry screen before opening private content or starting billing recovery. A different account can continue. Protection across a restart depends on Web Crypto and available local storage.
- After confirmed server deletion, the client removes only the deleted account’s purchase reminder and checks that removal succeeded. If storage is locked or silently fails, the device retries cleanup without another server deletion. It checks the current session again before signing out.
- At 118dc99 the deletion retry queue lived in memory. See the later [restart verification](#device-cleanup-after-confirmed-deletion). A forced exit between server success and reminder removal can leave a reminder behind. Verify that interruption path and secure storage on the signed candidate. Tests used simulated accounts and device storage.

### StoreKit price and trial checks

Six added checks failed on the previous candidate and passed after [the catalog changes](https://github.com/rodriguezdiego326-max/the-way-app/commit/1634c87e412a295113e2707c506e28bdd08a7916). A session change or authentication error discards the catalog. Duplicate product IDs and unusable prices disable the affected selections. Valid localized prices retain their original formatting. An explicit free offer, eligibility, a single seven-day period and enabled checkout are required for trial text with the selected renewal interval and price. The draft and customer cards avoid promising a second adult before household qualification.

[Submission preparation](../../../APP-STORE-SUBMISSION-DRAFT.md) covers all four regular products and both languages. Public help links opened on desktop. Subscription-specific support copy remains a draft. Verify signed customer screens, App Store fields, supported benefits and actual offer terms before publishing.

### Regular app validation for 1634c87

[GitHub Actions run 50374324019](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50374324019) checked out the exact catalog source. It passed full TypeScript checking, English and Spanish language checks, and the regular web bundle build with offline configuration. The output contained the expected regular billing client and excluded the customer Sandbox endpoint. The native checkout flags remained off. All 134 Bible and 67 cross-reference JSON files parsed and matched their source bytes.

All 883 checks passed (667 subscription, 214 Apple and UI, two signing tests). Both local runs also passed 883 each, one on the candidate and one retaining the Build 363 Sandbox client, screen and native marker. These are repeat runs of the same tests. Neither the web bundle nor the comparison establishes a signed iPhone result. The support copy was added afterward and the metadata check was repeated.

### Read-only Sandbox check at 13:44 Central

The staging watch returned QUIET with no new reviews. The fixture was Free with zero checkout windows and zero active periods. All 21 receipts matched uniquely. The most recent receipt remains excluded by the refund even though its separate invalidation flag is false. There were no grace notices or signed deadlines. The private reader, table and routine checks passed. The production switches stayed off in this fixture.

### Device cleanup after confirmed deletion

[Restart handling](https://github.com/rodriguezdiego326-max/the-way-app/commit/e549424521e826a3b01f1ede63db8b59904fff02) passed [920 automated checks](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50379183238). This supersedes the earlier memory-only retry design on iOS.

After a successful server response, the app saves only the closed account ID in a separate device-only Keychain entry. On restart it checks that entry before mounting private screens or starting purchase recovery. The offline Bible stays available. A failed or indeterminate server request never creates this entry. A local retry cannot call the account deletion endpoint. It rechecks the session after removing the purchase reminder and preserves a different login.

[Local cleanup verification](https://github.com/rodriguezdiego326-max/the-way-app/commit/cf4f661367f2da3ef27908f1dd03fa0cae62d70b) adds readback of deleted drafts, consent settings and transcription cleanup and recovery keys. Ten of the 15 new cache tests previously failed. The device retains the cleanup record on a reported failure. It checks shared navigation keys only for the matching session. The English and Spanish retry screens explain that server deletion succeeded.

[GitHub Actions run 50379579454](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50379579454) checked out cf4f661 and passed all 935 checks with no skips. The totals include 669 subscription and membership checks, 264 Apple and UI checks, and two signing configuration tests. These include 59 focused closure and retry cases. The same suite passed locally on the candidate and a comparison using the Build 363 Sandbox client, screen and build marker. The runs overlap. Full TypeScript, language checks, regular web packaging, disabled checkout flags, and source matching for 134 Bible and 67 cross-reference files passed in CI.

**Limit of the evidence.** Restart coverage begins once the Keychain entry has been saved. If iOS stops the process before that write, recovery cannot infer a successful server deletion. A failed write triggers an immediate attempt to remove the reminder with an in-memory fallback. The test harness recreated the JS modules and retained simulated storage. It exercised the actual React screens, client cleanup functions and storage adapter with simulated platform and service responses. No live account, Keychain or Apple purchase was used.

### Operations check at 14:12 Central

The Staging V2 watch returned QUIET and Free with zero new reviews or expired leases. The existing six quarantined notifications and three refresh reviews were left in place. All 21 receipts matched. No checkout window, active receipt, grace notice or signed deadline was present. The previous refund still excludes that receipt. Isolation, private reader, routine and table checks passed.

An aggregate read-only Storage check showed one private bucket, zero object rows, no orphaned object rows and row-level security on both metadata tables. This matches the empty inventory in the [previous database restore](../../../release-host/STAGING-RECOVERY-20261217.md). No nonempty files were available to validate file restoration.

### Remaining physical checks

1. Keep tester renewals on between tests. Use a new eligible Sandbox period after the grace configuration window. Require a signed deadline and a device result after the original paid end. Check recovery during grace separately from expiration without payment. The previous failure was an ordinary retry.
2. The delayed checks after expiration are separate from refund polling. Their live assessment requires a delayed recovery notice on a new verified period. Neither the earlier ordinary renewal nor this refund established that result.
3. On a later signed customer candidate containing these changes, use a disposable test account and a safe test interruption after the confirmed Keychain write. Verify restart, offline reading during a retry, cleanup of only the original account and no duplicate server request. Check both languages and a second test login. Build 363 predates these changes. Never use the grace tester or a real customer account for this deletion check.
