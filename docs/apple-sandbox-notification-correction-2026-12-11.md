# SOLAPATH Apple sandbox notification receiver correction

**Status: COMPLETE — all 10 requested checklist items verified.**

Completed December 11, 2026 at 2:23 p.m. Central. Detailed timestamps below use UTC.

## Final delivery evidence

The [controlled Codemagic run](https://codemagic.io/app/6a873baf8b77c8db0eea5054/build/6b1c5931dbc5e1154478e4e4?open-step=build-step-4) made one Apple sandbox TEST request and finished successfully. Independent Supabase logs and the private receipt table match Apple's payload hash.

| Evidence | Verified value |
| --- | --- |
| Apple request started | `2026-12-11T20:23:37.533Z` |
| Apple delivery result | `SUCCESS` / `apple_reported_delivery` |
| Apple result completed | `2026-12-11T20:23:43.025Z` |
| Supabase receiver result | `receipt_stored`, `verified:true`, HTTP **200** |
| Supabase verified log | `2026-12-11T20:23:39.438Z` |
| Supabase HTTP response | POST 200 at `2026-12-11T20:23:39.440Z` |
| Deployed receiver version | **7** |
| Supabase execution ID | `16bf0e8b-c43f-4375-b243-7fb16fda88bf` |
| Notification UUID | `b7f45803-4210-4aa5-87a1-24f3d157ffde` |
| Signed timestamp | `2026-12-11T20:23:37.722Z` |
| Durable receipt timestamp | `2026-12-11T20:23:39.421293Z` |
| Matching rows / total diagnostic receipts | **1 / 1** |
| Receipt RLS after delivery | Enabled |

The identical SHA-256 in Apple's response summary, Supabase's verified receipt log, and the database row is:

```text
e340b5bf4321a3c3f3d22f2072c6a1e2dc460a4a882dcd2cc8993e55334b3c59
```

The successful function log carries deployment ID `tmdozaxdvammarxsxjai_3721465b-e88f-4d1e-83e5-628eb95ccf67_7`. This confirms that the successful callback used version 7.

## Completed checklist

| # | Requested work | Completion evidence |
| --- | --- | --- |
| 1 | Inspect Apple's V2 TEST requirements | Reviewed signed JSON POST, sandbox routing, separate delivery-status lookup, and HTTP acknowledgement requirements against the implementation |
| 2 | Implement sanitized rejection reasons | Fixed-value receiver and verification-stage logs; leakage and logging-failure regressions passed |
| 3 | Run security and receiver tests | Initial tests passed; final expanded suite: **145 passed, 0 failed, 0 skipped** |
| 4 | Deploy diagnostic update | Diagnostic versions deployed; final version 7 ACTIVE and read back |
| 5 | Execute a controlled sandbox TEST | Each run made at most one TEST POST, with bounded read-only status checks; no concurrent duplicate runs |
| 6 | Identify and correct rejection conditions | Fixed missing X509 methods, missing module Buffer import, and legacy Deno EC curve naming; each incompatibility reproduced |
| 7 | Run regressions and verify Apple delivery | Final source CI passed; Apple returned `SUCCESS` |
| 8 | Confirm HTTP 200 and matching verified receipt | Version 7 returned 200 with `verified:true`; one durable row matches Apple's exact hash |
| 9 | Synchronize verified changes with GitHub | Receiver source commit `027efb18a3574daa48ed0b2fcaecd33fa333ad27`; final evidence recorded on the same diagnostic branch |
| 10 | Provide completion report and evidence | This report, linked CI/run evidence, deployment fingerprint, log timestamps, and database receipt |

## Scope and source

- Repository: `rodriguezdiego326-max/the-way-app`
- Branch: `codex/ios-subscription-hosted-sandbox-notifications`
- Supabase project: `tmdozaxdvammarxsxjai`
- Receiver: `apple-sandbox-notifications`
- [Verified receiver source](https://github.com/rodriguezdiego326-max/the-way-app/commit/027efb18a3574daa48ed0b2fcaecd33fa333ad27)
- Version 7 deployment time: `2026-12-11T20:17:33.339Z`
- Deployment bundle SHA-256: `54ef1cc90b806696d870d4096d130b05fbbe29fdcd9b70c6204488a17c4431b6`

All **seven runtime files** were retrieved from Supabase after deployment and matched the tested source byte-for-byte. Apple's MIT license is preserved in the repository; it is not a runtime module in Supabase's bundle.

The successful Codemagic request runner was queued on commit `3ae996e98d1a3f469938c2c415fcf690e46db4ef`, where its preflight ran **144 passing tests**. While that runner awaited a machine, the curve correction passed the expanded **145-test** suite and its own GitHub CI, then was deployed as version 7. The request script itself did not change. The versioned Supabase logs above identify the corrected receiver actually exercised by Apple.

## Rejection conditions and correction

The [original run](https://codemagic.io/app/6a873baf8b77c8db0eea5054/build/6b1c343cdbc5e1154478d521?open-step=build-step-4) obtained an accepted TEST request, but Apple reported `UNSUCCESSFUL_HTTP_RESPONSE_CODE`; Supabase returned 400 at `18:07:34.587Z`.

Three runtime incompatibilities were corrected without relaxing acceptance:

1. **Missing X509 operations.** The hosted runtime throws `ERR_NOT_IMPLEMENTED` for `X509Certificate.toString()`, `raw`, `verify()`, and `infoAccess`. A public-root-only probe confirmed these missing operations at `19:23:13.609Z`. Apple's SDK first encounters `leaf.toString()` while building its chain cache key. A scoped certificate adapter supplies the missing operations. Native DER parsing, issuer/subject, CA status, keys, and dates remain in use. Certificate signatures are verified with native cryptography over the original DER TBSCertificate bytes, with matching inner/outer algorithms and a SHA-256/384/512 RSA/ECDSA allowlist.
2. **Missing global Buffer.** The converted ESM verifier required an explicit `node:buffer` import. An isolated-module test reproduced `ReferenceError: Buffer is not defined`, wrapped as SDK status 6. Deno 2.1.4 and the live version 5 startup log confirmed the missing global. The explicit module import fixes this without changing verification.
3. **Legacy curve names.** Deno 2.1.4 reports the P-256 key's curve as `p256`; `jsonwebtoken` requires `prime256v1`. A synthetic signed notification reproduced the exact curve-validation rejection. The scoped JWT adapter normalizes legacy EC curve names only after the exported SPKI algorithm and curve OIDs match the claimed curve. It changes metadata on that newly imported public-key object only. It does not modify the native key or any global prototype, and it does not disable algorithm, curve, signature, or claim validation.

The Apple SDK 3.1.0 verifier is mechanically converted to ESM with scoped imports. Its verification algorithm remains intact. The generator requires the original SDK source SHA-256 `2ab29caa890958dcfc6dc4789fd5a500e8249102e037045525d35e5c15541bf1`; regression tests require an exact generated-source match.

The diagnostic run at `19:19:19.990Z` identified `VERIFICATION_FAILURE`. The subsequent run at `19:48:22.998Z` identified the missing-Buffer `INVALID_CERTIFICATE` failure. Version 5's run at `20:07:46.449Z` still returned `VERIFICATION_FAILURE`; the older-runtime test then isolated the EC curve-name incompatibility. Version 7 completed the live delivery at `20:23:39.440Z`.

## Validation and security

| Check | Verified result |
| --- | --- |
| Final receiver/subscription/request regressions | **145 passed, 0 failed, 0 skipped** |
| Membership behavior | **4 passed**, including disabled checkout |
| App TypeScript | Passed |
| Isolated policy/receiver TypeScript | Passed |
| Deployed Deno entrypoint | Deno 2.9.6 check passed; CI Deno check passed |
| Final-source GitHub CI | [Run 48867241089](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/48867241089), all job steps successful |
| Actual Deno 2.1.4 synthetic verification | Valid signed fixture verified; tampered signature and wrong algorithm rejected |
| OCSP in offline fixtures | Both checks invoked; transport stubbed only in deterministic offline tests |
| OCSP in deployed receiver | Enabled; successful real Apple delivery used the live verifier |
| Native/adapter certificate parity | DER, PEM, AIA, and signature checks agree; real Apple Root G3 self-signature verifies |
| Cryptographic rejection cases | Untrusted chain, wrong issuer, altered certificate/JWS, missing Apple marker, invalid dates, OCSP failure, wrong bundle, and Production rejected |
| Curve compatibility safeguards | Valid aliases verify; mismatched SPKI curve and unknown curve names rejected |
| Live negative smoke checks | GET rejected with 405; forged notifications rejected with 400 and empty response bodies |
| Duplicate/persistence regressions | Exact duplicate succeeds; conflicting payload or failed/ambiguous persistence returns 503 |
| Deployed file readback | Seven of seven runtime files exactly match tested source |

The older-runtime synthetic check is evidence of runtime compatibility, not a substitute for real Apple verification. The successful live Apple callback above supplies that separate evidence.

The receiver retains the pinned Apple Root G3, certificate chains and Apple marker checks, validity and online revocation checks, JWS verification, `com.rfgforge.solapath`, Sandbox-only processing, V2 TEST-only processing, UUID/date validation, and app ID `6803636196` when supplied. It rejects embedded transaction/renewal metadata. HTTP 200 is returned only after durable storage or exact deduplication.

Logs contain fixed reason/status/stage names, booleans, bounded failure categories, and a payload hash. They exclude signed payloads, raw request bodies, certificate chains, credentials, authorization headers, exception text, and stacks. Logging failures preserve original verification decisions and exceptions.

Read-only database checks confirmed RLS enabled; `anon` and `authenticated` have no schema usage, receipt SELECT/INSERT, or public/private writer execution. The service role has only the narrow writer path and no direct receipt SELECT/INSERT. The public bridge is SECURITY INVOKER; the private writer is SECURITY DEFINER; both use an empty search path. UUID uniqueness and exact hash/date matching preserve duplicate protection. **No schema or grant changes were made.**

Existing unrelated project-wide Supabase findings remain outside this correction: authenticated SECURITY DEFINER callability (117), RLS init-plan performance (196), duplicate index (1), and multiple permissive policies (6). This report does not claim those unrelated findings are resolved.

## Preserved boundaries

This work did not enable production membership checkout. No real purchase was initiated, no production subscription entitlement was modified, and no credentials were exposed. Only the sandbox TEST receiver was deployed. No trust-root change, signature bypass, environment broadening, paid-service activation, or new tester distribution occurred.

## Primary references

- [Apple TEST API](https://developer.apple.com/documentation/appstoreserverapi/request-a-test-notification)
- [Apple TEST response](https://developer.apple.com/documentation/appstoreserverapi/checktestnotificationresponse)
- [Apple HTTP response requirements](https://developer.apple.com/documentation/appstoreservernotifications/responding-to-app-store-server-notifications)
- [Apple SDK](https://github.com/apple/app-store-server-library-node)
- [Supabase runtime X509 issue](https://github.com/supabase/edge-runtime/issues/761)
