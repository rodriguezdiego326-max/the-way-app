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

## Remaining device verification

Use the original SOLAPATH TestFlight app, signed in as the app owner:

1. Open **Admin Approval Center → Apple subscription testing**.
2. Tap **Refresh purchases** once. This reads existing/current or unfinished sandbox purchases; it does not initiate a purchase.
3. Record the exact result. If it says **Purchase samples verified**, correlate the server request and a durable sandbox transaction record before marking the live transaction test passed.

**No verified current or unfinished sandbox purchases found** means there is no eligible sample to replay. It is not a live verification pass. An Apple StoreKit error or server verification error also remains a failed/pending device result until investigated. Do not initiate another purchase to retry a persistence failure; use the existing refresh path.

A valid signed transaction must come from the owner's signed-in Apple device/account. This milestone did not initiate a sandbox purchase or a real purchase. Production checkout, production entitlements, client UI, and TestFlight distribution were unchanged. The notification-delivery success remains separately documented in [the completed notification report](apple-sandbox-notification-correction-2026-12-11.md).
