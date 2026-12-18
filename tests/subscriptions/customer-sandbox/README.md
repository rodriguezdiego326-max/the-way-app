# Customer-bundle Sandbox integration

December 17, 2026 · Staging V2 only · checkout paused

This client exercises Apple Sandbox transactions for the regular iOS bundle `com.rfgforge.solapath` using the designated synthetic Staging account. The displayed test plan has no authority over paid services. Build 355 uses a different bundle and remains unchanged.

## Installed service

The [server sources](https://github.com/rodriguezdiego326-max/the-way-app/commit/1c47493a60c2c5f764c7a1d3fcbc8878a948afe4) are installed on Staging V2 (`axlfbhiedcrefyffmfvs`). The new `apple-customer-sandbox` function is version 1 with gateway JWT verification enabled. Its seven files matched the repository on readback. Package index.ts and handler.ts beside the existing hosted-sandbox apple-verifier.mjs, appleRoot.ts, jwt-compat.ts and crypto-compat.ts and staging-host/staging-lock.ts. The nine previous functions were unchanged.

[install.sql](install.sql) was installed once within an explicit transaction after a rollback rehearsal. Do not apply it again on this host. It adds a private test receipt table and a checkout window table with RLS, a privileged private routine and a service-only public invoker. Neither ordinary clients nor anonymous callers may execute the database functions or read the tables. The active Auth session and designated account are checked before verification and again inside the write. The ledger stores transaction identifiers, product, times, account and invalidation status. No signed payloads or bearer tokens are retained. No test receipt existed at handoff.

The endpoint accepts only status or a signed transaction claim. It uses Apple's Sandbox signature verifier with the regular bundle and pinned Apple root. The client rechecks session and checkout immediately before a purchase. A durable record must match both product and transaction before native finish. An acknowledged receipt can still yield Free. Expired, revoked, upgraded and superseded periods cannot grant a test plan. The receiver can invalidate a period. Renewal needs a fresh verified transaction through an automatic check, Verify receipts or Restore. No automatic entitlement worker or production feature was enabled.

No window is open. The empty window table disables new checkout. A future authorized test can use a single bounded window of at most one hour. Remove that window to pause and reload status. Restore and unfinished transaction verification remain available. No app caller can open a window. A pause cannot cancel an Apple sheet already presented.

## Verification

- The [hosted rehearsal](rehearse.sql) passed before and after installation. It ran inside BEGIN and ended in ROLLBACK. Synthetic database inputs covered an invalid session, unrelated account, default pause, open, claim, paused Restore, duplicate, conflict, invalidation and replay. No Apple call was made. Run this only against an empty test ledger and empty window table.
- At 07:23 CST the RPC returned Free with checkout paused using the active fixture session under the service role. Both new tables were empty. The seven pre-existing Staging record sets matched across installation. The release gate stayed closed. Security and performance warnings were unchanged from baseline.
- Hosted checks returned 204 for the Capacitor preflight, 401 for missing credentials, and 401 for an anonymous key without a user. These checks did not authenticate a device user.
- 201 focused tests passed, including all four products with simulated StoreKit and Apple verification, interrupted storage, cross-account rejection, invalidating events, bilingual controls and build isolation. Client and server TypeScript checks passed. The isolated web build completed with the Staging publishable key. The existing [unsigned native plugin build](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50059444299) covers the unchanged Swift bridge only.

## Build and next device gate

Use the pinned Staging V2 origin in VITE_SUPABASE_URL and only its publishable key in VITE_CUSTOMER_SANDBOX_PUBLIC_KEY. Run `npx vite build --mode customer-sandbox --config vite.customer-sandbox.config.ts`. Inspect `dist-customer-sandbox`, which is intentionally separate from the ordinary web output. The test entry replaces normal startup, keeps Auth sessions in memory, and restricts connections to Staging V2. Relaunch requires a new Staging sign-in. Standard sync scripts rebuild the ordinary app, so verify the final native archive contains the isolated output before distribution.

### Candidate 356

[Unsigned native qualification](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50064250813) passed 54 offline tests and compiled both the device and simulator applications with Xcode 26.3 and SDK 26.2. Both packages passed the identity, disabled checkout flag, plugin, Staging origin and resource checks. The displayed name is SOLAPATH Sandbox. It uses the regular SOLAPATH bundle identifier, so a future TestFlight installation would replace the regular app on that device. Build 355 is a separate Staging installation.

The manual Codemagic workflow `solapath-customer-sandbox-sign-only` takes the full reviewed signing commit on `codex/subscription-checkout-pause`. It checks the qualified source, Xcode and both SDKs at 27.2. The [read-only inventory](ios/audience.mjs) verifies regular Apple app 6803636196 and checks for an existing build or pending upload. It counts automatic internal recipients and manual single-tester groups matching the established owner tester hash. Unknown or paginated results fail closed. No individual tester identifiers or email addresses appear in the report.

The [local export](ios/sign.sh) uses the isolated build, an internal-only export option and manual versioning. The [IPA verifier](ios/sign.py) checks app contents, Apple signing team, certificate, profile, entitlements and digest before collecting the package and receipt in Codemagic. There is no publishing step. Eight JavaScript checks and two Python checks for audience and signing behavior passed offline alongside the 54 client and receipt tests. These use synthetic inputs.

### Signed package verification before distribution

On December 17 at 12:43 p.m. Central, one [signing run](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50128947112) finished on [reviewed source 6a2ed18](https://github.com/rodriguezdiego326-max/the-way-app/commit/6a2ed183f2f2bcfd999c7c529c3a45764afe0fcf). Codemagic retained the internal-only 0.3.1 (356) IPA and its receipt. The signed iPhone package passed the Xcode 27.2 and iOS SDK 27.2 checks, profile and certificate checks, and all eight resource comparisons. [English and Spanish sign-in](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50065483787) rendered on the unsigned simulator build without credentials.

At 12:45 p.m. Central the [read-only archive check](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50129715177) hashed all 13,022,835 bytes of the stored IPA in memory and matched the receipt. The signing log's certificate match was informational. The package remains with Codemagic. No public download link was created.

| At signing, before the audience change | Verified value |
| --- | --- |
| Codemagic run | `6b242cd431fc09bae70eead7` |
| IPA | `SOLAPATH-Sandbox-356.ipa` |
| SHA-256 | `b7dce6b383a8737e39f4bcaae8fa88666f7de18cb0b899d4f5525d58db0eeed1` |
| Apple uploads | 0 |
| Regular app automatic groups | 1 |
| Distinct testers in automatic groups | 2 |
| Manual groups matching the owner alone | 0 |
| Physical device | Untested |

### Owner-only automatic distribution verified

At 1:05 p.m. Central on December 17 the [authorized audience run](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50133650084) verified the regular app had one automatic group with the owner as its only tester. The other tester now receives future builds by manual assignment through SOLAPATH Internal - Manual. All **172 active builds** were copied and the new membership was confirmed before removing only the old group membership. The final readback verified both memberships and both build lists. See the [redacted receipt](../evidence/CUSTOMER-356-AUDIENCE-20261217.json).

The [first run](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50132670509) stopped before writes because a Staging tester identifier could not confirm the regular app's owner. The [revised check](https://github.com/rodriguezdiego326-max/the-way-app/blob/acc801b81e539023f9eb56055e220c9a43fd6ff4/tests/subscriptions/customer-sandbox/audience/route.mjs) validates the pinned single owner in Staging and requires one exact email match within the regular group. It keeps email addresses in memory. [29 offline tests](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50133526978) covered identity ambiguity, stale reads, access preservation and incomplete changes. Staging membership was read only.

### Owner-only TestFlight delivery complete

On December 17 at 1:17 p.m. Central, the [delivery run](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50135147016) confirmed Apple accepted the existing signed IPA for regular SOLAPATH 0.3.1 (356). The [receipt](../evidence/CUSTOMER-356-TESTFLIGHT-20261217.json) records one upload attempt, VALID processing, INTERNAL_ONLY distribution and IN_BETA_TESTING status. The archive digest matched the signed record. The owner was the sole automatic recipient. No other group had this build and there were zero individual testers. The [16 offline delivery checks](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50134925362) and six controller checks passed.

Do not repeat the upload, add the manual group, or broaden automatic access while this package is available. The readback confirms TestFlight availability only. Notification receipt, installation, login and StoreKit behavior remain unverified.

### First physical check

Install 0.3.1 (356) under regular SOLAPATH in TestFlight. This replaces the regular app on the device. Leave SOLAPATH Staging 355 installed separately. Open SOLAPATH Sandbox, sign in with the designated Staging test account, and check for Test plan · Free, the paused purchases message, and four disabled price options for Personal Plus and Family, monthly and annual. Leave purchase, Verify receipts and Restore untouched.

The 1:13 p.m. Central read-only Staging check confirmed the designated account was configured, the customer Sandbox receipt ledger for this account was empty, no window was configured and the release gate was closed. A visible catalog does not establish StoreKit environment verification. Genuine receipts, Restore across relaunch, refunds, plan changes and live pause behavior remain open. Production checkout remains locked.

### Build 356 initial device evidence and diagnostic follow-up

December 17, 2026, Central time. The designated Staging account signed in successfully at 1:28 p.m. The device showed the internal Sandbox label, Free, purchases paused and both Personal Plus prices. The screenshot cut off the Family options. The four-price check remains open.

The tester confirmed that **Verify receipts** triggered the generic confirmation warning. Restore was not established by this result. Through 1:32:47 p.m., the Staging function logs after sign-in showed 13 successful status-sized POSTs and no receipt submissions. The account had zero customer Sandbox receipts and no checkout window was configured. This does not identify the failing operation or establish an Apple error code. Leave checkout paused. Collect the remaining prices by scrolling only. Avoid repeating the action on Build 356.

The follow-up source distinguishes Sandbox checks, app receipt refresh, receipt reading and Restore in both languages. It displays only a fixed operation label and an optional recognized StoreKit domain and short numeric code. No new telemetry or receipt logging was added. The change passed the focused TypeScript check and 56 offline tests. It is absent from the installed Build 356. Physical verification is pending.

[Unsigned iOS qualification](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50139988380/attempts/2) passed for [the diagnostic source](https://github.com/rodriguezdiego326-max/the-way-app/commit/e2d1d524d31e65a392067fb56ac45a9bf0a92ff2). The [first attempt](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50139988380/attempts/1) compiled both targets but could not confirm the English simulator sign-in labels. The unchanged rerun passed all 56 tests, both native package inspections and the English and Spanish simulator sign-in checks. No new signed build was uploaded. Receipt verification on the regular app remains open.

### Build 357 TestFlight availability

Apple's TestFlight notification confirmed the owner can test regular SOLAPATH 0.3.1 (357) on December 17 at 2:45 p.m. Central. The [unsigned iPhone and simulator checks](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50147797360) passed on the [exact candidate](https://github.com/rodriguezdiego326-max/the-way-app/commit/413702d759baf1972e3bc074c1fdb5297276fff1). See the [redacted record](../evidence/CUSTOMER-357-TESTFLIGHT-20261217.json).

The [delivery run](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50151582424) passed its owner-only preflight and accepted one upload. The subsequent Apple read failed with `invalid_row`. The notification confirms availability for the owner. It cannot establish the final tester list, device installation or StoreKit behavior. Do not repeat the upload. Keep checkout closed and leave memberships unchanged.

[The read-only checker](readback/apple.mjs) separates current assignment from the original delivery proof. Its `auditExisting357` entry point needs an authenticated Apple GET adapter. It can check current access independently without claiming historical continuity. It distinguishes invalid resource types, malformed identifiers and duplicate identifiers with fixed collection labels. The original failure lacks that detail. The 29 [offline checks](../customer-sandbox-readback.test.mjs) use synthetic responses. No new live Apple audit has run.

### Build 357 iPhone check

1. Install 357 under regular SOLAPATH in TestFlight. Leave Staging 355 alone. Sign in with the designated Staging test account.
2. Confirm the internal Sandbox label, Free and purchases paused before proceeding. Stop on any mismatch. Capture both Family prices and confirm that all four purchase buttons are disabled.
3. Tap **Verify receipts** once. Capture the exact result and any diagnostic code before leaving the app because returning to the foreground clears the notice. Do not tap Restore or any purchase option.

An empty result confirms that the lookup completed without an eligible receipt. A recorded receipt needs an independent Staging ledger check. A failure requires the displayed stage and code before further testing. None of these outcomes by itself clears a paid release.

### December 17 iPhone catalog result

The two 2:53 p.m. Central screenshots supplied for the Build 357 check show the signed-in Sandbox screen, internal-test notice, Free plan and paused purchases. All four prices are visible across the screenshots. The screen does not display the installed build number. No button interaction or receipt result is established by these images.

| Plan | Monthly | Annual |
| --- | ---: | ---: |
| Personal Plus | $5.99 | $49.99 |
| Family | $9.99 | $89.99 |

Staging V2 function logs from 2:49:05 through 2:54 p.m. Central showed three successful 19-byte status requests and no receipt submission. At 2:54:15 p.m. the fixture had zero receipts, no checkout window was configured and the Staging release gate was closed. Status requests alone cannot distinguish an empty lookup from a local failure. Capture the message above the Free card before switching apps. If already attempted, report that outcome without repeating the action. Leave Restore and purchases untouched.

### Build 357 receipt lookup and 358 candidate

On December 17 at 2:55 p.m. Central, the iPhone displayed **Apple app receipt refresh failed. (SKInternalErrorDomain:14)** on the Verify receipts path. The client reports this stage when the fallback `AppTransaction.refresh()` fails. It stops before the transaction reader. The screenshot does not identify why Apple returned the error. From 2:54 through 2:56:10 p.m. Central, Staging V2 recorded three successful status-sized requests to the isolated endpoint and no receipt claim. At 2:56:37 p.m., the test ledger was empty and purchases remained paused.

The 358 candidate changes only the Verify receipts path in the internal client. StoreKit still has to verify each Sandbox transaction for an allowed product and the designated account. Staging must verify its signature, bundle, environment, product and account, then acknowledge the same transaction before native finish. Restore and purchases retain their app-level Sandbox checks. A lookup with no eligible transactions proves neither a purchase nor working checkout.

When 358 is available, check Free and paused on the regular Sandbox app, then use Verify receipts once. Capture the result before switching apps. Do not purchase or restore. Keep checkout closed pending separate qualification. The original 357 delivery readback stopped early. See the subsequent [current assignment check](#build-358-testflight-result).

### Build 358 unsigned verification

The [unsigned check](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50156151772) passed 89 offline checks and inspected both 0.3.1 (358) packages. The simulator displayed sign-in in English and Spanish. The [delivery checks](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50156445943) passed 42 tests on the [dedicated source](https://github.com/rodriguezdiego326-max/the-way-app/commit/0d18519549f44caff6ec7bd846b807dbbef15ece). See the [verification record](../evidence/CUSTOMER-358-UNSIGNED-20261217.json). These checks do not exercise the physical Apple account.

The delivery controller and inert [workflow template](delivery/owner-358.yml.template) are staged for review. The controller tests use synthetic responses. No Apple submission is part of unsigned verification. The proposed job checks that 356 and 357 are still private, rejects an existing 358 and verifies owner-only availability again after submission. It must stop before upload if the initial audience check fails. No new tester assignments are needed.

### Build 358 TestFlight result

**Regular SOLAPATH 0.3.1 (358) is available to the owner.** At 4:04 p.m. Central on December 17, Apple sent the TestFlight availability email. App Store Connect showed a Complete upload, a Validated binary for `com.rfgforge.solapath`, and Testing for this internal build. The only assigned group, SOLAPATH Internal, had one tester matching the owner and the build had one invite. The manual group was absent. See the [redacted record](../evidence/CUSTOMER-358-TESTFLIGHT-20261217.json).

The [single delivery job](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50159406599) checked the signature and owner-only automatic group before submitting the internal build. It verified that 356 and 357 remained restricted to the owner at that time. The upload command succeeded once. The job failed during the subsequent Apple check with `processing_pending` after the build remained `NOT_LISTED`. Do not resubmit. The later App Store Connect check confirmed the assignment without another upload or tester changes.

The [read-only checker](readback/apple.mjs) now supports `auditExisting358` with an authenticated Apple GET adapter. Its 44 offline tests passed. For this API check, require `CURRENT_OWNER_ONLY`. The live confirmation above used the App Store Connect interface. An upload record alone does not establish availability.

At 16:04 Central the Staging test account had zero recorded receipts. Checkout remained paused and the release gate was closed. On the iPhone, proceed only when regular SOLAPATH shows 0.3.1 (358) in TestFlight. Leave Staging 355 installed. Check that the Sandbox screen shows Free and paused purchases. Tap **Verify receipts** once and capture the message before switching apps. Leave Restore and all plans untouched. An empty result demonstrates a completed lookup only.

### Build 358 iPhone receipt lookup

**PASS for the empty lookup.** On December 17 at 4:14 p.m. Central the owner reported tapping Verify receipts. The two screenshots show Free and paused purchases before and after. The second shows “No eligible Sandbox transactions found for this account.” The build number is absent from the images. The result matches the 358 client and did not display the earlier refresh error.

The [Staging observations](../evidence/CUSTOMER-358-LOOKUP-20261217.json) cover 4:12 to 4:15:30 p.m. Central. All six POSTs to the isolated function were HTTP 200 with 19-byte requests, consistent with status checks. No claim was visible. At 4:15:59 the designated account had zero recorded receipts, checkout was paused and the release gate remained closed. The endpoint counts alone cannot identify a particular tap.

Verify looks for matching StoreKit-verified current or unfinished Sandbox transactions. An empty set does not establish the absence of purchase history or verify a signed receipt. It also leaves the app receipt refresh failure unresolved for other actions.

**Restore procedure used for the following check** — On regular SOLAPATH 358, confirm Free and paused under the same Staging login. Use **Restore Sandbox purchases** once. This checks the app's Sandbox environment before requesting Apple sync. Record the exact notice and plan before switching apps. Stop on an unexpected account or purchase prompt, an error, or a recorded receipt. Do not retry or select a plan. Keep checkout closed. An empty Restore would confirm completion without a matching transaction. Only a separate known purchase can demonstrate restoration of access.

The 62 offline customer Sandbox checks passed, including the [paused Verify and Restore regression](../customer-sandbox.test.mjs). The tests use simulated StoreKit responses and a local database.

### Build 358 iPhone Restore result

**Blocked before Apple sync.** The owner identified Build 358 and selected Restore Sandbox purchases. The 4:18 p.m. Central screenshot on December 17 shows “Apple app receipt refresh failed. (SKInternalErrorDomain:14)” with Free and purchases paused. The [client](../../../src/lib/customerSandbox.ts) checks the app environment before calling native Restore. Its [native check](../../../plugins/apple-subscriptions/ios/Sources/AppleSubscriptionsPlugin/AppleSubscriptionsPlugin.swift) reported the refresh stage before Restore could call `AppStore.sync()`. This result leaves sync untested. The earlier empty Verify result still stands.

From 4:17 through 4:19:30 p.m. Central the isolated Staging function saw four HTTP 200 POSTs of 19 bytes each, consistent with status requests, and no receipt claim. At 4:19:51 the designated account had zero test receipts, no checkout window and a closed release gate.

The screenshot does not identify the active Apple account or establish the cause of the refresh error. [Apple’s TestFlight guidance](https://developer.apple.com/documentation/storekit/testing-in-app-purchases-with-sandbox) distinguishes default TestFlight sandbox use from an explicit Sandbox Apple Account. The owner confirmed that **Media & Purchases was signed in** and **Developer → Sandbox Apple Account was signed out** throughout the Build 358 test. Neither setting changed. The earlier descriptions of both accounts being signed in or both being signed out were recording errors.

The Restore failure occurred during the app receipt refresh before Apple sync. The account settings alone do not establish its cause. Preserve the current configuration and checkout pause. No account switch or repeat Restore is requested.

### Build 359 explicit Restore

The [internal client](https://github.com/rodriguezdiego326-max/the-way-app/commit/807132844b31bc3cecd82f587b6aa5319623a634) requests StoreKit sync only from **Restore Sandbox purchases**. After an authenticated Staging status response and a session recheck, Restore calls the existing native Restore method directly. Verify receipts continues to read without sync. Purchase still requires a checkout window, the app-level Sandbox check and a fresh authorization check. The native bridge, backend and production checkout are unchanged.

StoreKit must verify the Sandbox transaction for a supported product and the designated account. The client rechecks the session after sync. Staging validates the signed transaction, environment, regular bundle, product and account. Only a matching durable acknowledgement allows finish. An empty sync and a failed sync have separate messages. Neither proves restoration of paid access.

The [unsigned iOS run](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50175278967) passed 108 checks and verified both iPhone and simulator packages. Simulator sign-in passed in English and Spanish. The [delivery checks](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50175401264) passed 50 tests, including protection for 356, 357 and 358. See the [unsigned evidence](../evidence/CUSTOMER-359-UNSIGNED-20261217.json).

The [December 17 delivery](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50176900483) succeeded on one attempt. At 4:55 p.m. Central, TestFlight confirmed availability for regular SOLAPATH 0.3.1 (359). The [delivery record](../evidence/CUSTOMER-359-TESTFLIGHT-20261217.json) confirms a valid internal-only build in beta testing, one automatic owner, no individual testers and no manual assignment. Do not upload again. At 4:56 p.m. Central, Staging still showed no checkout window, zero receipts for the fixture and a closed release gate.

### Build 359 iPhone Restore result

**Restore failed.** At 5:26 p.m. Central on December 17, the owner supplied a screenshot showing “Apple restore failed. (SKInternalErrorDomain:21)” with Free and purchases paused. The test was requested on 359. The screenshot does not show a build number. The owner confirmed that they entered their Apple credentials and submitted the sign-in prompt during this Restore attempt. Error 21 appeared after submission. The owner did not cancel or dismiss the prompt. Whether Apple completed authentication remains unknown.

In the [delivered source](https://github.com/rodriguezdiego326-max/the-way-app/commit/42b3326e8cc8507ab3ea3861dbea857824acb5dc), the native Restore method calls `AppStore.sync()` before collecting transactions. Its catch covers both steps. The code and error point to sync, but the underlying cause is unknown. Build 358 stopped earlier during app receipt refresh. The corrected account configuration for 358 remains the baseline. No settings change is assumed for 359.

The [Staging evidence](../evidence/CUSTOMER-359-RESTORE-20261217.json) covers 5:24 to 5:27 p.m. Central. The six POSTs were HTTP 200 and matched the 19-byte status request. No receipt claim was observed. The account had zero receipts at 5:27:39 and checkout was paused. The counts do not identify individual taps.

All 110 offline tests passed, including two new [error 21 tests](../customer-sandbox.test.mjs) with simulated Free and Family states. They check that a sync error stays visible as a failure, preserves the ledger and does not trigger another sync. Restoration on a device remains unqualified. Keep checkout closed. The [StoreKit follow-up](../evidence/STOREKIT-359-FOLLOWUP-20261217.md) appeared as reply 5947242 on FB25926960 at 6:02 p.m. Central on December 17. The case remained Open.

### Restore account and cancellation checks after Build 359

The shipped [Swift bridge](https://github.com/rodriguezdiego326-max/the-way-app/blob/42b3326e8cc8507ab3ea3861dbea857824acb5dc/plugins/apple-subscriptions/ios/Sources/AppleSubscriptionsPlugin/AppleSubscriptionsPlugin.swift) shares one catch between sync and transaction collection. The collector can throw a local version error on older devices. On iOS 16 and later its two transaction sequences use nonthrowing iteration. Only `AppStore.sync()` can throw a StoreKit error in that block. [Apple documents the authentication prompt](https://developer.apple.com/documentation/storekit/appstore/sync()) as part of sync. The owner confirmed submission separately. Build 359 displayed the domain and number without the bridge’s StoreKit reason. Error 21 by itself cannot determine that reason.

At 5:54 p.m. Central the read-only Staging V2 check found zero checkout windows and zero customer Sandbox receipts. Release, binding, enforcement and grace remained off.

The [candidate source](https://github.com/rodriguezdiego326-max/the-way-app/commit/d64acdab734deea98a6f398a61c3a3ade22e0c42) changes two client behaviors.

- The internal test client distinguishes an explicit StoreKit cancellation from other Restore failures in English and Spanish. It keeps bounded error numbers visible. The change adds no retries or new data collection.
- The release client checks the SOLAPATH account again just before returning Restore or transaction recovery results. This covers empty lists and account changes during the final claim or finish. Previously these results could reach a different session. No cross-account access grant was observed.

[Run 50187613428](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50187613428) passed all 132 offline tests with simulated StoreKit and local Postgres. Both billing clients passed focused TypeScript checks. These changes have not shipped. Restore on the iPhone remains unqualified. Keep checkout paused and retain the current account configuration. The prompt sequence is documented. No repeat Restore is requested.

### Receipt recovery after a failed sync

On December 17, the [release candidate](https://github.com/rodriguezdiego326-max/the-way-app/commit/c83cf0699b295360ed28cb2862741eaaada4f7da) added **Check receipts** and **Verificar recibos** to Membership when billing is enabled. This separate action checks current entitlements and unfinished transactions for the signed-in account. It does not call `AppStore.sync()`, refresh the app receipt, open checkout or retry Restore. The user can still request Restore explicitly. Account checks and a matching server acknowledgement remain mandatory before finish. The displayed plan comes from the server. Receipt verification alone cannot establish active access.

[Run 50188926143](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50188926143) passed all 137 tests and focused TypeScript checks for the two clients and screens. Simulated StoreKit and local Postgres covered a sync error followed by a separate receipt check, recovery of an active Family receipt, replay following a refund, and English and Spanish messages. The release app remains disabled. No device build or paid checkout was initiated.

### Post-prompt iPhone lookup

**Empty lookup passed. Apple sync and recovery of active access remain open.** The 6:06 and 6:07 p.m. Central screenshots on December 17 show Free and new purchases paused before and after Verify receipts. The second reads “No eligible Sandbox transactions found for this account.” The requested build was regular 359. Neither screenshot shows the build number.

The [Staging observations](../evidence/CUSTOMER-359-LOOKUP-20261217.json) cover 6:05:30 through 6:08 p.m. Central. Six POSTs returned HTTP 200 and matched the 19-byte status request. No receipt claim was observed. Request counts cannot identify a tap. The receipt ledger and checkout window were empty at 6:07:51 p.m. All nine [lifecycle checks](../release-host/customer-sandbox-lifecycle.sql) confirmed the earlier regular Family Monthly series had expired. A lookup of current and unfinished transactions cannot establish the complete Apple account history or the outcome of the earlier sign-in.

The [Staging rehearsal](rehearse.sql) passed inside a transaction ending in rollback. A separate read at 6:14:43 p.m. Central found zero windows and zero customer Sandbox receipts, with release, purchase binding, feature enforcement and grace disabled.

The first visible Family option changed from monthly to annual after refresh. The [source change](https://github.com/rodriguezdiego326-max/the-way-app/commit/8cc68c338f88e2c99bcf6ef25f19ed46487faa69) stabilizes the order by product ID and omits ambiguous prices. [Run 50190596260](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50190596260) passed 139 tests, including all 24 product orders, and both screens and clients passed type checking. The installed build still uses Apple's returned ordering.

### Build 359 checkout result

**Blocked before purchase.** At 6:19 p.m. Central the tester reported “Apple app receipt refresh failed. (SKInternalErrorDomain:14)” and supplied two screenshots showing Free. The requested test was Family Monthly on regular Build 359. Neither the tapped product nor the installed build number is visible. In [the delivered client](https://github.com/rodriguezdiego326-max/the-way-app/blob/42b3326e8cc8507ab3ea3861dbea857824acb5dc/src/lib/customerSandbox.ts), this message comes from the app receipt check before calling native purchase. The underlying reason is unknown. This is a separate operation from the earlier Restore sync error 21.

The [Staging record](../evidence/CUSTOMER-359-CHECKOUT-20261217.json) shows that the ten-minute window opened at 6:17:28 p.m. Central and was removed at 6:20:22. All five POSTs returned HTTP 200 with 19-byte requests, consistent with status only. No signed claim appeared. At 6:20:23 checkout was paused, the test plan was Free, the customer Sandbox ledger was empty and release, binding, enforcement and grace remained disabled. Do not repeat the attempt on 359.

### Build 360 isolated Family Monthly checkout

The [candidate](https://github.com/rodriguezdiego326-max/the-way-app/commit/81211da6536ac1b9f25750cfc5e3eb799b965752) separates the failing app receipt refresh from a new internal-only purchase attempt. [Apple's TestFlight documentation](https://developer.apple.com/help/app-store-connect/test-a-beta-version/testing-subscriptions-and-in-app-purchases-in-testflight/) describes the Sandbox environment. This change relies on the internal-only export and independent transaction verification. It does not diagnose or repair Apple's app receipt refresh or sync.

Only the isolated package preparation step turns on the native marker. The client checks the designated session and the server window twice. The native route checks the internal build flag, regular bundle, version 360, Sandbox-only plist flag, disabled production and other diagnostic flags, standard mode, fixture account, Family Monthly ID and active foreground scene. Other builds retain their existing receipt checks. The test requires a verified Apple Sandbox transaction for the same account and product. It rejects revoked, upgraded, expired and shared transactions. The client finishes only after a matching durable server acknowledgement. The test plan cannot grant production access.

[Offline checks](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50191794844) passed 143 tests and focused type checking. [Unsigned iOS qualification](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50191863401) verified both packages and English and Spanish sign-in screens with Xcode 26.3. [Owner-only delivery checks](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50192958838) passed 58 tests including isolation of 356 through 359. The [qualification record](../evidence/CUSTOMER-360-UNSIGNED-20261217.json) includes the exact source and delivery commits. Six controller tests passed offline.

At qualification no paid job had started. The inert [delivery template](delivery/owner-360.yml.template) requires separate authorization for one 25-minute M2 job. The signed job uses Xcode 27.2 and checks the live tester scope before upload and after processing. No tester assignments, checkout windows or production changes are part of delivery. The next device check is to verify the 360 identity, Free and paused status, and the single Family Monthly option before any separately authorized test.

### Build 360 owner-only TestFlight delivery

The [December 17 delivery](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50193312133) completed on the one authorized M2 job. The 25-minute limit corresponded to the approved $2.38 build-time ceiling. The [verified receipt](../evidence/CUSTOMER-360-TESTFLIGHT-20261217.json) records one accepted upload and a matching signed archive digest. Apple confirmed regular SOLAPATH 0.3.1 (360) as valid, internal only and in beta testing at 6:43 p.m. Central. The existing automatic owner was the sole recipient. No individual testers or manual groups were added. Builds 356 through 359 retained owner-only access. Do not upload again.

At 6:44 p.m. Central the designated test account returned Free and checkout disabled. Staging V2 had zero windows and zero customer Sandbox receipts. Release, purchase binding, enforcement and grace remained off.

### Build 360 iPhone check and authorized Sandbox window

On December 17 the owner reported installing Build 360. After an initial sign-in issue, Staging recorded a successful login at 7:00:45 p.m. Central. The 7:01 p.m. iPhone screenshot confirmed all four checks. Membership showed SOLAPATH · Sandbox, Test plan · Free, purchases paused with Restore available, and only Family at $9.99 per month. The screenshot documents the screen state. The owner supplied the build number.

At 7:02:24 p.m. Central, the Staging V2 status check returned Free with checkout disabled, zero windows and zero customer Sandbox receipts. The owner then authorized one ten-minute checkout window for a single Family Monthly attempt on Build 360. The window opened at 7:02:46 p.m. Central with a cutoff of 7:12:46 p.m. Central. At 7:02:47 the designated account returned Free with checkout enabled. Release, purchase binding, feature enforcement and grace remained off. This window is scoped to the designated account. The Build 360 client limits the offer to Family Monthly.

### Build 360 Family Monthly result

**Checkout incomplete.** On December 17 at 7:03 p.m. Central the tester selected Family Monthly, submitted Apple sign-in and saw “Cancelled.” The plan stayed Free. A separate screenshot shows an Apple Account prompt at 7:04. Its timestamp is later than the cancellation. The screenshots do not establish whether Apple accepted sign-in or presented a subscription confirmation sheet. No account details or screenshots are included here.

The [native purchase call](https://github.com/rodriguezdiego326-max/the-way-app/blob/8ae4fb51bcc9ca7bc8a4e7292c04ca33f284172d/plugins/apple-subscriptions/ios/Sources/AppleSubscriptionsPlugin/AppleSubscriptionsPlugin.swift#L230-L254) returned the result mapped to `cancelled` in this build. The [client](https://github.com/rodriguezdiego326-max/the-way-app/blob/8ae4fb51bcc9ca7bc8a4e7292c04ca33f284172d/src/lib/customerSandbox.ts#L144-L149) returns that result before submitting a receipt. This places the failure beyond the receipt refresh that stopped Build 359. It does not establish that the tester dismissed anything.

The [checkout record](../evidence/CUSTOMER-360-CHECKOUT-20261217.json) covers the full window. All 13 POSTs returned HTTP 200 with 19-byte requests consistent with status checks. They cannot establish the number of taps. No signed claim appeared. Checkout closed at 7:06:17 p.m. Central. Free, zero receipts and disabled release controls were confirmed at 7:06:58. The Sandbox notification inbox had no new events through 7:07:00. A delayed transaction remains possible. Keep purchases paused.

**Post-checkout lookup completed.** At 7:07 p.m. Central the owner selected Verify receipts. The screenshot shows “No eligible Sandbox transactions found for this account.” Free and the pause notice were visible. At 7:08:29 p.m. Central Staging still held zero customer receipts, no new Sandbox inbox events and no checkout window. The lookup covers only verified current entitlements and unfinished transactions matching the account and allowed products.

### Build 360 dedicated Sandbox tester comparison

**Family Monthly purchase and activation passed on December 17.** The owner kept the same Build 360 and app test login, signed out of Media & Purchases, and signed into the dedicated Sandbox Apple Account. Apple showed a no-charge test sheet with a one-week introductory trial and $9.99 monthly afterward. The owner authorized one more ten-minute window. Checkout opened at 7:18:17 p.m. Central and closed early at 7:20:43. The 7:07 screenshot belongs to the earlier attempt.

The [comparison record](../evidence/CUSTOMER-360-COMPARISON-20261217.json) shows purchase at 7:19:51, a matching Sandbox SUBSCRIBED notification at 7:19:53, and a verified receipt for the designated account at 7:19:58. The owner reported “Receipt recorded” and Family. The server still returned Family after checkout closed. The separate Staging app retained Free. Release, binding, enforcement and grace remained disabled.

The [read-only lifecycle check](../release-host/customer-360-lifecycle.sql) matched the transaction and original subscription internally. The notification was queued at 7:22:10 p.m. Central. Delivery is verified. Reconciliation remains pending. The first test period ends at 7:29:51 p.m. Central. This trial does not demonstrate full-price billing or explain the initial cancellation. The [Apple case draft](../evidence/STOREKIT-360-FOLLOWUP-20261217.md) includes both outcomes.

**Restore reported on device.** The tester confirmed tapping Restore after checkout paused and seeing Family afterward. The 7:22 screenshot confirms Family and the pause message. It has no action banner. The server still had one receipt at 7:23:06 and returned Family. The post-closure requests observed through 7:22:48 matched the size of status checks. The existing entitlement alone cannot prove a second receipt submission. Do not repeat Restore for this observation.

**Active receipt verification passed.** At 7:24 p.m. the owner confirmed using Verify receipts. The screenshot shows “Receipt recorded,” Family and purchases paused. A claim-sized POST returned HTTP 200 at 7:24:05. At 7:24:32 the customer ledger still had one receipt and the server returned Family with the original expiry. This verifies duplicate handling for the receipt check. The endpoint does not identify which iPhone control initiated a claim.

### Build 360 first renewal

**Renewal delivered. Automatic access continuity failed in this isolated client.** The Sandbox DID_RENEW arrived December 17 at 7:29:44 p.m. Central for a new transaction in the same subscription. The initial test receipt expired at 7:29:51. At 7:29:55, the server returned Free. At 7:30:15 the renewal still lacked a verified device receipt. Both notifications were queued. This client requires a fresh verified transaction to advance the test period. An inbox entry by itself cannot grant access. The earlier purchase remains verified.

**Renewal recovery and restart passed.** The 7:33 p.m. screenshot supplied after the Restore request shows a recorded receipt, Family and paused purchases. At 7:33:23 the new receipt matched the DID_RENEW transaction, original subscription, designated account and Family Monthly product. It covered 7:29:51 to 7:59:51 p.m. Central. The [lifecycle query](../release-host/customer-360-lifecycle.sql) matched both periods and found no renewal missing a receipt. Both inbox entries remained queued. The screenshot and endpoint cannot distinguish Restore from Verify receipts, so this demonstrates recovery without independently identifying the button. At 7:36:14 a new sign-in was recorded. The owner confirmed reopening Build 360 with the same test login and seeing Family with purchases paused before any action. Two receipts remained.

### Build 361 automatic renewal check

The isolated client now listens for the existing StoreKit transaction signal and checks on screen entry, foreground and receipt expiry. While checkout is paused, the enabled test client requests Family Monthly receipts for the designated account. It submits only matching proofs, requires a matching server acknowledgment before native finish, then reads the server plan. A signal alone grants nothing. Neither a purchase nor an Apple sync starts automatically. Explicit Restore stays available.

The [149 offline checks](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50203092048) and both billing type checks passed. Coverage includes an initial empty read, a later signed renewal, duplicate proofs, account changes, replay after revocation, overlapping reads, listener removal and UI updates in both languages. The [65 owner delivery checks](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50203296164) use simulated Apple responses and check prior owner-only builds 356 through 360. Six local controller tests passed. No change to paid access or the notification worker is included.

The [unsigned iOS run](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50203183565) verified iPhone and simulator packages for 0.3.1 (361) with Xcode 26.3, SDK 26.2. The simulator displayed the isolated sign-in screen in English and Spanish. The [qualification record](../evidence/CUSTOMER-361-UNSIGNED-20261217.json) identifies the exact source and delivery commits. These checks do not qualify live renewal.

The owner approved [one 25-minute M2 delivery](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50204417168) with a $2.38 ceiling. Do not repeat the launch. Keep checkout closed. On device, check whether an existing renewal is recovered on entry, then observe the next renewed period without pressing Reload, Verify or Restore. Match the new signed receipt to its notification and the same test account before recording a pass.


#### Signing correction

The first job failed before upload. Its signing script required a different branch, parent and three outdated source hashes. No upload-start record appeared. Actual billed time is unknown. The first launch authorization is spent.

The [replacement source](https://github.com/rodriguezdiego326-max/the-way-app/commit/136ccb7579a732cab77e0d17426757354d256348) keeps all eight qualified application inputs unchanged. A [read-only run](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50205032166) executed the actual branch, commit, parent, directory and source assertions on that checkout and passed 66 delivery checks. [150 offline tests and both billing type checks](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50205055478) also passed. Seven local controller tests covered duplicate prevention, receipt verification and refusing a replacement if the prior job cannot be confirmed failed. The replacement control template requires a separate single-run authorization.

#### Server baseline before installing Build 361

Apple sent a second DID_RENEW for the same Sandbox series at 7:59:03 p.m. Central. The prior receipt expired at 7:59:51. At 7:59:57 the server returned Free, with two receipts, one renewal event missing its matching receipt, no terminal events, no checkout window and all release controls off. The phone's foreground state was unknown. Do not count the queued notification as an access grant.

Use the [read-only series check](../release-host/customer-361-lifecycle.sql) on Staging V2 before and after entry and across the next period. Record the app build and whether the tester left membership buttons untouched. For a recovery pass, require a newly recorded current Family Monthly transaction for the same test account and series matching the pending renewal, plus Family on both the phone and server. For a separate automatic renewal pass, observe another new period and a matching receipt without manual actions. A new notification alone, a cached Family screen or a duplicate receipt does not qualify. Keep checkout paused.

The owner approved [one replacement job](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50205862197) for the corrected source. Its cap is 25 M2 minutes and $2.38 in additional build time. The one-time controller checks the previous failed job first. Do not start a second replacement or change tester assignments, checkout or production.

The replacement passed the archive and prior owner scope checks, then reported one OWNER_UPLOAD_START and OWNER_UPLOAD_ACCEPTED. Apple returned NOT_LISTED during the monitoring interval. The job failed at readback with processing_pending. Build 361 is reserved. Check the existing Apple upload and the actual TestFlight audience without another upload. Do not count this as device qualification.

App Store Connect listed one 0.3.1 (361) upload under SOLAPATH at 8:04 p.m. Central, observed Processing at 8:19. The monitor checked the builds list. The separate Build Uploads list showed the package before a build appeared. The [read-only follow-up](https://github.com/rodriguezdiego326-max/the-way-app/commit/a51d890058abda9a6c5e8c9e0a565ffd5cdfdf24) adds UPLOAD_VISIBLE for this case, keeps the owner-only verification separate, and rejects duplicate uploads. All 66 delivery and controller tests passed locally with networking disabled. This change does not modify the uploaded package.

At 8:22 p.m. Central, [App Store Connect](https://appstoreconnect.apple.com/teams/cba10613-7885-4304-b502-18e77d55781b/apps/6803636196/testflight/ios/9e8b81d9-c211-4939-a432-1510dfc18f32) showed **Build 361 Internal · Testing**. The detail page listed one group, SOLAPATH Internal, with one tester. The owner received the Apple TestFlight availability email for 0.3.1 (361). This manual readback supersedes the timed-out monitor for availability. The job did not return a final automated receipt. There was one upload and no manual tester assignment. The device check starts with the server showing Free, two period receipts, two renewal events and one unmatched renewal. Checkout is closed.

### Build 361 automatic recovery passed

The owner corrected the phone reading to **Family** and confirmed Build 361 showed it without any membership taps. At 8:38 p.m. Central, Staging still showed Free. At 8:44:42 the server recorded the current receipt matching the 8:28:54 DID_RENEW for the same account, Family Monthly product and series. It covered 8:29:51 through 8:59:51. At 8:45 the [server check](../evidence/CUSTOMER-361-AUTOMATIC-20261217.json) confirmed Family and checkout closed.

An additional claim-sized request returned HTTP 409. The earlier 7:59 renewal remains unmatched. The logs cannot link that rejection to a particular receipt. The new receipt was retained. Check the next renewal separately for live rollover without manual action.

The [151-test offline run](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50212074791) used the 361 client, simulated StoreKit and local Postgres. The client retained Family with one expired unrecorded transaction and one current renewal in either order. Only the current receipt was acknowledged and finished. Replay left one stored row. Both billing type checks passed. This explains a possible 409 without identifying the live rejection.

Use the [read-only timing query](../release-host/customer-361-renewal-timing.sql) alongside server status to measure each period. Notification lead is positive when the event arrived before the start of the matching period. Receipt delay measures time from that start to the first recorded receipt. An unmatched notification has no inferred period or delay. Do not treat the receipt timestamp as the time the app opened.

### Build 361 early renewal timing

At 8:58 p.m. Central the Staging status check showed Family. Apple delivered another DID_RENEW at 8:58:55.998. Staging returned Free by 8:59:30, before the verified receipt expired at 8:59:51. No client receipt endpoint request was observed during the monitored interval. Device foreground state is unknown. The recovery pass above is separate from continuous renewal, which remains unconfirmed.

The [Staging V2 update](family-period-update.sql) was applied once and verified at 9:04 p.m. Central. Do not rerun it. Only the designated Sandbox account's Family Monthly test plan changed. An unmatched DID_RENEW can no longer shorten its current verified period. Expiry and adverse event checks remain in force. No new time is granted without a verified receipt. Existing permissions, receipts, checkout settings and release controls were preserved. The [rollback](family-period-rollback.sql) was rehearsed in a rolled-back transaction. The [154-test offline run](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50214021308) passed with both type checks. See the [time samples and replay](../evidence/CUSTOMER-361-AUTOMATIC-20261217.json). The owner reported Family after the reopen request. At 9:22:20 p.m. Central Staging recorded the matching Family Monthly receipt on the original test account and series. The 9:23:30 check showed Family through 9:29:51, with four distinct receipts and checkout paused. An additional request returned HTTP 409 without removing Family. Recovery after reopening is confirmed. The next DID_RENEW arrived at 9:29:18. Staging still returned Family at 9:29:19, 9:29:42 and 9:29:49, before the 9:29:51 expiry. It returned Free at 9:29:52 through 9:31:01. The early cutoff did not recur. The logs contained no client receipt endpoint calls in the interval, and there was no matching new receipt by 9:31:08. A live rollover pass requires evidence of continued phone activity and a matching new verified receipt. The server cannot infer the screen state from silence.


### Build 361 repeat recovery

At 9:46:16 p.m. Central the isolated plan was Free. After reopening, the tester reported Family with purchases paused. At 9:46:54 the server recorded the fifth distinct transaction, matching the 9:29:18 renewal for the same test account, product and series. The verified period ends at 9:59:51. One more request returned 409. Staging showed Family at 9:47 with one current period and no checkout window. The 7:59 notification remains unmatched. This confirms recovery after reopening, separately from renewal while the app stays open.

### Timed renewal check at 9:59 p.m. Central

Apple sent DID_RENEW at 9:59:04.597. Family was still active at 9:59:49.412, just before expiry at 9:59:51. The server returned Free at 9:59:53.174. The matching renewal receipt arrived at 9:59:55.127, 4.127 seconds into the new period. Family was active at 9:59:55.543 and remained active at 10:01:01. The sixth distinct transaction matches the same account, product and series through 10:29:51. A separate 409 did not remove the current receipt. There was no checkout window and the release controls were off. Do not infer the phone display from server samples.

### Server-side renewal comparison

The Staging V2 receiver verifies the notification and nested transaction but retains only identifiers, the envelope hash, notification attributes and timestamps. Its current reconciliation worker is scoped to an authorized expiry batch. It cannot reconstruct the next Family Monthly period from a queued renewal alone.

The [offline comparison](renewal-shadow.ts) uses the existing Sandbox classifier. A request-scoped observer runs only after the normal inbox writer acknowledges storage. It discards the signed payload and considers only the existing synthetic tester, purchaser-owned Family Monthly renewals, a lead of at most 60 seconds and a period no longer than 30 minutes. These limits apply to this fixture. A verified transaction can be compared from its signed purchase time until its exclusive expiry. A unique contiguous receipt and an unblocked series must be present. This code has no database writer, checkout action or authority to grant access.

Run `node --test tests/subscriptions/customer-sandbox/renewal-shadow.test.mjs` from the repository root with Node 24. The [test record](../evidence/CUSTOMER-361-SHADOW-20261217.json) also includes a local HTTP rehearsal against a copy of the installed Staging v1 handler. Both use simulated verifier results. The [read-only timing audit](../release-host/customer-361-renewal-audit.sql) compares actual notifications and device receipts. Four of six notices met the timing and predecessor checks. The 7:59 p.m. notice had no receipt. That left the 8:29 p.m. notice without a contiguous predecessor. No historical nested proof was reconstructed.

### Build 361 with the app closed

[Timed evidence](../evidence/CUSTOMER-361-CLOSED-20261217.json) · [Read-only comparison](../release-host/customer-361-independent.sql)

The tester confirmed full closure of the regular app. With checkout paused, the temporary Staging receiver verified the Apple Sandbox notification and nested Family Monthly transaction using the installed verifier. It logged only three timestamps after durable acceptance. The hash, account, transaction identifiers and signed payloads stayed out of the diagnostic output. The receiver returned HTTP 200. Its original eight files were restored and matched on readback as version 3.

At 10:29:00.049 p.m. Central the notice arrived 50.951 seconds before the new period. At 10:29:27 one unique inbox event and one contiguous prior receipt matched. The new period was still in the future. Family was active at 10:29:47. After 10:29:51 the new period aligned without any phone receipt, through 10:59:51. No terminal event, competing receipt or open checkout window was present. No app endpoint POST appeared between 10:10 and the first post-boundary check.

**Independent verification passed. Membership continuity failed.** The actual status service returned Free at 10:29:53 and 10:30:00. The isolated observer had no authority to apply a renewal. A signed notification alone is insufficient to change a plan. The next implementation needs to retain the independently verified period, tie it to existing ownership and match terminal events before using it for test status. It must not start early, extend expiry, accept ambiguous ownership, or create a duplicate when the device catches up. No purchase or paid setting changed.

The tester saw Family on reopening. A seventh distinct receipt reached Staging at 10:41:09.562 p.m. Central. It matched the account, product, subscription series, transaction and both period dates exactly. There was one active period. An additional request returned 409 for an unknown reason. With the app closed again, the original server received a new notice at 10:58:58.744 and returned Free at 10:59:54.391. The next candidate had only run in a rollback rehearsal at that point.

### Family renewal without a phone request

**Passed for one Staging period.** The tester reported Family and closed Build 361 again. The eighth receipt had been recorded at 11:00:53.875 p.m. Central. At 11:28:58.141 Apple delivered a Sandbox renewal. The receiver independently verified the nested transaction and recorded its test period 153 ms after the inbox received the notice. It returned HTTP 200. The observation only applied to this synthetic owner, existing series, and Family Monthly product while checkout and release controls were off.

The actual status service reported Family with the old expiry at 11:29:50.377. At 11:29:52.442 it reported Family with an expiry of 11:59:51. The phone receipt count stayed at eight. There was no incoming customer endpoint request in the observed window from 11:01 through 11:30:12. The server could therefore apply this period independently of the client. Sampling cannot exclude a shorter gap between reads.

The [test record](../evidence/CUSTOMER-361-PERIOD-20261217.json) separates signed notice evidence from device receipts. The [qualification code](period-qualification/) was limited to a single period. The original eight receiver files matched on restoration. The temporary writer was disabled. No new build or production change was involved. This qualification does not enable ongoing renewal processing. The next candidate needs duplicate-safe handling of consecutive signed periods with no intervening device receipt, including expiry and adverse events.

### Phone confirmation and consecutive renewal checks

The 11:31 p.m. iPhone screen showed Family with purchases paused. Staging received a ninth distinct receipt at 11:31:36.460. Its transaction, series, owner, product and period matched the server observation. The temporary fallback stopped applying. Exactly one Family period was active through 11:59:51 p.m. Central. A separate POST returned 409 with an unknown cause. The service retained Family after the original status function was restored and the temporary writer was disabled.

[Consecutive period evaluation](family-series.ts) and [seven tests](family-series.test.mjs) cover two synthetic periods with no intervening phone receipt, replay, reordering, absent periods, delayed admission, phone reconciliation, expiry, adverse events and conflicts. Run `node --test tests/subscriptions/customer-sandbox/family-series.test.mjs` with Node 24. The evaluator accepts only preverified candidates and an authoritative snapshot. It has no storage or entitlement authority. The live test covered one period. Before enabling repeated application, verify two signed renewals for the same established series with the app closed, then compare a later device receipt and test loss of access on expiry or revocation.

### Two consecutive signed renewals with Build 361 closed

**Passed on Staging, December 17–18 Central.** [Timed evidence](../evidence/CUSTOMER-361-CONSECUTIVE-20261218.json) covers two Sandbox renewals for one established Family Monthly series. The owner confirmed closing the app. Both notifications returned HTTP 200 after verification. The database required a distinct signed transaction and an unbroken link to the previous verified period. The test code was restricted to these two periods.

| Period start | Family immediately before | Family immediately after | New expiry | Device receipt count |
| --- | --- | --- | --- | --- |
| 11:59:51 p.m. | 11:59:50.530 | 11:59:52.379 | 12:29:51 a.m. | 9 |
| 12:29:51 a.m. | 12:29:50.342 | 12:29:52.478 | 12:59:51 a.m. | 9 |

The old expiry held until each boundary. No Free response appeared in the samples and no app endpoint request was observed from 11:35 p.m. through 12:30:12 a.m. The original eight receiver files are restored and the temporary writer is disabled. The active test period ends at 12:59:51 a.m. Checkout and paid-access controls remained off. Pending checks include expiry or revocation and the final customer path. The [Staging rehearsal](chain-qualification/rehearse.sql) uses a rollback-only transaction. Do not reuse these time windows for future tests.

The 12:35 a.m. screenshot showed Family and paused purchases. The phone submitted the current receipt at 12:34:39.413 a.m. It exactly matched the second period, including the series, product, account, transaction and dates. The count increased from nine to ten, with one active Family period. The earlier expired period in the pair had no device match. Two other POSTs returned 409 and the logs do not attribute them to individual transactions. At 12:36:12 the original status routine still returned Family through 12:59:51 after removal of the temporary behavior. The receiver and database routines are back on their previous implementations and the test writer remains disabled.

### Natural Family Monthly expiration

**Server passed on December 18.** [Live evidence](../evidence/CUSTOMER-361-EXPIRY-20261218.json) and [read-only check](../release-host/customer-361-expiry.sql). The last verified device period ended at 12:59:51 a.m. Central. Staging returned Family at 12:59:49.387 and Free at 12:59:53.349. Apple’s signed EXPIRED notice matched the last transaction at 12:59:54.090 and the receiver returned HTTP 200. The receipt expired before that notice arrived. At 1:00:29 the same series had ten recorded transactions, zero current periods, no newer renewal and checkout paused. The temporary renewal logic had already been disabled.

The signed expiry event was queued. The readback confirms receipt cutoff and delivery independently. It does not establish queue processing, refund handling, revocation or production behavior. The owner confirmed **Test plan · Free** after Reload status in Build 361. The 12:35 a.m. Family screenshot preceded expiration. The later server check still found zero active periods, ten receipts and checkout paused. Automatic downgrade on an open screen remains unmeasured.

### Refund and revocation rehearsal

On December 18 the [offline tests](terminal-events.test.mjs) passed 18 of 18 checks using Node 24 and PGlite 0.6.1. Run `node --test tests/subscriptions/customer-sandbox/terminal-events.test.mjs` from the repository root. The clean install's membership routine matched the Staging V2 body hash `62244828ac954beff4aa8db5c5a47efa`. The tests run the notification classifier, HTTP claim/status handler and SQL against an in-memory database. Apple signature verification, inbox persistence, authentication and release switches use local fixtures.

A matching REFUND, REVOKE or EXPIRED event blocked access regardless of whether it arrived before or after the corresponding receipt. A stale replay could not restore Family. An older overlapping receipt did not become active when the newest was refunded. A refund for an earlier transaction left the newer active period intact. A revoked claim removed access even without a notification. Both a newly presented expired claim and conflicting dates could produce HTTP 409. The code alone cannot identify the reason for any particular hosted response.

**Live refund remains open.** Build 361 has no customer-bundle refund control. Its Staging-only native method targets a different app. Use [Apple’s in-app test flow](https://developer.apple.com/documentation/storekit/testing-refund-requests) only in a separately qualified owner build. For a conclusive test, establish a new authorized, unexpired Family Monthly Sandbox purchase for the designated account, close checkout, and verify Family. Confirm the exact active transaction in the regular bundle before showing the test sheet. A submitted request alone is insufficient. Require a matching verified refund event and Free before the original expiry, then confirm the same device remains Free after rechecking receipts. Record any device revocation separately from the server event. If the period expires first, mark the refund outcome inconclusive. Keep paid access disabled.

### Expiration on the open screen

The [Build 361 screen tests](expiry-ui.test.mjs) exercise the real React membership screen and client in JSDOM with synthetic session, native bridge, clock and status responses. Run `node --test tests/subscriptions/customer-sandbox/expiry-ui.test.mjs` from the repository root. Six checks passed in English and Spanish. At the simulated boundary, a Free response changed the plan without a tap, a renewed Family response scheduled another check, and an unavailable service cleared the old plan. Checkout stayed unavailable and no purchase or restore was attempted. The physical phone result covers Reload only. iOS timer delivery and foreground behavior at expiration still require a live period.

### Build 362 • Family Monthly refund

The customer Sandbox button is limited to the marked regular bundle on the designated Staging V2 account. A refund requires paused checkout, a current Family period with more than 60 seconds left, a single matching current Family Monthly proof and an existing matching server acknowledgment. The native code checks the transaction again before presenting Apple's sheet. It rejects an upgraded, expired, revoked, shared, non-Sandbox or mismatched transaction. The 60-second margin is a test safeguard. The separate Staging app remains unchanged.

**Before testing.** Confirm the internal owner build and dedicated Sandbox tester. Start from Free. Use only an authorized test window for one Family Monthly attempt. Confirm Apple's test-only sheet with the designated tester. End the window and confirm Family and paused purchases on the device and server. Stop on ambiguity, a personal account prompt or an absent test-only notice.

**Live evidence.** Use the [read-only Staging check](../release-host/customer-362-refund.sql) before requesting the refund, after Apple responds and after the app rechecks access. It selects the first new period after the December 18 baseline. Confirm its start and end match the authorized purchase and that there is only one new period. If unrelated activity, renewal or expiry makes the comparison ambiguous, stop and record the outcome as inconclusive.

1. Request a Sandbox refund once. A submitted request only confirms submission.
2. Require a matching verified REFUND in the recorded period, no contradictory event, Free on Staging and Free on the iPhone before the original expiry. Record any separate device invalidation or REVOKE event independently. A receipt can remain in the ledger after access ends.
3. Recheck the same account without another purchase. The old receipt must not restore Family. Verify that checkout remains closed and paid controls remain off. A Free state first seen after natural expiration does not prove the refund removed active access.

[Apple refund test instructions](https://developer.apple.com/documentation/storekit/testing-refund-requests) · [Owner delivery source](https://github.com/rodriguezdiego326-max/the-way-app/commit/58692f6e9030237f85634b61f80badb95bf8801b)

[Qualification and device evidence](../evidence/CUSTOMER-362-REFUND-20261218.json) · [Unsigned package checks](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50247821130) · [Delivery safeguards](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50248092476)

**Available in owner-only TestFlight.** [Run 50249010684](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50249010684) verified one upload of 0.3.1 (362), VALID and IN_BETA_TESTING with one automatic owner tester, no individual testers and no manual assignments. The 1:41 a.m. Central Staging readback showed Free, ten historical receipts and no checkout window. Device and live refund results remain pending.
