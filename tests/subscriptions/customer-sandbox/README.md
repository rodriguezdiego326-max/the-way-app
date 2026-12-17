# Customer-bundle Sandbox integration

December 17, 2026 · Staging V2 only · checkout paused

This client exercises Apple Sandbox transactions for the regular iOS bundle `com.rfgforge.solapath` using the designated synthetic Staging account. The displayed test plan has no authority over paid services. Build 355 uses a different bundle and remains unchanged.

## Installed service

The [server sources](https://github.com/rodriguezdiego326-max/the-way-app/commit/1c47493a60c2c5f764c7a1d3fcbc8878a948afe4) are installed on Staging V2 (`axlfbhiedcrefyffmfvs`). The new `apple-customer-sandbox` function is version 1 with gateway JWT verification enabled. Its seven files matched the repository on readback. Package index.ts and handler.ts beside the existing hosted-sandbox apple-verifier.mjs, appleRoot.ts, jwt-compat.ts and crypto-compat.ts and staging-host/staging-lock.ts. The nine previous functions were unchanged.

[install.sql](install.sql) was installed once within an explicit transaction after a rollback rehearsal. Do not apply it again on this host. It adds a private test receipt table and a checkout window table with RLS, a privileged private routine and a service-only public invoker. Neither ordinary clients nor anonymous callers may execute the database functions or read the tables. The active Auth session and designated account are checked before verification and again inside the write. The ledger stores transaction identifiers, product, times, account and invalidation status. No signed payloads or bearer tokens are retained. No test receipt existed at handoff.

The endpoint accepts only status or a signed transaction claim. It uses Apple's Sandbox signature verifier with the regular bundle and pinned Apple root. The client rechecks session and checkout immediately before a purchase. A durable record must match both product and transaction before native finish. An acknowledged receipt can still yield Free. Expired, revoked, upgraded and superseded periods cannot grant a test plan. The receiver can invalidate a period, but a renewal needs a fresh verified transaction via Verify receipts or Restore. No automatic entitlement worker or production feature was enabled.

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

### Signed package verified · distribution held

On December 17 at 12:43 p.m. Central, one [signing run](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50128947112) finished on [reviewed source 6a2ed18](https://github.com/rodriguezdiego326-max/the-way-app/commit/6a2ed183f2f2bcfd999c7c529c3a45764afe0fcf). Codemagic retained the internal-only 0.3.1 (356) IPA and its receipt. The signed iPhone package passed the Xcode 27.2 and iOS SDK 27.2 checks, profile and certificate checks, and all eight resource comparisons. [English and Spanish sign-in](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50065483787) rendered on the unsigned simulator build without credentials.

At 12:45 p.m. Central the [read-only archive check](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50129715177) hashed all 13,022,835 bytes of the stored IPA in memory and matched the receipt. The signing log's certificate match was informational. The package remains with Codemagic. No public download link was created.

| Item | Verified value |
| --- | --- |
| Codemagic run | `6b242cd431fc09bae70eead7` |
| IPA | `SOLAPATH-Sandbox-356.ipa` |
| SHA-256 | `b7dce6b383a8737e39f4bcaae8fa88666f7de18cb0b899d4f5525d58db0eeed1` |
| Apple uploads | 0 |
| Regular app automatic groups | 1 |
| Distinct testers in automatic groups | 2 |
| Manual groups matching the owner alone | 0 |
| Physical device | Untested |

**Block upload.** The regular app's TestFlight group would expose a new build to two testers through automatic distribution. A second owner group alone cannot prevent this. Apple describes [internal distribution behavior](https://developer.apple.com/help/app-store-connect/test-a-beta-version/add-internal-testers). No Apple group, tester or distribution setting was changed. Staging Build 355 uses a different app, so its group cannot receive this package.

Before any upload, obtain approval for audience changes, preserve existing tester access, and verify there are no automatic groups and exactly one manual internal group with the verified owner alone and no public link. Recheck build availability and the package digest just before upload. Keep assignment and upload separate from signing. Do not automatically re-enable broader distribution while this package could be shared.

After verified owner delivery, first check the Staging sign-in, paused status, disabled purchase controls and all four product prices. Leave Buy, Verify receipts and Restore untouched for this first screen check. A visible catalog does not verify the StoreKit environment. The native Sandbox check occurs in the receipt, restore and enabled purchase paths. Genuine receipt confirmation, Restore across relaunch, refunds, plan changes and live pause behavior still need on-device evidence. Production checkout remains locked.
