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

The next milestone is a signed internal-only candidate, using an owner-only audience verified before upload. The regular app's existing internal group has previously auto-distributed builds. No archive, upload or tester change occurred here. Verify the bundle, locked production flags, Staging origin, actual sign-in, Apple Sandbox environment and paused status before enabling a purchase window. Real receipt verification, Restore across relaunch, refund, plan changes, live pause and StoreKit behavior on the device remain unqualified. No public release or paid activation is approved by this record.
