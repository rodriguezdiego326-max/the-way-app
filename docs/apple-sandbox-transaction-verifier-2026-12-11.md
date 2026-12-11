# SOLAPATH sandbox transaction verifier correction

Date: December 11, 2026 (America/Chicago). Detailed timestamps are UTC.

**Status: server correction deployed and automated checks passed. A real Apple-signed transaction through the authenticated owner endpoint remains unverified.**

## Completed work

The owner-only `apple-subscription-sandbox` function still used the original Apple SDK runtime path after notification delivery was repaired. It now uses the same certificate, Buffer, and curve-name compatibility modules that successfully verified Apple's live TEST notification. Full Apple signature, chain, validity, online OCSP, bundle, and Sandbox verification remain enabled.

The endpoint's authentication, active `APP_OWNER` gate, account-token binding, four-product allowlist, ownership policy, `grantsAccess:false`, and existing persistence helper are preserved. `appleRoot.ts`, `policy.ts`, and `persist.ts` are unchanged byte-for-byte from deployed version 7. The gateway still requires a valid JWT.

A deterministic sync script and parity test prevent the transaction and notification verifier implementations from diverging. The Apple SDK source hash and pinned dependencies remain unchanged. Sanitized verifier-stage diagnostics contain fixed labels and booleans, never raw signed transactions, account tokens, credentials, error text, or stacks.

## Deployment and source

| Item | Verified value |
| --- | --- |
| Supabase project | `tmdozaxdvammarxsxjai` |
| Function | `apple-subscription-sandbox` |
| Version | **8**, ACTIVE |
| Deployment time | `2026-12-11T20:48:45.532Z` |
| Gateway JWT verification | `true` |
| Deployment SHA-256 | `7fc9d55e4762f09f0937e2dbdb0f8493d5d6fdd280fc143c800b10c5d3b0b823` |
| Readback | All nine returned source/configuration files exactly match tested files |
| Branch | `codex/ios-sandbox-transaction-verifier` |
| Source commit | [8239edbb3ec0c4bf287b2fcd136b0bc394a9b88f](https://github.com/rodriguezdiego326-max/the-way-app/commit/8239edbb3ec0c4bf287b2fcd136b0bc394a9b88f) |
| CI | [Run 48872634081](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/48872634081), all job steps successful |

Only this sandbox diagnostic function was deployed. The already verified `apple-sandbox-notifications` receiver remains version 7 and was not changed during this milestone.

## Verified tests

| Test group | Result and limits |
| --- | --- |
| Receiver/subscription/request regressions | **155 passed, 0 failed, 0 skipped** |
| Persistence helper and real-client RPC binding regressions | **13 passed, 0 failed, 0 skipped**; database transport mocked |
| Sandbox persistence strict TypeScript check | Passed |
| Function Deno 2.9.6 typecheck | Passed locally and in CI |
| Actual Deno 2.1.4 runtime check | Synthetic signed sandbox transaction verified; tampering, Production, and wrong account rejected; `grantsAccess:false` |
| Offline OCSP behavior | Both checks invoked; transport stubbed only for synthetic fixtures |
| Corrected Apple verifier transaction method | Valid synthetic chain accepted; wrong bundle/environment and altered signature rejected |
| Actual HTTP handler isolation tests | Missing/invalid session returns 401; non-owner/error role returns 403; verification and writes remain unreachable |
| Account/product/ownership enforcement | Wrong account, Production, wrong bundle, unapproved product, and shared ownership rejected before storage |
| Persistence outcomes | Stored and exact duplicate remain diagnostic-only; conflict/rejected/unknown are not mislabeled as stored |
| Request and logging protection | Oversized/malformed requests rejected; no raw transaction or credential leaks |

Handler role/positive-flow tests use mocked authentication and verification dependencies. They are not presented as a live owner-session or real Apple transaction test. Cryptographic verification is separately exercised with signed synthetic chains and the actual corrected verifier.

## Live endpoint evidence

Supabase logs identify deployment `tmdozaxdvammarxsxjai_df4b3bbb-c762-43b4-bce5-74ca8e819e76_8`:

| Live check | Result | Supabase timestamp |
| --- | --- | --- |
| Startup trust-root self-signature | `rootSelfSignatureVerified:true` | `2026-12-11T20:49:25.795Z` |
| CORS preflight | OPTIONS **204** | `2026-12-11T20:49:25.818Z` |
| Unauthenticated GET | **401** | `2026-12-11T20:49:29.207Z` |
| Unauthenticated POST | **401** | `2026-12-11T20:49:29.350Z` |
| Invalid bearer POST | **401** | `2026-12-11T20:49:29.502Z` |

No real user credentials were used in these negative tests.

## Database controls

Read-only checks confirmed RLS remains enabled on `private.apple_sandbox_transactions`. `anon`, `authenticated`, and `service_role` have no direct SELECT or INSERT privileges on the table. Only `service_role` can execute the existing narrow recording RPC; its empty search path is preserved. No database schema, grants, roles, or data were changed by this work. Stored sandbox transactions remain **zero**, before and after deployment.

The project-wide issue scan still reports pre-existing findings outside this correction: RLS initialization-plan performance (196), authenticated SECURITY DEFINER callability (117), duplicate index (1), and multiple permissive policies (6). Those findings were not represented as resolved.

## Device follow-up — December 11, 2026

The owner reported these results from the original SOLAPATH TestFlight testing screen:

| Action | Reported device result | Verification status |
| --- | --- | --- |
| Refresh purchases | `No verified current or unfinished sandbox purchases found.` | No eligible current/unfinished sample returned; not a live transaction verification pass |
| Restore Purchases | `Apple could not complete this action. Diagnostic: apple_restore_system:StoreKit.StoreKitError:1:SKInternalErrorDomain:21` | Apple restore failed; live transaction verification remains blocked |
| Verify Apple test environment | `Apple could not complete this action. Diagnostic: apple_sandbox_refresh_system:StoreKit.StoreKitError:1:SKInternalErrorDomain:14` | AppTransaction refresh failed; sandbox verification did not pass |

In the inspected native implementation, Restore Purchases calls `AppStore.sync()` before collecting current/unfinished transactions. The `restore_system` diagnostic identifies a StoreKit system error in that restore path. Transaction enumeration does not throw this StoreKit system error. The JavaScript client invokes the Supabase verifier only after the native restore call succeeds and returns a signed transaction. This result therefore locates the reported failure before transaction submission to the verifier.

At `2026-12-11T21:28:00.221573Z` (3:28 p.m. Central), read-only database queries returned **0** sandbox transactions and **1** verified notification receipt. The bounded Supabase log query for function ID `df4b3bbb-c762-43b4-bce5-74ca8e819e76` from `21:20:00Z` through `21:28:00Z` returned no matching entries. This is limited log-window evidence, not proof that logging has no delay.

Apple's [AppStore.sync documentation](https://developer.apple.com/documentation/storekit/appstore/sync()) describes synchronization with the App Store and an authentication prompt triggered by an explicit restore action. No public Apple definition for internal code `SKInternalErrorDomain:21` was found in the documentation/search checked for this investigation. The numeric code alone does not establish a credential, network, account, or Apple service root cause.

The owner subsequently confirmed **Media & Purchases is signed in**, because the menu offers Sign Out / View Account. The owner reported **Developer Mode missing** under Settings → Privacy & Security. The supplied screenshots before that check show the Apple Developer application's settings, not the system developer tools; they do not establish any Sandbox Apple Account sign-in state. No account sign-out, history reset, or Developer Mode change was requested or performed.

[Apple's TestFlight sandbox documentation](https://developer.apple.com/documentation/storekit/testing-in-app-purchases-with-sandbox) states that TestFlight purchases automatically use sandbox. Explicit Sandbox Apple Account controls are a separate setup. [Developer Mode documentation](https://developer.apple.com/documentation/xcode/enabling-developer-mode-on-a-device/) states that TestFlight installation does not require Developer Mode. A missing developer menu is not evidence that this TestFlight build runs production purchases, and it does not establish the cause of error 14. The installed TestFlight build number and current iOS version have not been reconfirmed during this follow-up.

The user then explicitly selected Verify Apple test environment once and reported the error 14 diagnostic above. In the inspected native code, the `sandbox_refresh` stage is set immediately before calling `AppTransaction.refresh()` when `AppTransaction.shared` throws or returns an unverified result. The diagnostic establishes a StoreKit system error in refresh; it does not distinguish which of those two earlier conditions occurred. The native function does not call the Supabase transaction verifier. The client keeps ordinary sandbox checkout locked when this check fails.

The implementation follows [Apple's documented AppTransaction.refresh flow](https://developer.apple.com/documentation/storekit/apptransaction/refresh()): call from an explicit user action after shared fails or is unverified. No public meaning for internal code `SKInternalErrorDomain:14` was established in this investigation. Do not map it to the similarly numbered `SKErrorDomain` enumeration or assert an account, network, configuration, or Apple service root cause without further evidence.

At `2026-12-11T22:30:07.584453Z` (4:30 p.m. Central), the database still contained **0** sandbox transactions and **1** verified notification receipt. The owner-verifier log query from `22:15:00Z` through `22:30:07Z` returned no matching entries. No new live transaction verification pass is claimed.

## Existing Apple support route

Apple DTS's December 10, 2026 email for **Case-ID 24014448** acknowledges the separate StoreKit report **FB25926960** and directs status checks to Resolution in Feedback Assistant. The preceding December 9 response explicitly separates StoreKit failures from the notification issue. The earlier support correspondence describes a standalone native reproduction without Capacitor or backend services; that sample was not rerun during this follow-up.

**FB25926960** is the current StoreKit follow-up destination identified from the correspondence. **FB25926088** concerns sandbox notification URL discovery, while **FB25797217** is an earlier cross-referenced report. These identifiers must not be treated as interchangeable.

After secure sign-in, the live [FB25926960 report](https://feedbackassistant.apple.com/feedback/25926960) was inspected on December 11. It shows **Resolution: Open**, **Recent Similar Reports: None**, the original December 9 report, the previously uploaded evidence archive, and the previously uploaded sysdiagnose. No Apple response or new diagnostic request is visible in that report. The original report lists iPhone 17 Pro and iOS 27.3 Beta; those historical report fields are not a fresh confirmation of the current device build. After explicit user authorization, the approved text update below was submitted to this report on December 11, 2026. Apple displayed **Feedback has been submitted**, and the case history contains response **followup-5941204**, displayed at **4:38 p.m. Central**. The submitted text was verified in the case history; Resolution remains **Open**. No additional attachments were uploaded and the report was not closed.

## Submitted Apple follow-up

Response title: SOLAPATH StoreKit failures persist after verified sandbox notification delivery

Follow-up for FB25926960; related DTS Case-ID 24014448.

On December 11, 2026, the original SOLAPATH TestFlight app (`com.rfgforge.solapath`, Apple app ID `6803636196`) still produced these results after explicit owner actions:

- Refresh purchases: no verified current or unfinished sandbox purchases found.
- Restore Purchases, which calls AppStore.sync(): `apple_restore_system:StoreKit.StoreKitError:1:SKInternalErrorDomain:21`.
- Verify Apple test environment, whose fallback calls AppTransaction.refresh(): `apple_sandbox_refresh_system:StoreKit.StoreKitError:1:SKInternalErrorDomain:14`.

Media & Purchases is signed in. Developer Mode is not listed in Settings → Privacy & Security on the test device. A separate Sandbox Apple Account state has not been established. The currently installed build number and iOS version have not been reconfirmed for this follow-up.

Separately, App Store Server Notifications sandbox TEST delivery now succeeds. Apple reported SUCCESS, Supabase returned HTTP 200, and the receiver verified and stored the matching TEST notification on December 11 at 20:23:39 UTC. The previous notification HTTP rejection was corrected in the receiver's runtime compatibility layer. Full Apple signature, certificate-chain, OCSP, application-identity, and Sandbox validation remain enabled.

The device errors above occur before a signed purchase transaction can be sent to our verifier. Our sandbox transaction ledger remains empty at 22:30:07 UTC. No new purchase was initiated during these checks, and no production checkout or membership entitlement was changed.

The earlier standalone native reproduction remains described in the existing report; it was not rerun for this update. Please review the unresolved StoreKit app-transaction and restore failures, clarify the internal error meanings if possible, and advise which additional device diagnostics are needed. We are preserving the verification gates while awaiting a supported resolution.

## Remaining verification

An authenticated, real Apple-signed transaction must still produce a successful verifier response and a matching durable sandbox record before this milestone can be marked complete. No repeat purchase, history reset, authentication bypass, or checkout change was performed to work around the restore error. Existing evidence is preserved.

This follow-up submitted the authorized support response and updated this documentation. No test suite was rerun or represented as a new pass. No new deployment or database mutation was performed. Production checkout, production entitlements, client UI, and TestFlight distribution remain unchanged. The notification-delivery success remains separately documented in [the completed notification report](apple-sandbox-notification-correction-2026-12-11.md).
